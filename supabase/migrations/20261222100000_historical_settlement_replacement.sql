-- El cobro histórico se reemplaza con lo que las OP identifican: no se suma dos veces ni ocupa lugar en la factura.
-- facturas_historicas.cobrado e invoice_allocations.historical_settled_amount no cambian: siguen siendo la constancia
-- protegida de la carga histórica. Las vistas derivan la parte que todavía cuenta como cobrada.
begin;

lock table public.documentos, public.invoice_allocations, public.payment_instruments, public.payment_allocations,
  public.facturas_historicas, public.cotizaciones in share row exclusive mode;

-- Instantáneas previas, como texto: lo que no tiene una OP sobre su parte histórica tiene que quedar idéntico.
create temporary table historical_before_invoices on commit drop as
  select id, monto::text, cobrado::text, saldo::text, estado_cobro, legacy_settled_amount::text from public.v_facturas;
create temporary table historical_before_budgets on commit drop as
  select id, facturado::text, saldo::text, credited_money::text, withheld_amount::text, legacy_settled_amount::text,
    unapplied_advances::text, pending_check_amount::text, assigned_balance::text, balance_determinate,
    linked_unallocated_invoice_count, linked_unallocated_invoice_amount::text, paid_in_full, display_status
  from public.v_presupuestos;

-- Cobro histórico efectivo por (factura, trabajo). Se agrupa antes de restar: un trabajo puede tener varias filas en
-- la misma factura (una por grúa) y lo identificado se descuenta una sola vez. Lo identificado es todo lo que el
-- ledger cuenta como aplicado o reservado; una OP anulada o un medio anulado o rechazado no cuentan, así que el cobro
-- histórico vuelve solo.
create view private.invoice_historical_settlements with (security_invoker = true) as
with shares as (
  select a.invoice_id, a.budget_id, sum(a.amount) as amount,
    sum(a.historical_settled_amount) as historical_settled_amount
  from public.invoice_allocations a
  group by a.invoice_id, a.budget_id
), identified as (
  select l.invoice_id, l.budget_id,
    sum(l.credited_money + l.withheld_amount + l.legacy_settled_amount + l.pending_check_amount) as amount
  from public.v_financial_ledger l
  where l.invoice_id is not null
  group by l.invoice_id, l.budget_id
)
select s.invoice_id, s.budget_id, s.amount, s.historical_settled_amount,
  coalesce(i.amount, 0.00) as identified_amount,
  greatest(s.historical_settled_amount - coalesce(i.amount, 0.00), 0.00) as effective_historical_amount
from shares s
left join identified i on i.invoice_id = s.invoice_id and i.budget_id is not distinct from s.budget_id;

-- Como private.home_queue_items: las vistas públicas son security_invoker y quien las consulta lee esta con su RLS.
revoke all on private.invoice_historical_settlements from public, anon, authenticated;
grant select on private.invoice_historical_settlements to authenticated, service_role;

comment on view private.invoice_historical_settlements is
  'Cobro histórico por factura y trabajo. effective_historical_amount es la parte que sigue contando como cobrada: '
  'lo que las OP vigentes aplican o reservan en ese par lo reemplaza, no se suma.';

