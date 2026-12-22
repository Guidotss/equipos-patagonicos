import {
  numberDocument,
  type DocumentContext,
  type Invoice,
} from '@/lib/documents/screens'
import type {
  DocumentFinance,
  PaymentAllocation,
  PaymentInstrument,
} from '@/lib/finance/contracts'
import {
  centsToDecimal,
  formatFinancialAmount,
  parseAmountCents,
  sumCents,
} from '@/lib/finance/amounts'
import {
  effectiveHistorical,
  historicalShares,
} from '@/lib/finance/historical-shares'
import type { PaymentOrderHint } from '@/lib/budgets/balance'
import {
  paymentInvoiceLedger,
  type PaymentInvoiceLedger,
} from './payment-capacity'
import { paymentChangesRequireReason } from './document-finance-model'

const ZERO = BigInt(0)
const money = (cents: bigint) => formatFinancialAmount(centsToDecimal(cents))

/** Por qué no hay un destino obvio: el texto de ayuda dice qué elegir a mano. */
export type PaymentShortcutManualReason =
  | 'no_budget'
  | 'several_budgets'
  | 'cancelled_budget'
  | 'several_invoices'
  | 'no_capacity'
  /** Una factura vinculada al trabajo no le reparte importe: el pago puede ser de ella. */
  | 'undistributed_invoice'
  /** Una factura anulada del trabajo sigue cobrada en la carga histórica: el pago puede ser ese cobro. */
  | 'voided_historical'
  /** Un cobro anterior al sistema reconocido con importe sin asignar. */
  | 'legacy'
  /**
   * Un cobro anterior al sistema sin clasificar: la base no le acepta destino hasta que se elige qué medio fue en
   * «Medios de pago», y eso cambia el medio (pide motivo).
   */
  | 'legacy_unclassified'

export type PaymentAllocationShortcut =
  /** No queda nada sin asignar. */
  | { kind: 'none' }
  /** Hay un importe a medio escribir: no se propone nada hasta que se entienda. */
  | { kind: 'incomplete' }
  | {
      kind: 'invoice'
      unassigned: bigint
      budgetId: string
      budgetNumber: number
      invoiceId: string
      invoiceLabel: string
      /** Cobro histórico de la factura en ese trabajo que esta orden reemplaza (no se suma). */
      historical: bigint
      /** La lista completa de destinos después de aplicar: reemplaza a la actual. */
      allocations: PaymentAllocation[]
      duplicateLabel?: string
    }
  | {
      kind: 'advance'
      unassigned: bigint
      budgetId: string
      budgetNumber: number
      allocations: PaymentAllocation[]
      duplicateLabel?: string
    }
  | {
      kind: 'manual'
      reason: PaymentShortcutManualReason
      unassigned: bigint
      budgetNumber?: number
      invoiceLabel?: string
      /** Lo que le queda a la factura para esta orden, cuando no alcanza. */
      available?: bigint
      /**
       * Otra orden vigente con los mismos medios e importes que puede ser el mismo pago (vinculada al mismo trabajo o
       * todavía sin asignar). Solo se avisa: no quita el atajo, porque los abonos mensuales repiten importes.
       */
      duplicateLabel?: string
    }

/** Solo cuentan los medios vigentes: anulados y rechazados no tienen nada que asignar. */
const assignable = (instrument: PaymentInstrument) =>
  instrument.status !== 'voided' && instrument.status !== 'rejected'

/** Vacío cuenta como cero; un importe a medio escribir no se entiende (null). */
const typedCents = (value: string) =>
  value.trim() === '' ? ZERO : parseAmountCents(value)

function fingerprint(instruments: PaymentInstrument[]): string {
  return JSON.stringify(
    instruments
      .filter((instrument) => instrument.status !== 'voided')
      .map((instrument) => {
        const amount = parseAmountCents(instrument.amount)
        return `${instrument.kind}:${amount?.toString() ?? instrument.amount}`
      })
      .sort(),
  )
}

/** Lo que a los medios vigentes de una orden les falta asignar; un importe que no se entiende cuenta como cero. */
function unassignedOf(finance: DocumentFinance): bigint {
  return sumCents(
    finance.paymentInstruments.filter(assignable).map((instrument) => {
      const rest =
        (parseAmountCents(instrument.amount) ?? ZERO) -
        sumCents(
          finance.paymentAllocations
            .filter((row) => row.instrumentId === instrument.id)
            .map((row) => parseAmountCents(row.amount) ?? ZERO),
        )
      return rest > ZERO ? rest : ZERO
    }),
  )
}

