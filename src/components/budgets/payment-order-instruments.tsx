import type { PaymentInstrument } from '@/lib/finance/contracts'
import { PaymentOrderStatus } from './payment-order-status'
import { paymentOrderInstrumentRows } from './payment-order-instruments-model'

export function PaymentOrderInstruments({
  opId,
  financialVersion,
  instruments,
  orderVoided,
}: {
  opId: string
  financialVersion: number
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
            <li
              key={row.id}
              tabIndex={-1}
              data-payment-instrument
              className="min-w-0 break-words"
            >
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
              {row.canManage ? (
                <PaymentOrderStatus
                  opId={opId}
                  instrumentId={row.id}
                  financialVersion={financialVersion}
                />
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-1 text-muted-foreground">Sin medios registrados</p>
      )}
    </section>
  )
}
