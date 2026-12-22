import { parseAmountCents } from './amounts'
import type { PaymentAllocation, PaymentInstrument } from './contracts'

const REASON_STATUSES = new Set<PaymentInstrument['status']>([
  'confirmed',
  'cleared',
  'legacy_recognized',
])

/**
 * Misma regla que private.require_correction_reason: un medio guardado que ya cuenta (acreditado, retenido o cobro
 * anterior reconocido) o un cobro anterior al sistema pide motivo si cambia, o si se quita, se redirige o se achica
 * un destino que ya tenía guardado. Darle destino a lo que no lo tenía no pide motivo.
 */
export function instrumentChangeRequiresReason(
  instrument: Pick<PaymentInstrument, 'kind' | 'status'>,
): boolean {
  return (
    REASON_STATUSES.has(instrument.status) ||
    instrument.kind === 'legacy_unidentified'
  )
}

/**
 * Un destino guardado se conserva si sigue la misma fila (mismo ID) con el mismo medio, trabajo y factura, y un
 * importe igual o mayor: solo se le agregó destino. Quitarlo, cambiarle el medio, el trabajo o la factura, o bajarle
 * el importe es corregirlo. Las filas nuevas no cuentan: solo agregan destino.
 */
export function keepsSavedDestination(
  saved: PaymentAllocation,
  draft: PaymentAllocation[],
): boolean {
  const savedCents = parseAmountCents(saved.amount)
  if (saved.id === undefined || savedCents === null) return false
  return draft.some((row) => {
    if (row.id !== saved.id) return false
    const cents = parseAmountCents(row.amount)
    return (
      row.instrumentId === saved.instrumentId &&
      (row.budgetId ?? null) === (saved.budgetId ?? null) &&
      (row.invoiceId ?? null) === (saved.invoiceId ?? null) &&
      cents !== null &&
      cents >= savedCents
    )
  })
}
