# Indicadores de planta Chivacoa 0713

Dashboard de Empresas Polar para consultar cumplimiento BW, productividad SAP/Zindii, causas diarias de incumplimiento, plan de necesidades confirmado, volumen mensual y resultados de rendimiento de harina.

Migración de la aplicación local a **Vercel + Supabase**. El repositorio contiene código, esquema de base de datos e importadores. **No contiene datos operativos, Excel, PBIX ni credenciales.**

## Componentes

- `src/`: interfaz clara y adaptable, acceso admin/consulta, filtros, cargas, revisión y publicación.
- `api/index.py`: API FastAPI para Vercel, Supabase Auth y permisos de servidor.
- `server/import_engine.py`: importadores de los formatos suministrados, filtrados a 0713.
- `supabase/migrations/001_initial.sql`: tablas, RLS, almacenamiento privado y publicación/restauración atómicas.
- `scripts/seed_snapshot.py`: carga inicial privada desde un JSON local, sin incorporarlo a Git.

Los XLSX/PBIX se cargan directamente a Supabase Storage mediante URL firmada. La función Python descarga el original privado, valida un corte y guarda un borrador. Publicar cambia la versión activa mediante una transacción. Consultar detecta publicaciones nuevas cada 60 segundos mientras la página está visible.

## Instalar Supabase

1. Crear un proyecto en Supabase y ejecutar `supabase/migrations/001_initial.sql` en SQL Editor.
2. Crear las dos cuentas en Authentication → Users. Usar correos reales o gestionados por la organización y establecer sus contraseñas allí. No hay registro público en esta aplicación.
3. Asignar sus perfiles con los UUID de Auth:

```sql
insert into public.profiles(id,role,display_name) values
('UUID_ADMIN','admin','admin'),
('UUID_CONSULTA','consultar','consultar');
```

4. Configurar las variables de `.env.example` únicamente en Vercel o el entorno local del servidor. `AUTH_ADMIN_EMAIL` y `AUTH_VIEWER_EMAIL` son los correos de esas cuentas; la interfaz conserva los nombres `admin` y `consultar`.
5. No publicar el bucket `chivacoa-private`. No añadir permisos de escritura de perfiles desde el navegador. `SUPABASE_SERVICE_ROLE_KEY` es exclusivamente de servidor.

Las credenciales de la versión local anterior no se copian al código público ni se crean automáticamente en Supabase.

## Publicar en Vercel

1. Importar el repositorio en Vercel.
2. Añadir las variables indicadas en `.env.example`.
3. Usar la configuración de `vercel.json`: frontend Vite y función Python FastAPI.
4. Completar la carga inicial privada o cargar los archivos desde admin y publicar.

El procesamiento de PBIX depende de que las bibliotecas Python y el tiempo/memoria del plan Vercel sean suficientes para el archivo. Los importadores se probaron con los formatos originales en el entorno local; hace falta comprobar el paquete Python en el despliegue real de Vercel. Un PBIX de conexión en vivo sin tabla importada `Cumplimientos` se rechaza. Si un archivo supera los recursos de la función, hará falta un procesador separado; no se publican datos parciales.

Vercel Hobby es para uso personal no comercial. Revisar el plan compatible con este uso empresarial antes del despliegue. Supabase también tiene límites por plan.

## Carga inicial sin publicar los datos en GitHub

Puede cargarse cada fuente desde admin partiendo del conjunto vacío. Para conservar el corte inicial ya preparado:

```bash
python -m pip install httpx
python scripts/seed_snapshot.py RUTA_PRIVADA_AL_JSON --admin-id UUID_ADMIN
```

El script usa `SUPABASE_URL` y `SUPABASE_SERVICE_ROLE_KEY` de su entorno. No ejecutar con credenciales visibles en comandos compartidos ni subir el JSON al repositorio. En la carpeta original del proyecto existe el corte privado `datos/chivacoa.json`; permanece fuera de `web/` y de Git.

## Desarrollo y comprobaciones

```bash
npm ci
npm run build
python -m pip install -r requirements.txt
python -m uvicorn api.index:app --host 127.0.0.1 --port 8000
npm run dev
```

Vite redirige `/api` a `http://127.0.0.1:8000`. Configurar previamente las variables del servidor. Para pruebas sin una cuenta real, los tests usan dobles de Supabase y conjuntos sintéticos.

```bash
npm test
python -m unittest discover -s tests -p 'test_*.py'
```

## Reglas de datos

Solo centro 0713 Chivacoa. BW territorial y Zindii se filtran por centro/planta. Las fuentes sin columna de planta deben ser los archivos propios de Chivacoa seleccionados y confirmados por el administrador.

Una carga reemplaza el corte de esa fuente, mantiene los otros módulos y conserva las versiones anteriores. Revisar fechas y cobertura si el nuevo archivo trae menos histórico. Los borradores preparados contra una versión anterior no pueden sobrescribir otra publicación más reciente.

Se excluyen Prod CYM/PCV, Combustibles, Fallas eléctricas, Rendimientos antiguos y Seguimiento PBO-PNC 40/41/42. PDN es plan de necesidades para la siguiente semana, no producción real. Volumen mensual no se suma a volumen diario ni a Zindii. Rendimientos usa valores calculados guardados del XLSX: no recalcula Excel, no promedia porcentajes entre períodos y no aplica metas de productividad a rendimiento.

Agua sigue pendiente de una fuente identificada para Chivacoa. Los faltantes no se convierten en cero. Las advertencias de origen se muestran durante la revisión. Exportar vista exporta únicamente el resumen de cumplimiento y requiere admin.

## Estado

Código preparado para conectar Supabase y desplegar en Vercel. No implica que exista un servicio publicado ni que ya estén configuradas las cuentas. El repositorio público no debe incluir copias del HTML local anterior, ya que contenía datos y una simulación de credenciales.
