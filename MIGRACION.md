# Migración

Esta carpeta sustituye Apps Script por Vercel y Supabase. La aplicación anterior permanece como respaldo en la carpeta local superior y no se copia al repositorio.

La carga de archivos se hace directamente a un bucket privado mediante URLs temporales. La API Python verifica Supabase Auth y el rol en cada operación. La contraseña no se guarda en Git ni se compara en JavaScript. Las cuentas deben crearse en Supabase Auth.

El conjunto inicial se carga por una operación privada de bootstrap o mediante las fuentes originales desde el administrador. Por diseño, clonar el repositorio y abrir la web no revela cifras reales.

El build frontend y las pruebas de API locales no equivalen a un despliegue verificado de Vercel ni a la ejecución real del SQL en Supabase. Esas comprobaciones requieren las cuentas de destino y sus variables de entorno.
