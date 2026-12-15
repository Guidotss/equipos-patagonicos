import { Pill } from '@/components/ui/pill'
import type { BalanceLine } from './document-finance-model'

/** Línea de control que cambia mientras se escribe: el lector de pantalla la anuncia sin interrumpir. */
export function BalanceLineView({
  id,
  line,
}: {
  id: string
  line: BalanceLine
}) {
  return (
    <p id={id} aria-live="polite" aria-atomic="true" className="text-sm">
      <Pill
        tone={line.tone}
        className="h-auto min-h-6 py-0.5 whitespace-normal tabular-nums"
      >
        {line.text}
      </Pill>
    </p>
  )
}
