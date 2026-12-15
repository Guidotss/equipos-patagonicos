-- Vuelve a mostrar un pendiente omitido de Inicio.
create function public.restore_home_item(p_queue text, p_item_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  perform private.exigir_usuario_activo();
  perform private.require_dismissible_queue(p_queue);
  if p_item_id is null then
    raise exception 'Indicá el pendiente que querés volver a mostrar' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('home-dismissal:' || p_queue || ':' || p_item_id::text, 0));
  -- now() es el inicio de la transacción: una omisión que se guardó mientras esperaba el lock puede ser posterior.
  update public.home_dismissals set restored_at = greatest(now(), dismissed_at), restored_by = auth.uid()
  where queue = p_queue and item_id = p_item_id and restored_at is null;
  return found;
end;
$$;