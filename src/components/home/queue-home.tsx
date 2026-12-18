import { ArrowRight, EyeOff, Mail, Phone } from 'lucide-react'
import Link from 'next/link'
import { DismissItem } from '@/components/home/dismissal-actions'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Count } from '@/components/ui/count'
import { Pill } from '@/components/ui/pill'
import { formatShortDate } from '@/lib/format/dates'
import { formatFinancialAmount } from '@/lib/finance/amounts'
import type { PendingHome, ResumenHome } from '@/lib/home/queries'
import {
  antiguedadCobranza,
  emptyQueueText,
  homeHref,
  isDismissibleQueue,
  nextUpdateStatus,
  pendingAction,
  pendingHref,
  pendingLabel,
  pendingTitle,
  QUEUES_HOME,
  vencimientoPending,
  type QueueHome,
} from '@/lib/home/model'
import { cn } from '@/lib/utils'

function DetailPending({
  fila: row,
  cola,
  today,
}: {
  fila: PendingHome
  cola: QueueHome
  today: string
}) {
  if (cola === 'seguimiento') {
    const vencimiento = row.vence_el
      ? vencimientoPending(row.vence_el, today)
      : null
    return (
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-muted-foreground">
            Último envío hace {Math.max(row.dias ?? 0, 0)} d
          </span>
          {vencimiento ? (
            <Pill tone={vencimiento.tone}>{vencimiento.texto}</Pill>
          ) : null}
        </div>
        {row.contacto_nombre ? (
          <p className="text-xs text-muted-foreground">{row.contacto_nombre}</p>
        ) : null}
        <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs">
          {row.telefono ? (
            <a
              href={`tel:${row.telefono.replace(/[^+\d]/g, '')}`}
              className="inline-flex items-center gap-1 hover:underline"
            >
              <Phone className="size-3" aria-hidden />
              {row.telefono}
            </a>
          ) : null}
          {row.email ? (
            <a
              href={`mailto:${row.email}`}
              className="inline-flex min-w-0 items-center gap-1 hover:underline"
            >
              <Mail className="size-3 shrink-0" aria-hidden />
              <span className="break-all">{row.email}</span>
            </a>
          ) : null}
          {!row.telefono && !row.email ? (
            <span className="text-muted-foreground">
              Sin teléfono ni email cargados.
            </span>
          ) : null}
        </div>
      </div>
    )
  }
  if (cola === 'cobranzas') {
    const antiguedad = antiguedadCobranza(row.dias ?? 0)
    return (
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-semibold tabular-nums">
          {row.exact_amount == null
            ? 'Saldo por determinar'
            : formatFinancialAmount(row.exact_amount)}
        </p>
        <Pill tone={antiguedad.tone}>{antiguedad.texto}</Pill>
        {row.vence_el ? (
          <span className="text-xs text-muted-foreground">
            Vencimiento {formatShortDate(row.vence_el)}
          </span>
        ) : null}
      </div>
    )
  }
  if (cola === 'actualizacion' && row.fecha_referencia) {
    const status = nextUpdateStatus(row.fecha_referencia, row.dias)
    return (
      <p
        className={cn(
          'text-xs',
          status.overdue ? 'text-amber-700' : 'text-muted-foreground',
        )}
      >
        {status.texto}
      </p>
    )
  }
  if (cola === 'para_facturar' && row.fecha_referencia && row.vence_el) {
    return (
      <p className="text-xs text-muted-foreground">
        Período {formatShortDate(row.fecha_referencia)} –{' '}
        {formatShortDate(row.vence_el)}
      </p>
    )
  }
  return row.fecha ? (
    <p className="text-xs text-muted-foreground">
      {formatShortDate(row.fecha)}
    </p>
  ) : null
}

