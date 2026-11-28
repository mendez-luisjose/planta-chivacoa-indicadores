"""Procesador de cortes de origen. Ninguna entrada del libro se ejecuta como código."""
import copy, io, json, math, datetime, collections, zipfile, tempfile, os
import openpyxl

class ImportFailure(ValueError): pass

def numeric(v):
    return isinstance(v,(int,float)) and not isinstance(v,bool) and math.isfinite(v)

def center(v):
    text=str(v).strip().removesuffix('.0')
    return text.zfill(4) if text.isdigit() else text

def date(v):
    if isinstance(v,datetime.datetime):return v.date().isoformat()
    if isinstance(v,datetime.date):return v.isoformat()
    raise ImportFailure('Hay una fecha vacía o no reconocida. Debe ser una fecha real de Excel.')

def category(v):
    s=str(v or '').strip()
    return {'perros':'Mascotas','mascota':'Mascotas','mascotas':'Mascotas','harinas':'Harina de Maíz','harina de maíz':'Harina de Maíz','aves':'ABA','cerdos':'ABA','equinos':'ABA','vacunos':'ABA','bufalinos':'ABA','aba':'ABA'}.get(s.lower(),s or 'Sin clasificar')

def require_number(v,field,row):
    if not numeric(v):raise ImportFailure(f'{field}: valor no numérico en la fila {row}.')
    return v

def unique(rows,key):
    seen=set()
    for row in rows:
        k=key(row)
        if k in seen:raise ImportFailure('La fuente contiene claves duplicadas; revisa los registros antes de publicar.')
        seen.add(k)

def workbook(raw):
    try:
        with zipfile.ZipFile(io.BytesIO(raw)) as z:
            if sum(i.file_size for i in z.infolist())>200*1024*1024:raise ImportFailure('El contenido descomprimido supera 200 MB.')
        return openpyxl.load_workbook(io.BytesIO(raw),read_only=True,data_only=True)
    except ImportFailure:raise
    except Exception as e:raise ImportFailure('No se pudo leer el Excel. Usa un archivo XLSX sin contraseña.') from e

def sheet(w,name):
    if name not in w.sheetnames:raise ImportFailure(f'Falta la hoja requerida «{name}». No se publicó ningún cambio.')
    return w[name]

