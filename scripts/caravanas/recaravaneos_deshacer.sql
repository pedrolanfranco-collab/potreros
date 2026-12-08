-- Deshace scripts/caravanas/recaravaneos.sql (8/12/2026). Borra la tabla y sus datos: correrlo solo si se
-- decide volver atras del todo, porque se pierden los recaravaneos cargados.
-- Quita la columna `caravanas_anteriores` del padron. Si la PC ya publico datos ahi, se pierden.

drop policy if exists recaravaneos_select_clave on public.recaravaneos;
drop policy if exists recaravaneos_insert_clave on public.recaravaneos;
drop table if exists public.recaravaneos;

alter table public.animales_caravana drop column if exists caravanas_anteriores;
