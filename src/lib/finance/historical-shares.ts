import type { DocumentContext } from '@/lib/documents/screens'
import type { DocumentFinance } from './contracts'
import { parseAmountCents, parseDecimalCents } from './amounts'

const ZERO = BigInt(0)
const cents = (value: string | undefined) =>
  (value === undefined ? null : parseDecimalCents(value)) ?? ZERO

/**
 * Medios que aplican o reservan plata con destino, igual que v_financial_ledger: acreditados, retenidos, cobros
 * heredados reconocidos y lo que está por acreditar (cheque o transferencia). Anulados y rechazados no cuentan.
 */
const IDENTIFYING_STATUSES = new Set([
  'confirmed',
  'cleared',
  'pending',
  'legacy_recognized',
])

/** Clave de una factura y un trabajo; sin trabajo es la parte de «Trabajo desconocido». */
export function historicalShareKey(invoiceId: string, budgetId: string | null) {
  return `${invoiceId}:${budgetId ?? ''}`
}

export type HistoricalShare = {
  /** Cobro histórico de la carga original atribuido a ese trabajo. Está protegido: no cambia. */
  historical: bigint
  /** Lo que las OP vigentes aplican o reservan en esa factura y ese trabajo. */
  identified: bigint
  /** La parte del cobro histórico que sigue contando como cobrada: lo identificado la reemplaza, no se suma. */
  effective: bigint
}

/**
 * Cobro histórico por (factura, trabajo), con la misma cuenta que private.invoice_historical_settlements. Se agrupa
 * por par antes de restar (un trabajo puede tener varias filas en la misma factura) e incluye facturas anuladas.
 * Una OP anulada no identifica nada, así que el cobro histórico vuelve solo. `excludeOpIds` deja afuera órdenes,
 * por ejemplo la que se está editando, para saber cuánto cobro histórico queda «sin esta orden»; `drafts` suma lo
 * que identifica un borrador (con importes como se escriben), por ejemplo esa misma orden sin guardar.
 */
export function historicalShares(
  context: Pick<DocumentContext, 'documentos' | 'financeByDocument'>,
  {
    excludeOpIds = [],
    drafts = [],
  }: {
    excludeOpIds?: Iterable<string>
    drafts?: Pick<
      DocumentFinance,
      'paymentInstruments' | 'paymentAllocations'
    >[]
  } = {},
): Map<string, HistoricalShare> {
  const excluded = new Set(excludeOpIds)
  const historical = new Map<string, bigint>()
  const identified = new Map<string, bigint>()
  const add = (map: Map<string, bigint>, key: string, value: bigint) =>
    map.set(key, (map.get(key) ?? ZERO) + value)
  const identify = (
    finance: Pick<DocumentFinance, 'paymentInstruments' | 'paymentAllocations'>,
    amountOf: (value: string) => bigint,
  ) => {
    const identifying = new Set(
      (finance.paymentInstruments ?? [])
        .filter((instrument) => IDENTIFYING_STATUSES.has(instrument.status))
        .map((instrument) => instrument.id),
    )
    for (const allocation of finance.paymentAllocations ?? []) {
      if (!allocation.invoiceId || !identifying.has(allocation.instrumentId))
        continue
      add(
        identified,
        historicalShareKey(allocation.invoiceId, allocation.budgetId),
        amountOf(allocation.amount),
      )
    }
  }
  for (const document of context.documentos) {
    const finance = context.financeByDocument[document.id]
    if (!finance) continue
    if (document.tipo === 'factura')
      for (const row of finance.invoiceAllocations ?? [])
        add(
          historical,
          historicalShareKey(document.id, row.budgetId),
          cents(row.historicalSettledAmount),
        )
    if (
      document.tipo !== 'orden_pago' ||
      document.deleted_at ||
      excluded.has(document.id)
    )
      continue
    identify(finance, cents)
  }
  for (const draft of drafts)
    identify(draft, (value) => parseAmountCents(value) ?? ZERO)
  const shares = new Map<string, HistoricalShare>()
  for (const [key, amount] of historical) {
    const used = identified.get(key) ?? ZERO
    shares.set(key, {
      historical: amount,
      identified: used,
      effective: amount > used ? amount - used : ZERO,
    })
  }
  return shares
}

/** La parte del cobro histórico de una factura y un trabajo que sigue contando como cobrada. */
export function effectiveHistorical(
  shares: Map<string, HistoricalShare>,
  invoiceId: string,
  budgetId: string | null,
): bigint {
  return shares.get(historicalShareKey(invoiceId, budgetId))?.effective ?? ZERO
}
