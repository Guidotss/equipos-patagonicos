import {
  centsToDecimal,
  formatFinancialAmount,
  parseAmountCents,
} from './amounts'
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

type LabelSource = Pick<
  PaymentInstrument,
  'kind' | 'reference' | 'bank' | 'amount'
>

/** «N° 12345678», sin duplicar el «N°» si la referencia ya lo trae. */
export function checkNumberLabel(reference: string): string {
  return /^(n[°º]|nro\b|#)/i.test(reference) ? reference : `N° ${reference}`
}

/** Importe tal como se ve en la app, o null si todavía no hay uno válido (vacío, incompleto o cero). */
export function instrumentAmountLabel(amount: string): string | null {
  const cents = parseAmountCents(amount)
  return cents && cents > BigInt(0)
    ? formatFinancialAmount(centsToDecimal(cents))
    : null
}

/**
 * Rótulo de un medio de pago: el encabezado de su tarjeta en «Medios de pago» y su opción en «Destino del cobro».
 * Nombra el medio real («Cheque N° 12345678 · Banco Nación · $ 500.000,00», «Retención · $ 100.000,00»); un cheque
 * nuevo sin número es «Cheque nuevo» y, sin importe, el rótulo lleva la posición del medio («medio 2»).
 */
export function paymentInstrumentLabel(
  instrument: LabelSource,
  { isNew, position }: { isNew: boolean; position: number },
): string {
  const reference = instrument.reference.trim()
  const bank = instrument.bank.trim()
  const isCheck = instrument.kind === 'check'
  const name = !isCheck
    ? PAYMENT_KIND_LABELS[instrument.kind]
    : reference
      ? `Cheque ${checkNumberLabel(reference)}`
      : isNew
        ? 'Cheque nuevo'
        : 'Cheque'
  const amount = instrumentAmountLabel(instrument.amount)
  return [name, isCheck ? bank : '', amount ?? `medio ${position}`]
    .filter(Boolean)
    .join(' · ')
}

/**
 * Rótulos de todos los medios de la orden, por id. Si dos medios quedan con el mismo rótulo (dos cheques nuevos del
 * mismo importe), cada uno suma su posición para que no se confundan en «Destino del cobro».
 */
export function paymentInstrumentLabels(
  instruments: (LabelSource & Pick<PaymentInstrument, 'id'>)[],
  persistedIds: ReadonlySet<string>,
): Map<string, string> {
  const labels = instruments.map((instrument, index) =>
    paymentInstrumentLabel(instrument, {
      isNew: !persistedIds.has(instrument.id),
      position: index + 1,
    }),
  )
  const repeated = (label: string) =>
    labels.filter((item) => item === label).length > 1
  return new Map(
    instruments.map((instrument, index) => [
      instrument.id,
      repeated(labels[index])
        ? `${labels[index]} · medio ${index + 1}`
        : labels[index],
    ]),
  )
}
