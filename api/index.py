"""API para Vercel. Los archivos nunca pasan por el navegador como datos públicos."""
import os, json, uuid, re, datetime, io, zipfile, csv
from urllib.parse import quote, urlparse
import httpx
from fastapi import FastAPI, Request, Response, HTTPException
from starlette.concurrency import run_in_threadpool
from server.import_engine import process, ImportFailure

app=FastAPI(docs_url=None,redoc_url=None,openapi_url=None)
BUCKET='chivacoa-private'
TYPES={'bw','zindii','observations','weekly','monthly','yields','pbix'}

def config():
    names=['SUPABASE_URL','SUPABASE_ANON_KEY','SUPABASE_SERVICE_ROLE_KEY']
    values={n:os.environ.get(n,'').strip() for n in names}
    if not all(values.values()):raise HTTPException(503,'Falta conectar Supabase en las variables del servidor. Consulta la guía de instalación.')
    if not values['SUPABASE_URL'].startswith('https://'):raise HTTPException(503,'SUPABASE_URL debe usar HTTPS.')
    return values

def sb(path,method='GET',body=None,token=None,raw=None,headers=None):
    c=config();key=c['SUPABASE_SERVICE_ROLE_KEY'] if token is None else c['SUPABASE_ANON_KEY']
    h={'apikey':key,'Authorization':'Bearer '+(token or key),'Content-Type':'application/json'}
    if headers:h.update(headers)
    try:
        r=httpx.request(method,c['SUPABASE_URL'].rstrip('/')+path,headers=h,json=body if raw is None else None,content=raw,timeout=180)
    except httpx.HTTPError:raise HTTPException(502,'No se pudo conectar con Supabase. La versión publicada se conserva.')
    if r.status_code>=400:
        if path.startswith('/auth/'):raise HTTPException(401,'Usuario o contraseña incorrectos, o sesión vencida.')
        if '/rpc/' in path:
            try:message=r.json().get('message','No se pudo publicar.')
            except ValueError:message='No se pudo publicar.'
            raise HTTPException(409,message[:400])
        raise HTTPException(502,'No se pudo acceder al almacenamiento o a la base de datos. Verifica la configuración.')
    return r

def db(table,query='',method='GET',body=None):
    return sb('/rest/v1/'+table+query,method,body,headers={'Prefer':'return=representation'}).json()

def cookie(response,session):
    secure=bool(os.environ.get('VERCEL'))
    response.set_cookie('chivacoa_access',session['access_token'],httponly=True,secure=secure,samesite='strict',max_age=min(session.get('expires_in',3600),21600),path='/')
    if session.get('refresh_token'):response.set_cookie('chivacoa_refresh',session['refresh_token'],httponly=True,secure=secure,samesite='strict',max_age=21600,path='/')

def identity(request,response,admin=False):
    token=request.cookies.get('chivacoa_access')
    try:
        if not token:raise HTTPException(401,'Inicia sesión.')
        user=sb('/auth/v1/user',token=token).json()
    except HTTPException as e:
        refresh=request.cookies.get('chivacoa_refresh')
        if e.status_code!=401 or not refresh:raise
        session=sb('/auth/v1/token?grant_type=refresh_token','POST',{'refresh_token':refresh},token=config()['SUPABASE_ANON_KEY']).json()
        cookie(response,session);user=session['user']
    profiles=db('profiles','?id=eq.'+quote(user['id'])+'&select=id,role,display_name')
    if not profiles:raise HTTPException(403,'Esta cuenta no tiene acceso al dashboard de Chivacoa.')
    profile=profiles[0]
    if admin and profile['role']!='admin':raise HTTPException(403,'Esta acción requiere el usuario administrador.')
    return profile

def csrf(request):
    origin=request.headers.get('origin','')
    if not origin or urlparse(origin).netloc!=request.headers.get('host'):raise HTTPException(403,'Origen de solicitud no válido.')

async def small_json(request):
    body=bytearray()
    async for part in request.stream():
        body.extend(part)
        if len(body)>65536:raise HTTPException(413,'La solicitud es demasiado grande. Sube el archivo directamente al almacenamiento.')
    try:return json.loads(body)
    except ValueError:raise HTTPException(400,'Solicitud JSON no válida.')

