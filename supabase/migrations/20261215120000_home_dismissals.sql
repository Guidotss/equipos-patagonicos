-- Omisiones compartidas de Inicio y estado de la ficha en «Falta OC».

-- Cobranzas no admite omisiones: ocultar una factura con saldo escondería plata adeudada.
create table public.home_dismissals (
  id uuid primary key default gen_random_uuid(),
  queue text not null check (queue in ('seguimiento', 'falta_oc', 'para_facturar', 'actualizacion')),
  item_id uuid not null,
  reference_date date,
  reason text not null default '' check (char_length(reason) <= 500),
  dismissed_by uuid references public.profiles(id) on delete set null,
  dismissed_at timestamptz not null default now(),
  restored_by uuid references public.profiles(id) on delete set null,
  restored_at timestamptz,
  constraint home_dismissals_restored_after check (restored_at is null or restored_at >= dismissed_at),
  constraint home_dismissals_restored_by check (restored_by is null or restored_at is not null)
);
create unique index home_dismissals_active on public.home_dismissals(queue, item_id) where restored_at is null;

comment on table public.home_dismissals is
  'Pendientes de Inicio omitidos por el personal. Se conserva el historial: restaurar no borra filas.';
comment on column public.home_dismissals.reference_date is
  'fecha_referencia del pendiente al omitirlo. La omisión lo oculta solo mientras esa fecha no cambie: '
  'un reenvío o una nueva fecha de actualización lo vuelven a mostrar. También vence si después de omitirlo '
  'se anula su OC (Falta OC) o su factura (Para facturar).';
comment on column public.home_dismissals.restored_by is
  'Quién lo volvió a mostrar. Vacío con restored_at: la omisión venció y se reemplazó al omitirlo de nuevo.';

-- Solo las RPC escriben; el personal activo lee y los gruistas no ven nada.
alter table public.home_dismissals enable row level security;
revoke all on public.home_dismissals from public, anon, authenticated;
grant select on public.home_dismissals to authenticated;
grant all on public.home_dismissals to service_role;
create policy staff_read on public.home_dismissals for select to authenticated
  using ((select private.is_staff()));

-- Pendientes sin filtrar omisiones. dismissal_id indica la omisión vigente que oculta cada uno.
-- reentered_at: cuándo volvió a la cola un pendiente que ya se había resuelto (se anuló su OC o su factura).
create view private.home_queue_items with (security_invoker = true) as
with reloj as (
  select (now() at time zone 'America/Argentina/Buenos_Aires')::date as hoy
), items as (
  select 'seguimiento'::text as cola, c.id, null::uuid as presupuesto_id, c.numero::text as numero,
    c.cliente_id, cl.razon_social as cliente_razon_social, c.asunto, c.fecha,
    coalesce(e.ultima_fecha, c.fecha) as fecha_referencia, c.fecha + c.validez_dias as vence_el,
    coalesce(nullif(k.telefono, ''), cl.telefono) as telefono,
    coalesce(nullif(k.email, ''), cl.email) as email, k.nombre as contacto_nombre,
    null::numeric as importe, r.hoy - coalesce(e.ultima_fecha, c.fecha) as dias,
    null::timestamptz as reentered_at
  from public.cotizaciones c
  join public.clientes cl on cl.id = c.cliente_id
  left join public.contactos k on k.id = c.contacto_id and k.cliente_id = c.cliente_id
  left join lateral (
    select (max(enviada_at) at time zone 'America/Argentina/Buenos_Aires')::date as ultima_fecha
    from public.cotizacion_envios where cotizacion_id = c.id
  ) e on true
  cross join reloj r
  where c.estado = 'enviada'
    and (r.hoy - coalesce(e.ultima_fecha, c.fecha) > 5 or c.fecha + c.validez_dias <= r.hoy + 7)
  union all
  -- Falta OC usa el estado de la ficha: un presupuesto cobrado por completo ya no está en curso y no espera una OC.
  -- El estado guardado solo acota la lectura.
  select 'falta_oc', p.id, p.id, p.numero::text, p.cliente_id, cl.razon_social, p.asunto, p.fecha,
    p.fecha_aprobacion, null::date, cl.telefono, cl.email, null::text, null::numeric,
    r.hoy - p.fecha_aprobacion, oc.voided_at
  from public.v_presupuestos p
  join public.clientes cl on cl.id = p.cliente_id
  cross join lateral (
    select bool_or(d.deleted_at is null) as active, max(d.deleted_at) as voided_at
    from public.documento_presupuestos dp
    join public.documentos d on d.id = dp.documento_id
    where dp.cotizacion_id = p.id and d.tipo = 'orden_compra'
  ) oc
  cross join reloj r
  where p.presupuesto_estado = 'en_curso' and p.display_status = 'en_curso' and oc.active is not true
  union all
  select 'para_facturar', d.id, p.id, d.numero, d.cliente_id, cl.razon_social, coalesce(p.asunto, ''),
    d.fecha, d.periodo_desde, d.periodo_hasta, cl.telefono, cl.email, null::text, null::numeric, r.hoy - d.fecha,
    f.deleted_at
  from public.documentos d
  join public.clientes cl on cl.id = d.cliente_id
  left join public.documentos f on f.id = d.factura_id
  left join lateral (
    select c.id, c.asunto from public.documento_presupuestos dp
    join public.cotizaciones c on c.id = dp.cotizacion_id
    where dp.documento_id = d.id and c.estado = 'aprobada' and c.presupuesto_estado <> 'anulado'
    order by (c.presupuesto_estado = 'en_curso') desc, c.numero desc limit 1
  ) p on true
  cross join reloj r
  where d.tipo = 'remito' and d.deleted_at is null and (f.id is null or f.deleted_at is not null)
  union all
  -- Partimos de v_facturas, nunca de v_presupuestos: una factura compartida cuenta una sola vez.
  select 'cobranzas', f.id, p.id, concat(f.tipo_comprobante, ' ', f.numero), f.cliente_id,
    cl.razon_social, coalesce(p.asunto, ''), f.fecha, f.fecha, f.fecha_vencimiento,
    cl.telefono, cl.email, null::text, f.saldo, r.hoy - f.fecha, null::timestamptz
  from public.v_facturas f
  join public.clientes cl on cl.id = f.cliente_id
  left join lateral (
    select c.id, c.asunto from public.documento_presupuestos dp
    join public.cotizaciones c on c.id = dp.cotizacion_id
    where dp.documento_id = f.id and c.estado = 'aprobada' and c.presupuesto_estado <> 'anulado'
    order by (c.presupuesto_estado = 'en_curso') desc, c.numero desc limit 1
  ) p on true
  cross join reloj r
  where f.saldo > 0
  union all
  -- Actualización de tarifa usa el estado guardado, no el de la ficha: un contrato en curso que está al día con los
  -- cobros (la ficha lo muestra finalizado hasta el próximo remito) igual tiene que pedir su ajuste de tarifa. Un
  -- presupuesto reabierto que ya no lo necesita se omite.
  select 'actualizacion', c.id, c.id, c.numero::text, c.cliente_id, cl.razon_social, c.asunto, c.fecha,
    c.fecha_proxima_actualizacion, c.fecha_proxima_actualizacion, cl.telefono, cl.email, null::text,
    null::numeric, r.hoy - c.fecha_proxima_actualizacion, null::timestamptz
  from public.cotizaciones c
  join public.clientes cl on cl.id = c.cliente_id
  cross join reloj r
  where c.estado = 'aprobada' and c.presupuesto_estado = 'en_curso'
    and c.fecha_proxima_actualizacion <= r.hoy + 30
)
-- Una omisión oculta el pendiente mientras su fecha de referencia siga siendo la que tenía al omitirlo:
-- una cotización reenviada, una tarifa con nueva fecha o un remito con otra fecha de inicio de período vuelven a aparecer. En
-- Falta OC (aprobación) y Para facturar (inicio del período) la fecha casi nunca cambia, así que la omisión dura hasta
-- que alguien la restaure, salvo que el pendiente se resuelva y vuelva: una OC o una factura anuladas después de
-- omitirlo lo traen de nuevo.
select i.cola, i.id, i.presupuesto_id, i.numero, i.cliente_id, i.cliente_razon_social, i.asunto, i.fecha,
  i.fecha_referencia, i.vence_el, i.telefono, i.email, i.contacto_nombre, i.importe, i.dias,
  d.id as dismissal_id
