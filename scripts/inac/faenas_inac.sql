-- Faenas de INAC (Sitio del ganadero): lo que el frigorifico informa de cada animal faenado.
-- Lo baja y lo cruza el Lector del baston en la PC de Pedro (repo privado lector-xrs2:
-- bajar_inac.py + faenas.py) y lo sube con la clave privada. Las apps (anon) solo leen,
-- y solo con la clave del campo (mismo criterio que animales_caravana, Fase 4).
--
-- Dos cosas, las dos aditivas (no cambian ni borran nada que ya exista):
--   1. animales_caravana.faena (jsonb, opcional): la faena de ESE animal, para la ficha de
--      Buscar caravana. Forma:
--        {"f":"aaaa-mm-dd","tropa":"...","lote":1,"frig":"...","kg":215.5,"dent":"8",
--         "sub":"Vaca","conf":"A-","term":"1-","kg_pie":450,"dias_pie":23,"rend":47.9}
--      (kg = kilos de carcasa, suma de las 2 medias en la 4a balanza; rend = kg / kg_pie, solo
--      si la pesada del baston tiene 60 dias o menos). Una app vieja no la pide y no se entera.
--   2. Tabla nueva faenas_inac: una fila por tropa y lote, como la muestra INAC. La lee el boton
--      "Faenas INAC" de la PC. La clave lleva el numero de frigorifico de INAC: el numero de
--      tropa lo pone cada frigorifico y podria repetirse entre dos. Para paginar, la PC ordena
--      por frigorifico_id, lote y tropa (la clave entera: orden unico) y despues por fecha.
--
-- Correr ANTES de publicar el codigo que lo usa. Transaccional e idempotente (se puede correr
-- dos veces). Se deshace con faenas_inac_deshacer.sql.

begin;

do $$
begin
  if to_regprocedure('public.establecimientos_permitidos()') is null then
    raise exception 'Falta public.establecimientos_permitidos(): correr primero la Fase 4';
  end if;
end $$;

-- 1. la faena de cada animal, en el padron
alter table public.animales_caravana add column if not exists faena jsonb;

comment on column public.animales_caravana.faena is
  'Faena informada por INAC para este animal (null si no se faeno o no se cruzo). La escribe publicar_animales.py con la clave privada.';

-- 2. las tropas y lotes de INAC
create table if not exists public.faenas_inac (
  frigorifico_id     int         not null,
  tropa              text        not null,
  lote               int         not null check (lote > 0),
  establecimiento    text        not null,
  fecha              date        not null,
  frigorifico        text,
  categoria          text,
  cabezas            int         check (cabezas >= 0),
  muertos            int         check (muertos >= 0),
  kg_pie             numeric,
  kg_predressing     numeric,
  rend_predressing   numeric,
  kg_clasificacion   numeric,
  rend_clasificacion numeric,
  medias             int,
  con_caravana       int,
  actualizado_en     timestamptz not null default now(),
  primary key (frigorifico_id, tropa, lote)
);

comment on table public.faenas_inac is
  'Tropas y lotes faenados segun INAC (Sitio del ganadero). La escribe la PC con la clave privada; las apps solo leen con la clave del campo.';

create index if not exists faenas_inac_establecimiento_fecha
  on public.faenas_inac (establecimiento, fecha desc);

alter table public.faenas_inac enable row level security;

drop policy if exists faenas_inac_select_clave on public.faenas_inac;
create policy faenas_inac_select_clave on public.faenas_inac
  for select to anon
  using (establecimiento = any ((select public.establecimientos_permitidos())::text[]));

-- Fase 6: una tabla nueva no nace con permisos para anon. Solo lectura.
revoke all on table public.faenas_inac from anon, authenticated;
grant select on table public.faenas_inac to anon;
grant select, insert, update, delete on table public.faenas_inac to service_role;

-- Resultado: tiene que decir columna_faena = true y, para anon, solo SELECT = true.
select 'columna_faena' as que,
       exists (select 1 from information_schema.columns
               where table_schema = 'public' and table_name = 'animales_caravana'
                 and column_name = 'faena') as ok
union all
select 'anon ' || g.privilegio, has_table_privilege('anon', 'public.faenas_inac', g.privilegio)
from (values ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE')) as g(privilegio);

commit;
