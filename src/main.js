import './visuals.css';
import './dashboard.js';
import './updates.js';
import { api } from './api-client.js';

const $=id=>document.getElementById(id);
let initialized=false;
function mount(data){
  const user=data.currentUser;
  if(!user||!['admin','consultar'].includes(user.role))throw new Error('Cuenta sin perfil autorizado.');
  window.appSession={canExport:user.role==='admin',isServer:true,exportCsv:api.exportCsv};
  if(!initialized){
    window.initializeDashboard(data);
    window.initializeUpdates({admin:user.role==='admin',server:true,call:api.call,uploadFile:api.uploadFile,reload:async()=>{const refreshed=await api.data();window.initializeDashboard(refreshed,{preserveFilters:true});return refreshed;}},data);
    initialized=true;
  }
  $('account-name').textContent=user.username+' · '+(user.role==='admin'?'Administrador':'Solo consulta');
  $('login-password').value='';$('login-screen').hidden=true;$('dashboard-shell').hidden=false;
  const heading=document.querySelector('#main h1');heading.setAttribute('tabindex','-1');heading.focus();
}
$('local-auth-note').hidden=true;
$('toggle-password').addEventListener('click',()=>{
  const show=$('login-password').type==='password';$('login-password').type=show?'text':'password';
  $('toggle-password').textContent=show?'Ocultar':'Mostrar';$('toggle-password').setAttribute('aria-label',show?'Ocultar contraseña':'Mostrar contraseña');$('toggle-password').setAttribute('aria-pressed',String(show));
});
$('login-form').addEventListener('submit',async event=>{
  event.preventDefault();$('login-error').hidden=true;$('login-submit').disabled=true;$('login-submit').textContent='Validando acceso…';
  try{await api.login($('login-user').value.trim().toLowerCase(),$('login-password').value);mount(await api.data());}
  catch(error){$('login-error').textContent=error.message;$('login-error').hidden=false;}
  finally{$('login-submit').disabled=false;$('login-submit').textContent='Iniciar sesión';}
});
$('logout').addEventListener('click',async()=>{
  $('logout').disabled=true;
  try{await api.logout();location.reload();}
  catch(error){$('logout').disabled=false;alert('No se pudo cerrar la sesión. '+error.message);}
});
$('login-submit').disabled=true;$('login-submit').textContent='Comprobando sesión…';
api.data().then(mount).catch(error=>{
  if(error.status!==401){$('login-error').textContent=error.message;$('login-error').hidden=false;}
}).finally(()=>{$('session-pending').hidden=true;if(!initialized)$('login-screen').hidden=false;$('login-submit').disabled=false;$('login-submit').textContent='Iniciar sesión';});
