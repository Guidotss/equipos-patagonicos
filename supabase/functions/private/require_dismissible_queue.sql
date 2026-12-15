-- Valida que la cola de Inicio admita omisiones.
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
