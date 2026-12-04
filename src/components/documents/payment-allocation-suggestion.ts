import type { DocumentContext } from '@/lib/documents/screens'
import type {
  DocumentFinance,
  PaymentAllocation,
  PaymentInstrument,
} from '@/lib/finance/contracts'
import { centsToDecimal, parseAmountCents } from '@/lib/finance/amounts'
import { paymentInvoiceCapacity } from './payment-capacity'

type Suggestion =
  | { kind: 'ready'; invoiceId: string; allocations: PaymentAllocation[] }
  | { kind: 'duplicate' }
  | { kind: 'unavailable' }

const allocatableStatuses = new Set(['confirmed', 'cleared', 'pending'])

function fingerprint(instruments: PaymentInstrument[]): string {
  return JSON.stringify(
    instruments
      .filter((instrument) => instrument.status !== 'voided')
      .map((instrument) => {
        const amount = parseAmountCents(instrument.amount)
        return `${instrument.kind}:${amount?.toString() ?? instrument.amount}`
      })
      .sort(),
  )
}

export function suggestPaymentAllocations(
  context: DocumentContext,
  selectedBudgetIds: string[],
  finance: DocumentFinance,
  documentId?: string,
): Suggestion {
  if (selectedBudgetIds.length !== 1 || finance.paymentAllocations.length)
    return { kind: 'unavailable' }

  const instruments = finance.paymentInstruments.filter(
    (instrument) => instrument.status !== 'voided',
  )
  if (
    !instruments.length ||
    instruments.some(
      (instrument) =>
        !allocatableStatuses.has(instrument.status) ||
        instrument.kind === 'legacy_unidentified' ||
        (parseAmountCents(instrument.amount) ?? BigInt(0)) <= BigInt(0),
    )
  )
    return { kind: 'unavailable' }

  const currentFingerprint = fingerprint(instruments)
  if (
    context.documentos.some((document) => {
      if (
        document.id === documentId ||
        document.tipo !== 'orden_pago' ||
        document.deleted_at
      )
        return false
      const other = context.financeByDocument[document.id]
      return (
        other?.paymentInstruments.length > 0 &&
        fingerprint(other.paymentInstruments) === currentFingerprint
      )
    })
  )
    return { kind: 'duplicate' }

  const budgetId = selectedBudgetIds[0]
  const candidates = context.facturas.flatMap((invoice) => {
    if (
      !invoice.id ||
      invoice.tipo_comprobante === 'NC' ||
      !context.financeByDocument[invoice.id]?.invoiceAllocations.some(
        (allocation) => allocation.budgetId === budgetId,
      )
    )
      return []

    const allocations: PaymentAllocation[] = instruments.map((instrument) => ({
      instrumentId: instrument.id,
      budgetId,
      invoiceId: invoice.id!,
      amount: centsToDecimal(parseAmountCents(instrument.amount)!),
    }))
    const capacity = paymentInvoiceCapacity(
      context,
      new Set(instruments.map((instrument) => instrument.id)),
      { ...finance, paymentAllocations: allocations },
    )
    return allocations.every(
      (allocation) =>
        capacity(invoice.id!, allocation) >=
        parseAmountCents(allocation.amount)!,
    )
      ? [{ invoiceId: invoice.id, allocations }]
      : []
  })

  return candidates.length === 1
    ? { kind: 'ready', ...candidates[0] }
    : { kind: 'unavailable' }
}
