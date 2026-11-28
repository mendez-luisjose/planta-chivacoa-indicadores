import unittest,io,zipfile,datetime,json,uuid
from unittest.mock import patch
from importlib import import_module
import httpx
from server.import_engine import process,ImportFailure
import openpyxl

module=import_module('api.index')

def base():return module.empty_data()

def make_bw(center='0713',duplicate=False):
    w=openpyxl.Workbook();s=w.active;s.append([None]*13+['Plan','Programa','Real']);s.append(['Centro.']+['']*25)
    row=[center,'Chivacoa','Negocio','NOV 2026',datetime.datetime(2026,11,9),'Semana','Marca','Harina de Maíz','CR/H001','Producto','VE','HARINA','1KG',1000,1000,800]+[None]*10
    s.append(row)
    if duplicate:s.append(row)
    stream=io.BytesIO();w.save(stream);return stream.getvalue()

class ImportTests(unittest.TestCase):
    def test_only_0713_and_metrics(self):
        result=process(make_bw(),'bw.xlsx','bw',base());r=result['data']['rows'][0]
        self.assertEqual(r['center'],'0713');self.assertEqual(r['actual'],.8)
        for key in ['cpp','cat','fill']:self.assertEqual(r[key],80)
        self.assertEqual(result['data']['productivity']['rows'],[])
    def test_other_plant_rejected(self):
        with self.assertRaises(ImportFailure):process(make_bw('0704'),'bw.xlsx','bw',base())
    def test_duplicate_rejected(self):
        with self.assertRaises(ImportFailure):process(make_bw(duplicate=True),'bw.xlsx','bw',base())
    def test_not_mutating_previous_version(self):
        previous=base();original=json.dumps(previous,sort_keys=True)
        process(make_bw(),'bw.xlsx','bw',previous)
        self.assertEqual(json.dumps(previous,sort_keys=True),original)
    def test_corrupt_file(self):
        with self.assertRaises(ImportFailure):process(b'bad','bad.xlsx','bw',base())

class ApiTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.client=httpx.AsyncClient(transport=httpx.ASGITransport(app=module.app),base_url='http://testserver')
    async def asyncTearDown(self):await self.client.aclose()
    async def test_no_session_no_data(self):
        r=await self.client.get('/api/data');self.assertEqual(r.status_code,401)
    async def test_csrf_rejected(self):
        r=await self.client.post('/api/login',headers={'Origin':'https://malicious.invalid'},json={'username':'admin','password':'not-a-real-secret'})
        self.assertEqual(r.status_code,403)
    async def test_consultar_cannot_upload(self):
        def viewer(req,res,admin=False):
            if admin:raise module.HTTPException(403,'Administrador requerido')
            return {'id':str(uuid.uuid4()),'role':'consultar','display_name':'consultar'}
        with patch.object(module,'identity',viewer):
            r=await self.client.post('/api/uploads',headers={'Origin':'http://testserver'},json={'sourceType':'bw','name':'x.xlsx','size':100})
            self.assertEqual(r.status_code,403)
    async def test_large_json_rejected(self):
        with patch.object(module,'identity',return_value={'id':str(uuid.uuid4()),'role':'admin'}):
            r=await self.client.post('/api/uploads',headers={'Origin':'http://testserver'},json={'padding':'x'*70000})
            self.assertEqual(r.status_code,413)
    async def test_empty_data_has_no_operational_records(self):
        user={'id':str(uuid.uuid4()),'role':'admin','display_name':'admin'}
        with patch.object(module,'identity',return_value=user),patch.object(module,'state',return_value=None):
            r=await self.client.get('/api/data');self.assertEqual(r.status_code,200)
            data=r.json();self.assertEqual(data['dataset']['rows'],[])
            self.assertEqual(data['currentUser']['role'],'admin')
            self.assertEqual(r.headers['cache-control'],'no-store')
    async def test_published_data_receipt_not_full_dataset(self):
        class Signed:
            def json(self):return {'signedURL':'/object/sign/chivacoa-private/snapshots/test.json?token=test'}
        with patch.object(module,'identity',return_value={'id':'id','role':'consultar','display_name':'consultar'}),patch.object(module,'state',return_value={'id':'v','created_at':'2026-11-28T00:00:00Z','source_name':'source','source_type':'bw','snapshot_path':'snapshots/test.json'}),patch.object(module,'sb',return_value=Signed()),patch.object(module,'config',return_value={'SUPABASE_URL':'https://test.supabase.co'}):
            r=await self.client.get('/api/data');self.assertEqual(r.status_code,200)
            data=r.json();self.assertNotIn('dataset',data);self.assertTrue(data['dataUrl'].startswith('https://test.supabase.co/storage/v1/'))
    async def test_credentials_are_httponly(self):
        with patch.dict(module.os.environ,{'AUTH_ADMIN_EMAIL':'admin@example.invalid','VERCEL':'1'}),patch.object(module,'config',return_value={'SUPABASE_ANON_KEY':'public-test'}),patch.object(module,'sb') as sb,patch.object(module,'db',return_value=[{'role':'admin','display_name':'admin'}]):
            sb.return_value.json.return_value={'access_token':'fake-access','refresh_token':'fake-refresh','expires_in':3600,'user':{'id':'test'}}
            r=await self.client.post('/api/login',headers={'Origin':'http://testserver'},json={'username':'admin','password':'test-secret'})
            self.assertEqual(r.status_code,200)
            cookies=r.headers.get_list('set-cookie');self.assertTrue(all('HttpOnly' in c and 'Secure' in c and 'SameSite=strict' in c for c in cookies))
            self.assertNotIn('fake-access',r.text)

if __name__=='__main__':unittest.main()
