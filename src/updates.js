window.initializeUpdates=function(api,initialData){
  const $=id=>document.getElementById(id),isAdmin=api.admin;
  let draft=null,currentVersion=initialData.publication?.version||'initial',checking=false;
  function dateLabel(v){return v?new Intl.DateTimeFormat('es-VE',{timeZone:'America/Caracas',dateStyle:'medium',timeStyle:'short'}).format(new Date(v)):'Carga inicial';}
  function publication(p){$('publication-date').textContent=p?.publishedAt?'Última actualización: '+dateLabel(p.publishedAt):'Sin datos publicados todavía';}
  publication(initialData.publication);
  $('admin-updates').hidden=!isAdmin;
  $('local-upload-note').hidden=api.server;
  function error(message){$('upload-error').textContent=message;$('upload-error').hidden=false;}
  function clearDraft(){draft=null;$('import-review').hidden=true;$('publish-import').disabled=true;}
  $('upload-source').addEventListener('change',()=>{clearDraft();$('upload-file').value='';$('upload-file').accept=$('upload-source').value==='pbix'?'.pbix':'.xlsx';});
  $('upload-file').addEventListener('change',clearDraft);
  function report(result){
    $('review-source').textContent=result.sourceName;
    const r=result.report;$('review-summary').textContent=`${r.plant} · ${r.records} registros · ${r.from||'Sin fecha'} a ${r.to||'Sin fecha'}`;
    $('review-affected').textContent='Se actualizará: '+r.affected.join(', ')+'.';
    const list=$('review-warnings');list.replaceChildren();
    r.warnings.forEach(message=>{const item=document.createElement('li');item.textContent=message;list.append(item);});
    $('review-policy').textContent=r.policy;
    $('import-review').hidden=false;$('publish-import').disabled=false;
  }
  $('upload-form').addEventListener('submit',async event=>{
    event.preventDefault();$('upload-error').hidden=true;clearDraft();
    if(!api.server){error('No se pudo establecer conexión con el servidor.');return;}
    const file=$('upload-file').files[0];if(!file){error('Selecciona un archivo.');return;}
    if(file.size>10485760){error('El archivo supera el límite de 10 MB.');return;}
    const button=$('validate-import');button.disabled=true;button.textContent='Cargando y validando…';
    try{
      draft=await api.uploadFile($('upload-source').value,file);
      report(draft);$('upload-status').textContent='Archivo validado. Revisa el resultado antes de publicarlo.';
    }catch(e){error(e.message);$('upload-status').textContent='La versión publicada se conserva.';}
    finally{button.disabled=false;button.textContent='Cargar y validar';}
  });
  $('cancel-import').addEventListener('click',()=>{clearDraft();$('upload-status').textContent='Revisión cancelada. No se publicaron cambios.';});
  $('publish-import').addEventListener('click',async()=>{
    if(!draft)return;const button=$('publish-import');button.disabled=true;$('upload-error').hidden=true;
    try{await api.call('publishImport',draft.draftId);$('upload-status').textContent='Versión publicada. Actualizando el dashboard…';await refresh();}
    catch(e){error(e.message);button.disabled=false;}
  });
  async function history(){
    if(!api.server||!isAdmin)return;
    const rows=await api.call('getVersionHistory');const select=$('version-history');select.replaceChildren();
    for(const r of rows.slice().reverse()){const option=document.createElement('option');option.value=r.version;option.textContent=dateLabel(r.publishedAt)+' · '+r.source+(r.version===currentVersion?' · Actual':'');select.append(option);}
    $('restore-version').disabled=!rows.some(r=>r.version!==currentVersion);
    $('history-empty').hidden=rows.length>0;
  }
  $('refresh-history').addEventListener('click',()=>history().catch(e=>error(e.message)));
  $('restore-version').addEventListener('click',async()=>{
    const version=$('version-history').value;if(!version||version===currentVersion){error('Selecciona una versión anterior.');return;}
    const button=$('restore-version');
    if(button.dataset.confirm!==version){button.dataset.confirm=version;button.textContent='Confirmar restauración';$('upload-status').textContent='Presiona nuevamente para restaurar la versión seleccionada. La actual permanecerá en el historial.';return;}
    button.disabled=true;
    try{await api.call('restoreVersion',version);await refresh();}catch(e){error(e.message);button.disabled=false;}
  });
  $('version-history').addEventListener('change',()=>{$('restore-version').dataset.confirm='';$('restore-version').textContent='Restaurar versión';});
  $('load-new-version').addEventListener('click',refresh);
  async function check(){
    if(!api.server||checking||document.hidden)return;checking=true;
    try{const p=await api.call('getPublication');$('new-publication').hidden=p.version===currentVersion;if(p.version!==currentVersion)$('new-publication-text').textContent='Hay una actualización publicada el '+dateLabel(p.publishedAt)+'.';}
    catch(e){$('publication-connection').textContent='No se pudo comprobar si hay actualizaciones. Intenta nuevamente con Actualizar datos.';}
    finally{checking=false;}
  }
  async function refresh(){
    if(checking)return;checking=true;
    const button=$('check-updates'),label=button.querySelector('span');
    button.disabled=true;button.setAttribute('aria-busy','true');label.textContent='Actualizando…';
    $('publication-connection').textContent='Consultando la última versión. Puedes seguir viendo tus indicadores.';
    try{
      const data=await api.reload();
      const changed=currentVersion!==data.publication?.version;
      currentVersion=data.publication?.version||'initial';publication(data.publication);$('new-publication').hidden=true;
      if(changed){clearDraft();await history();}
      $('publication-connection').textContent=changed?'Indicadores actualizados con la nueva publicación.':'Datos al día. Ya estás viendo la última versión publicada.';
    }catch(e){$('publication-connection').textContent=e.status===401?'La sesión venció. Vuelve a iniciar sesión para actualizar.':e.message+' Se conserva la vista actual.';}
    finally{checking=false;button.disabled=false;button.removeAttribute('aria-busy');label.textContent='Actualizar datos';}
  }
  $('check-updates').addEventListener('click',refresh);
  setInterval(check,60000);document.addEventListener('visibilitychange',check);
  if(isAdmin&&api.server){
    api.call('getImportConfiguration').then(c=>{$('processor-status').textContent=c.configured?'Procesamiento configurado · XLSX y PBIX hasta 10 MB':'Falta conectar el procesador de archivos antes de cargar. Consulta la guía de instalación.';}).catch(e=>error(e.message));
    history().catch(e=>error(e.message));
  }
};