-- La parte histórica ya no ocupa lugar: lo identificado no puede superar la factura ni la parte de cada trabajo.
create or replace function private.validate_financial_client(client_id uuid)
returns void language plpgsql set search_path = '' as $$
begin
  if exists (select 1 from public.documentos d left join public.invoice_allocations a on a.invoice_id = d.id
    left join public.facturas_historicas h on h.factura_id = d.id
    where d.cliente_id = client_id and d.tipo = 'factura'
    group by d.id, h.cobrado having coalesce(sum(a.amount), 0) <> d.monto
      or coalesce(sum(a.historical_settled_amount), 0) <> coalesce(h.cobrado, 0)) then
    raise exception 'La distribución y el cobro histórico deben coincidir exactamente con la factura' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.invoice_allocations a join public.documentos d on d.id = a.invoice_id
    where d.cliente_id = client_id and d.tipo <> 'factura') then
    raise exception 'La distribución requiere una factura' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.documentos d left join public.payment_instruments i on i.op_id = d.id and i.status <> 'voided'
    where d.cliente_id = client_id and d.tipo = 'orden_pago' group by d.id having coalesce(sum(i.amount), 0) <> d.monto) then
    raise exception 'Los medios no anulados deben sumar el importe de la orden de pago' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.payment_instruments i join public.documentos d on d.id = i.op_id
    left join public.payment_allocations a on a.instrument_id = i.id where d.cliente_id = client_id
    group by i.id, d.tipo having d.tipo <> 'orden_pago' or coalesce(sum(a.amount), 0) > i.amount
      or (i.status = 'legacy_unclassified' and count(a.id) > 0)) then
    raise exception 'Las aplicaciones superan el medio o requieren clasificar el importe heredado' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.payment_instruments i join public.documentos d on d.id = i.op_id
    where d.cliente_id = client_id and i.settled_on > private.hoy_argentina()) then
    raise exception 'La fecha efectiva de cobro no puede estar en el futuro' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.payment_allocations a join public.payment_instruments i on i.id = a.instrument_id
    join public.documentos op on op.id = i.op_id left join public.documentos f on f.id = a.invoice_id
    where op.cliente_id = client_id and a.invoice_id is not null and
      (f.tipo <> 'factura' or f.tipo_comprobante = 'NC' or f.cliente_id <> client_id)) then
    raise exception 'La aplicación requiere una factura del mismo cliente que no sea nota de crédito' using errcode = 'P0001';
  end if;
  -- El cobro histórico no se suma: lo que aplican o reservan las OP lo reemplaza (private.invoice_historical_settlements).
  if exists (select 1 from public.documentos f
    left join lateral (select sum(l.money + l.withholding + l.legacy_applied + l.reserved) as applied
      from private.financial_ledger(client_id) l where l.invoice_id = f.id) totals on true
    where f.cliente_id = client_id and f.tipo = 'factura' and f.deleted_at is null
      and coalesce(totals.applied, 0) > f.monto) then
    raise exception 'El cobro y las reservas superan el monto de la factura' using errcode = 'P0001';
  end if;
  -- Los importes sin distribución heredada se conservan; nunca se reparten automáticamente.
  if exists (select 1 from public.documentos f join lateral (
      select l.budget_id, sum(l.money + l.withholding + l.legacy_applied + l.reserved) as applied
      from private.financial_ledger(client_id) l where l.invoice_id = f.id and l.budget_id is not null group by l.budget_id
    ) totals on true left join lateral (select sum(a.amount) as capacity
      from public.invoice_allocations a where a.invoice_id = f.id and a.budget_id = totals.budget_id) billed on true
    where f.cliente_id = client_id and f.deleted_at is null and totals.applied > coalesce(billed.capacity, 0)) then
    raise exception 'La aplicación supera la parte facturada al trabajo' using errcode = 'P0001';
  end if;
end;
$$;
revoke all on function private.validate_financial_client(uuid) from public, anon, authenticated;

-- Mismas columnas y orden; las dos nuevas van al final.
create or replace view public.v_facturas with (security_invoker = true) as
select f.id, f.cliente_id, f.numero, f.fecha, f.fecha_vencimiento, f.tipo_comprobante, f.monto,
  t.credited_money + t.withheld_amount + t.legacy_settled_amount as cobrado,
  case when f.tipo_comprobante = 'NC' then 0
    else f.monto - t.credited_money - t.withheld_amount - t.legacy_settled_amount end as saldo,
  case when f.tipo_comprobante = 'NC' then 'no_aplica'
    when f.monto - t.credited_money - t.withheld_amount - t.legacy_settled_amount <= 0 then 'cobrada'
    when t.credited_money + t.withheld_amount + t.legacy_settled_amount > 0 then 'parcial'
    when f.fecha_vencimiento < (now() at time zone 'America/Argentina/Buenos_Aires')::date then 'vencida'
    else 'pendiente' end as estado_cobro,
  t.credited_money, t.withheld_amount, t.legacy_settled_amount, t.pending_check_amount,
  t.pending_check_amount as reserved_amount,
  case when f.tipo_comprobante = 'NC' then 0
    else f.monto - t.credited_money - t.withheld_amount - t.legacy_recognized_amount - t.pending_check_amount end as available_amount,
  coalesce(hist.historical_settled_amount, 0.00) as historical_settled_amount,
  coalesce(hist.effective_historical_amount, 0.00) as effective_historical_amount
