import type { PaymentInstrument } from '@/lib/finance/contracts'
import { formatFinancialAmount } from '@/lib/finance/amounts'
import { formatShortDate } from '@/lib/format/dates'
import { canManageCheck } from './payment-order-status-model'

const kindLabels: Record<PaymentInstrument['kind'], string> = {
  cash: 'Efectivo',
  transfer: 'Transferencia',
  check: 'Cheque',
  withholding: 'Retención',
  legacy_unidentified: 'Medio sin identificar',
}

const statusLabels: Record<PaymentInstrument['status'], string> = {
  confirmed: 'Confirmada',
  pending: 'Pendiente',
  cleared: 'Acreditado',
  rejected: 'Rechazado',
  voided: 'Anulado',
  legacy_recognized: 'Reconocido',
  legacy_unclassified: 'Sin clasificar',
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
        kind: kindLabels[instrument.kind],
        reference: reference || null,
        amount: formatFinancialAmount(instrument.amount),
        receivedDate: instrument.receivedOn
          ? `Recibido ${formatShortDate(instrument.receivedOn)}`
          : null,
        date: instrument.dueOn
          ? `${instrument.kind === 'transfer' ? 'Programada' : 'Vence'} ${formatShortDate(instrument.dueOn)}`
          : null,
        settledDate: instrument.settledOn
          ? `Efectiva ${formatShortDate(instrument.settledOn)}`
          : null,
        status:
          instrument.status === 'confirmed' && instrument.kind === 'cash'
            ? 'Confirmado'
            : statusLabels[instrument.status],
        canManage: canManageCheck(instrument, orderVoided),
      },
    ]
  })
}
