import type { DocumentContext } from '@/lib/documents/screens'
import type {
  DocumentFinance,
  PaymentAllocation,
  PaymentInstrument,
} from '@/lib/finance/contracts'
import { parseAmountCents, parseDecimalCents } from '@/lib/finance/amounts'

const ZERO = BigInt(0)
const reserves = (instrument: PaymentInstrument) =>
  ['confirmed', 'cleared', 'pending', 'legacy_recognized'].includes(
    instrument.status,
  )
const workKey = (invoiceId: string, budgetId: string) =>
  `${invoiceId}:${budgetId}`

const min = (a: bigint, b: bigint) => (a < b ? a : b)

/** Saldo de una factura para un trabajo, una sola vez por par aunque varios destinos la usen. */
export type PaymentInvoiceBalance = {
  invoiceId: string
  budgetId: string
  /** Lo que la factura tenía para cobrar en ese trabajo sin contar esta orden. */
  available: bigint
  /** Lo que los destinos de esta orden le aplican (también lo reservado por acreditar). */
  applied: bigint
  /**
   * La parte de `applied` que está por acreditar: ya ocupa lugar en la factura, pero su saldo (el de la ficha y el de
   * Inicio) baja recién cuando se acredita.
   */
  pending: bigint
  /** Lo que le queda después de esta orden; negativo si los destinos se pasan. */
  remaining: bigint
}

/**
 * Cuentas de las facturas para la orden que se edita. Devuelve la reserva propia persistida antes de evaluar el
 * borrador actual: `available` no depende de los destinos del borrador (es el mismo en todas las filas), `remaining`
 * los descuenta a todos y `capacity` es lo que puede llevar una fila (lo que queda más lo que ya lleva ella).
 */
export function paymentInvoiceLedger(
  context: DocumentContext,
  persistedIds: Set<string>,
  draft: DocumentFinance,
) {
  const global = new Map<string, bigint>()
  const work = new Map<string, bigint>()
  const add = (map: Map<string, bigint>, key: string, value: bigint) =>
    map.set(key, (map.get(key) ?? ZERO) + value)
  for (const invoice of context.facturas) {
    if (invoice.id)
      global.set(
        invoice.id,
        parseDecimalCents(invoice.exact_available ?? '0') ?? ZERO,
      )
  }
  for (const document of context.documentos) {
    const entry = context.financeByDocument[document.id]
    if (!entry || document.deleted_at) continue
    if (document.tipo === 'factura')
      for (const row of entry.invoiceAllocations) {
        if (row.budgetId)
          add(
            work,
            workKey(document.id, row.budgetId),
            (parseDecimalCents(row.amount) ?? ZERO) -
              (parseDecimalCents(row.historicalSettledAmount) ?? ZERO),
          )
      }
    if (document.tipo !== 'orden_pago') continue
    const reserved = new Set(
      entry.paymentInstruments.filter(reserves).map((item) => item.id),
    )
    for (const row of entry.paymentAllocations) {
      if (!row.invoiceId || !reserved.has(row.instrumentId)) continue
      const amount = parseDecimalCents(row.amount) ?? ZERO
      if (persistedIds.has(row.instrumentId)) add(global, row.invoiceId, amount)
      else if (row.budgetId)
        add(work, workKey(row.invoiceId, row.budgetId), -amount)
    }
  }
  const draftReserved = new Set(
    draft.paymentInstruments.filter(reserves).map((item) => item.id),
  )
  const draftPending = new Set(
    draft.paymentInstruments
      .filter((item) => item.status === 'pending')
      .map((item) => item.id),
  )
  const allocated = new Map<string, bigint>()
  const allocatedWork = new Map<string, bigint>()
  const pendingWork = new Map<string, bigint>()
  for (const row of draft.paymentAllocations) {
    if (!row.invoiceId || !draftReserved.has(row.instrumentId)) continue
    const amount = parseAmountCents(row.amount) ?? ZERO
    add(allocated, row.invoiceId, amount)
    if (row.budgetId) {
      add(allocatedWork, workKey(row.invoiceId, row.budgetId), amount)
      if (draftPending.has(row.instrumentId))
        add(pendingWork, workKey(row.invoiceId, row.budgetId), amount)
    }
  }
  const available = (invoiceId: string, budgetId: string) =>
    min(
      global.get(invoiceId) ?? ZERO,
      work.get(workKey(invoiceId, budgetId)) ?? ZERO,
    )
  const remaining = (invoiceId: string, budgetId: string) =>
    min(
      (global.get(invoiceId) ?? ZERO) - (allocated.get(invoiceId) ?? ZERO),
      (work.get(workKey(invoiceId, budgetId)) ?? ZERO) -
        (allocatedWork.get(workKey(invoiceId, budgetId)) ?? ZERO),
    )
  const capacity = (invoiceId: string, row: PaymentAllocation) => {
    if (!row.budgetId) return ZERO
    const own =
      row.invoiceId === invoiceId && draftReserved.has(row.instrumentId)
        ? (parseAmountCents(row.amount) ?? ZERO)
        : ZERO
    return remaining(invoiceId, row.budgetId) + own
  }
  const balances = (): PaymentInvoiceBalance[] => {
    const seen = new Set<string>()
    return draft.paymentAllocations.flatMap(({ invoiceId, budgetId }) => {
      if (!invoiceId || !budgetId || seen.has(workKey(invoiceId, budgetId)))
        return []
      seen.add(workKey(invoiceId, budgetId))
      return [
        {
          invoiceId,
          budgetId,
          available: available(invoiceId, budgetId),
          applied: allocatedWork.get(workKey(invoiceId, budgetId)) ?? ZERO,
          pending: pendingWork.get(workKey(invoiceId, budgetId)) ?? ZERO,
          remaining: remaining(invoiceId, budgetId),
        },
      ]
    })
  }
  return { available, capacity, balances }
}

/** Lo que puede llevar cada fila de destino de una factura (ver paymentInvoiceLedger). */
export function paymentInvoiceCapacity(
  context: DocumentContext,
  persistedIds: Set<string>,
  draft: DocumentFinance,
) {
  return paymentInvoiceLedger(context, persistedIds, draft).capacity
}