from items i
left join public.home_dismissals d on d.queue = i.cola and d.item_id = i.id and d.restored_at is null
  and d.reference_date is not distinct from i.fecha_referencia
  and (i.reentered_at is null or i.reentered_at < d.dismissed_at);

-- La vista pública es security_invoker: quien consulta necesita leer esta vista, siempre con su RLS.
-- service_role (scripts con la secret key) la sigue leyendo como antes leía v_inicio_colas e inicio_resumen.
revoke all on private.home_queue_items from public, anon, authenticated;
grant select on private.home_queue_items to authenticated, service_role;
grant usage on schema private to service_role;

-- Mismas columnas y orden: inicio_pendientes sigue devolviendo setof v_inicio_colas.
create or replace view public.v_inicio_colas with (security_invoker = true) as
select q.cola, q.id, q.presupuesto_id, q.numero, q.cliente_id, q.cliente_razon_social, q.asunto, q.fecha,
  q.fecha_referencia, q.vence_el, q.telefono, q.email, q.contacto_nombre, q.importe, q.dias
from private.home_queue_items q
where q.dismissal_id is null;

-- Suma la cantidad de omitidos que siguen ocultos en cada cola.
drop function public.inicio_resumen();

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

create function private.require_dismissible_queue(p_queue text)
returns void language plpgsql immutable set search_path = '' as $$
begin
  if p_queue = 'cobranzas' then
    raise exception 'Las cobranzas no se pueden omitir: registrá el pago o anulá la factura' using errcode = 'P0001';
  end if;
  if p_queue is null or p_queue not in ('seguimiento', 'falta_oc', 'para_facturar', 'actualizacion') then
    raise exception 'Cola inválida' using errcode = 'P0001';
  end if;
end;
$$;

-- Devuelve false si el pendiente ya estaba omitido: se conserva la omisión original.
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

-- Devuelve false si el pendiente no tenía una omisión vigente.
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

-- Omitidos que siguen ocultos en una cola, con los mismos datos que la cola y quién, cuándo y por qué.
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

revoke all on function public.inicio_resumen(), public.dismiss_home_item(text, uuid, text),
  public.restore_home_item(text, uuid), public.home_dismissed_items(text, integer, integer) from public, anon;
grant execute on function public.inicio_resumen(), public.dismiss_home_item(text, uuid, text),
  public.restore_home_item(text, uuid), public.home_dismissed_items(text, integer, integer) to authenticated;
