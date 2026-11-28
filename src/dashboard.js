window.initializeDashboard = function(dataset) {
  'use strict';
  const $ = id => document.getElementById(id);
  const source = dataset.rows;
  const uploads=dataset.sourceUploads||{};
  const headingDescription=(id,text)=>{const heading=document.getElementById(id);const p=heading?.parentElement.querySelector('p');if(p)p.textContent=text;};
  headingDescription('prod-title',`Fuente SAP: ${dataset.productivity.meta.source}. Usa las fechas del panel y sus propios filtros de categoría y línea.`);
  headingDescription('weekly-title',`Plan de necesidades confirmado para la siguiente semana. Fuente: ${dataset.weeklyConfirmation.source}. Filtros propios por semana declarada.`);
  headingDescription('monthly-title',`Fuente: ${dataset.monthlyVolume.source}. Solo Chivacoa 0713. Real y programa en toneladas con filtros propios.`);
  headingDescription('yield-title',`Fuente: ${dataset.flourYields.source}. Corte SAP: ${dataset.flourYields.maxDate}. Resultados del calendario fiscal, con filtros propios.`);

  if(uploads.zindii){const details=$('prod-title').closest('section').querySelector('details');const summary=document.createElement('summary');summary.textContent='Fuente y validación de la carga';const p=document.createElement('p');p.textContent=uploads.zindii.name+' · '+dataset.productivity.rows.length+' registros de 0713. '+uploads.zindii.report.warnings.join(' ');details.replaceChildren(summary,p);}
  const monthlyDetails=$('monthly-title').closest('section').querySelectorAll('details p');
  if(monthlyDetails[1])monthlyDetails[1].textContent='La tabla identifica la cobertura por mes y categoría. '+(dataset.monthlyVolume.issues||[]).length+' celdas de texto numérico requieren revisión. Los vacíos no equivalen a producción cero.';
  $('start').value=dataset.defaultStart;$('end').value=dataset.maxDate;
  $('data-notice').textContent=source.length?`Solo Chivacoa 0713 · Cumplimiento: ${source.length} registros, ${dataset.minDate} a ${dataset.maxDate}. Cada módulo conserva su propia fuente y fecha de corte.`:'Solo Chivacoa 0713 · Aún no hay datos de cumplimiento publicados. El administrador puede cargar las fuentes o instalar el corte inicial privado.';

  const categories = [...new Set(source.map(r=>r.category))];
  const fmt = new Intl.NumberFormat('es-VE', {minimumFractionDigits:1, maximumFractionDigits:1});
  const pct = n => Number.isFinite(n) ? fmt.format(n) + ' %' : '—';
  const dateLabel = value => value.slice(8,10) + '/' + value.slice(5,7);
  const number = n => Number.isFinite(n) ? fmt.format(n) : '—';
  const esc = value => String(value).replace(/[&<>"']/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  let visible = [];
  let productRows = [];
  function aggregate(list) {
    const avg = key => {const values=list.map(r=>r[key]).filter(Number.isFinite);return values.length ? values.reduce((a,b)=>a+b,0)/values.length : NaN;};
    const sum = key => list.length ? list.reduce((n,r)=>n+(Number.isFinite(r[key])?r[key]:0),0) : NaN;
    return {cpp:avg('cpp'),cat:avg('cat'),fill:avg('fill'),actual:sum('actual'),planned:sum('planned'),count:list.length};
  }
  function state(n, target=95) {
    return !Number.isFinite(n) ? ['','Sin valor'] : n>target ? ['good','Sobre umbral'] : ['low','En/bajo umbral'];
  }
  function period(date) {
    if ($('frequency').value==='monthly') return date.slice(0,7);
    if ($('frequency').value==='weekly') {
      const d=new Date(date+'T12:00:00Z'); const offset=(d.getUTCDay()+6)%7;
      d.setUTCDate(d.getUTCDate()-offset); return d.toISOString().slice(0,10);
    }
    return date;
  }
  function label(key) {return key.length===7 ? key.slice(5,7)+'/'+key.slice(0,4) : ($('frequency').value==='weekly'?'Semana del ':'')+dateLabel(key);}
  function groups(list, byCategory) {
    const map=new Map();
    list.forEach(r=>{const key=period(r.date)+(byCategory?'|'+r.category:'');if(!map.has(key))map.set(key,[]);map.get(key).push(r);});
    return Array.from(map,([key,items])=>({period:key.split('|')[0],category:items[0].category,...aggregate(items)})).sort((a,b)=>a.period.localeCompare(b.period)||a.category.localeCompare(b.category));
  }
  function trend(list) {
    const data=groups(list,false).filter(d=>Number.isFinite(d.cpp));
    if(!data.length){$('trend').innerHTML='<p class="empty">No hay valores de CPP registrados para este período.</p>';return;}
    const w=640,h=230,left=42,right=20,top=16,bottom=38;
    const x=i=>data.length===1?w/2:left+i*(w-left-right)/(data.length-1);
    const y=n=>top+(100-n)/100*(h-top-bottom);
    const ticks=[0,25,50,75,100];
    const grid=ticks.map(t=>`<line x1="${left}" y1="${y(t)}" x2="${w-right}" y2="${y(t)}" stroke="#e6edf5"/><text x="${left-9}" y="${y(t)+4}" text-anchor="end">${t}</text>`).join('');
    const points=data.map((d,i)=>`${x(i)},${y(d.cpp)}`).join(' ');
    const marks=data.map((d,i)=>`<circle cx="${x(i)}" cy="${y(d.cpp)}" r="3.5" fill="#1457a6"><title>${label(d.period)}: ${pct(d.cpp)}</title></circle>`).join('');
    const step=Math.max(1,Math.ceil(data.length/6));
    const labels=data.map((d,i)=>(i%step===0||i===data.length-1)?`<text x="${x(i)}" y="${h-12}" text-anchor="middle">${dateLabel(d.period.length===7?d.period+'-01':d.period)}</text>`:'').join('');
    $('trend').innerHTML=`<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="Evolución de CPP del archivo recibido. Valores exactos disponibles en la tabla de detalle.">${grid}<line x1="${left}" x2="${w-right}" y1="${y(95)}" y2="${y(95)}" stroke="#718197" stroke-dasharray="5 5"/><polyline fill="none" stroke="#1457a6" stroke-width="2.5" stroke-linejoin="round" points="${points}"/>${marks}${labels}</svg>`;
  }
  const yields=dataset.flourYields;
  const yieldPercent=new Intl.NumberFormat('es-VE',{minimumFractionDigits:2,maximumFractionDigits:2});
  const yieldPct=v=>Number.isFinite(v)?yieldPercent.format(v*100)+' %':'—';
  function yieldLabel(r) {return r.frequency==='accumulated'?'Acumulado común · '+r.period:r.frequency==='weekly'?'Semana '+r.period.split('-W')[1]+' / '+r.period.slice(0,4):r.frequency==='monthly'?r.period.slice(5,7)+'/'+r.period.slice(0,4)+' fiscal':dateLabel(r.period)+'/'+r.period.slice(0,4);}
  function yieldRows() {return yields.rows.filter(r=>r.center==='0713'&&((r.frequency==='accumulated'&&yields.accumulatedCommon!==false)||r.product===$('yield-product').value)&&r.frequency===$('yield-frequency').value);}
  function fillYieldPeriods() {
    $('yield-product').disabled=$('yield-frequency').value==='accumulated'&&yields.accumulatedCommon!==false;
    const rows=yieldRows();$('yield-period').replaceChildren();
    rows.forEach(r=>{const option=document.createElement('option');option.value=r.period;option.textContent=yieldLabel(r)+(r.values.some(Number.isFinite)?'':' · Sin datos');$('yield-period').append(option);});
    const available=rows.filter(r=>r.values.some(Number.isFinite));
    if(available.length)$('yield-period').value=available[available.length-1].period;
  }
  function renderYields() {
    const rows=yieldRows(),selected=rows.find(r=>r.period===$('yield-period').value),values=selected?selected.values:[null,null,null,null,null];
    $('yield-summary').innerHTML=yields.stages.map((stage,i)=>`<div><span>${stage}</span><strong>${yieldPct(values[i])}</strong></div>`).join('');
    const available=values.filter(Number.isFinite).length;
    const month=selected&&selected.frequency==='monthly'?yields.calendar.find(c=>c.year+'-'+String(c.month).padStart(2,'0')===selected.period):null;
    $('yield-coverage').textContent=`${selected&&selected.frequency==='accumulated'&&yields.accumulatedCommon!==false?'Acumulado común del libro: las tres hojas repiten el resultado; desglose por tipo pendiente de validar. ':''}${available} de 5 rendimientos disponibles. ${available<5?'Los valores faltantes se mantienen sin dato. ':''}${month?'Período fiscal: '+dateLabel(month.start)+'/'+month.start.slice(0,4)+' al '+dateLabel(month.end)+'/'+month.end.slice(0,4)+'. ':''}Datos SAP disponibles hasta el ${dateLabel(yields.maxDate)}/${yields.maxDate.slice(0,4)}; no implica cierre de los períodos posteriores a esa fecha.`;
    const availableRows=rows.filter(r=>r.values.some(Number.isFinite));
    $('yield-rows').innerHTML=availableRows.map(r=>`<tr${r.period===$('yield-period').value?' class="selected-period"':''}><td>${yieldLabel(r)}</td>${r.values.map(v=>`<td class="number">${yieldPct(v)}</td>`).join('')}</tr>`).join('')||'<tr><td colspan="6" class="empty">Sin rendimientos registrados para esta selección.</td></tr>';
  }
  ['yield-product','yield-frequency'].forEach(id=>$(id).addEventListener('change',()=>{fillYieldPeriods();renderYields();}));
  $('yield-period').addEventListener('change',renderYields);
  fillYieldPeriods();renderYields();
  const monthly=dataset.monthlyVolume;
  $('monthly-fiscal').replaceChildren();[...new Set(monthly.rows.map(r=>r.fiscal))].sort().reverse().forEach(value=>{const option=document.createElement('option');option.value=value;option.textContent=value;$('monthly-fiscal').append(option);});$('monthly-fiscal').value=monthly.defaultFiscal;
  monthly.categories.forEach(category=>{const option=document.createElement('option');option.value=category;option.textContent=category;$('monthly-category').append(option);});
  function fillMonthlyMonths(defaultMonth) {
    const months=[...new Set(monthly.rows.filter(r=>r.fiscal===$('monthly-fiscal').value).map(r=>r.month))].sort();
    $('monthly-month').replaceChildren();
    for(const value of ['all',...months]){const option=document.createElement('option');option.value=value;option.textContent=value==='all'?'Todo el ejercicio':value.slice(5,7)+'/'+value.slice(0,4);$('monthly-month').append(option);}
    $('monthly-month').value=months.includes(defaultMonth)?defaultMonth:'all';
  }
  function renderMonthly() {
    const selected=monthly.rows.filter(r=>r.center==='0713'&&r.fiscal===$('monthly-fiscal').value&&($('monthly-month').value==='all'||r.month===$('monthly-month').value)&&($('monthly-category').value==='all'||r.category===$('monthly-category').value));
    const actual=selected.filter(r=>Number.isFinite(r.actual)),planned=selected.filter(r=>Number.isFinite(r.planned));
    const sum=(rows,key)=>rows.reduce((total,r)=>total+r[key],0),real=sum(actual,'actual'),plan=sum(planned,'planned');
    const complete=selected.length>0&&actual.length===selected.length&&planned.length===selected.length;
    const ratio=complete&&plan!==0?real/plan*100:NaN;
    $('monthly-summary').innerHTML=[['Real disponible (TM)',actual.length?number(real):'—'],['Programa disponible (TM)',planned.length?number(plan):'—'],['Real / programa · cobertura completa',pct(ratio)]].map(([label,value])=>`<div><span>${label}</span><strong>${value}</strong></div>`).join('');
    $('monthly-coverage').textContent=`${actual.length} de ${selected.length} valores reales y ${planned.length} de ${selected.length} valores de programa disponibles. ${complete?'Comparación con cobertura completa.':'Cobertura parcial o sin datos: los subtotales disponibles no representan un total completo y no se calcula cumplimiento agregado.'}`;
    $('monthly-rows').innerHTML=selected.map(r=>{const hasReal=Number.isFinite(r.actual),hasPlan=Number.isFinite(r.planned),ratio=hasReal&&hasPlan&&r.planned!==0?r.actual/r.planned*100:NaN;let status=r.actualInvalid||r.plannedInvalid?'Texto numérico por revisar':hasReal&&hasPlan?'Real y programa disponibles':hasReal?'Solo real disponible':hasPlan?'Solo programa disponible':'Sin datos';return `<tr><td>${r.month.slice(5,7)}/${r.month.slice(0,4)}</td><td>${esc(r.category)}</td><td class="number">${number(r.actual)}</td><td class="number">${number(r.planned)}</td><td class="number">${pct(ratio)}</td><td>${status}</td></tr>`;}).join('');
  }
  $('monthly-fiscal').addEventListener('change',()=>{fillMonthlyMonths();renderMonthly();});
  ['monthly-month','monthly-category'].forEach(id=>$(id).addEventListener('change',renderMonthly));
  fillMonthlyMonths(monthly.defaultMonth);renderMonthly();
  const weeklyData=dataset.weeklyConfirmation.rows;
  const weekKeys=[...new Set(weeklyData.map(r=>r.fiscal+'|'+r.week))].sort((a,b)=>Number(a.split('|')[1])-Number(b.split('|')[1]));
  weekKeys.forEach(key=>{const option=document.createElement('option');option.value=key;option.textContent='Semana '+key.split('|')[1]+' · '+key.split('|')[0];$('weekly-week').append(option);});
  $('weekly-week').value=weekKeys[weekKeys.length-1];
  function renderWeekly() {
    const warnings=weeklyData.filter(r=>r.dateOutsideWeek).length;
    $('weekly-notes').textContent='Plan de necesidades confirmado. Se conserva la semana declarada; '+warnings+' fechas de esta fuente no coinciden con la semana ISO. No se desplazan automáticamente.';
    const selected=weeklyData.filter(r=>($('weekly-week').value==='all'||r.fiscal+'|'+r.week===$('weekly-week').value)&&($('weekly-category').value==='all'||r.category===$('weekly-category').value));
    $('weekly-count').textContent=selected.length+' registros';
    const categories=$('weekly-category').value==='all'?['Harina de Maíz','ABA','Mascotas']:[$('weekly-category').value];
    $('weekly-summary').innerHTML=categories.map(category=>{const list=selected.filter(r=>r.category===category);return `<div><span>${esc(category)} · Plan confirmado (TM)</span><strong>${list.length?number(list.reduce((sum,r)=>sum+r.quantity,0)):'—'}</strong></div>`;}).join('');
    $('weekly-rows').innerHTML=selected.map(r=>`<tr><td>${r.week}</td><td>${esc(r.fiscal)}</td><td>${dateLabel(r.date)}/${r.date.slice(0,4)}</td><td>${esc(r.category)}</td><td class="number">${number(r.quantity)}</td><td>${r.dateOutsideWeek?'<span class="state watch">Fecha fuera de semana</span>':'Sin diferencia ISO'}</td></tr>`).join('')||'<tr><td colspan="6" class="empty">Sin plan confirmado para esta selección.</td></tr>';
  }
  ['weekly-week','weekly-category'].forEach(id=>$(id).addEventListener('change',renderWeekly));
  renderWeekly();
  const productivity = dataset.productivity.rows;
  for(const [id,values] of [['prod-category',[...new Set(productivity.map(r=>r.category))].sort()],['prod-line',[...new Set(productivity.map(r=>r.line))].sort()]]){
    values.forEach(value=>{const option=document.createElement('option');option.value=value;option.textContent=value;$(id).append(option);});
  }
  function prodAggregate(rows) {
    const sum=key=>rows.reduce((total,r)=>total+r[key],0);
    const actual=sum('actualKG'),base=sum('baseKG');
    return {actual:actual/1000,base:base/1000,rate:base?100*actual/base:NaN,machine:sum('machineHours'),stops:sum('unplannedStopHours')};
  }
  function renderProductivity() {
    const start=$('start').value,end=$('end').value,invalid=!!(start&&end&&start>end);
    const selected=invalid?[]:productivity.filter(r=>(!start||r.date>=start)&&(!end||r.date<=end)&&($('prod-category').value==='all'||r.category===$('prod-category').value)&&($('prod-line').value==='all'||r.line===$('prod-line').value));
    $('prod-count').textContent=selected.length+' registros';
    const a=prodAggregate(selected);
    $('prod-summary').innerHTML=[['Productividad',selected.length?pct(a.rate):'—'],['Cantidad entregada (TM)',selected.length?number(a.actual):'—'],['Paradas no previstas (h)',selected.length?number(a.stops):'—']].map(([label,value])=>`<div><span>${label}</span><strong>${value}</strong></div>`).join('');
    const category=$('prod-category').value,line=$('prod-line').value;
    const targetKey=category==='all'?(line==='all'?'Planta':null):category;
    const target=targetKey?dataset.productivity.targets[targetKey]:undefined;
    const targetNode=$('prod-target');
    if(!Number.isFinite(target)){
      targetNode.className='productivity-target';targetNode.textContent=category==='Sin clasificar'?'Sin meta definida para registros sin clasificar.':'No hay meta específica para esta línea. Selecciona una categoría o todas las líneas para comparar con su meta.';
    } else {
      const gap=a.rate-target,valid=selected.length&&Number.isFinite(a.rate);
      const label=valid?(gap>=0?'Meta alcanzada':'Bajo meta'):'Sin resultado para comparar';
      targetNode.className='productivity-target '+(valid?(gap>=0?'target-good':'target-low'):'');
      targetNode.textContent=`${label} · Meta ${targetKey}: ${pct(target)}${valid?' · Diferencia: '+(gap>=0?'+':'')+number(gap)+' puntos porcentuales':''}. Fuente: hoja Meta, indicador confirmado: productividad.`;
    }
    const lines=[...new Set(selected.map(r=>r.line))].sort();
    $('prod-rows').innerHTML=lines.map(line=>{const rows=selected.filter(r=>r.line===line),a=prodAggregate(rows);return `<tr><td>${esc(line)}</td><td class="number">${rows.length}</td><td class="number">${number(a.actual)}</td><td class="number">${number(a.base)}</td><td class="number">${pct(a.rate)}</td><td class="number">${number(a.machine)}</td><td class="number">${number(a.stops)}</td></tr>`;}).join('')||'<tr><td colspan="7" class="empty">Sin registros de productividad para estas fechas, categoría y línea.</td></tr>';
    const unknown=selected.filter(r=>r.category==='Sin clasificar').length;
    $('prod-coverage').textContent=`${unknown} registros sin categoría en esta selección. Consulta el histórico de esta fuente ajustando las fechas superiores. La frecuencia y categoría de cumplimiento no alteran esta tabla por línea.`;
  }
  ['prod-category','prod-line'].forEach(id=>$(id).addEventListener('change',renderProductivity));
  const observationWeeks=[...new Set(dataset.observations.map(r=>r.fiscal+'|'+r.week))].sort((a,b)=>Number(a.split('|')[1])-Number(b.split('|')[1]));
  observationWeeks.forEach(key=>{const option=document.createElement('option');option.value=key;option.textContent='Semana '+key.split('|')[1]+' · '+key.split('|')[0];$('obs-week').append(option);});
  function renderObservations() {
    const start=$('start').value,end=$('end').value,query=$('obs-search').value.trim().toLocaleLowerCase('es');
    const invalid=!!(start&&end&&start>end);
    const observations=invalid?[]:dataset.observations.filter(r=>(!start||r.date>=start)&&(!end||r.date<=end)&&($('category').value==='all'||r.category===$('category').value)&&($('obs-week').value==='all'||r.fiscal+'|'+r.week===$('obs-week').value)&&[r.text||'',r.category].join(' ').toLocaleLowerCase('es').includes(query));
    $('obs-count').textContent=observations.length+' registros · '+observations.filter(r=>!r.text||!r.text.trim()).length+' sin texto';
    const box=$('observations');box.replaceChildren();
    if(!observations.length){const p=document.createElement('p');p.className='empty';p.textContent='Sin observaciones para estos filtros.';box.append(p);}
    observations.forEach(r=>{const item=document.createElement('article');item.className='observation';const title=document.createElement('h3');title.textContent=dateLabel(r.date)+'/'+r.date.slice(0,4)+' · '+r.category+' · Semana '+r.week;const body=document.createElement('p');body.textContent=r.text&&r.text.trim()?r.text:'Sin observación registrada';item.append(title,body);box.append(item);});
  }
  $('obs-week').addEventListener('change',renderObservations);
  $('obs-search').addEventListener('input',renderObservations);
  function renderProducts() {
    const query=$('product-search').value.trim().toLocaleLowerCase('es');
    const rows=productRows.filter(r=>[r.sku,r.originalSku,r.material,r.brand,r.rawCategory,r.category].join(' ').toLocaleLowerCase('es').includes(query));
    $('product-count').textContent=rows.length+' de '+productRows.length+' registros';
    $('product-rows').innerHTML=rows.map(r=>`<tr><td>${dateLabel(r.date)}/${r.date.slice(0,4)}</td><td>${esc(r.originalSku)}</td><td class="product-name">${esc(r.material)}</td><td>${esc(r.brand||'—')}</td><td>${esc(r.rawCategory)}</td><td>${esc(r.category)}</td><td class="number">${number(r.planned)}</td><td class="number">${number(r.actual)}</td><td>${r.excelRow}</td></tr>`).join('')||'<tr><td colspan="9" class="empty">No hay productos que coincidan con esta búsqueda y los filtros seleccionados.</td></tr>';
  }
  function render() {
    const start=$('start').value,end=$('end').value;
    const invalid=!!(start&&end&&start>end);
    $('filter-error').hidden=!invalid;
    $('filter-error').textContent='Selecciona fechas válidas: la fecha inicial debe ser anterior o igual a la final.';
    const filtered=invalid?[]:source.filter(r=>(!start||r.date>=start)&&(!end||r.date<=end)&&($('category').value==='all'||r.category===$('category').value));
    $('scope').textContent=invalid?'Revisa el rango de fechas':`${$('category').selectedOptions[0].text} · ${start ? dateLabel(start)+'/'+start.slice(0,4) : 'Inicio'}–${end ? dateLabel(end)+'/'+end.slice(0,4) : 'Último registro'}`;
    renderProductivity();
    productRows=filtered;
    renderProducts();
    const totals=aggregate(filtered);
    $('metrics').innerHTML=[['CPP','Cumplimiento del programa · semanal',totals.cpp,95],['CAT','Cumplimiento acumulado a tiempo',totals.cat,85],['FillRates','Cumplimiento real / programa diario',totals.fill,93]].map(([name,description,value,target])=>{const [cls,text]=state(value,target);return `<article class="metric"><div class="metric-label">${name}</div><div class="metric-description">${description}</div><div class="metric-value">${pct(value)}</div><div class="metric-bottom"><span class="state ${cls}">${text}</span><span>Umbral original: &gt; ${target} %</span></div></article>`;}).join('');
    trend(filtered);
    $('comparison').innerHTML=($('category').value==='all'?categories:[$('category').value]).map(c=>{const a=aggregate(filtered.filter(r=>r.category===c));return Number.isFinite(a.cpp)?`<div><div class="bar-label"><span>${esc(c)}</span><strong>${pct(a.cpp)}</strong></div><div class="bar-track"><div class="bar-fill" style="width:${Math.min(100,a.cpp)}%"></div></div></div>`:'';}).join('')||'<p class="empty">Sin datos en el período seleccionado.</p>';
    visible=groups(filtered,true);
    $('rows').innerHTML=visible.map(r=>{const [cls,text]=state(r.cpp);return `<tr><td>${label(r.period)}</td><td>${esc(r.category)}</td><td class="number">${pct(r.cpp)}</td><td class="number">${pct(r.cat)}</td><td class="number">${pct(r.fill)}</td><td class="number">${number(r.actual)}</td><td class="number">${number(r.planned)}</td><td><span class="state ${cls}">${text}</span></td></tr>`;}).join('')||'<tr><td colspan="8" class="empty">No hay registros de esta categoría en las fechas seleccionadas. La fuente disponible cubre del 28/09 al 14/11/2026; Agua está pendiente de una fuente de Chivacoa.</td></tr>';
    $('row-count').textContent=visible.length+' grupos · '+filtered.length+' registros fuente';
    $('export').disabled=!visible.length||!window.appSession.canExport;
    $('export').hidden=!window.appSession.canExport;
    renderObservations();
    $('status').textContent=`Vista actualizada: ${visible.length} grupos de datos oficiales del archivo recibido.`;
  }
  $('product-search').addEventListener('input',renderProducts);
  ['category','frequency','start','end'].forEach(id=>$(id).addEventListener('change',render));
  $('reset').addEventListener('click',()=>{$('yield-product').value='Blanco';$('yield-frequency').value='monthly';fillYieldPeriods();renderYields();$('monthly-fiscal').value=monthly.defaultFiscal;$('monthly-category').value='all';fillMonthlyMonths(monthly.defaultMonth);renderMonthly();$('obs-week').value='all';$('obs-search').value='';$('weekly-week').value=weekKeys[weekKeys.length-1];$('weekly-category').value='all';renderWeekly();$('prod-category').value='all';$('prod-line').value='all';$('product-search').value='';$('category').value='all';$('frequency').value='daily';$('start').value=dataset.defaultStart;$('end').value=dataset.maxDate;render();});
  $('export').addEventListener('click',async()=>{
    if(!window.appSession.canExport)return;
    let csv=[['Fuentes: '+dataset.sources.slice(0,2).map(s=>s.name).join(' + ')+' | Centro 0713 | Corte '+dataset.maxDate],['Periodo','Categoria','CPP (%)','CAT (%)','FillRates (%)','Real (TM)','Programa (TM)'],...visible.map(r=>[label(r.period),r.category,...[r.cpp,r.cat,r.fill,r.actual,r.planned].map(n=>Number.isFinite(n)?n.toFixed(6):'')])].map(row=>row.map(v=>'"'+String(v).replace(/"/g,'""')+'"').join(';')).join('\r\n');
    if(window.appSession.isServer){try{csv=await window.appSession.exportCsv({category:$('category').value,frequency:$('frequency').value,start:$('start').value,end:$('end').value});}catch(error){$('status').textContent=error.message;alert(error.message);return;}}
    const url=URL.createObjectURL(new Blob(['\uFEFF'+csv],{type:'text/csv;charset=utf-8;'}));
    const a=document.createElement('a');a.href=url;a.download='chivacoa-oficial-0713.csv';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
    $('status').textContent='Se exportó la vista de datos del PBIX recibido.';
  });
  render();
};