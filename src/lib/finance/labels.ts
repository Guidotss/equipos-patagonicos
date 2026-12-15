import type { PaymentInstrument } from './contracts'

/** Nombres de los medios de pago; los mismos en la ficha del presupuesto y en el formulario de la orden. */
export const PAYMENT_KIND_LABELS: Record<PaymentInstrument['kind'], string> = {
  cash: 'Efectivo',
  transfer: 'Transferencia',
  check: 'Cheque',
  withholding: 'Retención',
  legacy_unidentified: 'Cobro anterior al sistema',
}

const STATUS_LABELS: Record<PaymentInstrument['status'], string> = {
  confirmed: 'Acreditado',
  pending: 'Por acreditar',
  cleared: 'Acreditado',
  rejected: 'Rechazado',
  voided: 'Anulado',
  legacy_recognized: 'Reconocido',
  legacy_unclassified: 'Sin clasificar',
}

/** El dinero cobrado queda «Acreditado» (efectivo, transferencia o cheque); la retención queda «Confirmada». */
export function paymentStatusLabel(
  kind: PaymentInstrument['kind'],
  status: PaymentInstrument['status'],
): string {
  return kind === 'withholding' && status === 'confirmed'
    ? 'Confirmada'
    : STATUS_LABELS[status]
}

/**
 * Opción del estado en el formulario. En una transferencia nueva se elige cuándo llega: ya acreditada («Inmediata»)
 * o «Programada» (queda por acreditar). Una vez guardada, muestra el estado como en la ficha.
 */
export function paymentStatusOptionLabel(
  kind: PaymentInstrument['kind'],
  status: PaymentInstrument['status'],
  isNew: boolean,
): string {
  if (kind === 'transfer' && isNew && status === 'confirmed') return 'Inmediata'
  if (kind === 'transfer' && isNew && status === 'pending') return 'Programada'
  return paymentStatusLabel(kind, status)
}

/** Rótulo de la fecha en que el medio contó: la de acreditación del dinero o la de la retención. */
export function settledOnLabel(kind: PaymentInstrument['kind']): string {
  return kind === 'withholding'
    ? 'Fecha de la retención'
    : 'Fecha de acreditación'
}

/** Error de una fecha de acreditación vacía, inválida o futura: el mismo texto en la ficha y en el formulario. */
export const SETTLED_ON_DATE_ERROR =
  'Indicá una fecha de acreditación válida, que no sea futura.'
export const WITHHOLDING_DATE_ERROR =
  'Indicá una fecha válida para la retención, que no sea futura.'
