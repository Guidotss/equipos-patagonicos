import type { PaymentInstrument } from '@/lib/finance/contracts'
import { Pill, type TonePill } from '@/components/ui/pill'
import { PaymentOrderStatus } from './payment-order-status'
import { paymentOrderInstrumentRows } from './payment-order-instruments-model'

function statusTone(status: string): TonePill {
  if (status === 'Pendiente') return 'aviso'
  if (status === 'Rechazado' || status === 'Anulado') return 'peligro'
  if (status === 'Sin clasificar') return 'neutro'
  return 'exito'
}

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
    <section aria-label="Medios de pago" className="min-w-0 text-sm">
      <div className="flex items-baseline justify-between gap-3 border-b pb-2">
        <h3 className="text-sm font-semibold text-foreground">
          Medios de pago
        </h3>
        <span className="text-xs tabular-nums text-muted-foreground">
          {rows.length} {rows.length === 1 ? 'medio' : 'medios'}
        </span>
      </div>
      {rows.length ? (
        <ul className="divide-y divide-border/70">
          {rows.map((row) => (
            <li
              key={row.id}
              tabIndex={-1}
              data-payment-instrument
              className="min-w-0 py-3 first:pt-3 last:pb-0"
            >
              <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
                <div className="min-w-0">
                  <p className="font-medium text-foreground">{row.kind}</p>
                  {row.reference ? (
                    <p className="break-words text-xs text-muted-foreground">
                      {row.reference}
                    </p>
                  ) : null}
                </div>
                <p className="font-semibold tabular-nums text-foreground">
                  {row.amount}
                </p>
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5">
                <Pill tone={orderVoided ? 'neutro' : statusTone(row.status)}>
                  {row.status}
                </Pill>
                {[row.receivedDate, row.date, row.settledDate]
                  .filter(Boolean)
                  .map((date) => (
                    <span key={date} className="text-xs text-muted-foreground">
                      {date}
                    </span>
                  ))}
              </div>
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
