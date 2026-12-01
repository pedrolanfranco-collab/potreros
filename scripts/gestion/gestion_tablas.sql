-- Gestión del ejercicio ("Carpeta Verde" propia): tablas, login y permisos. Ver docs/carpeta-verde/diseno.md §5.
--
-- QUÉ HACE
-- - Crea las tablas gestion_* (usuarios, parámetros, tramo manual, existencias, caja, rubros).
-- - Les da permiso SOLO a usuarios con login (rol authenticated) que estén en gestion_usuarios. Nada a anon.
-- - Deja que esos usuarios LEAN (solo leer) eventos_sync, stock_potreros, animales_caravana y la vista
--   movimientos_dicose_vigentes de La Vuelta y María Laura, sin la clave del campo. Pone Chico queda afuera.
--
-- ANTES DE CORRER (en el panel de Supabase, a mano, lo hace Pedro)
-- 1. Authentication > Sign In / Providers: apagar "Allow new users to sign up". Si queda prendido, cualquiera crea una
--    cuenta. Aun así no vería nada: los permisos piden estar en gestion_usuarios.
-- 2. Authentication > Users > Add user: el mail de Pedro, con contraseña y "Auto Confirm User".
--
-- DESPUÉS DE CORRER
-- 3. Dar de alta a Pedro en la lista (cambiar el mail):
--      insert into public.gestion_usuarios (user_id, nombre)
--      select id, 'Pedro' from auth.users where email = 'MAIL_DE_PEDRO' on conflict do nothing;
--
-- Aditivo: tablas y políticas nuevas, no cambia ni borra ninguna política existente (las de anon con la clave del
-- campo siguen igual). Transaccional e idempotente. Se deshace con gestion_tablas_deshacer.sql.

begin;

-- ---------- Quién puede entrar ----------
create table if not exists public.gestion_usuarios (
  user_id   uuid primary key references auth.users(id) on delete cascade,
  nombre    text not null,
  creado_en timestamptz not null default now()
);
comment on table public.gestion_usuarios is
  'Usuarios con acceso a la gestión del ejercicio. Se agregan o se sacan con SQL (clave privada); la página no puede.';
alter table public.gestion_usuarios enable row level security;

-- ¿El que llama está en la lista? security definer para que las políticas no dependan de poder leer la tabla.
create or replace function public.es_usuario_gestion()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.gestion_usuarios u where u.user_id = (select auth.uid()));
$$;
-- En public (no en private, que guarda las claves de campo y no se abre a authenticated). Solo devuelve true/false.
revoke all on function public.es_usuario_gestion() from public, anon;
grant execute on function public.es_usuario_gestion() to authenticated;

drop policy if exists gestion_usuarios_select on public.gestion_usuarios;
create policy gestion_usuarios_select on public.gestion_usuarios
  for select to authenticated using (user_id = (select auth.uid()));

-- ---------- Parámetros del ejercicio (superficie, período de carga, pesos, precios, factor de la lana, VE...) ----------
create table if not exists public.gestion_parametros (
  establecimiento text        not null check (establecimiento in ('la_vuelta', 'maria_laura')),
  ejercicio       int         not null check (ejercicio between 2000 and 2100),
  clave           text        not null check (clave ~ '^[a-z][a-z0-9_]{1,40}$'),
  valor           jsonb       not null,
  actualizado_en  timestamptz not null default now(),
  actualizado_por uuid        default auth.uid(),
  primary key (establecimiento, ejercicio, clave)
);
alter table public.gestion_parametros enable row level security;

