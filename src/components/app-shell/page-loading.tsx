import { Content } from './header'

export function PageLoading() {
  return (
    <div role="status" aria-label="Cargando vista">
      <div
        aria-hidden
        className="flex h-14 items-center gap-2 border-b px-4 md:px-9"
      >
        <div className="h-3 w-12 rounded bg-muted" />
        <div className="h-3 w-3 rounded bg-muted" />
        <div className="h-3 w-28 rounded bg-muted" />
      </div>
      <Content>
        <span className="sr-only">Cargando vista…</span>
        <div
          aria-hidden
          className="max-w-5xl space-y-7 motion-safe:animate-pulse"
        >
          <div className="space-y-3">
            <div className="h-9 w-52 max-w-full rounded-md bg-muted" />
            <div className="h-4 w-72 max-w-full rounded bg-muted" />
          </div>
          <div className="space-y-5 rounded-xl border p-4 md:p-6">
            <div className="flex items-center justify-between gap-4">
              <div className="h-5 w-40 rounded bg-muted" />
              <div className="h-8 w-24 rounded-md bg-muted" />
            </div>
            <div className="h-px bg-border" />
            <div className="h-4 w-full rounded bg-muted" />
            <div className="h-4 w-4/5 rounded bg-muted" />
            <div className="h-4 w-2/3 rounded bg-muted" />
          </div>
          <div className="h-32 rounded-xl border bg-muted/30" />
        </div>
      </Content>
    </div>
  )
}

export function OperatorPageLoading() {
  return (
    <div role="status" aria-label="Cargando vista">
      <span className="sr-only">Cargando vista…</span>
      <div aria-hidden className="space-y-6 motion-safe:animate-pulse">
        <div className="h-4 w-36 rounded bg-muted" />
        <div className="space-y-3">
          <div className="h-9 w-52 rounded-md bg-muted" />
          <div className="h-4 w-64 max-w-full rounded bg-muted" />
        </div>
        <div className="h-20 rounded-xl border bg-muted/30" />
        <div className="h-56 rounded-xl border bg-muted/30" />
      </div>
    </div>
  )
}
