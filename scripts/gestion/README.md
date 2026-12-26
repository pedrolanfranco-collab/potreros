# Gestión del ejercicio: SQL y scripts

Diseño completo en `docs/carpeta-verde/` (`diseno.md`, `formulas.md`, `efectos.md`, `motor.md`).

- `gestion_tablas.sql`: tablas `gestion_*`, login (Supabase Auth) y lectura de lo operativo para los usuarios de
  gestión. **Corrido el 1/12/2026** (migración `gestion_tablas`), con OK de Pedro. Se deshace con
  `gestion_tablas_deshacer.sql` (borra también lo cargado).
- Dar de alta a otro usuario (después de crearlo en el panel, Authentication › Users › Add user, con "Auto Confirm"):
  ```sql
  insert into public.gestion_usuarios (user_id, nombre)
  select id, 'Nombre' from auth.users where email = 'MAIL' on conflict do nothing;
  ```
  Sacarlo: `delete from public.gestion_usuarios where nombre = 'Nombre';` (y borrar el usuario en el panel).
  Cada usuario de la lista ve la caja y los importes de DICOSE de La Vuelta y María Laura.
- Para que ande **"Olvidé mi contraseña"** de la página (una sola vez, en el panel): Authentication › URL Configuration ›
  Redirect URLs › Add URL: `https://pedrolanfranco-collab.github.io/potreros/gestion/`. Si falta, el enlace del mail
  lleva al Site URL (`localhost:3000`) y no abre nada.

## Tenencia del campo (v1.10)

`tenencia_tablas.sql`: **corrido el 26/12/2026** (migración `gestion_tenencia`), con OK de Pedro, antes de publicar
Gestión v1.9. La consulta final muestra los permisos por rol. `anon` queda sin acceso;
`authenticated` puede leer, insertar y actualizar si está en la lista de Gestión, y `service_role`
tiene además permiso de borrar.

`tenencia_unidad_ha_mes.sql` habilita US$/ha/mes en la tabla existente. **Corrido el 26/12/2026** (migración
`gestion_tenencia_unidad_ha_mes`), con OK de Pedro, antes
de publicar Gestión v1.10. Para una instalación nueva, `tenencia_tablas.sql` ya incluye la unidad.

`tenencia_tablas_deshacer.sql` elimina la tabla con sus datos. Antes de usarlo, retirar la versión de la página
que consulta esa tabla y respaldar las filas.

## Base de proyección

Aplicar `proyeccion_tablas.sql` después de `gestion_tablas.sql`. El usuario habilitado en Gestión puede
leer la base y agregar, editar o anular líneas y saldos. `proyeccion_tablas_deshacer.sql` elimina las tres
tablas y sus datos.

Con `openpyxl` disponible, correr `python scripts/gestion/subir_proyeccion.py` para simular. Por defecto
usa el Excel de egresos 2025-2026 y el JSON del BROU más nuevo por fecha de nombre, en `Gestion Ganadera` de
OneDrive. Se pueden indicar `--excel RUTA`, `--brou RUTA` y `--hoy AAAA-MM-DD`. Con `--subir` usa
`SUPABASE_SECRET_KEY` de `~/.potreros/.env` o del entorno y reemplaza la base en una sola operación.

Prueba local sin red ni claves con `python scripts/gestion/probar_subir_proyeccion.py`.