-- ---------- Movimientos del 1/jul al arranque de la app (2026-27), cargados a mano ----------
create table if not exists public.gestion_tramo_manual (
  id              uuid        primary key default gen_random_uuid(),
  establecimiento text        not null check (establecimiento in ('la_vuelta', 'maria_laura')),
  ejercicio       int         not null check (ejercicio between 2000 and 2100),
  fecha           date        not null,
  clase           text        not null check (clase in ('nacimiento', 'compra', 'venta', 'muerte', 'consumo', 'entrada', 'salida')),
  categoria       text        not null,
  cantidad        int         not null check (cantidad > 0),
  kilos           numeric     check (kilos is null or kilos >= 0),
  importe_usd     numeric,
  obs             text,
  anulado         boolean     not null default false,
  creado_en       timestamptz not null default now(),
  creado_por      uuid        default auth.uid()
);
alter table public.gestion_tramo_manual enable row level security;

-- ---------- Foto oficial de existencias (arranque, inicio y cierre del ejercicio) ----------
create table if not exists public.gestion_existencias (
  establecimiento text        not null check (establecimiento in ('la_vuelta', 'maria_laura')),
  ejercicio       int         not null check (ejercicio between 2000 and 2100),
  momento         text        not null check (momento in ('arranque', 'inicio', 'cierre')),
  categoria       text        not null,
  especie         text        not null check (especie in ('bovino', 'ovino', 'equino')),
  cabezas         int         not null,
  kg_promedio     numeric,
  usd_kg          numeric,
  guardado_en     timestamptz not null default now(),
  guardado_por    uuid        default auth.uid(),
  primary key (establecimiento, ejercicio, momento, categoria)
);
alter table public.gestion_existencias enable row level security;

-- ---------- Caja (de Zureo). La escribe SOLO el script de la PC con la clave privada ----------
create table if not exists public.gestion_caja (
  id              bigint generated always as identity primary key,
  establecimiento text        not null check (establecimiento in ('la_vuelta', 'maria_laura')),
  ejercicio       int         not null check (ejercicio between 2000 and 2100),
  mes             int         not null check (mes between 1 and 12),
  codigo          text        not null,
  rubro           text,
  monto_usd       numeric     not null,
  lote            text        not null,
  archivo         text,
  cargado_en      timestamptz not null default now()
);
create index if not exists gestion_caja_ej on public.gestion_caja (establecimiento, ejercicio, mes);
alter table public.gestion_caja enable row level security;

-- ---------- Clase de cada código de caja (producción, renta, intereses, inversión, familia, impuestos) ----------
create table if not exists public.gestion_rubros (
  codigo text primary key,
  rubro  text not null,
  clase  text not null check (clase in ('produccion', 'renta', 'intereses', 'inversion', 'familia', 'impuestos', 'ingreso_ganadero', 'otro_ingreso', 'excluir'))
);
alter table public.gestion_rubros enable row level security;

-- ---------- Políticas de las tablas gestion_* (solo usuarios de la lista) ----------
drop policy if exists gestion_parametros_select on public.gestion_parametros;
create policy gestion_parametros_select on public.gestion_parametros for select to authenticated using ((select public.es_usuario_gestion()));
drop policy if exists gestion_parametros_insert on public.gestion_parametros;
create policy gestion_parametros_insert on public.gestion_parametros for insert to authenticated with check ((select public.es_usuario_gestion()));
drop policy if exists gestion_parametros_update on public.gestion_parametros;
create policy gestion_parametros_update on public.gestion_parametros for update to authenticated using ((select public.es_usuario_gestion())) with check ((select public.es_usuario_gestion()));

drop policy if exists gestion_tramo_select on public.gestion_tramo_manual;
create policy gestion_tramo_select on public.gestion_tramo_manual for select to authenticated using ((select public.es_usuario_gestion()));
drop policy if exists gestion_tramo_insert on public.gestion_tramo_manual;
create policy gestion_tramo_insert on public.gestion_tramo_manual for insert to authenticated with check ((select public.es_usuario_gestion()));
-- Para "borrar" un renglón se marca anulado (no hay DELETE).
drop policy if exists gestion_tramo_update on public.gestion_tramo_manual;
create policy gestion_tramo_update on public.gestion_tramo_manual for update to authenticated using ((select public.es_usuario_gestion())) with check ((select public.es_usuario_gestion()));