/**
 * Otra orden vigente del cliente con los mismos medios e importes que puede ser el mismo pago cargado dos veces: está
 * vinculada a alguno de los mismos trabajos o todavía le falta asignar algo. Una orden ya asignada a otro trabajo (el
 * abono del mes anterior, por ejemplo) no se señala.
 */
function possibleDuplicate(
  context: DocumentContext,
  draft: DocumentFinance,
  selectedBudgetIds: string[],
  documentId?: string,
): string | undefined {
  const current = fingerprint(draft.paymentInstruments)
  const duplicate = context.documentos.find((document) => {
    if (
      document.id === documentId ||
      document.tipo !== 'orden_pago' ||
      document.deleted_at
    )
      return false
    const other = context.financeByDocument[document.id]
    if (
      !other?.paymentInstruments.length ||
      fingerprint(other.paymentInstruments) !== current
    )
      return false
    return (
      (context.paymentOrderBudgetIds[document.id] ?? []).some((budgetId) =>
        selectedBudgetIds.includes(budgetId),
      ) || unassignedOf(other) > ZERO
    )
  })
  return duplicate ? duplicate.numero || 'sin número' : undefined
}

/** Suma lo que falta a la fila igual (medio, trabajo, factura) o agrega una nueva: nunca duplica un destino. */
function fillAllocations(
  rows: PaymentAllocation[],
  missing: { instrumentId: string; amount: bigint }[],
  budgetId: string,
  invoiceId: string | null,
  newId: () => string,
): PaymentAllocation[] {
  const next = [...rows]
  for (const { instrumentId, amount } of missing) {
    const index = next.findIndex(
      (row) =>
        row.instrumentId === instrumentId &&
        row.budgetId === budgetId &&
        (row.invoiceId ?? null) === invoiceId,
    )
    if (index >= 0)
      next[index] = {
        ...next[index],
        amount: centsToDecimal(
          (typedCents(next[index].amount) ?? ZERO) + amount,
        ),
      }
    else
      next.push({
        id: newId(),
        instrumentId,
        budgetId,
        invoiceId,
        amount: centsToDecimal(amount),
      })
  }
  return next
}

/**
 * Atajo de «Destino del cobro»: si a los medios vigentes les falta asignar algo y hay un único destino obvio, arma
 * todos los destinos de una vez. El destino es obvio si la orden está vinculada a un solo trabajo (no anulado) y ese
 * trabajo tiene una sola factura vigente (no NC) que lo incluye en su distribución y donde entra todo lo que falta, o
 * ninguna factura (queda como pago sin factura del trabajo). Para dejarlo sin factura, además, el trabajo no puede
 * tener una factura vinculada que no le reparte importe ni una factura anulada que siga cobrada en la carga histórica:
 * el pago puede ser de ellas. Otra orden con los mismos medios e importes solo se avisa. Lo que entra en la factura sigue la regla de la base: la
 * parte del trabajo menos lo que aplican o reservan otras órdenes (también sus cheques por acreditar); el cobro
 * histórico no ocupa lugar, porque lo que se aplica lo reemplaza.
 * Cada medio recibe lo que le falta; si ya tiene un destino igual, se le suma ahí. Solo cambia el formulario: se
 * guarda con la orden. Los cobros anteriores al sistema sin asignar no se completan solos.
 */