def state():
    rows=db('dashboard_state','?plant=eq.0713&select=version_id')
    if not rows:raise HTTPException(503,'Falta instalar el esquema de Supabase.')
    if not rows[0]['version_id']:return None
    rows=db('dashboard_versions','?id=eq.'+rows[0]['version_id']+'&plant=eq.0713&select=*')
    if not rows:raise HTTPException(503,'La versión activa no existe.')
    return rows[0]

def publication(row):
    return {'version':row['id'],'publishedAt':row['created_at'],'source':row['source_name'],'sourceType':row['source_type']} if row else {'version':'initial','publishedAt':None,'source':'Sin publicaciones'}

def empty_data():
    return {'scope':{'center':'0713','plant':'Chivacoa'},'source':'Sin cargar','rows':[],'minDate':'','maxDate':'','defaultStart':'','sources':[],'observations':[],
      'productivity':{'meta':{'source':'Sin cargar','minDate':'','maxDate':''},'rows':[],'targets':{}},
      'weeklyConfirmation':{'source':'Sin cargar','rows':[]},
      'monthlyVolume':{'source':'Sin cargar','center':'0713','rows':[],'categories':['ABA','Harina de Maíz','Mascotas','Hojuela Industrial','Crudo de maíz'],'issues':[],'defaultFiscal':'','defaultMonth':''},
      'flourYields':{'source':'Sin cargar','center':'0713','rows':[],'stages':['Desgerminación','Laminación','Molienda','Empaque','Global'],'calendar':[],'minDate':'','maxDate':''}}

def storage_path(path):return quote(path,safe='/')

def read_snapshot(row):
    if not row:return empty_data()
    response=sb('/storage/v1/object/'+BUCKET+'/'+storage_path(row['snapshot_path']))
    if len(response.content)>20*1024*1024:raise HTTPException(413,'El conjunto de datos supera el límite del procesador.')
    return response.json()

def validate(data):
    if data.get('scope',{}).get('center')!='0713':raise ImportFailure('Se rechazan datos que no sean de Chivacoa 0713.')
    for rows in [data['rows'],data['productivity']['rows'],data['weeklyConfirmation']['rows'],data['monthlyVolume']['rows'],data['flourYields']['rows']]:
        if any(r.get('center','0713')!='0713' for r in rows):raise ImportFailure('Se encontraron filas de otra planta.')

@app.middleware('http')
async def private_headers(request,call_next):
    response=await call_next(request)
    response.headers['Cache-Control']='no-store'
    response.headers['X-Content-Type-Options']='nosniff'
    return response

@app.get('/api/config')
def public_config():
    c=config();return {'supabaseUrl':c['SUPABASE_URL'],'supabaseAnonKey':c['SUPABASE_ANON_KEY']}

@app.post('/api/login')
async def login(request:Request,response:Response):
    csrf(request);payload=await small_json(request)
    username=str(payload.get('username','')).strip().lower();password=str(payload.get('password',''))
    if username not in ['admin','consulta','consultar'] or not password or len(password)>256:raise HTTPException(401,'Usuario o contraseña incorrectos.')
    email=os.environ.get('AUTH_ADMIN_EMAIL' if username=='admin' else 'AUTH_VIEWER_EMAIL','')
    if not email:raise HTTPException(503,'Falta configurar las cuentas autorizadas en el servidor.')
    c=config();session=await run_in_threadpool(lambda:sb('/auth/v1/token?grant_type=password','POST',{'email':email,'password':password},token=c['SUPABASE_ANON_KEY']).json())
    profiles=await run_in_threadpool(lambda:db('profiles','?id=eq.'+session['user']['id']+'&select=id,role,display_name'))
    if not profiles:raise HTTPException(403,'Cuenta sin perfil autorizado.')
    cookie(response,session);return {'username':username,'role':profiles[0]['role'],'displayName':profiles[0]['display_name']}

