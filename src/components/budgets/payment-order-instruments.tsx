import type { PaymentInstrument } from '@/lib/finance/contracts'
import { formatFinancialAmount } from '@/lib/finance/amounts'
import { formatShortDate } from '@/lib/format/dates'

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
        status: statusLabels[instrument.status],
        canManage:
          !orderVoided &&
          instrument.kind === 'check' &&
          instrument.status === 'pending',
      },
    ]
  })
}

export function PaymentOrderInstruments({
  instruments,
  orderVoided,
}: {
  instruments: PaymentInstrument[]
  orderVoided: boolean
}) {
  const rows = paymentOrderInstrumentRows(instruments, orderVoided)

  return (
    <section
      aria-label="Medios de pago"
      className="min-w-0 flex-1 basis-80 text-sm"
    >
      <h3 className="font-medium">Medios de pago</h3>
      {rows.length ? (
        <ul className="mt-1 space-y-1 text-muted-foreground">
          {rows.map((row) => (
            <li key={row.id} className="min-w-0 break-words">
              {[
                row.kind,
                row.reference,
                row.amount,
                row.receivedDate,
                row.date,
                row.settledDate,
                row.status,
              ]
                .filter(Boolean)
                .join(' · ')}
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-1 text-muted-foreground">Sin medios registrados</p>
      )}
    </section>
  )
}