export function paymentAllocationShortcut({
  context,
  selectedBudgetIds,
  draft,
  persistedIds,
  documentId,
  newId,
}: {
  context: DocumentContext
  selectedBudgetIds: string[]
  draft: DocumentFinance
  persistedIds: Set<string>
  documentId?: string
  newId: () => string
}): PaymentAllocationShortcut {
  const instruments = draft.paymentInstruments.filter(assignable)
  const amounts = new Map<string, bigint>()
  for (const instrument of instruments) {
    const amount = typedCents(instrument.amount)
    if (amount === null) return { kind: 'incomplete' }
    amounts.set(instrument.id, amount)
  }
  const assigned = new Map<string, bigint>()
  for (const row of draft.paymentAllocations) {
    const amount = typedCents(row.amount)
    if (amount === null) return { kind: 'incomplete' }
    assigned.set(
      row.instrumentId,
      (assigned.get(row.instrumentId) ?? ZERO) + amount,
    )
  }
  const missing = instruments.flatMap((instrument) => {
    const amount =
      amounts.get(instrument.id)! - (assigned.get(instrument.id) ?? ZERO)
    return amount > ZERO ? [{ instrument, amount }] : []
  })
  if (!missing.length) return { kind: 'none' }
  const unassigned = sumCents(missing.map((item) => item.amount))
  const manual = (
    reason: PaymentShortcutManualReason,
    detail: Omit<
      Extract<PaymentAllocationShortcut, { kind: 'manual' }>,
      'kind' | 'reason' | 'unassigned'
    > = {},
  ): PaymentAllocationShortcut => ({
    kind: 'manual',
    reason,
    unassigned,
    ...detail,
  })
  if (
    missing.some(
      ({ instrument }) => instrument.status === 'legacy_unclassified',
    )
  )
    return manual('legacy_unclassified')
  if (
    missing.some(({ instrument }) => instrument.kind === 'legacy_unidentified')
  )
    return manual('legacy')
  if (selectedBudgetIds.length > 1) return manual('several_budgets')
  const budget = context.budgets.find(
    (item) => item.id === selectedBudgetIds[0],
  )
  if (!budget) return manual('no_budget')
  if (budget.presupuesto_estado === 'anulado')
    return manual('cancelled_budget', { budgetNumber: budget.numero })

  const duplicateLabel = possibleDuplicate(
    context,
    draft,
    selectedBudgetIds,
    documentId,
  )
  const withDuplicate = <T extends PaymentAllocationShortcut>(result: T): T =>
    duplicateLabel ? { ...result, duplicateLabel } : result

  const invoices = context.facturas.filter(
    (invoice) =>
      invoice.id &&
      invoice.tipo_comprobante !== 'NC' &&
      context.financeByDocument[invoice.id]?.invoiceAllocations.some(
        (row) => row.budgetId === budget.id,
      ),
  )
  if (invoices.length > 1)
    return withDuplicate(
      manual('several_invoices', { budgetNumber: budget.numero }),
    )
  const pieces = missing.map(({ instrument, amount }) => ({
    instrumentId: instrument.id,
    amount,
  }))
  if (!invoices.length) {
    // Una factura anulada del trabajo que sigue cobrada en la carga histórica cuenta como pago sin factura: si este
    // pago es ese cobro, dejarlo sin factura lo cuenta dos veces. Hay que restaurarla y aplicarlo a ella.
    const shares = historicalShares(context, {
      excludeOpIds: documentId ? [documentId] : [],
      drafts: [draft],
    })
    const voidedHistorical = context.documentos.find(
      (document) =>
        document.tipo === 'factura' &&
        document.deleted_at &&
        document.tipo_comprobante !== 'NC' &&
        effectiveHistorical(shares, document.id, budget.id) > ZERO,
    )
    if (voidedHistorical)
      return withDuplicate(
        manual('voided_historical', {
          budgetNumber: budget.numero,
          invoiceLabel: numberDocument(voidedHistorical),
        }),
      )
    // Una factura vinculada al trabajo que no le reparte importe (sin distribuir o repartida a otros) puede ser la
    // que este pago cancela: no es obvio que vaya sin factura.
    const linked = context.facturas.find(
      (invoice) =>
        invoice.id &&
        invoice.tipo_comprobante !== 'NC' &&
        context.invoiceBudgetIds[invoice.id]?.includes(budget.id),
    )
    if (linked)
      return withDuplicate(
        manual('undistributed_invoice', {
          budgetNumber: budget.numero,
          invoiceLabel: numberDocument(linked),
        }),
      )
    return withDuplicate({
      kind: 'advance',
      unassigned,
      budgetId: budget.id,
      budgetNumber: budget.numero,
      allocations: fillAllocations(
        draft.paymentAllocations,
        pieces,
        budget.id,
        null,
        newId,
      ),
    })
  }

  const invoice = invoices[0]
  const invoiceId = invoice.id!
  const invoiceLabel = numberDocument(invoice)
  const allocations = fillAllocations(
    draft.paymentAllocations,
    pieces,
    budget.id,
    invoiceId,
    newId,
  )
  const before = paymentInvoiceLedger(context, persistedIds, draft)
  const after = paymentInvoiceLedger(context, persistedIds, {
    ...draft,
    paymentAllocations: allocations,
  })
  if (after.remaining(invoiceId, budget.id) < ZERO) {
    const available = before.remaining(invoiceId, budget.id)
    return withDuplicate(
      manual('no_capacity', {
        budgetNumber: budget.numero,
        invoiceLabel,
        available: available > ZERO ? available : ZERO,
      }),
    )
  }
  return withDuplicate({
    kind: 'invoice',
    unassigned,
    budgetId: budget.id,
    budgetNumber: budget.numero,
    invoiceId,
    invoiceLabel,
    historical: before.historical(invoiceId, budget.id),
    allocations,
  })
}

