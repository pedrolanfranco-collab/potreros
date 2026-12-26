-- Instalación nueva de Tenencia en Gestión v1.10. Correr después de gestion_tablas.sql.
-- Aditivo, transaccional e idempotente. Se deshace con tenencia_tablas_deshacer.sql.
begin;

-- En PostgreSQL, NaN se ordena por encima de Infinity. El límite superior excluye ambos.
create table if not exists public.gestion_tenencia (
  id uuid primary key default gen_random_uuid(),
  establecimiento text not null check (establecimiento in ('la_vuelta', 'maria_laura')),
  nombre text not null check (nombre ~ '[^[:space:]]'),
  forma text not null check (forma in ('propio', 'arrendamiento_toma', 'pastoreo_toma', 'pastoreo_da', 'arrendamiento_da')),
  ha numeric not null check (ha > 0 and ha < 'Infinity'::numeric),
  ha_padron numeric check (ha_padron > 0 and ha_padron < 'Infinity'::numeric),
  padron text,
  potreros text[] not null default '{}',
  desde date not null check (desde between '1900-01-01' and '2100-12-31'),
  hasta date check (hasta between '1900-01-01' and '2100-12-31'),
  contraparte text,
  precio numeric check (precio >= 0 and precio < 'Infinity'::numeric),
  precio_unidad text check (precio_unidad in ('usd_ha_mes', 'usd_ha_anio', 'usd_mes', 'usd_anio')),
  obs text,
  anulado boolean not null default false,
  creado_en timestamptz not null default now(),
  creado_por uuid default auth.uid(),
  check (hasta is null or hasta >= desde),
  check ((precio is null) = (precio_unidad is null))
);
create index if not exists gestion_tenencia_campo_desde on public.gestion_tenencia (establecimiento, desde, id);
alter table public.gestion_tenencia enable row level security;

drop policy if exists gestion_tenencia_select on public.gestion_tenencia;
create policy gestion_tenencia_select on public.gestion_tenencia for select to authenticated
  using ((select public.es_usuario_gestion()));
drop policy if exists gestion_tenencia_insert on public.gestion_tenencia;
create policy gestion_tenencia_insert on public.gestion_tenencia for insert to authenticated
  with check ((select public.es_usuario_gestion()));
drop policy if exists gestion_tenencia_update on public.gestion_tenencia;
create policy gestion_tenencia_update on public.gestion_tenencia for update to authenticated
  using ((select public.es_usuario_gestion())) with check ((select public.es_usuario_gestion()));

revoke all on table public.gestion_tenencia from anon, authenticated;
grant select, insert, update on table public.gestion_tenencia to authenticated;
grant select, insert, update, delete on table public.gestion_tenencia to service_role;

select r.rol, p.privilegio, has_table_privilege(r.rol, 'public.gestion_tenencia', p.privilegio) as permitido
from (values ('anon'), ('authenticated'), ('service_role')) as r(rol)
cross join (values ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE')) as p(privilegio)
order by 1, 2;

commit;