from public.documentos f
left join lateral (
  select sum(r.historical_settled_amount) as historical_settled_amount,
    sum(r.effective_historical_amount) as effective_historical_amount,
    -- Nulo sin carga histórica, como antes sin fila en facturas_historicas: los importes conservan su texto ('0').
    sum(r.effective_historical_amount) filter (where r.historical_settled_amount > 0) as historical_part
  from private.invoice_historical_settlements r where r.invoice_id = f.id
) hist on true
cross join lateral (
  select coalesce(sum(l.credited_money), 0) as credited_money,
    coalesce(sum(l.withheld_amount), 0) as withheld_amount,
    coalesce(hist.historical_part, 0) + coalesce(sum(l.legacy_settled_amount), 0) as legacy_settled_amount,
    coalesce(sum(l.legacy_settled_amount), 0) as legacy_recognized_amount,
    coalesce(sum(l.pending_check_amount), 0) as pending_check_amount
  from public.v_financial_ledger l where l.invoice_id = f.id
) t
where f.tipo = 'factura' and f.deleted_at is null;

comment on column public.v_facturas.legacy_settled_amount is
  'Cobros anteriores al sistema: la parte del cobro histórico que ninguna OP reemplazó más los cobros heredados reconocidos.';
comment on column public.v_facturas.available_amount is
  'Lo que todavía se puede aplicar o reservar con OP: el monto menos lo que ya aplican o reservan. '
  'El cobro histórico no lo ocupa, porque lo que se aplica lo reemplaza.';
comment on column public.v_facturas.historical_settled_amount is
  'Cobro histórico de la carga original, tal como se importó (protegido; no cambia).';
comment on column public.v_facturas.effective_historical_amount is
  'Parte del cobro histórico que sigue contando como cobrada: lo que las OP aplican o reservan la reemplaza.';