drop policy if exists gestion_existencias_select on public.gestion_existencias;
create policy gestion_existencias_select on public.gestion_existencias for select to authenticated using ((select public.es_usuario_gestion()));
drop policy if exists gestion_existencias_insert on public.gestion_existencias;
create policy gestion_existencias_insert on public.gestion_existencias for insert to authenticated with check ((select public.es_usuario_gestion()));
drop policy if exists gestion_existencias_update on public.gestion_existencias;
create policy gestion_existencias_update on public.gestion_existencias for update to authenticated using ((select public.es_usuario_gestion())) with check ((select public.es_usuario_gestion()));

drop policy if exists gestion_caja_select on public.gestion_caja;
create policy gestion_caja_select on public.gestion_caja for select to authenticated using ((select public.es_usuario_gestion()));
drop policy if exists gestion_rubros_select on public.gestion_rubros;
create policy gestion_rubros_select on public.gestion_rubros for select to authenticated using ((select public.es_usuario_gestion()));

-- ---------- Lectura de lo operativo para los usuarios de gestión (solo La Vuelta y María Laura, solo leer) ----------
drop policy if exists eventos_sync_select_gestion on public.eventos_sync;
create policy eventos_sync_select_gestion on public.eventos_sync for select to authenticated
  using ((select public.es_usuario_gestion()) and establecimiento in ('la_vuelta', 'maria_laura'));
drop policy if exists stock_potreros_select_gestion on public.stock_potreros;
create policy stock_potreros_select_gestion on public.stock_potreros for select to authenticated
  using ((select public.es_usuario_gestion()) and establecimiento in ('la_vuelta', 'maria_laura'));
drop policy if exists animales_caravana_select_gestion on public.animales_caravana;
create policy animales_caravana_select_gestion on public.animales_caravana for select to authenticated
  using ((select public.es_usuario_gestion()) and establecimiento in ('la_vuelta', 'maria_laura'));
drop policy if exists movimientos_dicose_select_gestion on public.movimientos_dicose;
create policy movimientos_dicose_select_gestion on public.movimientos_dicose for select to authenticated
  using ((select public.es_usuario_gestion()) and establecimiento in ('la_vuelta', 'maria_laura'));

-- ---------- Permisos de tabla (Fase 6: nada nace con permisos) ----------
revoke all on table public.gestion_usuarios, public.gestion_parametros, public.gestion_tramo_manual,
  public.gestion_existencias, public.gestion_caja, public.gestion_rubros from anon, authenticated;
grant select on table public.gestion_usuarios to authenticated;
grant select, insert, update on table public.gestion_parametros, public.gestion_tramo_manual, public.gestion_existencias to authenticated;
grant select on table public.gestion_caja, public.gestion_rubros to authenticated;
grant select, insert, update, delete on table public.gestion_usuarios, public.gestion_parametros, public.gestion_tramo_manual,
  public.gestion_existencias, public.gestion_caja, public.gestion_rubros to service_role;
grant usage, select on sequence public.gestion_caja_id_seq to service_role;
-- Lectura de lo operativo: authenticated hoy no tiene ningún permiso en public (verificado el 1/12/2026).
grant select on table public.eventos_sync, public.stock_potreros, public.animales_caravana, public.movimientos_dicose to authenticated;
grant select on public.movimientos_dicose_vigentes to authenticated;

-- ---------- Resultado: qué puede hacer cada rol (anon tiene que dar todo false en las gestion_*) ----------
select t.tabla, r.rol, p.privilegio, has_table_privilege(r.rol, t.tabla, p.privilegio) as permitido
from (values ('public.gestion_parametros'), ('public.gestion_caja'), ('public.gestion_usuarios')) as t(tabla)
cross join (values ('anon'), ('authenticated')) as r(rol)
cross join (values ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE')) as p(privilegio)
order by 1, 2, 3;

commit;
