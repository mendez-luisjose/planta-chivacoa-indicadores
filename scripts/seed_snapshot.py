"""Carga inicial privada. Ejecutar localmente después de instalar el SQL y los usuarios."""
import argparse,os,json,uuid
from pathlib import Path
import httpx

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('json_path',type=Path)
    parser.add_argument('--admin-id',required=True,type=uuid.UUID)
    args=parser.parse_args()
    url=os.environ.get('SUPABASE_URL','').rstrip('/');key=os.environ.get('SUPABASE_SERVICE_ROLE_KEY','')
    if not url.startswith('https://') or not key:raise SystemExit('Configura SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY en tu entorno local.')
    data=json.loads(args.json_path.read_text(encoding='utf-8'))
    if data.get('scope',{}).get('center')!='0713':raise SystemExit('El JSON no corresponde a Chivacoa 0713.')
    for rows in [data['rows'],data['productivity']['rows'],data['monthlyVolume']['rows'],data['flourYields']['rows']]:
        if any(r.get('center','0713')!='0713' for r in rows):raise SystemExit('Hay datos de otra planta.')
    path='snapshots/'+str(uuid.uuid4())+'.json';headers={'apikey':key,'Authorization':'Bearer '+key,'Content-Type':'application/json'}
    with httpx.Client(timeout=120,headers=headers) as client:
        state=client.get(url+'/rest/v1/dashboard_state?plant=eq.0713&select=version_id');state.raise_for_status()
        if not state.json() or state.json()[0]['version_id']:raise SystemExit('No se encontró un estado inicial vacío. No se sobrescribió ninguna publicación.')
        response=client.post(url+'/storage/v1/object/chivacoa-private/'+path,content=json.dumps(data,ensure_ascii=False,allow_nan=False).encode());response.raise_for_status()
        response=client.post(url+'/rest/v1/rpc/bootstrap_dashboard',json={'p_snapshot':path,'p_user':str(args.admin_id)});response.raise_for_status()
        print('Carga inicial publicada. Versión:',response.json())

if __name__=='__main__':main()
