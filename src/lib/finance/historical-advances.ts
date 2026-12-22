import type { DocumentContext, Document } from '@/lib/documents/screens'
import { centsToDecimal } from './amounts'
import { effectiveHistorical, historicalShares } from './historical-shares'

export type HistoricalAdvance = { document: Document; amount: string }

/**
 * Una factura anulada conserva su cobro histórico sin crear una orden de pago. Cuenta solo la parte que ninguna OP
 * reemplazó (lo aplicado con OP ya figura como pago), igual que unapplied_advances en v_presupuestos.
 */
export function historicalAdvances(
  context: DocumentContext,
  budgetId: string,
): HistoricalAdvance[] {
  const shares = historicalShares(context)
  return context.documentos.flatMap((document) => {
    if (
      document.tipo !== 'factura' ||
      !document.deleted_at ||
      document.tipo_comprobante === 'NC'
    )
      return []
    const amount = effectiveHistorical(shares, document.id, budgetId)
    return amount > BigInt(0)
      ? [{ document, amount: centsToDecimal(amount) }]
      : []
  })
}