@app.post('/api/logout')
def logout(request:Request,response:Response):
    csrf(request)
    token=request.cookies.get('chivacoa_access')
    if token:
        try:sb('/auth/v1/logout','POST',token=token)
        except HTTPException:pass
    for name in ['chivacoa_access','chivacoa_refresh']:response.delete_cookie(name,path='/')
    return {'ok':True}

@app.get('/api/data')
def get_data(request:Request,response:Response):
    user=identity(request,response);row=state();meta=publication(row)
    profile={'username':user['display_name'],'role':user['role']}
    if not row:return {'dataset':empty_data(),'publication':meta,'currentUser':profile}
    result=sb('/storage/v1/object/sign/'+BUCKET+'/'+storage_path(row['snapshot_path']),'POST',{'expiresIn':60}).json()
    signed=result.get('signedURL') or result.get('signedUrl')
    if not signed:raise HTTPException(502,'No se pudo autorizar la lectura del corte.')
    url=config()['SUPABASE_URL'].rstrip('/')+'/storage/v1'+signed
    return {'dataUrl':url,'publication':meta,'currentUser':profile}

@app.get('/api/publication')
def get_publication(request:Request,response:Response):identity(request,response);return publication(state())

@app.get('/api/versions')
def versions(request:Request,response:Response):
    identity(request,response,True)
    return [publication(r) for r in db('dashboard_versions','?plant=eq.0713&select=id,source_name,source_type,created_at&order=created_at.desc&limit=100')][::-1]

@app.post('/api/uploads')
async def upload_url(request:Request,response:Response):
    csrf(request);user=await run_in_threadpool(identity,request,response,True);p=await small_json(request)
    kind=p.get('sourceType');name=str(p.get('name','')).replace('\\','_').replace('/','_')[:180]
    if kind not in TYPES:raise HTTPException(400,'Fuente no válida.')
    if not name.lower().endswith('.pbix' if kind=='pbix' else '.xlsx'):raise HTTPException(400,'La extensión no coincide con la fuente seleccionada.')
    if not isinstance(p.get('size'),int) or not 0<p['size']<=10485760:raise HTTPException(413,'El archivo está vacío o supera 10 MB.')
    job=str(uuid.uuid4());path='uploads/'+user['id']+'/'+job+'/'+name
    base=await run_in_threadpool(state)
    await run_in_threadpool(lambda:db('import_jobs',method='POST',body={'id':job,'owner_id':user['id'],'source_type':kind,'source_name':name,'original_path':path,'base_version':base['id'] if base else None}))
    signed=await run_in_threadpool(lambda:sb('/storage/v1/object/upload/sign/'+BUCKET+'/'+storage_path(path),'POST',{'upsert':False}).json())
    token=signed.get('token')
    if not token:
        from urllib.parse import parse_qs
        token=parse_qs(urlparse(signed.get('url','')).query).get('token',[None])[0]
    if not token:raise HTTPException(502,'No se pudo autorizar la carga privada.')
    return {'jobId':job,'path':path,'token':token,'bucket':BUCKET}

