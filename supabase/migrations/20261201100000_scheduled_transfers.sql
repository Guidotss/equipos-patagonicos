alter table public.payment_instruments drop constraint payment_instrument_status;

alter table public.payment_instruments add constraint payment_instrument_status check (
  (kind in ('cash', 'withholding') and status in ('confirmed', 'voided')
    and (status <> 'confirmed' or settled_on is not null))
  or (kind = 'transfer' and status in ('pending', 'confirmed', 'voided')
    and (status <> 'confirmed' or settled_on is not null)
    and (status <> 'pending' or (due_on is not null and settled_on is null)))
  or (kind = 'check' and status in ('pending', 'cleared', 'rejected', 'voided')
    and (status <> 'cleared' or settled_on is not null))
  or (kind = 'legacy_unidentified' and status in ('legacy_recognized', 'legacy_unclassified', 'voided')
    and received_on is null and due_on is null and settled_on is null)
);

-- Conserva el nombre de columna existente y reserva también transferencias programadas.
create or replace view public.v_financial_ledger with (security_invoker = true) as
select a.id as allocation_id, i.id as instrument_id, op.id as op_id, op.cliente_id,
  a.invoice_id, a.budget_id, a.amount,
  case when op.deleted_at is null and ((i.kind in ('cash', 'transfer') and i.status = 'confirmed')
    or (i.kind = 'check' and i.status = 'cleared')) then a.amount else 0 end as credited_money,
  case when op.deleted_at is null and i.kind = 'withholding' and i.status = 'confirmed'
    then a.amount else 0 end as withheld_amount,
  case when op.deleted_at is null and i.status = 'legacy_recognized'
    then a.amount else 0 end as legacy_settled_amount,
  case when op.deleted_at is null and i.kind in ('check', 'transfer') and i.status = 'pending'
    then a.amount else 0 end as pending_check_amount
from public.payment_allocations a
join public.payment_instruments i on i.id = a.instrument_id
join public.documentos op on op.id = i.op_id;

create or replace function private.write_payment_instruments(document_id uuid, entries jsonb)
returns uuid[] language plpgsql set search_path = '' as $$
declare entry jsonb; instrument_id uuid; existing public.payment_instruments%rowtype; retained uuid[] := '{}';
  instrument_amount numeric; received_on date; due_on date; settled_on date; instrument_kind text; instrument_status text;
begin
  if not exists(select 1 from public.documentos where id = document_id and tipo = 'orden_pago') then
    raise exception 'Solo una orden de pago admite medios' using errcode = 'P0001'; end if;
  if jsonb_typeof(entries) is distinct from 'array' then raise exception 'Los medios deben ser una lista' using errcode = 'P0001'; end if;
  for entry in select * from jsonb_array_elements(entries) loop
    perform private.validate_finance_object(entry, array['id', 'kind', 'status', 'amount', 'receivedOn', 'dueOn', 'settledOn', 'reference', 'bank']);
    instrument_id := private.financial_uuid(entry -> 'id');
    if instrument_id = any(retained) then raise exception 'Medio de pago repetido' using errcode = 'P0001'; end if;
    select * into existing from public.payment_instruments where id = instrument_id;
    if existing.id is not null and existing.op_id <> document_id then raise exception 'El medio pertenece a otra orden de pago' using errcode = 'P0001'; end if;
    instrument_amount := private.financial_decimal(entry -> 'amount');
    instrument_kind := entry ->> 'kind'; instrument_status := entry ->> 'status';
    if jsonb_typeof(entry -> 'kind') is distinct from 'string' or jsonb_typeof(entry -> 'status') is distinct from 'string'
      or not ((instrument_kind in ('cash', 'withholding') and instrument_status in ('confirmed', 'voided'))
        or (instrument_kind = 'transfer' and instrument_status in ('pending', 'confirmed', 'voided'))
        or (instrument_kind = 'check' and instrument_status in ('pending', 'cleared', 'rejected', 'voided'))
        or (instrument_kind = 'legacy_unidentified' and instrument_status in ('legacy_recognized', 'legacy_unclassified', 'voided'))) then
      raise exception 'Medio o estado de pago inválido' using errcode = 'P0001';
    end if;
    if instrument_kind = 'legacy_unidentified' and (existing.id is null or existing.kind <> instrument_kind
      or existing.amount <> instrument_amount or (instrument_status = 'legacy_recognized' and existing.status <> instrument_status)) then
      raise exception 'No se pueden crear ni aumentar cobros heredados sin identificar' using errcode = 'P0001';
    end if;
    received_on := private.financial_date(entry -> 'receivedOn'); due_on := private.financial_date(entry -> 'dueOn');
    settled_on := private.financial_date(entry -> 'settledOn');
    if instrument_kind = 'transfer' and instrument_status = 'pending' and due_on is null then
      raise exception 'Indicá la fecha programada de la transferencia' using errcode = 'P0001'; end if;
    if instrument_status in ('confirmed', 'cleared') and settled_on is null then
      raise exception 'Indicá la fecha efectiva de cobro' using errcode = 'P0001'; end if;
    if settled_on > private.hoy_argentina() or (instrument_status in ('pending', 'rejected') and settled_on is not null)
      or (instrument_kind = 'legacy_unidentified' and (received_on is not null or due_on is not null or settled_on is not null)) then
      raise exception 'La fecha efectiva de cobro no es válida para ese estado' using errcode = 'P0001'; end if;
    if jsonb_typeof(entry -> 'reference') is distinct from 'string' or jsonb_typeof(entry -> 'bank') is distinct from 'string'
      or char_length(entry ->> 'reference') > 200 or char_length(entry ->> 'bank') > 200 then
      raise exception 'La referencia y el banco deben ser textos de hasta 200 caracteres' using errcode = 'P0001'; end if;
    insert into public.payment_instruments(id, op_id, kind, status, amount, received_on, due_on, settled_on, reference, bank)
    values(instrument_id, document_id, instrument_kind, instrument_status, instrument_amount, received_on, due_on, settled_on,
      entry ->> 'reference', entry ->> 'bank')
    on conflict(id) do update set kind = excluded.kind, status = excluded.status, amount = excluded.amount,
      received_on = excluded.received_on, due_on = excluded.due_on, settled_on = excluded.settled_on,
      reference = excluded.reference, bank = excluded.bank, updated_at = now()
      where public.payment_instruments.op_id = document_id;
    if not found then raise exception 'El medio pertenece a otra orden de pago' using errcode = 'P0001'; end if;
    retained := array_append(retained, instrument_id);
  end loop;
  return retained;
