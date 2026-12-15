-- Omite un pendiente de Inicio para todo el personal.
create function public.dismiss_home_item(p_queue text, p_item_id uuid, p_reason text default null)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  v_reason text := btrim(coalesce(p_reason, ''));
  v_reference date;
  v_dismissal uuid;
begin
  perform private.exigir_usuario_activo();
  perform private.require_dismissible_queue(p_queue);
  if p_item_id is null then
    raise exception 'Indicá el pendiente que querés omitir' using errcode = 'P0001';
  end if;
  if char_length(v_reason) > 500 then
    raise exception 'El motivo admite hasta 500 caracteres' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('home-dismissal:' || p_queue || ':' || p_item_id::text, 0));

  select q.fecha_referencia, q.dismissal_id into v_reference, v_dismissal
  from private.home_queue_items q where q.cola = p_queue and q.id = p_item_id;
  if not found then
    raise exception 'Ese pendiente ya no figura en la cola. Actualizá la página' using errcode = 'P0001';
  end if;
  if v_dismissal is not null then
    return false;
  end if;

  -- Una omisión vigente que ya no oculta el pendiente venció: se cierra sin restored_by y se registra la nueva.
  update public.home_dismissals set restored_at = greatest(now(), dismissed_at)
  where queue = p_queue and item_id = p_item_id and restored_at is null;
  insert into public.home_dismissals (queue, item_id, reference_date, reason, dismissed_by)
  values (p_queue, p_item_id, v_reference, v_reason, auth.uid());
  return true;
end;
$$;