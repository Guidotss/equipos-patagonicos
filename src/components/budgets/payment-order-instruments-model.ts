import type { TonePill } from '@/components/ui/pill'
import type { PaymentInstrument } from '@/lib/finance/contracts'
import { formatFinancialAmount } from '@/lib/finance/amounts'
import { formatShortDate } from '@/lib/format/dates'
import { PAYMENT_KIND_LABELS, paymentStatusLabel } from '@/lib/finance/labels'
import { canManageCheck } from './payment-order-status-model'

type StatusSource = Pick<PaymentInstrument, 'kind' | 'status' | 'settledOn'>

/** Pastilla corta: con la fecha de acreditación, «Acreditado dd/mm» o, en una retención, «Retenida dd/mm». */
export function paymentInstrumentStatus(instrument: StatusSource): string {
  const withholding = instrument.kind === 'withholding'
  if (
    instrument.settledOn &&
    (instrument.status === 'confirmed' || instrument.status === 'cleared')
  )
    return `${withholding ? 'Retenida' : 'Acreditado'} ${formatShortDate(instrument.settledOn)}`
  return paymentStatusLabel(instrument.kind, instrument.status)
}

function statusTone(status: PaymentInstrument['status']): TonePill {
  if (status === 'pending') return 'aviso'
  if (status === 'rejected' || status === 'voided') return 'peligro'
  if (status === 'legacy_unclassified') return 'neutro'
  return 'exito'
}

export function paymentOrderInstrumentRows(
  instruments: PaymentInstrument[],
  orderVoided: boolean,
) {
  const seenIds = new Set<string>()
  return instruments.flatMap((instrument) => {
    if (seenIds.has(instrument.id)) return []
    seenIds.add(instrument.id)

    const reference = [instrument.bank, instrument.reference]
      .filter(Boolean)
      .join(' · ')

    return [
      {
        id: instrument.id,
        kind: PAYMENT_KIND_LABELS[instrument.kind],
        reference: reference || null,
        amount: formatFinancialAmount(instrument.amount),
        receivedDate: instrument.receivedOn
          ? `Recibido ${formatShortDate(instrument.receivedOn)}`
          : null,
        date: instrument.dueOn
          ? `${instrument.kind === 'transfer' ? 'Programada' : 'Vence'} ${formatShortDate(instrument.dueOn)}`
          : null,
        status: paymentInstrumentStatus(instrument),
        tone: statusTone(instrument.status),
        canManage: canManageCheck(instrument, orderVoided),
      },
    ]
  })
}
