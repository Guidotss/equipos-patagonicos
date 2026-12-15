-- Cuenta y resume las colas de Inicio, con los omitidos que siguen ocultos.
create function public.inicio_resumen()
returns table (cola text, cantidad bigint, importe numeric, dismissed_count bigint)
language sql stable security invoker set search_path = '' as $$
  select t.cola,
    count(q.id) filter (where q.dismissal_id is null),
    coalesce(sum(q.importe) filter (where q.dismissal_id is null), 0),
    count(q.id) filter (where q.dismissal_id is not null)
  from (values ('seguimiento'), ('falta_oc'), ('para_facturar'), ('cobranzas'), ('actualizacion')) t(cola)
  left join private.home_queue_items q on q.cola = t.cola
  group by t.cola;
$$;
