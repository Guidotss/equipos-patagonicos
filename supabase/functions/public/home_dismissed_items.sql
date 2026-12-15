-- Lista los pendientes omitidos de una cola de Inicio.
create function public.home_dismissed_items(p_queue text, p_limit integer default 25, p_offset integer default 0)
returns table (
  cola text, id uuid, presupuesto_id uuid, numero text, cliente_id uuid, cliente_razon_social text, asunto text,
  fecha date, fecha_referencia date, vence_el date, telefono text, email text, contacto_nombre text,
  importe numeric, dias integer, dismissal_id uuid, reason text, dismissed_by uuid, dismissed_by_name text,
  dismissed_at timestamptz
)
language plpgsql stable security invoker set search_path = '' as $$
begin
  if p_queue is null or p_queue not in ('seguimiento', 'falta_oc', 'para_facturar', 'cobranzas', 'actualizacion') then
    raise exception 'Cola inválida' using errcode = '22023';
  end if;
  return query
    select q.cola, q.id, q.presupuesto_id, q.numero, q.cliente_id, q.cliente_razon_social, q.asunto, q.fecha,
      q.fecha_referencia, q.vence_el, q.telefono, q.email, q.contacto_nombre, q.importe, q.dias,
      d.id, d.reason, d.dismissed_by, pr.nombre, d.dismissed_at
    from private.home_queue_items q
    join public.home_dismissals d on d.id = q.dismissal_id
    left join public.profiles pr on pr.id = d.dismissed_by
    where q.cola = p_queue
    order by d.dismissed_at desc, d.id
    limit least(greatest(coalesce(p_limit, 25), 1), 50)
    offset greatest(coalesce(p_offset, 0), 0);
end;
$$;
