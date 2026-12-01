-- Deshace gestion_tablas.sql: saca la lectura de lo operativo para authenticated y borra las tablas gestion_*.
-- OJO: borra también lo cargado a mano (parámetros, tramo manual, existencias) y la caja subida.
-- Los usuarios de Supabase Auth NO se borran (se sacan desde el panel si hace falta).
begin;

drop policy if exists eventos_sync_select_gestion on public.eventos_sync;
drop policy if exists stock_potreros_select_gestion on public.stock_potreros;
drop policy if exists animales_caravana_select_gestion on public.animales_caravana;
drop policy if exists movimientos_dicose_select_gestion on public.movimientos_dicose;
revoke select on table public.eventos_sync, public.stock_potreros, public.animales_caravana, public.movimientos_dicose from authenticated;
revoke select on public.movimientos_dicose_vigentes from authenticated;

drop table if exists public.gestion_rubros;
drop table if exists public.gestion_caja;
drop table if exists public.gestion_existencias;
drop table if exists public.gestion_tramo_manual;
drop table if exists public.gestion_parametros;
drop function if exists public.es_usuario_gestion();
drop table if exists public.gestion_usuarios;

commit;