export function QueueHome({
  cola,
  resumen,
  rows,
  today,
  complete = false,
  className,
}: {
  cola: QueueHome
  resumen?: ResumenHome
  rows: PendingHome[]
  today: string
  complete?: boolean
  className?: string
}) {
  const datos = QUEUES_HOME[cola]
  const headingId = `cola-${cola}`
  const total = resumen?.cantidad ?? 0
  const dismissed = isDismissibleQueue(cola)
    ? (resumen?.dismissed_count ?? 0)
    : 0
  const showAll = !complete && total > 0
  return (
    <section aria-labelledby={headingId} className={className} data-cola={cola}>
      <Card className="h-full">
        <CardHeader className="border-b">
          <CardTitle>
            {/* Recibe el foco cuando se omite el último pendiente de la lista. */}
            <h2
              id={headingId}
              tabIndex={-1}
              className="scroll-mt-16 rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              {datos.titulo}
            </h2>
          </CardTitle>
          <CardDescription>{datos.descripcion}</CardDescription>
          <CardAction aria-live="polite" aria-atomic="true">
            <Count>
              <span data-testid={`cantidad-${cola}`}>{total}</span>
              <span className="sr-only"> pendientes</span>
            </Count>
          </CardAction>
        </CardHeader>
        <CardContent className="flex-1">
          {cola === 'cobranzas' ? (
            <div className="mb-3 flex flex-wrap items-baseline justify-between gap-1">
              <p className="text-xs text-muted-foreground">
                Facturas por cobrar
              </p>
              <p
                className="text-2xl font-semibold tracking-tight tabular-nums"
                data-testid="total-cobranzas"
              >
                {resumen?.exact_amount == null
                  ? 'Por determinar'
                  : formatFinancialAmount(resumen.exact_amount)}
              </p>
            </div>
          ) : null}
          {rows.length ? (
            <ul className="flex flex-col divide-y">
              {rows.map((row) => {
                const accion = pendingAction(row, cola)
                const title = pendingTitle(row.numero, cola)
                const actions = (
                  <>
                    {cola === 'para_facturar' && row.canLinkInvoice ? (
                      <Link
                        href={`/documentos/${row.id}#delivery-note-invoice`}
                        className="text-primary underline-offset-4 hover:underline"
                      >
                        Vincular factura
                        <span className="sr-only">
                          {' '}
                          · {row.numero || row.cliente_razon_social}
                        </span>
                      </Link>
                    ) : null}
                    <Link
                      href={accion.href}
                      className="text-primary underline-offset-4 hover:underline"
                    >
                      {accion.texto}
                      <span className="sr-only">
                        {' '}
                        · {row.numero || row.cliente_razon_social}
                      </span>
                    </Link>
                  </>
                )
                return (
                  <li
                    key={row.id}
                    className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0"
                    data-pendiente={row.id}
                  >
                    <Link
                      href={pendingHref(row.id, cola)}
                      className="flex flex-col gap-0.5 hover:text-primary"
                    >
                      <span className="font-medium [overflow-wrap:anywhere]">
                        {title}
                      </span>
                      <span className="text-sm">
                        {row.cliente_razon_social}
                      </span>
                    </Link>
                    {row.asunto && cola !== 'seguimiento' ? (
                      <p className="line-clamp-2 text-xs text-muted-foreground">
                        {row.asunto}
                      </p>
                    ) : null}
                    <DetailPending fila={row} cola={cola} today={today} />
                    {isDismissibleQueue(cola) && row.id ? (
                      <DismissItem
                        queue={cola}
                        itemId={row.id}
                        label={pendingLabel(row, cola)}
                        headingId={headingId}
                      >
                        {actions}
                      </DismissItem>
                    ) : (
                      <div className="flex flex-wrap justify-end gap-x-4 gap-y-2 text-sm font-medium">
                        {actions}
                      </div>
                    )}
                  </li>
                )
              })}
            </ul>
          ) : (
            <div className="flex flex-col items-start gap-3 py-3">
              <p className="text-sm text-muted-foreground">
                {emptyQueueText({ queue: cola, total, dismissed, complete })}
              </p>
              <Link
                href={datos.enlaceEmpty}
                className="text-sm font-medium text-primary hover:underline"
              >
                {datos.actionEmpty}
              </Link>
            </div>
          )}
        </CardContent>
        {showAll || dismissed > 0 ? (
          <CardFooter className="gap-2">
            {showAll ? (
              <Button variant="ghost" size="sm" asChild className="flex-1">
                <Link href={homeHref({ queue: cola })}>
                  Ver todos ({total})
                  <ArrowRight data-icon="inline-end" aria-hidden />
                </Link>
              </Button>
            ) : null}
            {dismissed > 0 ? (
              <Button
                variant="ghost"
                size="sm"
                asChild
                className="flex-1 text-muted-foreground"
              >
                <Link href={homeHref({ queue: cola, dismissed: true })}>
                  <EyeOff data-icon="inline-start" aria-hidden />
                  Omitidos ({dismissed})
                </Link>
              </Button>
            ) : null}
          </CardFooter>
        ) : null}
      </Card>
    </section>
  )
}