@app.post('/api/imports/prepare')
async def prepare(request:Request,response:Response):
    csrf(request);user=await run_in_threadpool(identity,request,response,True);p=await small_json(request)
    try:job_id=str(uuid.UUID(str(p.get('jobId'))))
    except ValueError:raise HTTPException(400,'Carga no válida.')
    rows=await run_in_threadpool(lambda:db('import_jobs','?id=eq.'+job_id+'&owner_id=eq.'+user['id']+'&status=eq.uploaded',method='PATCH',body={'status':'processing'}))
    if not rows:raise HTTPException(409,'La carga ya fue procesada o no pertenece a esta cuenta.')
    job=rows[0]
    try:
        base=await run_in_threadpool(state)
        if job['base_version']!=(base['id'] if base else None):raise ImportFailure('Se publicó otra versión. Vuelve a cargar el archivo.')
        blob=await run_in_threadpool(lambda:sb('/storage/v1/object/'+BUCKET+'/'+storage_path(job['original_path'])))
        raw=blob.content
        if not raw or len(raw)>10485760:raise ImportFailure('Archivo vacío o mayor a 10 MB.')
        with zipfile.ZipFile(io.BytesIO(raw)) as z:
            if sum(i.file_size for i in z.infolist())>200*1024*1024:raise ImportFailure('Contenido descomprimido mayor a 200 MB.')
        current=await run_in_threadpool(read_snapshot,base)
        result=await run_in_threadpool(process,raw,job['source_name'],job['source_type'],current)
        validate(result['data']);path='snapshots/'+str(uuid.uuid4())+'.json'
        encoded=json.dumps(result['data'],ensure_ascii=False,allow_nan=False,separators=(',',':')).encode()
        if len(encoded)>20*1024*1024:raise ImportFailure('El corte validado supera 20 MB.')
        await run_in_threadpool(lambda:sb('/storage/v1/object/'+BUCKET+'/'+path,'POST',raw=encoded,headers={'Content-Type':'application/json','x-upsert':'false'}))
        await run_in_threadpool(lambda:db('import_jobs','?id=eq.'+job_id+'&owner_id=eq.'+user['id'],method='PATCH',body={'status':'prepared','snapshot_path':path,'report':result['report']}))
        return {'draftId':job_id,'sourceName':job['source_name'],'report':result['report']}
    except Exception as error:
        message=str(error) if isinstance(error,ImportFailure) else error.detail if isinstance(error,HTTPException) else 'No se pudo leer el archivo. Revisa su estructura. La versión publicada se conserva.'
        try:await run_in_threadpool(lambda:db('import_jobs','?id=eq.'+job_id,method='PATCH',body={'status':'failed','error':str(message)[:1000]}))
        except HTTPException:pass
        raise HTTPException(422,message)

@app.post('/api/imports/publish')
async def publish(request:Request,response:Response):
    csrf(request);user=await run_in_threadpool(identity,request,response,True);p=await small_json(request)
    try:job_id=str(uuid.UUID(str(p.get('draftId'))))
    except ValueError:raise HTTPException(400,'Borrador no válido.')
    return await run_in_threadpool(lambda:db('rpc/publish_import',method='POST',body={'p_job':job_id,'p_user':user['id']}))

@app.post('/api/versions/restore')
async def restore(request:Request,response:Response):
    csrf(request);user=await run_in_threadpool(identity,request,response,True);p=await small_json(request)
    try:version=str(uuid.UUID(str(p.get('version'))))
    except ValueError:raise HTTPException(400,'Versión no válida.')
    return await run_in_threadpool(lambda:db('rpc/restore_dashboard',method='POST',body={'p_version':version,'p_user':user['id']}))

@app.post('/api/export')
async def export_data(request:Request,response:Response):
    csrf(request);await run_in_threadpool(identity,request,response,True);filters=await small_json(request)
    if filters.get('frequency') not in ['daily','weekly','monthly']:raise HTTPException(400,'Frecuencia no válida.')
    data=await run_in_threadpool(lambda:read_snapshot(state()));groups=collections_defaultdict()
    for r in data['rows']:
        if filters.get('start') and r['date']<filters['start'] or filters.get('end') and r['date']>filters['end']:continue
        if filters.get('category')!='all' and r['category']!=filters.get('category'):continue
        period=r['date']
        if filters['frequency']=='monthly':period=period[:7]
        elif filters['frequency']=='weekly':
            dt=datetime.date.fromisoformat(period);period=(dt-datetime.timedelta(days=dt.weekday())).isoformat()
        groups[(period,r['category'])].append(r)
    out=io.StringIO();writer=csv.writer(out,delimiter=';');writer.writerow(['Centro 0713 Chivacoa']);writer.writerow(['Periodo','Categoria','CPP (%)','CAT (%)','FillRates (%)','Real (TM)','Programa (TM)'])
    for (period,cat),rows in sorted(groups.items()):
        values=[]
        for field in ['cpp','cat','fill','actual','planned']:
            nums=[r[field] for r in rows if isinstance(r.get(field),(int,float))]
            values.append(f'{sum(nums)/(len(nums) if field in ["cpp","cat","fill"] else 1):.6f}' if nums else '')
        writer.writerow([period,cat,*values])
    return {'csv':out.getvalue()}

def collections_defaultdict():
    from collections import defaultdict
    return defaultdict(list)
