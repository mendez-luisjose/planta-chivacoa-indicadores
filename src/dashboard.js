window.initializeDashboard = function(dataset, options={}) {
  const $ = id => document.getElementById(id);
  const filterIds=['category','frequency','start','end','prod-category','prod-line','weekly-week','weekly-category','monthly-fiscal','monthly-month','monthly-category','yield-product','yield-frequency','yield-period','obs-week','obs-search','product-search'];
  const saved=options.preserveFilters?Object.fromEntries(filterIds.map(id=>[id,$(id).value])):null;
  const selectedMetric=options.preserveFilters?document.querySelector('[data-metric][aria-pressed="true"]')?.dataset.metric:'cpp';
  window.dashboardEvents?.abort();
  const events=new AbortController();window.dashboardEvents=events;
  const listen=(node,event,handler)=>node.addEventListener(event,handler,{signal:events.signal});
  for(const [id,label] of [['prod-category','Todas las categorías'],['prod-line','Todas las líneas'],['weekly-week','Todas las semanas'],['monthly-category','Todas las categorías'],['obs-week','Todas las semanas']]) $(id).replaceChildren(new Option(label,'all'));
  const source = dataset.rows;
  const headingDescription=(id,text)=>{const p=$(id)?.parentElement.querySelector('p');if(p)p.textContent=text;};
  headingDescription('prod-title','Resultado por línea para las fechas seleccionadas. Compara con la meta de planta o categoría.');
  headingDescription('weekly-title','Plan de necesidades para la siguiente semana. Selecciona la semana y la categoría.');
  headingDescription('monthly-title','Producción real y programada por categoría, en toneladas.');
  headingDescription('yield-title',`Resultados por etapa y período fiscal. Corte: ${dataset.flourYields.maxDate||'Sin datos'}.`);
  $('start').value=dataset.defaultStart;$('end').value=dataset.maxDate;
  $('data-notice').textContent=source.length?`Centro 0713 · ${source.length} registros de cumplimiento · Corte: ${dataset.maxDate.slice(8,10)}/${dataset.maxDate.slice(5,7)}/${dataset.maxDate.slice(0,4)}`:'Centro 0713 · Aún no hay indicadores publicados.';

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
  let chartMetric=selectedMetric||'cpp';
  const indicatorInfo={cpp:{name:'CPP',target:95,color:'#1457a6'},cat:{name:'CAT',target:85,color:'#14786f'},fill:{name:'FillRates',target:93,color:'#6a4ca1'}};
  const clamp=n=>Math.min(100,Math.max(0,n));
  function trend(list) {
    const info=indicatorInfo[chartMetric];
    document.querySelectorAll('[data-metric]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.metric===chartMetric)));
    $('trend').closest('section').style.setProperty('--chart-color',info.color);
    $('trend-description').textContent=info.name+' · Promedio del período · Umbral > '+info.target+' %';
    $('comparison-description').textContent=info.name+' por categoría · Umbral > '+info.target+' %';
    const data=groups(list,false).filter(d=>Number.isFinite(d[chartMetric]));
    if(!data.length){$('trend').innerHTML='<p class="empty">Sin valores de '+info.name+' para este período.</p>';return;}
    const w=720,h=300,left=52,right=54,top=42,bottom=46;
    const max=Math.max(100,Math.ceil(Math.max(...data.map(d=>d[chartMetric]))/25)*25);
    const min=Math.min(0,Math.floor(Math.min(...data.map(d=>d[chartMetric]))/25)*25);
    const x=i=>data.length===1?(left+w-right)/2:left+i*(w-left-right)/(data.length-1);
    const y=n=>top+(max-n)/(max-min)*(h-top-bottom);
    const ticks=Array.from({length:5},(_,i)=>min+(max-min)*i/4);
    const grid=ticks.map(t=>`<line x1="${left}" y1="${y(t)}" x2="${w-right}" y2="${y(t)}" stroke="#e4ebf3"/><text x="${left-12}" y="${y(t)+4}" text-anchor="end">${Math.round(t)} %</text>`).join('');
    const points=data.map((d,i)=>`${x(i)},${y(d[chartMetric])}`).join(' ');
    const step=Math.max(1,Math.ceil(data.length/6));
    const marks=data.map((d,i)=>`<circle cx="${x(i)}" cy="${y(d[chartMetric])}" r="4.5" fill="white" stroke="${info.color}" stroke-width="2.5"><title>${label(d.period)}: ${pct(d[chartMetric])}</title></circle>${data.length<=8||i===data.length-1?`<text class="chart-value" x="${x(i)}" y="${y(d[chartMetric])-13}" text-anchor="middle">${pct(d[chartMetric])}</text>`:''}`).join('');
    const labels=data.map((d,i)=>(i%step===0||i===data.length-1)?`<text x="${x(i)}" y="${h-17}" text-anchor="middle">${dateLabel(d.period.length===7?d.period+'-01':d.period)}</text>`:'').join('');
    const baseline=y(Math.max(min,0));
    $('trend').innerHTML=`<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="Evolución de ${info.name}. Umbral ${info.target} por ciento. Valores exactos en la tabla de indicadores.">${grid}<polygon points="${x(0)},${baseline} ${points} ${x(data.length-1)},${baseline}" fill="${info.color}" fill-opacity=".07"/><line x1="${left}" x2="${w-right}" y1="${y(info.target)}" y2="${y(info.target)}" stroke="#66788f" stroke-dasharray="5 5"/><polyline fill="none" stroke="${info.color}" stroke-width="3.2" stroke-linejoin="round" points="${points}"/>${marks}${labels}</svg>`;
  }
  document.querySelectorAll('[data-metric]').forEach(button=>listen(button,'click',()=>{chartMetric=button.dataset.metric;render();}));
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
    $('yield-summary').innerHTML=yields.stages.map((stage,i)=>`<div class="yield-stage"><span>${stage}</span><strong>${yieldPct(values[i])}</strong><div class="stage-track" aria-hidden="true"><i style="width:${Number.isFinite(values[i])?clamp(values[i]*100):0}%"></i></div></div>`).join('');
    const available=values.filter(Number.isFinite).length;
    const month=selected&&selected.frequency==='monthly'?yields.calendar.find(c=>c.year+'-'+String(c.month).padStart(2,'0')===selected.period):null;
    $('yield-coverage').textContent=`${selected&&selected.frequency==='accumulated'&&yields.accumulatedCommon!==false?'Acumulado común del libro: las tres hojas repiten el resultado; desglose por tipo pendiente de validar. ':''}${available} de 5 rendimientos disponibles. ${available<5?'Los valores faltantes se mantienen sin dato. ':''}${month?'Período fiscal: '+dateLabel(month.start)+'/'+month.start.slice(0,4)+' al '+dateLabel(month.end)+'/'+month.end.slice(0,4)+'. ':''}Datos SAP disponibles hasta el ${dateLabel(yields.maxDate)}/${yields.maxDate.slice(0,4)}; no implica cierre de los períodos posteriores a esa fecha.`;
    const availableRows=rows.filter(r=>r.values.some(Number.isFinite));
    $('yield-rows').innerHTML=availableRows.map(r=>`<tr${r.period===$('yield-period').value?' class="selected-period"':''}><td>${yieldLabel(r)}</td>${r.values.map(v=>`<td class="number">${yieldPct(v)}</td>`).join('')}</tr>`).join('')||'<tr><td colspan="6" class="empty">Sin rendimientos registrados para esta selección.</td></tr>';
  }
  ['yield-product','yield-frequency'].forEach(id=>listen($(id),'change',()=>{fillYieldPeriods();renderYields();}));
  listen($('yield-period'),'change',renderYields);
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
    const chartGroups=monthly.categories.filter(c=>selected.some(r=>r.category===c)).map(category=>{
      const rows=selected.filter(r=>r.category===category),reals=rows.filter(r=>Number.isFinite(r.actual)),plans=rows.filter(r=>Number.isFinite(r.planned));
      return {category,real:reals.length===rows.length?sum(reals,'actual'):null,plan:plans.length===rows.length?sum(plans,'planned'):null};
    });
    const chartMax=Math.max(1,...chartGroups.flatMap(r=>[r.real||0,r.plan||0]));
    $('monthly-chart').innerHTML=chartGroups.map(r=>`<div class="volume-row"><strong>${esc(r.category)}</strong><div>${[['Real',r.real,'actual'],['Programa',r.plan,'planned']].map(([name,value,cls])=>`<div class="volume-series"><span>${name}</span><div class="volume-track"><i class="${cls}" style="width:${Number.isFinite(value)?Math.max(0,value)/chartMax*100:0}%"></i></div><b>${Number.isFinite(value)?number(value)+' TM':'Sin dato completo'}</b></div>`).join('')}</div></div>`).join('')||'<p class="empty">Sin volúmenes para esta selección.</p>';
    $('monthly-coverage').textContent=`${actual.length} de ${selected.length} valores reales y ${planned.length} de ${selected.length} valores de programa disponibles. ${complete?'Comparación con cobertura completa.':'Cobertura parcial o sin datos: los subtotales disponibles no representan un total completo y no se calcula cumplimiento agregado.'}`;
    $('monthly-rows').innerHTML=selected.map(r=>{const hasReal=Number.isFinite(r.actual),hasPlan=Number.isFinite(r.planned),ratio=hasReal&&hasPlan&&r.planned!==0?r.actual/r.planned*100:NaN;let status=r.actualInvalid||r.plannedInvalid?'Texto numérico por revisar':hasReal&&hasPlan?'Real y programa disponibles':hasReal?'Solo real disponible':hasPlan?'Solo programa disponible':'Sin datos';return `<tr><td>${r.month.slice(5,7)}/${r.month.slice(0,4)}</td><td>${esc(r.category)}</td><td class="number">${number(r.actual)}</td><td class="number">${number(r.planned)}</td><td class="number">${pct(ratio)}</td><td>${status}</td></tr>`;}).join('');
  }
  listen($('monthly-fiscal'),'change',()=>{fillMonthlyMonths();renderMonthly();});
  ['monthly-month','monthly-category'].forEach(id=>listen($(id),'change',renderMonthly));
  fillMonthlyMonths(monthly.defaultMonth);renderMonthly();
  const weeklyData=dataset.weeklyConfirmation.rows;
  const weekKeys=[...new Set(weeklyData.map(r=>r.fiscal+'|'+r.week))].sort((a,b)=>Number(a.split('|')[1])-Number(b.split('|')[1]));
  weekKeys.forEach(key=>{const option=document.createElement('option');option.value=key;option.textContent='Semana '+key.split('|')[1]+' · '+key.split('|')[0];$('weekly-week').append(option);});
  $('weekly-week').value=weekKeys[weekKeys.length-1];
  function renderWeekly() {
    const warnings=weeklyData.filter(r=>r.dateOutsideWeek).length;
    $('weekly-notes').textContent='Plan de necesidades confirmado. Se conserva la semana declarada; '+warnings+' fechas registradas no coinciden con la semana ISO. No se desplazan automáticamente.';
    const selected=weeklyData.filter(r=>($('weekly-week').value==='all'||r.fiscal+'|'+r.week===$('weekly-week').value)&&($('weekly-category').value==='all'||r.category===$('weekly-category').value));
    $('weekly-count').textContent=selected.length+' registros';
    const categories=$('weekly-category').value==='all'?['Harina de Maíz','ABA','Mascotas']:[$('weekly-category').value];
    $('weekly-summary').innerHTML=categories.map(category=>{const list=selected.filter(r=>r.category===category);return `<div><span>${esc(category)} · Plan confirmado (TM)</span><strong>${list.length?number(list.reduce((sum,r)=>sum+r.quantity,0)):'—'}</strong></div>`;}).join('');
    $('weekly-rows').innerHTML=selected.map(r=>`<tr><td>${r.week}</td><td>${esc(r.fiscal)}</td><td>${dateLabel(r.date)}/${r.date.slice(0,4)}</td><td>${esc(r.category)}</td><td class="number">${number(r.quantity)}</td><td>${r.dateOutsideWeek?'<span class="state watch">Fecha fuera de semana</span>':'Sin diferencia ISO'}</td></tr>`).join('')||'<tr><td colspan="6" class="empty">Sin plan confirmado para esta selección.</td></tr>';
  }
  ['weekly-week','weekly-category'].forEach(id=>listen($(id),'change',renderWeekly));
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
      targetNode.textContent=`${label} · Meta ${targetKey}: ${pct(target)}${valid?' · Diferencia: '+(gap>=0?'+':'')+number(gap)+' puntos porcentuales':''}.`;
    }
    const lines=[...new Set(selected.map(r=>r.line))].sort();
    const lineValues=lines.map(line=>({line,...prodAggregate(selected.filter(r=>r.line===line))}));
    const lineMax=Math.max(100,...lineValues.map(r=>Number.isFinite(r.rate)?r.rate:0));
    $('productivity-chart').innerHTML=lineValues.map(r=>`<div class="line-bar"><span>${esc(r.line)}</span><div class="line-track"><i style="width:${Number.isFinite(r.rate)?Math.max(0,r.rate)/lineMax*100:0}%"></i></div><strong>${pct(r.rate)}</strong></div>`).join('');
    $('prod-rows').innerHTML=lines.map(line=>{const rows=selected.filter(r=>r.line===line),a=prodAggregate(rows);return `<tr><td>${esc(line)}</td><td class="number">${rows.length}</td><td class="number">${number(a.actual)}</td><td class="number">${number(a.base)}</td><td class="number">${pct(a.rate)}</td><td class="number">${number(a.machine)}</td><td class="number">${number(a.stops)}</td></tr>`;}).join('')||'<tr><td colspan="7" class="empty">Sin registros de productividad para estas fechas, categoría y línea.</td></tr>';
    const unknown=selected.filter(r=>r.category==='Sin clasificar').length;
    $('prod-coverage').textContent=`${unknown} registros sin categoría en esta selección. Ajusta las fechas superiores para consultar el histórico. La frecuencia y categoría de cumplimiento no alteran esta tabla por línea.`;
  }
  ['prod-category','prod-line'].forEach(id=>listen($(id),'change',renderProductivity));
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
  listen($('obs-week'),'change',renderObservations);
  listen($('obs-search'),'input',renderObservations);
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
    $('metrics').innerHTML=[['CPP','Cumplimiento del programa semanal',totals.cpp,95],['CAT','Cumplimiento acumulado a tiempo',totals.cat,85],['FillRates','Cumplimiento del programa diario',totals.fill,93]].map(([name,description,value,target],index)=>{
      const [cls,text]=state(value,target),valid=Number.isFinite(value),scale=Math.max(100,valid?value:100);
      return `<article class="metric metric-${index}"><div class="metric-top"><span class="metric-label">${name}</span><span class="state ${cls}">${text}</span></div><div class="metric-description">${description}</div><div class="metric-value">${pct(value)}</div><div class="metric-meter" aria-hidden="true"><i style="width:${valid?clamp(value/scale*100):0}%"></i><b style="left:${target/scale*100}%"></b></div><div class="metric-bottom"><span>Umbral &gt; ${target} %</span><strong>${valid?(value-target>0?'+':'')+number(value-target)+' pp':'Sin dato'}</strong></div></article>`;
    }).join('');
    trend(filtered);
    const info=indicatorInfo[chartMetric],comparisonMax=Math.max(100,...categories.map(c=>aggregate(filtered.filter(r=>r.category===c))[chartMetric]).filter(Number.isFinite));
    $('comparison').innerHTML=($('category').value==='all'?categories:[$('category').value]).map(c=>{const a=aggregate(filtered.filter(r=>r.category===c)),value=a[chartMetric];return Number.isFinite(value)?`<div><div class="bar-label"><span>${esc(c)}</span><strong>${pct(value)}</strong></div><div class="bar-track"><div class="bar-fill" style="width:${Math.max(0,value)/comparisonMax*100}%;background:${value>info.target?'#14786f':info.color}"></div><i class="bar-target" style="left:${info.target/comparisonMax*100}%"></i></div></div>`:'';}).join('')||'<p class="empty">Sin datos en el período seleccionado.</p>';
    visible=groups(filtered,true);
    $('rows').innerHTML=visible.map(r=>{const [cls,text]=state(r.cpp);return `<tr><td>${label(r.period)}</td><td>${esc(r.category)}</td><td class="number">${pct(r.cpp)}</td><td class="number">${pct(r.cat)}</td><td class="number">${pct(r.fill)}</td><td class="number">${number(r.actual)}</td><td class="number">${number(r.planned)}</td><td><span class="state ${cls}">${text}</span></td></tr>`;}).join('')||'<tr><td colspan="8" class="empty">No hay registros para la categoría y las fechas seleccionadas.</td></tr>';
    $('row-count').textContent=visible.length+' grupos · '+filtered.length+' registros';
    $('export').disabled=!visible.length||!window.appSession.canExport;
    $('export').hidden=!window.appSession.canExport;
    renderObservations();
    $('status').textContent=`Vista actualizada: ${visible.length} grupos de datos oficiales del archivo recibido.`;
  }
  listen($('product-search'),'input',renderProducts);
  ['category','frequency','start','end'].forEach(id=>listen($(id),'change',render));
  listen($('reset'),'click',()=>{$('yield-product').value='Blanco';$('yield-frequency').value='monthly';fillYieldPeriods();renderYields();$('monthly-fiscal').value=monthly.defaultFiscal;$('monthly-category').value='all';fillMonthlyMonths(monthly.defaultMonth);renderMonthly();$('obs-week').value='all';$('obs-search').value='';$('weekly-week').value=weekKeys[weekKeys.length-1];$('weekly-category').value='all';renderWeekly();$('prod-category').value='all';$('prod-line').value='all';$('product-search').value='';$('category').value='all';$('frequency').value='daily';$('start').value=dataset.defaultStart;$('end').value=dataset.maxDate;render();});
  listen($('export'),'click',async()=>{
    if(!window.appSession.canExport)return;
    let csv=[['Fuentes: '+dataset.sources.slice(0,2).map(s=>s.name).join(' + ')+' | Centro 0713 | Corte '+dataset.maxDate],['Periodo','Categoria','CPP (%)','CAT (%)','FillRates (%)','Real (TM)','Programa (TM)'],...visible.map(r=>[label(r.period),r.category,...[r.cpp,r.cat,r.fill,r.actual,r.planned].map(n=>Number.isFinite(n)?n.toFixed(6):'')])].map(row=>row.map(v=>'"'+String(v).replace(/"/g,'""')+'"').join(';')).join('\r\n');
    if(window.appSession.isServer){try{csv=await window.appSession.exportCsv({category:$('category').value,frequency:$('frequency').value,start:$('start').value,end:$('end').value});}catch(error){$('status').textContent=error.message;alert(error.message);return;}}
    const url=URL.createObjectURL(new Blob(['\uFEFF'+csv],{type:'text/csv;charset=utf-8;'}));
    const a=document.createElement('a');a.href=url;a.download='chivacoa-oficial-0713.csv';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
    $('status').textContent='Se exportó la vista de datos del PBIX recibido.';
  });
  if(saved){
    const restore=id=>{const node=$(id),value=saved[id];if(value!==undefined&&(node.tagName!=='SELECT'||[...node.options].some(o=>o.value===value)))node.value=value;};
    for(const id of filterIds.filter(id=>!['yield-period','monthly-month'].includes(id)))restore(id);
    fillMonthlyMonths(saved['monthly-month']);fillYieldPeriods();restore('yield-period');
    renderYields();renderMonthly();renderWeekly();
  }
  render();
};
