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
