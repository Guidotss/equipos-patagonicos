import Link from 'next/link'
import { RestoreItem } from '@/components/home/dismissal-actions'
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Count } from '@/components/ui/count'
import type { DismissedHome } from '@/lib/home/queries'
import {
  DISMISSED_HINTS,
  dismissedByText,
  pendingHref,
  pendingLabel,
  pendingTitle,
  QUEUES_HOME,
  type DismissibleQueue,
} from '@/lib/home/model'

/** Omitidos de una cola de Inicio: quién, cuándo y por qué, con «Volver a mostrar». */
export function DismissedQueue({
  queue,
  total,
  rows,
}: {
  queue: DismissibleQueue
  total: number
  rows: DismissedHome[]
}) {
  const datos = QUEUES_HOME[queue]
  const headingId = `omitidos-${queue}`
  return (
    <section aria-labelledby={headingId} data-omitidos={queue}>
      <Card>
        <CardHeader className="border-b">
          <CardTitle>
            {/* Recibe el foco cuando se vuelve a mostrar el último omitido de la lista. */}
            <h2
              id={headingId}
              tabIndex={-1}
              className="scroll-mt-16 rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              {datos.titulo} · Omitidos
            </h2>
          </CardTitle>
          <CardDescription>{DISMISSED_HINTS[queue]}</CardDescription>
          <CardAction aria-live="polite" aria-atomic="true">
            <Count>
              <span data-testid={`omitidos-${queue}`}>{total}</span>
              <span className="sr-only"> omitidos</span>
            </Count>
          </CardAction>
        </CardHeader>
        <CardContent>
          {rows.length ? (
            <ul className="flex flex-col divide-y">
              {rows.map((row) => {
                const title = pendingTitle(row.numero, queue)
                return (
                  <li
                    key={row.dismissal_id}
                    data-omitido={row.id}
                    className="flex flex-col gap-3 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-start sm:justify-between sm:gap-6"
                  >
                    <div className="flex min-w-0 flex-col gap-1">
                      <Link
                        href={pendingHref(row.id, queue)}
                        className="flex flex-col gap-0.5 hover:text-primary"
                      >
                        <span className="font-medium [overflow-wrap:anywhere]">
                          {title}
                        </span>
                        <span className="text-sm [overflow-wrap:anywhere]">
                          {row.cliente_razon_social}
                        </span>
                      </Link>
                      {row.asunto ? (
                        <p className="line-clamp-2 text-xs text-muted-foreground">
                          {row.asunto}
                        </p>
                      ) : null}
                      <p className="text-xs text-muted-foreground">
                        {dismissedByText(
                          row.dismissed_by_name,
                          row.dismissed_at,
                        )}
                      </p>
                      {row.reason ? (
                        <p className="text-sm [overflow-wrap:anywhere] whitespace-pre-line">
                          <span className="text-muted-foreground">
                            Motivo:{' '}
                          </span>
                          {row.reason}
                        </p>
                      ) : null}
                    </div>
                    <RestoreItem
                      queue={queue}
                      itemId={row.id}
                      label={pendingLabel(row, queue)}
                      headingId={headingId}
                    />
                  </li>
                )
              })}
            </ul>
          ) : (
            <p className="py-3 text-sm text-muted-foreground">
              {total > 0
                ? 'No hay más omitidos en esta página.'
                : `No hay pendientes omitidos en ${datos.titulo}. Lo que omitas desde la cola aparece acá.`}
            </p>
          )}
        </CardContent>
      </Card>
    </section>
  )
}