def process(raw,name,source_type,current):
    d=copy.deepcopy(current);warnings=[];old_counts={};affected=[]
    if d.get('scope',{}).get('center')!='0713':raise ImportFailure('El conjunto base no pertenece a 0713.')
    w=None if source_type=='pbix' else workbook(raw)
    if source_type=='bw':
        sheets=[s for s in w if str(s.cell(2,1).value or '').strip()=='Centro.']
        if len(sheets)!=1:raise ImportFailure('No se encontró una única hoja BW con encabezado Centro. en A2.')
        rows=[];foreign=0
        for n,v in enumerate(sheets[0].iter_rows(min_row=3,values_only=True),3):
            if not v[0]:continue
            if center(v[0])!='0713':foreign+=1;continue
            if len(v)<16:raise ImportFailure('Faltan columnas de plan, programa o producción en BW.')
            rows.append(dict(date=date(v[4]),category=category(v[7]),rawCategory=v[7],brand=v[6],originalSku=str(v[8]),sku=str(v[8]).split('/')[-1],material=v[9],format=v[11],packaging=v[12],plan=require_number(v[13],'Plan',n)/1000,planned=require_number(v[14],'Programa',n)/1000,actual=require_number(v[15],'Real',n)/1000,excelRow=n,excelSource=name,unit='TM',center='0713'))
        if not rows:raise ImportFailure('El archivo no contiene registros de centro 0713 Chivacoa.')
        unique(rows,lambda r:(r['date'],r['sku']))
        groups=collections.defaultdict(list)
        for r in rows:
            dt=datetime.date.fromisoformat(r['date']);iso=dt.isocalendar();r['fiscal']=f'{(dt.year if iso.week>=40 else dt.year-1)%100:02d}-{(dt.year+1 if iso.week>=40 else dt.year)%100:02d}'
            groups[(r['sku'],iso.year,iso.week)].append(r)
        for group in groups.values():
            total_p=sum(r['planned'] for r in group);total_a=sum(r['actual'] for r in group);last=max(group,key=lambda r:r['excelRow']);cp=ca=0
            for r in sorted(group,key=lambda r:(r['date'],r['excelRow'])):
                cp+=r['planned'];ca+=r['actual'];r['cpp']=100*min(total_a/total_p,1) if r is last and total_p else None
                r['cat']=100*min(ca/cp,1) if r['planned']!=0 and cp else None
                r['fill']=None if r['planned']==0 and r['actual']==0 else 0 if r['planned']==0 else 100*min(r['actual']/r['planned'],1)
        old_counts['cumplimiento']=len(d['rows']);d['rows']=sorted(rows,key=lambda r:(r['date'],r['category'],r['sku']));affected=['Cumplimiento y detalle de producto']
        warnings.append(f'Se excluyeron {foreign} filas de otras plantas. Este corte reemplaza la fuente BW anterior, no se suma a ella.')
        if foreign:pass
        if min(r['date'] for r in rows)>current.get('minDate','9999'):warnings.append('El nuevo corte comienza después del anterior: habrá menos histórico visible. Las versiones anteriores se conservan.')
        d['source']=name
    elif source_type=='zindii':
        matches=[s for s in w if str(s.cell(1,1).value or '').strip()=='PLANTA']
        if len(matches)!=1:raise ImportFailure('No se encontró una única hoja Zindii con encabezado PLANTA en A1.')
        prior=collections.defaultdict(set)
        for r in d.get('productivity',{}).get('rows',[]):
            if r['category']!='Sin clasificar':prior[r['sku']].add(r['category'])
        for r in d['rows']:prior[r['sku']].add(r['category'])
        rows=[];keys=set();foreign=0
        for n,v in enumerate(matches[0].iter_rows(min_row=2,values_only=True),2):
            if not v[0]:continue
            if center(v[0])!='0713':foreign+=1;continue
            if len(v)<22:raise ImportFailure('Zindii no contiene las columnas esperadas.')
            if str(v[15]).upper() not in ['KG','TON','TM']:raise ImportFailure(f'Unidad UMR no soportada en fila {n}: {v[15]}')
            factor=1000 if str(v[15]).upper() in ['TON','TM'] else 1
            key=(date(v[2]),str(v[1]),str(v[3]),str(v[5]),str(v[6]));
            if key in keys:raise ImportFailure(f'Registro Zindii duplicado en fila {n}.')
            keys.add(key);raw_cat=v[24] if len(v)>24 else None;cat=category(raw_cat)
            if not raw_cat and len(prior[str(v[3])])==1:cat=next(iter(prior[str(v[3])]))
            rows.append(dict(center='0713',date=key[0],order=key[1],sku=key[2],material=v[4],line=v[5],category=cat,categoryOrigin='Excel' if raw_cat else 'Catálogo de códigos' if cat!='Sin clasificar' else 'Sin dato',rawCategory=raw_cat,actualKG=require_number(v[10],'Cantidad',n)*factor,baseKG=require_number(v[12],'Base trabajo',n)*factor,machineHours=require_number(v[16],'Horas máquina',n),plannedStopHours=require_number(v[17],'Paradas programadas',n),unplannedStopHours=require_number(v[18],'Paradas no previstas',n),fixedStopHours=require_number(v[19],'Paradas fijas',n),excelRow=n))
        if not rows:raise ImportFailure('Zindii no tiene registros de planta 0713.')
        old_counts['productividad']=len(d['productivity']['rows']);d['productivity']['rows']=sorted(rows,key=lambda r:(r['date'],r['line'],r['order']));d['productivity']['meta']={'source':name,'rows':len(rows),'center':'0713','minDate':min(r['date'] for r in rows),'maxDate':max(r['date'] for r in rows),'unclassified':sum(r['category']=='Sin clasificar' for r in rows)}
        affected=['Productividad por línea'];warnings.append(f'{foreign} registros de otras plantas excluidos. Se conserva la fecha original, incluso si es de otro ejercicio.')
    elif source_type in ['observations','weekly']:
        candidates=[s for s in w if [s.cell(1,c).value for c in range(1,4)]==['Semana','AF','Fecha']]
        if len(candidates)!=1:raise ImportFailure('No se encontró una única tabla Semana, AF, Fecha.')
        rows=[]
        for n,v in enumerate(candidates[0].iter_rows(min_row=2,values_only=True),2):
            if v[0] is None:continue
            if not numeric(v[0]) or int(v[0])<1 or int(v[0])>53:raise ImportFailure(f'Semana no válida, fila {n}.')
            row=dict(center='0713',week=int(v[0]),fiscal=str(v[1]),date=date(v[2]),category=category(v[3]),rawCategory=v[3],excelRow=n)
            if source_type=='weekly':row.update(quantity=require_number(v[4],'Plan confirmado',n),unit='TM',dateOutsideWeek=datetime.date.fromisoformat(row['date']).isocalendar().week!=int(v[0]))
            else:row['text']=None if v[4] is None else str(v[4])
            rows.append(row)
        if not rows:raise ImportFailure('La fuente está vacía.')
        unique(rows,lambda r:(r['fiscal'],r['week'],r['category']) if source_type=='weekly' else (r['date'],r['category'],r['fiscal'],r['week']))
        if source_type=='weekly':
            old_counts['plan semanal']=len(d['weeklyConfirmation']['rows']);d['weeklyConfirmation'].update(source=name,rows=rows);affected=['Plan de necesidades confirmado'];warnings.append(f'{sum(r["dateOutsideWeek"] for r in rows)} fechas no corresponden a su semana ISO declarada. Se conservan sin corregir.')
        else:
            old_counts['observaciones']=len(d['observations']);d['observations']=rows;affected=['Causas de incumplimiento diario']
            if 'Meta' in w.sheetnames:
                targets={}
                for v in w['Meta'].iter_rows(min_row=3,values_only=True):
                    if not v[0]:continue
                    c='Planta' if str(v[0]).strip().lower()=='planta' else category(v[0]);value=require_number(v[1],'Meta',0)
                    if not 0<=value<=1:raise ImportFailure('Las metas de productividad deben ser fracciones entre 0 y 1, como 0,44 para 44 %.')
                    targets[c]=value*100
                if targets:d['productivity']['targets']=targets;affected.append('Metas de productividad')
            warnings.append(f'{sum(not r["text"] for r in rows)} celdas sin observación se mantendrán vacías.')
        warnings.append('Esta fuente no contiene columna de planta: se atribuye a Chivacoa por el tipo de carga elegido. Confirma que el archivo sea de 0713.')
    elif source_type=='monthly':
        categories=['ABA','Harina de Maíz','Mascotas','Hojuela Industrial','Crudo de maíz'];rows=[];issues=[];fiscals=[]
        for s in w:
            if not __import__('re').fullmatch(r'\d{2}-\d{2}',s.title):continue
            fiscal=s.title;ps=sheet(w,fiscal+' PROGRAMA');fiscals.append(fiscal)
            for i in range(6,18):
                a=[s.cell(i,c).value for c in range(1,9)];p=[ps.cell(i,c).value for c in range(1,9)]
                if not isinstance(a[0],datetime.datetime):continue
                if date(a[0])!=date(p[0]):raise ImportFailure('Real y programa no tienen meses alineados.')
                for j,cat in enumerate(categories,1):
                    invalid_a=a[j] is not None and not numeric(a[j]);invalid_p=p[j] is not None and not numeric(p[j])
                    if invalid_a or invalid_p:issues.append(dict(sheet=fiscal,row=i,category=cat,actual=a[j],planned=p[j]))
                    rows.append(dict(center='0713',fiscal=fiscal,month=date(a[0])[:7],category=cat,actual=a[j] if numeric(a[j]) else None,planned=p[j] if numeric(p[j]) else None,actualInvalid=invalid_a,plannedInvalid=invalid_p,excelRow=i))
        if not rows or not any(r['actual'] is not None or r['planned'] is not None for r in rows):raise ImportFailure('No se encontraron valores mensuales en las hojas de ejercicio y PROGRAMA.')
        fiscal=sorted(fiscals)[-1];months=sorted({r['month'] for r in rows if r['fiscal']==fiscal and r['actual'] is not None});complete=[m for m in months if all(r['actual'] is not None for r in rows if r['fiscal']==fiscal and r['month']==m)]
        old_counts['mes/categoría']=len(d['monthlyVolume']['rows']);d['monthlyVolume'].update(source=name,rows=rows,categories=categories,issues=issues,defaultFiscal=fiscal,defaultMonth=(complete or months or [fiscal])[ -1]);affected=['Volumen mensual'];warnings.extend([f'{len(issues)} celdas de texto numérico por revisar; no se estiman ni se convierten en cero.','La fuente mensual no tiene columna de centro. Confirma que el archivo corresponde a Chivacoa 0713.'])
    elif source_type=='yields':
        rows=[];annual=[]
        for title,product in [('REND. BLANCO','Blanco'),('REND. MEZCLA','Mezcla'),('REND. INTEGRAL','Integral')]:
            s=sheet(w,title)
            for n,v in enumerate(s.iter_rows(values_only=True),1):
                freq='monthly' if 9<=n<=20 else 'weekly' if 31<=n<=82 else None
                if not freq:continue
                if not numeric(v[1]) or not numeric(v[2]) or (freq=='weekly' and not numeric(v[3])):raise ImportFailure(f'Período no válido en {title}, fila {n}.')
                key=f'{int(v[1])}-{int(v[2]):02d}' if freq=='monthly' else f'{int(v[1])}-W{int(v[3]):02d}'
                values=[]
                for value in v[4:9]:
                    if value is not None and not numeric(value):raise ImportFailure(f'Rendimiento inválido en {title}, fila {n}.')
                    values.append(value if numeric(value) else None)
                if all(v is not None for v in values) and abs(math.prod(values[:4])-values[4])>1e-8:raise ImportFailure(f'El global no coincide con el producto de etapas en {title}, fila {n}.')
                rows.append(dict(center='0713',product=product,frequency=freq,period=key,values=values,sheet=title,excelRow=n))
            annual.append((product,[s.cell(22,c).value if numeric(s.cell(22,c).value) else None for c in range(5,10)]))
        common=all(a[1]==annual[0][1] for a in annual)
        for product,values in (annual[:1] if common else annual):rows.append(dict(center='0713',product='Común del libro' if common else product,frequency='accumulated',period='Acumulado',values=values,sheet='Fila 22',excelRow=22))
        calendar=[]
        for v in sheet(w,'LISTAS').iter_rows(min_row=7,max_row=18,values_only=True):
            if isinstance(v[6],datetime.datetime):calendar.append(dict(year=v[1],month=v[8],start=date(v[6]),end=date(v[7])))
        dates=[date(v[1]) for v in sheet(w,'DATOS_SAP').iter_rows(min_row=5,values_only=True) if isinstance(v[1],datetime.datetime)]
        if not dates:raise ImportFailure('No hay fechas SAP para el corte de rendimientos.')
        old_counts['rendimientos']=len(d['flourYields']['rows']);d['flourYields'].update(source=name,rows=rows,calendar=calendar,minDate=min(dates),maxDate=max(dates),accumulatedCommon=common);affected=['Resultados de rendimientos']
        if common:warnings.append('Los acumulados de los tres tipos son idénticos. Se muestra una sola vez como acumulado común, pendiente de validar desglose.')
        warnings.append('Solo se usan resultados guardados de hojas REND. y calendario LISTAS; no se recalculan fórmulas de Excel ni se incluyen hojas antiguas.')
    elif source_type=='pbix':
        from pbixray import PBIXRay
        with tempfile.TemporaryDirectory() as temp:
            path=os.path.join(temp,'source.pbix');open(path,'wb').write(raw);model=PBIXRay(path)
            frame=model.get_table('Cumplimientos')
            if frame.empty:raise ImportFailure('El PBIX no tiene la tabla Cumplimientos importada; una conexión en vivo no contiene datos extraíbles.')
            selected=frame[frame['Centro'].map(center)=='0713'];raw_rows=json.loads(selected.to_json(orient='records',date_format='iso'))
            rows=[]
            for v in raw_rows:
                rows.append(dict(center='0713',date=v['Día'][:10],category=category(v['Categorías']),sku=str(v['SKU']),originalSku=str(v['SKU']),material=v['Material'],brand=v.get('Marcas'),rawCategory=v['Categorías'],week=v.get('Semana'),fiscal=v.get('AF'),unit=v['UND'],plan=v['Plan Prod. Semanal'],actual=v['Producción Real'],planned=v['Programa Prod. (P.P. )'],cpp=None if v['%CPP'] is None else v['%CPP']*100,cat=None if v['%CAT'] is None else v['%CAT']*100,fill=None if v['FillRates'] is None else v['FillRates']*100,excelRow=None))
            if not rows:raise ImportFailure('El PBIX no contiene datos de Cumplimientos para centro 0713.')
            if any(r['unit']!='TM' for r in rows):raise ImportFailure('Las unidades de Cumplimientos 0713 deben ser TM.')
            unique(rows,lambda r:(r['date'],r['sku']));old_counts['cumplimiento']=len(d['rows']);d['rows']=sorted(rows,key=lambda r:(r['date'],r['category'],r['sku']));d['source']=name;affected=['Cumplimiento y producto desde PBIX']
            warnings.append('Solo se actualiza Cumplimientos del PBIX. No se reactivan tablas obsoletas ni se reemplazan SAP, observaciones, PDN, volumen mensual o rendimientos del Excel.')
    else:raise ImportFailure('Tipo de fuente no soportado.')
    if w:w.close()
    if source_type in ['bw','pbix']:
        d['minDate']=min(r['date'] for r in d['rows']);d['maxDate']=max(r['date'] for r in d['rows']);end=datetime.date.fromisoformat(d['maxDate']);d['defaultStart']=(end-datetime.timedelta(days=end.weekday())).isoformat()
    active_rows=[r for r in rows if any(v is not None for v in r['values'])] if source_type=='yields' else [r for r in rows if r['actual'] is not None or r['planned'] is not None] if source_type=='monthly' else rows
    dates=[r.get('date') or r.get('month') for r in active_rows if r.get('date') or r.get('month')]
    if source_type=='yields':dates=[d['flourYields']['minDate'],d['flourYields']['maxDate']]
    report={'sourceType':source_type,'sourceName':name,'plant':'0713 Chivacoa','records':len(active_rows),'previousRecords':old_counts,'affected':affected,'from':min(dates) if dates else None,'to':max(dates) if dates else None,'warnings':warnings,'policy':'Reemplaza el corte de esta fuente, conserva los demás módulos y guarda versiones anteriores. No se combinan automáticamente dos cortes completos.'}
    d.setdefault('sourceUploads',{})[source_type]={'name':name,'report':report}
    return {'data':d,'report':report}