end;
$$;

-- Cambia el estado de un medio de cobro.
create or replace function public.change_payment_instrument_status(
  p_op_id uuid,
  p_instrument_id uuid,
  p_expected_version bigint,
  p_status text,
  p_settled_on date default null,
  p_reason text default ''
) returns jsonb language plpgsql security definer
set search_path = '' as $$
declare document public.documentos %rowtype;
instrument public.payment_instruments %rowtype;
previous jsonb;
begin perform private.exigir_usuario_activo();
select * into document
from public.documentos
where id = p_op_id;
perform private.lock_financial_client(document.cliente_id);
perform private.lock_financial_rows(document.cliente_id);
select * into document
from public.documentos
where id = p_op_id
  and tipo = 'orden_pago'
  and deleted_at is null;
if document.id is null then raise exception 'La orden de pago no existe o está anulada' using errcode = 'P0001';
end if;
perform private.require_financial_version(
  document.financial_version,
  to_jsonb(p_expected_version)
);
select * into instrument
from public.payment_instruments
where id = p_instrument_id
  and op_id = p_op_id;
if instrument.id is null then raise exception 'El medio no pertenece a esta orden de pago' using errcode = 'P0001';
end if;
if p_status is null
or not (
  (
    instrument.kind in ('cash', 'withholding')
    and p_status in ('confirmed', 'voided')
  )
  or (
    instrument.kind = 'transfer'
    and p_status in ('pending', 'confirmed', 'voided')
  )
  or (
    instrument.kind = 'check'
    and p_status in ('pending', 'cleared', 'rejected', 'voided')
  )
  or (
    instrument.kind = 'legacy_unidentified'
    and p_status = instrument.status
  )
) then raise exception 'Transición inválida. Clasificá el medio heredado con sus datos y un motivo' using errcode = 'P0001';
end if;
if (
  p_status in ('confirmed', 'cleared')
  and p_settled_on is null
)
or p_settled_on > private.hoy_argentina()
or (
  p_status in ('pending', 'rejected')
  and p_settled_on is not null
) then raise exception 'Indicá una fecha efectiva de cobro válida, que no sea futura' using errcode = 'P0001';
end if;
if char_length(p_reason) > 2000 then raise exception 'El motivo puede tener hasta 2000 caracteres' using errcode = 'P0001';
end if;
previous := private.financial_snapshot(p_op_id);
update public.payment_instruments
set status = p_status,
  settled_on = p_settled_on,
  updated_at = now()
where id = p_instrument_id;
perform private.require_correction_reason(
  previous,
  private.financial_snapshot(p_op_id),
  p_reason
);
perform private.validate_payment_destination_changes(p_op_id, previous);
perform private.validate_financial_client(document.cliente_id);
perform private.synchronize_payment_projection(p_op_id);
perform private.append_financial_event(
  p_op_id,
  previous,
  'instrument_status_changed',
  p_reason
);
return jsonb_build_object(
  'financialVersion',
  (
    select financial_version
    from public.documentos
    where id = p_op_id
  )
);
end;
$$;

create or replace function private.financial_ledger(client_id uuid)
returns table (allocation_id uuid, instrument_id uuid, op_id uuid, invoice_id uuid, budget_id uuid,
  amount numeric, money numeric, withholding numeric, legacy_applied numeric, reserved numeric)
language sql stable set search_path = '' as $$
  select a.id, i.id, op.id, a.invoice_id, a.budget_id, a.amount,
    case when op.deleted_at is null and ((i.kind in ('cash', 'transfer') and i.status = 'confirmed')
      or (i.kind = 'check' and i.status = 'cleared')) then a.amount else 0 end,
    case when op.deleted_at is null and i.kind = 'withholding' and i.status = 'confirmed' then a.amount else 0 end,
    case when op.deleted_at is null and i.status = 'legacy_recognized' then a.amount else 0 end,
    case when op.deleted_at is null and i.kind in ('check', 'transfer') and i.status = 'pending' then a.amount else 0 end
  from public.payment_allocations a join public.payment_instruments i on i.id = a.instrument_id
  join public.documentos op on op.id = i.op_id where op.cliente_id = client_id;
$$;