-- Los vínculos dan contexto; solo las distribuciones atribuyen dinero a un trabajo.
create or replace view public.v_presupuestos with (security_invoker = true) as
with billed as (
  select a.budget_id, sum(a.amount) as amount
  from public.invoice_allocations a join public.documentos f on f.id = a.invoice_id
  where f.deleted_at is null and f.tipo_comprobante <> 'NC' group by a.budget_id
), historical as (
  select r.budget_id, sum(r.effective_historical_amount) as settled,
    sum(r.effective_historical_amount) filter (where f.deleted_at is not null) as voided_settled
  from private.invoice_historical_settlements r join public.documentos f on f.id = r.invoice_id
  where f.tipo_comprobante <> 'NC' group by r.budget_id
), payments as (
  select l.budget_id, sum(l.credited_money) as credited_money, sum(l.withheld_amount) as withheld_amount,
    sum(l.legacy_settled_amount) as legacy_settled_amount, sum(l.pending_check_amount) as pending_check_amount,
    sum(case when f.id is null or f.deleted_at is not null then
      l.credited_money + l.withheld_amount + l.legacy_settled_amount else 0 end) as unapplied_advances
  from public.v_financial_ledger l left join public.documentos f on f.id = l.invoice_id
  group by l.budget_id
), unallocated_invoices as (
  -- Partes sin trabajo de las facturas vinculadas a cada presupuesto, en una sola pasada. De una factura anulada queda
  -- solo el cobro histórico que ninguna OP reemplazó.
  select dp.cotizacion_id as budget_id, count(distinct r.invoice_id) as invoice_count,
    sum(case when f.deleted_at is null then r.amount else r.effective_historical_amount end) as invoice_amount
  from private.invoice_historical_settlements r join public.documentos f on f.id = r.invoice_id
  join public.documento_presupuestos dp on dp.documento_id = r.invoice_id
  where r.budget_id is null and (f.deleted_at is null or r.effective_historical_amount > 0) and f.tipo_comprobante <> 'NC'
  group by dp.cotizacion_id
)
select c.id, c.numero, c.origen, c.formato, c.fecha, c.fecha_aprobacion, c.asunto, c.cliente_id,
  cl.razon_social as cliente_razon_social, c.presupuesto_estado, c.presupuesto_motivo, c.fecha_proxima_actualizacion,
  coalesce(d.ordenes_compra, 0) as ordenes_compra, coalesce(d.remitos, 0) as remitos,
  coalesce(d.facturas, 0) as facturas, coalesce(d.ordenes_pago, 0) as ordenes_pago,
  coalesce(d.remitos_sin_factura, 0) as remitos_sin_factura,
  coalesce(b.amount, 0) as facturado,
  case when w.invoice_count + w.payment_count + w.instrument_count = 0 then t.assigned_balance end as saldo,
  coalesce(p.credited_money, 0) as credited_money, coalesce(p.withheld_amount, 0) as withheld_amount,
  coalesce(h.settled, 0) + coalesce(p.legacy_settled_amount, 0) as legacy_settled_amount,
  coalesce(p.unapplied_advances, 0) + coalesce(h.voided_settled, 0) as unapplied_advances,
  coalesce(p.pending_check_amount, 0) as pending_check_amount,
  t.assigned_balance,
  w.invoice_count + w.payment_count + w.instrument_count = 0 as balance_determinate,
  w.invoice_count as linked_unallocated_invoice_count, w.invoice_amount as linked_unallocated_invoice_amount,
  w.payment_count as linked_unallocated_payment_count, w.payment_amount as linked_unallocated_payment_amount,
  w.instrument_count as linked_unallocated_instrument_count, w.instrument_amount as linked_unallocated_instrument_amount,
  w.recognized_amount as linked_unallocated_recognized_amount,
  w.unclassified_amount as linked_unclassified_instrument_amount,
  completion.paid_in_full,
  case
    when c.presupuesto_estado = 'anulado' then 'anulado'
    when c.presupuesto_estado = 'finalizado' or completion.paid_in_full then 'finalizado'
    else c.presupuesto_estado
  end as display_status