/** Texto del botón del atajo; el mismo que nombra la ficha del presupuesto. */
export function paymentShortcutAction(
  shortcut: PaymentAllocationShortcut,
): string | null {
  if (shortcut.kind === 'invoice')
    return `Aplicar todo a la factura ${shortcut.invoiceLabel}`
  if (shortcut.kind === 'advance')
    return `Aplicar todo al trabajo N° ${shortcut.budgetNumber} como pago sin factura`
  return null
}

export const HISTORICAL_REPLACEMENT_NOTE =
  'Esta factura figura cobrada en la carga histórica. Lo que apliques acá reemplaza ese cobro, no se suma.'

/** Qué hacer cuando falta asignar algo, en palabras simples. Sin nada pendiente (o a medio escribir) no hay texto. */
export function paymentShortcutHelp(
  shortcut: PaymentAllocationShortcut,
): string | null {
  if (shortcut.kind === 'none' || shortcut.kind === 'incomplete') return null
  const head = `Falta asignar ${money(shortcut.unassigned)}.`
  const duplicate = shortcut.duplicateLabel
    ? ` La orden de pago ${shortcut.duplicateLabel} tiene los mismos medios e importes: fijate que no sea el mismo pago cargado dos veces.`
    : ''
  return `${head} ${shortcutInstruction(shortcut)}${duplicate}`
}

function shortcutInstruction(
  shortcut: Exclude<
    PaymentAllocationShortcut,
    { kind: 'none' } | { kind: 'incomplete' }
  >,
): string {
  if (shortcut.kind === 'invoice')
    return `Podés aplicarlo todo a la factura ${shortcut.invoiceLabel} del trabajo N° ${shortcut.budgetNumber}.`
  if (shortcut.kind === 'advance')
    return `El trabajo N° ${shortcut.budgetNumber} no tiene facturas para aplicarle el pago: podés dejarlo como pago sin factura del trabajo.`
  switch (shortcut.reason) {
    case 'no_budget':
      return 'Primero marcá el trabajo en «Presupuestos vinculados».'
    case 'several_budgets':
      return 'Esta orden está vinculada a varios trabajos: tocá «Agregar destino» por cada medio y elegí a qué trabajo va.'
    case 'cancelled_budget':
      return `El trabajo N° ${shortcut.budgetNumber} está anulado: no se le pueden asignar pagos.`
    case 'several_invoices':
      return `El trabajo N° ${shortcut.budgetNumber} tiene varias facturas: tocá «Agregar destino» por cada medio y elegí qué factura paga.`
    case 'no_capacity':
      return `A la factura ${shortcut.invoiceLabel} le quedan ${money(shortcut.available ?? ZERO)}: tocá «Agregar destino» y dejá sin factura lo que no entre.`
    case 'undistributed_invoice':
      return `La factura ${shortcut.invoiceLabel} está vinculada al trabajo N° ${shortcut.budgetNumber}, pero en «Distribución de factura» no le asigna importe. Si este pago es de esa factura, primero corregí su distribución; si no, tocá «Agregar destino» y dejalo sin factura.`
    case 'voided_historical':
      return `La factura ${shortcut.invoiceLabel} de este trabajo está anulada, pero figura cobrada en la carga histórica. Si este pago es ese cobro, restaurá la factura y después elegila en «Factura»; si no, tocá «Agregar destino» y dejalo sin factura.`
    case 'legacy':
      return 'Hay cobros anteriores al sistema sin asignar: revisalos a mano.'
    case 'legacy_unclassified':
      return 'Hay un cobro anterior al sistema sin clasificar: en «Medios de pago», elegí qué medio fue y su fecha, y después asignalo acá. Antes de guardar, escribí un motivo.'
  }
}

/**
 * Lo que la ficha del presupuesto le dice a la oficina sobre una orden de pago guardada con medios sin asignar: el
 * mismo atajo que va a encontrar al abrirla (con los trabajos vinculados a la orden) y si al guardar se pide motivo
 * (solo si hay que cambiar un medio o un destino guardado: darle destino a lo que no lo tenía no lo pide).
 */
