-- Proyección de gestión. Requiere que ya se haya aplicado gestion_tablas.sql.
-- Aditivo, transaccional e idempotente. Se deshace con proyeccion_tablas_deshacer.sql.
begin;

create table if not exists public.gestion_proy_base (
  id         bigint generated always as identity primary key,
  tipo       text not null check (tipo in ('gasto', 'cuota', 'aviso')),
  grupo      text not null check (grupo in ('campo', 'impuestos', 'familia', 'prestamo')),
  rubro      text not null,
  mes        int check (mes between 1 and 12),
  fecha      date,
  -- El rango rechaza NaN e infinitos, que en Postgres pasan un ">= 0".
  monto_usd  numeric check (monto_usd > '-Infinity' and monto_usd < 'Infinity'),
  cargado_en timestamptz not null default now(),
  check (
    (tipo = 'gasto' and grupo <> 'prestamo' and mes is not null and fecha is null and monto_usd is not null)
    or (tipo = 'cuota' and grupo = 'prestamo' and mes is null and fecha is not null
        and monto_usd is not null and monto_usd >= 0)
    or (tipo = 'aviso' and grupo = 'prestamo' and mes is null and fecha is null and monto_usd is null)
  )
);

create table if not exists public.gestion_proy_linea (
  id         uuid primary key default gen_random_uuid(),
  clase      text not null check (clase in ('venta', 'otro_ingreso', 'prestamo_entra', 'salida', 'gasto_ajuste')),
  fecha      date not null,
  mensual    boolean not null default false,
  categoria  text,
  cabezas    int,
  usd_cabeza numeric check (usd_cabeza < 'Infinity'),
  monto_usd  numeric check (monto_usd < 'Infinity'),
  grupo      text check (grupo in ('campo', 'impuestos', 'familia')),
  obs        text,
  anulado    boolean not null default false,
  creado_en  timestamptz not null default now(),
  creado_por uuid default auth.uid(),
  check (
    (clase = 'venta' and categoria is not null and cabezas is not null and cabezas > 0
      and usd_cabeza is not null and usd_cabeza >= 0 and monto_usd is null and grupo is null and not mensual)
    or (clase <> 'venta' and monto_usd is not null and monto_usd >= 0
        and categoria is null and cabezas is null and usd_cabeza is null
        and ((clase = 'gasto_ajuste' and grupo is not null and not mensual)
             or (clase <> 'gasto_ajuste' and grupo is null)))
  )
);

create table if not exists public.gestion_proy_saldo (
  id         uuid primary key default gen_random_uuid(),
  fecha      date not null,
  saldo_usd  numeric not null check (saldo_usd > '-Infinity' and saldo_usd < 'Infinity'),
  anulado    boolean not null default false,
  creado_en  timestamptz not null default now(),
  creado_por uuid default auth.uid()
);

alter table public.gestion_proy_base enable row level security;
alter table public.gestion_proy_linea enable row level security;
alter table public.gestion_proy_saldo enable row level security;

drop policy if exists gestion_proy_base_select on public.gestion_proy_base;
create policy gestion_proy_base_select on public.gestion_proy_base
  for select to authenticated using ((select public.es_usuario_gestion()));

drop policy if exists gestion_proy_linea_select on public.gestion_proy_linea;
create policy gestion_proy_linea_select on public.gestion_proy_linea
  for select to authenticated using ((select public.es_usuario_gestion()));
drop policy if exists gestion_proy_linea_insert on public.gestion_proy_linea;
create policy gestion_proy_linea_insert on public.gestion_proy_linea
  for insert to authenticated with check ((select public.es_usuario_gestion()));
drop policy if exists gestion_proy_linea_update on public.gestion_proy_linea;
create policy gestion_proy_linea_update on public.gestion_proy_linea
  for update to authenticated using ((select public.es_usuario_gestion())) with check ((select public.es_usuario_gestion()));

drop policy if exists gestion_proy_saldo_select on public.gestion_proy_saldo;
create policy gestion_proy_saldo_select on public.gestion_proy_saldo
  for select to authenticated using ((select public.es_usuario_gestion()));
drop policy if exists gestion_proy_saldo_insert on public.gestion_proy_saldo;
create policy gestion_proy_saldo_insert on public.gestion_proy_saldo
  for insert to authenticated with check ((select public.es_usuario_gestion()));
drop policy if exists gestion_proy_saldo_update on public.gestion_proy_saldo;
create policy gestion_proy_saldo_update on public.gestion_proy_saldo
  for update to authenticated using ((select public.es_usuario_gestion())) with check ((select public.es_usuario_gestion()));

revoke all on table public.gestion_proy_base, public.gestion_proy_linea, public.gestion_proy_saldo
  from public, anon, authenticated, service_role;
revoke all on sequence public.gestion_proy_base_id_seq from public, anon, authenticated, service_role;
grant select on table public.gestion_proy_base to authenticated;
grant select, insert, update on table public.gestion_proy_linea, public.gestion_proy_saldo to authenticated;
-- service_role completo, como en gestion_tablas.sql: el backup lee las tres con la clave privada.
grant select, insert, update, delete on table public.gestion_proy_base, public.gestion_proy_linea,
  public.gestion_proy_saldo to service_role;
grant usage, select on sequence public.gestion_proy_base_id_seq to service_role;

create or replace function public.gestion_proy_reemplazar_base(filas jsonb)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  cantidad integer;
begin
  if filas is null or jsonb_typeof(filas) <> 'array' then
    raise exception 'La base debe ser un array JSON de filas.';
  end if;
  if jsonb_array_length(filas) = 0 then
    raise exception 'La base debe tener al menos una fila.';
  end if;

  -- Serializa dos cargas simultáneas y permite que la página siga leyendo.
  lock table public.gestion_proy_base in share row exclusive mode;
  delete from public.gestion_proy_base where true;
  insert into public.gestion_proy_base (tipo, grupo, rubro, mes, fecha, monto_usd)
  select f.tipo, f.grupo, f.rubro, f.mes, f.fecha, f.monto_usd
  from jsonb_to_recordset(filas) as f(tipo text, grupo text, rubro text, mes int, fecha date, monto_usd numeric);
  get diagnostics cantidad = row_count;
  return cantidad;
end;
$$;
revoke all on function public.gestion_proy_reemplazar_base(jsonb) from public, anon, authenticated, service_role;
grant execute on function public.gestion_proy_reemplazar_base(jsonb) to service_role;

select t.tabla as objeto, r.rol, p.privilegio, has_table_privilege(r.rol, t.tabla, p.privilegio) as permitido
from (values ('public.gestion_proy_base'), ('public.gestion_proy_linea'), ('public.gestion_proy_saldo')) as t(tabla)
cross join (values ('anon'), ('authenticated')) as r(rol)
cross join (values ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE'), ('TRUNCATE'), ('REFERENCES'), ('TRIGGER')) as p(privilegio)
union all
select 'public.gestion_proy_reemplazar_base(jsonb)', r.rol, 'EXECUTE',
  has_function_privilege(r.rol, 'public.gestion_proy_reemplazar_base(jsonb)', 'EXECUTE')
from (values ('anon'), ('authenticated')) as r(rol)
order by 1, 2, 3;

commit;