from public.cotizaciones c join public.clientes cl on cl.id = c.cliente_id
left join billed b on b.budget_id = c.id
left join historical h on h.budget_id = c.id
left join payments p on p.budget_id = c.id
left join unallocated_invoices u on u.budget_id = c.id
cross join lateral (
  select coalesce(b.amount, 0) - coalesce(h.settled, 0) - coalesce(p.credited_money, 0)
    - coalesce(p.withheld_amount, 0) - coalesce(p.legacy_settled_amount, 0) as assigned_balance
) t
left join lateral (
  select count(*) filter (where doc.tipo = 'orden_compra') as ordenes_compra,
    count(*) filter (where doc.tipo = 'remito') as remitos,
    count(*) filter (where doc.tipo = 'factura') as facturas,
    count(*) filter (where doc.tipo = 'orden_pago') as ordenes_pago,
    count(*) filter (where doc.tipo = 'remito' and not exists (
      select 1 from public.documentos f where f.id = doc.factura_id and f.deleted_at is null
    )) as remitos_sin_factura
  from public.documento_presupuestos dp join public.documentos doc on doc.id = dp.documento_id and doc.deleted_at is null
  where dp.cotizacion_id = c.id
) d on true
cross join lateral (
  select
    coalesce(u.invoice_count, 0) as invoice_count,
    coalesce(u.invoice_amount, 0) as invoice_amount,
    (select count(*) from public.v_financial_ledger l where l.budget_id is null
      and l.credited_money + l.withheld_amount + l.legacy_settled_amount + l.pending_check_amount > 0
      and exists(select 1 from public.documento_presupuestos dp where dp.cotizacion_id = c.id
        and dp.documento_id in (l.op_id, l.invoice_id))) as payment_count,
    (select coalesce(sum(l.credited_money + l.withheld_amount + l.legacy_settled_amount + l.pending_check_amount), 0)
      from public.v_financial_ledger l where l.budget_id is null
      and exists(select 1 from public.documento_presupuestos dp where dp.cotizacion_id = c.id
        and dp.documento_id in (l.op_id, l.invoice_id))) as payment_amount,
    (select count(*) from public.v_payment_instrument_balances i
      where i.unresolved_relevant and i.unallocated_amount > 0
        and exists(select 1 from public.documento_presupuestos dp where dp.cotizacion_id = c.id and dp.documento_id = i.op_id)) as instrument_count,
    (select coalesce(sum(i.unallocated_amount), 0) from public.v_payment_instrument_balances i
      where i.unresolved_relevant and i.unallocated_amount > 0
        and exists(select 1 from public.documento_presupuestos dp where dp.cotizacion_id = c.id and dp.documento_id = i.op_id)) as instrument_amount,
    (select coalesce(sum(i.unallocated_amount), 0) from public.v_payment_instrument_balances i
      where i.recognized and i.unallocated_amount > 0
        and exists(select 1 from public.documento_presupuestos dp where dp.cotizacion_id = c.id and dp.documento_id = i.op_id)) as recognized_amount,
    (select coalesce(sum(i.unallocated_amount), 0) from public.v_payment_instrument_balances i
      where i.unresolved_relevant and i.status = 'legacy_unclassified' and i.unallocated_amount > 0
        and exists(select 1 from public.documento_presupuestos dp where dp.cotizacion_id = c.id and dp.documento_id = i.op_id)) as unclassified_amount
) w
cross join lateral (
  -- Los anticipos son crédito del trabajo, pero no cancelan facturas hasta su aplicación.
  select coalesce(b.amount, 0) > 0
    and w.invoice_count + w.payment_count + w.instrument_count = 0
    and t.assigned_balance + coalesce(p.unapplied_advances, 0) + coalesce(h.voided_settled, 0) <= 0
    and coalesce(p.pending_check_amount, 0) = 0
    and coalesce(d.remitos_sin_factura, 0) = 0 as paid_in_full
) completion
where c.estado = 'aprobada';

comment on column public.v_presupuestos.legacy_settled_amount is
  'Cobros anteriores al sistema: la parte del cobro histórico que ninguna OP reemplazó más los cobros heredados reconocidos.';
comment on column public.invoice_allocations.historical_settled_amount is
  'Copia protegida del cobro histórico de la carga original; no se modifica. Lo que las OP aplican o reservan en la '
  'misma factura y trabajo lo reemplaza en las vistas (private.invoice_historical_settlements): nunca se suma dos veces.';

