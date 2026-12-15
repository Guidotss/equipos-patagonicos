import { requireStaff } from '@/lib/auth'
import type { Metadata } from 'next'
import { Plus, Upload } from 'lucide-react'
import Link from 'next/link'
import {
  BarCrumbs,
  Content,
  Cover,
  type Crumb,
} from '@/components/app-shell/header'
import { DismissedQueue } from '@/components/home/dismissed-queue'
import { QueueHome } from '@/components/home/queue-home'
import { Button } from '@/components/ui/button'
import { todayArgentina, ARGENTINA_TIME_ZONE } from '@/lib/format/dates'
import { readDismissed, readHome, PENDING_PER_PAGE } from '@/lib/home/queries'
import {
  QUEUES_HOME,
  homeHref,
  homeView,
  type QueueHome as NameQueueHome,
} from '@/lib/home/model'

export const metadata: Metadata = { title: 'Inicio' }

/** Anterior y siguiente de «Ver todos» y de los omitidos de una cola. */
function HomePagination({
  total,
  page,
  noun,
  hrefFor,
}: {
  total: number
  page: number
  noun: 'pendientes' | 'omitidos'
  hrefFor: (page: number) => string
}) {
  const pages = Math.max(1, Math.ceil(total / PENDING_PER_PAGE))
  if (pages <= 1 && page <= 1) return null
  // Al volver a mostrar u omitir el último de la última página, esa página puede quedar fuera de rango.
  const outOfRange = page > pages
  return (
    <nav
      aria-label={`Paginación de ${noun}`}
      className="flex flex-wrap items-center justify-between gap-3 text-sm"
    >
      <p className="text-muted-foreground">
        {total} {noun} · Página {page}
        {outOfRange ? null : ` de ${pages}`}
      </p>
      <div className="flex gap-2">
        {page > 1 ? (
          <Button variant="outline" asChild>
            <Link href={hrefFor(Math.min(page - 1, pages))}>
              {outOfRange ? `Ir a la página ${pages}` : 'Anterior'}
            </Link>
          </Button>
        ) : null}
        {page < pages ? (
          <Button variant="outline" asChild>
            <Link href={hrefFor(page + 1)}>Siguiente</Link>
          </Button>
        ) : null}
      </div>
    </nav>
  )
}

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ cola?: string; pagina?: string; omitidos?: string }>
}) {
  await requireStaff()
  // El layout valida la sesión en paralelo; las consultas de Inicio también están protegidas por RLS.
  const view = homeView(await searchParams)
  const { resumen, pendingList, dismissedList } =
    view.kind === 'dismissed'
      ? { ...(await readDismissed(view.queue, view.page)), pendingList: [] }
      : view.kind === 'queue'
        ? { ...(await readHome(view.queue, view.page)), dismissedList: [] }
        : { ...(await readHome()), dismissedList: [] }
  const summary =
    view.kind === 'overview'
      ? undefined
      : resumen.find((row) => row.cola === view.queue)
  const now = new Date()
  const today = todayArgentina(now)
  const fecha = new Intl.DateTimeFormat('es-AR', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: ARGENTINA_TIME_ZONE,
  }).format(now)
  const crumbs: Crumb[] =
    view.kind === 'overview'
      ? [{ texto: 'Inicio' }]
      : view.kind === 'queue'
        ? [
            { texto: 'Inicio', href: '/' },
            { texto: QUEUES_HOME[view.queue].titulo },
          ]
        : [
            { texto: 'Inicio', href: '/' },
            {
              texto: QUEUES_HOME[view.queue].titulo,
              href: homeHref({ queue: view.queue }),
            },
            { texto: 'Omitidos' },
          ]
  return (
    <>
      <BarCrumbs crumbs={crumbs} />
      <Cover className="h-auto min-h-30">
        <header className="flex flex-wrap items-center justify-between gap-4 px-4 py-6 md:px-9">
          <div className="flex flex-col gap-1 text-primary-foreground">
            <h1 className="text-3xl font-semibold tracking-tight">Inicio</h1>
            <p className="text-sm first-letter:uppercase">{fecha}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" asChild>
              <Link href="/documentos/nuevo">
                <Upload data-icon="inline-start" aria-hidden />
                Subir documento
              </Link>
            </Button>
            <Button variant="secondary" asChild>
              <Link href="/cotizaciones/nueva">
                <Plus data-icon="inline-start" aria-hidden />
                Nueva cotización
              </Link>
            </Button>
          </div>
        </header>
      </Cover>
      <Content>
        {view.kind === 'queue' ? (
          <>
            <Button variant="outline" asChild>
              <Link href="/">Volver a todas las colas</Link>
            </Button>
            <QueueHome
              cola={view.queue}
              resumen={summary}
              rows={pendingList}
              today={today}
              complete
            />
            <HomePagination
              total={summary?.cantidad ?? 0}
              page={view.page}
              noun="pendientes"
              hrefFor={(page) => homeHref({ queue: view.queue, page })}
            />
          </>
        ) : view.kind === 'dismissed' ? (
          <>
            <Button variant="outline" asChild>
              <Link href={homeHref({ queue: view.queue })}>
                Volver a {QUEUES_HOME[view.queue].titulo}
              </Link>
            </Button>
            <DismissedQueue
              queue={view.queue}
              total={summary?.dismissed_count ?? 0}
              rows={dismissedList}
            />
            <HomePagination
              total={summary?.dismissed_count ?? 0}
              page={view.page}
              noun="omitidos"
              hrefFor={(page) =>
                homeHref({ queue: view.queue, dismissed: true, page })
              }
            />
          </>
        ) : (
          <div className="grid items-stretch gap-4 md:grid-cols-2 lg:grid-cols-3">
            {(Object.keys(QUEUES_HOME) as NameQueueHome[]).map((nombre) => (
              <QueueHome
                key={nombre}
                cola={nombre}
                resumen={resumen.find((row) => row.cola === nombre)}
                rows={pendingList.filter((row) => row.cola === nombre)}
                today={today}
                className={nombre === 'cobranzas' ? 'md:col-span-2' : undefined}
              />
            ))}
          </div>
        )}
      </Content>
    </>
  )
}