export function paymentOrderHint(
  context: DocumentContext,
  paymentOrderId: string,
): PaymentOrderHint {
  const draft = context.financeByDocument[paymentOrderId]
  if (!draft) return { action: null, reason: false }
  const shortcut = paymentAllocationShortcut({
    context,
    selectedBudgetIds: context.paymentOrderBudgetIds[paymentOrderId] ?? [],
    draft,
    persistedIds: new Set(draft.paymentInstruments.map((item) => item.id)),
    documentId: paymentOrderId,
    newId: () => crypto.randomUUID(),
  })
  const action = paymentShortcutAction(shortcut)
  // Con atajo, lo que cambia es exactamente lo que completa: solo agrega destino, así que no pide motivo. Sin atajo,
  // la oficina les da destino a mano a los medios que faltan, que tampoco lo pide; salvo un cobro anterior al sistema
  // sin clasificar: para asignarlo hay que clasificarlo en «Medios de pago», y eso cambia el medio.
  const classify =
    shortcut.kind === 'manual' && shortcut.reason === 'legacy_unclassified'
  const reason =
    shortcut.kind === 'invoice' || shortcut.kind === 'advance'
      ? paymentChangesRequireReason(draft, {
          ...draft,
          paymentAllocations: shortcut.allocations,
        })
      : classify
  const duplicate =
    shortcut.kind === 'none' || shortcut.kind === 'incomplete'
      ? undefined
      : shortcut.duplicateLabel
  return {
    action,
    reason,
    ...(classify ? { classify } : {}),
    ...(duplicate ? { duplicate } : {}),
  }
}

/**
 * Facturas del trabajo con cobro histórico que un destino sin factura puede reemplazar, para avisar que ese pago
 * puede ser el mismo cobro. Solo las que esta orden todavía no reemplaza del todo y que la fila puede elegir en
 * «Factura» (la misma capacidad que decide qué facturas se ofrecen).
 */
export function rowHistoricalInvoices(
  context: DocumentContext,
  ledger: PaymentInvoiceLedger,
  row: PaymentAllocation,
): Invoice[] {
  if (row.invoiceId || !row.budgetId) return []
  const budgetId = row.budgetId
  return context.facturas.filter(
    (invoice) =>
      invoice.id &&
      invoice.tipo_comprobante !== 'NC' &&
      context.financeByDocument[invoice.id]?.invoiceAllocations.some(
        (item) => item.budgetId === budgetId,
      ) &&
      ledger.historicalAfterDraft(invoice.id, budgetId) > ZERO &&
      ledger.capacity(invoice.id, row) > ZERO,
  )
}

/**
 * Aviso de una fila sin factura cuyo trabajo tiene facturas cobradas en la carga histórica que todavía puede elegir:
 * el pago puede ser ese mismo cobro. Elegir la factura en un destino guardado de un medio que ya cuenta lo redirige y
 * pide motivo (como el aviso de la ficha del presupuesto); en un destino nuevo solo le da destino.
 */
export function rowHistoricalNote({
  context,
  ledger,
  persisted,
  draft,
  index,
}: {
  context: DocumentContext
  ledger: PaymentInvoiceLedger
  persisted: Pick<DocumentFinance, 'paymentInstruments' | 'paymentAllocations'>
  draft: DocumentFinance
  index: number
}): string | null {
  const row = draft.paymentAllocations[index]
  const invoices = row ? rowHistoricalInvoices(context, ledger, row) : []
  if (!invoices.length) return null
  const reason = paymentChangesRequireReason(persisted, {
    ...draft,
    paymentAllocations: draft.paymentAllocations.map((item, itemIndex) =>
      itemIndex === index ? { ...item, invoiceId: invoices[0].id! } : item,
    ),
  })
  const labels = invoices.map((invoice) => numberDocument(invoice))
  const save = reason
    ? '. Después escribí un motivo y guardá: así no se cuenta dos veces.'
    : ': así no se cuenta dos veces.'
  return labels.length === 1
    ? `La factura ${labels[0]} de este trabajo figura cobrada en la carga histórica. Si este pago es ese mismo cobro, elegila en «Factura»${save}`
    : `Las facturas ${labels.join(', ')} de este trabajo figuran cobradas en la carga histórica. Si este pago es uno de esos cobros, elegí esa factura en «Factura»${save}`
}

/** Lo que dejó el atajo al aplicarse: los destinos que armó, los medios de ese momento y si se pide motivo. */
export type ShortcutApplied = {
  reason: boolean
  instruments: PaymentInstrument[]
  allocations: PaymentAllocation[]
}

/**
 * El aviso «Listo: completamos los destinos» vale mientras los destinos y los medios sean exactamente los que dejó el
 * atajo. Si después se toca un medio o un destino (aunque quede igual a mano), ya no lo completó el atajo.
 */
export function shortcutAppliedNotice(
  applied: ShortcutApplied | null,
  snapshot: DocumentFinance,
): { reason: boolean } | null {
  if (
    !applied ||
    snapshot.paymentAllocations !== applied.allocations ||
    snapshot.paymentInstruments !== applied.instruments
  )
    return null
  return { reason: applied.reason }
}