-- Darle destino a la plata que no lo tenía no corrige nada: no pide motivo. Un medio que ya cuenta pide motivo si cambia
-- (como antes, sin contar referencia, banco ni fechas de recepción y vencimiento) o si un destino guardado suyo se quita,
-- se redirige o se achica. Un destino guardado sigue siendo la misma fila (write_payment_allocations conserva el id que
-- manda el formulario) con el mismo medio, trabajo, factura y origen, y un importe igual o mayor; las filas nuevas solo
-- agregan destino. La regla del cobro histórico de las facturas no cambia.
create or replace function private.require_correction_reason(previous jsonb, current_state jsonb, reason text)
returns void language plpgsql set search_path = '' as $$
declare instrument jsonb; current_instrument jsonb;
begin
  if previous -> 'invoiceAllocations' is distinct from current_state -> 'invoiceAllocations'
    and exists(select 1 from jsonb_array_elements(previous -> 'invoiceAllocations') a
      where (a ->> 'historical_settled_amount')::numeric > 0)
    and coalesce(btrim(reason), '') = '' then
    raise exception 'Indicá el motivo para corregir la atribución del cobro histórico' using errcode = 'P0001';
  end if;
  for instrument in select * from jsonb_array_elements(previous -> 'paymentInstruments') loop
    if instrument ->> 'status' not in ('confirmed', 'cleared', 'legacy_recognized') and instrument ->> 'kind' <> 'legacy_unidentified' then continue; end if;
    select value into current_instrument from jsonb_array_elements(current_state -> 'paymentInstruments')
      where value ->> 'id' = instrument ->> 'id';
    if (instrument - 'reference' - 'bank' - 'received_on' - 'due_on') is distinct from
        (current_instrument - 'reference' - 'bank' - 'received_on' - 'due_on')
      or exists(select 1 from jsonb_array_elements(previous -> 'paymentAllocations') saved
        where saved ->> 'instrument_id' = instrument ->> 'id'
          and not exists(select 1 from jsonb_array_elements(current_state -> 'paymentAllocations') kept
            where kept ->> 'id' = saved ->> 'id' and (kept - 'amount') = (saved - 'amount')
              and (kept ->> 'amount')::numeric >= (saved ->> 'amount')::numeric)) then
      if coalesce(btrim(reason), '') = '' then
        raise exception 'Indicá el motivo de la corrección del cobro o su destino' using errcode = 'P0001';
      end if;
    end if;
  end loop;
end;
$$;
revoke all on function private.require_correction_reason(jsonb, jsonb, text) from public, anon, authenticated;

-- Sin una OP sobre una parte histórica, ningún saldo, cobro ni estado visible cambia.
do $$
begin
  if exists (
    with affected as (
      select distinct r.invoice_id from private.invoice_historical_settlements r
      where r.historical_settled_amount > 0 and r.identified_amount > 0
    ), kept_before as (
      select * from historical_before_invoices b where b.id not in (select invoice_id from affected)
    ), kept_after as (
      select id, monto::text, cobrado::text, saldo::text, estado_cobro, legacy_settled_amount::text from public.v_facturas
      where id not in (select invoice_id from affected)
    )
    (select * from kept_before except select * from kept_after)
    union all
    (select * from kept_after except select * from kept_before)
  ) then
    raise exception 'El reemplazo del cobro histórico alteró facturas sin OP sobre su parte histórica';
  end if;
  if exists (
    with affected as (
      select distinct r.invoice_id from private.invoice_historical_settlements r
      where r.historical_settled_amount > 0 and r.identified_amount > 0
    ), touched as (
      select a.budget_id as id from public.invoice_allocations a
      where a.invoice_id in (select invoice_id from affected) and a.budget_id is not null
      union
      select dp.cotizacion_id from public.documento_presupuestos dp
      where dp.documento_id in (select invoice_id from affected)
    ), kept_before as (
      select * from historical_before_budgets b where b.id not in (select id from touched)
    ), kept_after as (
      select id, facturado::text, saldo::text, credited_money::text, withheld_amount::text, legacy_settled_amount::text,
        unapplied_advances::text, pending_check_amount::text, assigned_balance::text, balance_determinate,
        linked_unallocated_invoice_count, linked_unallocated_invoice_amount::text, paid_in_full, display_status
      from public.v_presupuestos where id not in (select id from touched)
    )
    (select * from kept_before except select * from kept_after)
    union all
    (select * from kept_after except select * from kept_before)
  ) then
    raise exception 'El reemplazo del cobro histórico alteró presupuestos sin OP sobre una parte histórica';
  end if;
end;
$$;

commit;
