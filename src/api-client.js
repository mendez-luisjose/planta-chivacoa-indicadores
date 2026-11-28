import { createClient } from '@supabase/supabase-js';

async function request(path,body){
  const options={credentials:'same-origin',cache:'no-store'};
  if(body!==undefined){options.method='POST';options.headers={'Content-Type':'application/json'};options.body=JSON.stringify(body);}
  let response;
  try{response=await fetch('/api/'+path,options);}catch{throw new Error('No se pudo conectar con el servidor. Intenta nuevamente.');}
  const payload=await response.json().catch(()=>({detail:'El servidor no devolvió una respuesta válida.'}));
  if(!response.ok){const error=new Error(payload.detail||'No se pudo completar la solicitud.');error.status=response.status;throw error;}
  return payload;
}

export const api={
  login:(username,password)=>request('login',{username,password}),
  logout:()=>request('logout',{}),
  async data(){
    const receipt=await request('data');
    let data=receipt.dataset;
    if(receipt.dataUrl){
      const response=await fetch(receipt.dataUrl,{credentials:'omit',cache:'no-store'});
      if(!response.ok)throw new Error('No se pudo descargar el corte autorizado. Actualiza los datos.');
      data=await response.json();
    }
    if(!data||data.scope?.center!=='0713')throw new Error('El corte recibido no corresponde a Chivacoa 0713.');
    return {...data,publication:receipt.publication,currentUser:receipt.currentUser};
  },
  async call(name,...args){
    switch(name){
      case 'getPublication':return request('publication');
      case 'getVersionHistory':return request('versions');
      case 'getImportConfiguration':await request('config');return{configured:true,maxBytes:10485760};
      case 'publishImport':return request('imports/publish',{draftId:args[0]});
      case 'restoreVersion':return request('versions/restore',{version:args[0]});
      default:throw new Error('Acción no disponible.');
    }
  },
  async uploadFile(sourceType,file){
    const [grant,config]=await Promise.all([
      request('uploads',{sourceType,name:file.name,size:file.size}),request('config')
    ]);
    const client=createClient(config.supabaseUrl,config.supabaseAnonKey,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
    const {error}=await client.storage.from(grant.bucket).uploadToSignedUrl(grant.path,grant.token,file,{contentType:'application/octet-stream',upsert:false});
    if(error)throw new Error('No se pudo subir el archivo al almacenamiento privado. '+error.message);
    return request('imports/prepare',{jobId:grant.jobId});
  },
  async exportCsv(filters){return (await request('export',filters)).csv;}
};
