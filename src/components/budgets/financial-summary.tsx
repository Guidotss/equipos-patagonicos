import Link from 'next/link'
import {
  centsToDecimal,
  formatFinancialAmount,
  parseAggregateCents,
  sumCents,
} from '@/lib/finance/amounts'
import type { Document } from '@/lib/documents/screens'
import type { HistoricalAdvance } from '@/lib/finance/historical-advances'
import {
  historicalDoubleCountText,
  type HistoricalDoubleCount,
} from '@/lib/finance/historical-double-count'
import {
  paymentOrderInstruction,
  unresolvedBalanceText,
  type PaymentOrderHint,
} from '@/lib/budgets/balance'

type FinancialSummaryProps = {
  billed: string
  credited: string
  withheld: string
  legacy: string
  advances: string
  pendingChecks: string
  balance: string | null
  unallocatedPaymentAmount: string
  paymentOnlyUnresolved: boolean
  documents: Document[]
  historicalAdvances?: HistoricalAdvance[]
  /** Qué hacer en cada orden de pago con medios sin asignar (por ID de la orden). */
  paymentOrderHints?: Record<string, PaymentOrderHint>
  /** Pagos sin factura que pueden ser el mismo cobro que una factura de la carga histórica. */
  historicalDoubleCount?: HistoricalDoubleCount | null
}

export function FinancialSummary({
  billed,
  credited,
  withheld,
  legacy,
  advances,
  pendingChecks,
  balance,
  unallocatedPaymentAmount,
  paymentOnlyUnresolved,
  documents,
  historicalAdvances = [],
  paymentOrderHints = {},
  historicalDoubleCount = null,
}: FinancialSummaryProps) {
  const cancelled = centsToDecimal(
    sumCents(
      [credited, withheld, legacy].map((amount) => parseAggregateCents(amount)),
    ),
  )
  const credit = balance?.startsWith('-')
  const unresolved = documents
  return (
    <section
      aria-label="Resumen financiero"
      className="rounded-xl border bg-card p-4 sm:p-6"
    >
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,16rem),1fr))] gap-4">
        <SummaryItem label="Facturado" value={billed} />
        <SummaryItem
          label="Cancelado"
          value={cancelled}
          detail={
            parseAggregateCents(advances) > BigInt(0)
              ? 'Incluye pagos sin factura'
              : undefined
          }
        />
        <div>
          <p className="text-sm text-muted-foreground">
            {credit ? 'Crédito a favor' : 'Saldo a cobrar'}
          </p>
          <p
            className="text-xl font-semibold tabular-nums"
            data-testid="saldo-presupuesto"
          >
            {balance === null
              ? unresolvedBalanceText(paymentOnlyUnresolved)
              : formatFinancialAmount(credit ? balance.slice(1) : balance)}
          </p>
        </div>
      </div>
      <dl className="mt-4 grid gap-2 border-t pt-4 text-sm">
        <SummaryLine label="Dinero acreditado" value={credited} />
        <SummaryLine label="Retenciones" value={withheld} />
        {parseAggregateCents(legacy) > BigInt(0) ? (
          <SummaryLine label="Cobros anteriores al sistema" value={legacy} />
        ) : null}
      </dl>
      <dl className="mt-4 grid grid-cols-[repeat(auto-fit,minmax(min(100%,20rem),1fr))] gap-x-6 gap-y-2 border-t pt-4 text-sm">
        <SummaryLine label="Pagos sin factura" value={advances} />
        <SummaryLine label="Por acreditar" value={pendingChecks} />
      </dl>
      {historicalAdvances.length ? (
        <p className="mt-3 text-sm text-muted-foreground">
          {historicalAdvances.length === 1
            ? 'Los pagos sin factura incluyen cobros anteriores al sistema que estaban en una factura anulada: '
            : 'Los pagos sin factura incluyen cobros anteriores al sistema que estaban en facturas anuladas: '}
          {historicalAdvances.map(({ document, amount }, index) => (
            <span key={document.id}>
              {index ? ', ' : ''}
              <Link
                className="text-primary underline"
                href={`/documentos/${document.id}`}
              >
                {document.numero || 'Factura sin número'}
              </Link>{' '}
              ({formatFinancialAmount(amount)})
            </span>
          ))}
          .{' '}
          {historicalAdvances.length === 1
            ? 'Restaurala para volver a aplicarlos.'
            : 'Restauralas para volver a aplicarlos.'}
        </p>
      ) : null}
      {historicalDoubleCount ? (
        <p
          data-historical-double-count
          className="mt-3 text-sm text-muted-foreground"
        >
          {historicalDoubleCountText(historicalDoubleCount).before}
          {historicalDoubleCount.paymentOrders.map((document, index) => (
            <span key={document.id}>
              {index ? ', ' : ''}
              <Link
                className="text-primary underline"
                href={`/documentos/${document.id}`}
              >
                {documentName(document)}
              </Link>
            </span>
          ))}
          {historicalDoubleCountText(historicalDoubleCount).after}
        </p>
      ) : null}
      {balance === null && paymentOnlyUnresolved ? (
        // Una indicación por orden de pago: qué tocar en «Destino del cobro» para que el saldo quede determinado.
        <div className="mt-4 space-y-1 text-sm text-muted-foreground">
          <p>
            Hay {formatFinancialAmount(unallocatedPaymentAmount)} de medios de
            pago sin asignar a un trabajo.
          </p>
          {unresolved.map((document) => {
            const link = (
              <Link
                className="text-primary underline"
                href={`/documentos/${document.id}`}
              >
                {documentName(document)}
              </Link>
            )
            if (document.tipo !== 'orden_pago')
              return <p key={document.id}>Revisá {link}.</p>
            const { before, after } = paymentOrderInstruction(
              paymentOrderHints[document.id],
            )
            return (
              <p key={document.id} data-payment-order-hint={document.id}>
                {before}
                {link}
                {after}
              </p>
            )
          })}
        </div>
      ) : balance === null ? (
        <p className="mt-4 text-sm text-muted-foreground">
          Revisá la distribución de las facturas y el destino del cobro de las
          órdenes de pago:{' '}
          {unresolved.map((document, index) => (
            <span key={document.id}>
              {index ? ', ' : ''}
              <Link
                className="text-primary underline"
                href={`/documentos/${document.id}`}
              >
                {documentName(document)}
              </Link>
            </span>
          ))}
          .
        </p>
      ) : null}
    </section>
  )
}

function documentName(document: Document): string {
  return (
    document.numero ||
    (document.tipo === 'factura'
      ? 'Factura sin número'
      : 'Orden de pago sin número')
  )
}

function SummaryItem({
  label,
  value,
  detail,
}: {
  label: string
  value: string
  detail?: string
}) {
  return (
    <div>
      <p className="text-sm text-muted-foreground">{label}</p>
      <p className="text-xl font-semibold tabular-nums">
        {formatFinancialAmount(value)}
      </p>
      {detail ? (
        <p className="text-xs text-muted-foreground">{detail}</p>
      ) : null}
    </div>
  )
}

function SummaryLine({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-wrap justify-between gap-x-4 gap-y-1">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="font-medium whitespace-nowrap tabular-nums">
        {formatFinancialAmount(value)}
      </dd>
    </div>
  )
}
