import {
  DOCUMENT_TYPE_REQUIRED,
  DOCUMENT_TYPES,
  FIELDS_DOCUMENT,
  type DocumentType,
} from '@/lib/documents/schemas'
import {
  numberDocument,
  type DocumentContext,
  type Document,
  type OptionBudget,
} from '@/lib/documents/screens'
import {
  invoiceSharesForBudget,
  type InvoiceShare,
} from '@/lib/budgets/invoice-shares'
import { formatAmountTable } from '@/lib/format/amounts'
import {
  centsToDecimal,
  formatFinancialAmount,
  parseDecimalCents,
  sumCents,
} from '@/lib/finance/amounts'

import type { DocumentFormProps } from './document-form.types'

export type DocumentFormValues = Record<
  (typeof FIELDS_DOCUMENT)[number],
  string
>
export const EMPTY_DOCUMENT_CONTEXT: DocumentContext = {
  budgets: [],
  documentos: [],
  facturas: [],
  invoiceBudgetIds: {},
  paymentOrderBudgetIds: {},
  equipos: [],
  financeByDocument: {},
}
const normalizeNumber = (number: string) =>
  number
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .replace(/^0+/, '')

/**
 * Tipo con el que arranca el formulario: el del documento que se edita o el que define la entrada (`?nuevo=` de la
 * ficha, `?tipo=` de «Subir documento», la OC de una cotización). Sin entrada queda vacío para que se elija: un tipo
 * por defecto dejaba guardar una factura como remito sin notarlo.
 */
export function initialDocumentType({
  document,
  type,
}: Pick<DocumentFormProps, 'document' | 'type'>): string {
  return document?.tipo ?? type ?? ''
}

export const DOCUMENT_TYPE_HELP = 'Elegí qué documento vas a cargar.'

/** Error del tipo antes de enviar; el servidor valida lo mismo con `schemaDocument`. */
export function documentTypeErrors(
  values: Pick<DocumentFormValues, 'tipo'>,
): Record<string, string> {
  return Object.hasOwn(DOCUMENT_TYPES, values.tipo)
    ? {}
    : { 'datos.tipo': DOCUMENT_TYPE_REQUIRED }
}

const NEW_DOCUMENT_TITLES: Record<DocumentType, string> = {
  orden_compra: 'Nueva orden de compra',
  remito: 'Nuevo remito',
  factura: 'Nueva factura',
  orden_pago: 'Nueva orden de pago',
}

/**
 * Encabezado de un alta cuyo presupuesto y tipo ya los define la entrada (la ficha con `?nuevo=`, Inicio,
 * `/documentos/nuevo?tipo=…&presupuesto=…` o la OC de una cotización). Con encabezado, el formulario oculta
 * «Presupuesto y tipo». `null` cuando hay que elegirlos o al editar un documento.
 */
function documentEntry({
  document,
  type,
  budgetId,
  options,
  invoiceId,
  initialContext = EMPTY_DOCUMENT_CONTEXT,
}: DocumentFormProps) {
  if (document || !type || !Object.hasOwn(NEW_DOCUMENT_TITLES, type))
    return null
  const budget = budgetId
    ? options.find((item) => item.id === budgetId)
    : undefined
  if (!budget) return null
  const invoice =
    type === 'orden_pago' && invoiceId
      ? initialContext.facturas.find((item) => item.id === invoiceId)
      : undefined
  return { type, budget, invoice }
}

/**
 * La parte de este trabajo en la factura cuyo pago se registra, si la factura no es solo suya (compartida con otros
 * trabajos o con una parte sin distribuir). Es la misma cuenta que muestra la ficha: «Este trabajo · Saldo».
 */
function sharedInvoicePart({
  budgetId,
  invoiceId,
  initialContext = EMPTY_DOCUMENT_CONTEXT,
}: DocumentFormProps): InvoiceShare | null {
  if (!budgetId || !invoiceId) return null
  const share = invoiceSharesForBudget(initialContext, budgetId)[invoiceId]
  return share?.split ? share : null
}

/** «N° 116138», «N° 116138 y N° 116140». */
function budgetNumbers(share: InvoiceShare) {
  return new Intl.ListFormat('es', { type: 'conjunction' }).format(
    share.sharedWith.map((other) =>
      other.number ? `N° ${other.number}` : 'otro trabajo',
    ),
  )
}

/** Explica qué monto se precargó al registrar el pago de una factura compartida. */
function sharedInvoiceHelp(share: InvoiceShare): string {
  const shared = share.sharedWith.length
    ? `Esta factura es compartida con ${budgetNumbers(share)}`
    : 'Parte de esta factura no está distribuida a ningún trabajo'
  if (share.indeterminate)
    return `${shared}, y el saldo de la parte de este trabajo está por determinar (tiene cobros anteriores al sistema sin trabajo): cargá el monto que corresponda.`
  return (parseDecimalCents(share.balance) ?? BigInt(0)) > BigInt(0)
    ? `${shared}: el monto precargado es el saldo de la parte de este trabajo.`
    : `${shared}, y la parte de este trabajo no tiene saldo.`
}

export function documentEntryTitle(props: DocumentFormProps): string | null {
  const entry = documentEntry(props)
  if (!entry) return null
  const origin = `${props.quote ? 'Cotización' : 'Presupuesto'} N° ${entry.budget.numero}`
  return entry.invoice
    ? `Registrar pago de ${numberDocument(entry.invoice)} · ${origin}`
    : `${NEW_DOCUMENT_TITLES[entry.type]} · ${origin}`
}

/**
 * Debajo del encabezado de entrada: el cliente del presupuesto (la página no lo nombra, porque «Cambiar» permite
 * elegir el de otro cliente) y, al registrar el pago de una factura, cómo aplicarlo a ella. En la OC de una
 * cotización la página ya nombra al cliente y no hay nada que cambiar.
 */
export function documentEntryNotes(props: DocumentFormProps): {
  client: string | null
  help: string | null
} {
  const entry = documentEntry(props)
  if (!entry || props.quote) return { client: null, help: null }
  const share = entry.invoice ? sharedInvoicePart(props) : null
  return {
    client: entry.budget.cliente_razon_social,
    help: entry.invoice
      ? `${share ? `${sharedInvoiceHelp(share)} ` : ''}Para aplicar el pago a ${numberDocument(entry.invoice)}, cargá los medios y elegila en «Destino del cobro».`
      : null,
  }
}

export function initialDocumentValues(
  props: DocumentFormProps,
): DocumentFormValues {
  const {
    document,
    type,
    initialContext = EMPTY_DOCUMENT_CONTEXT,
    invoiceId,
  } = props
  const initial = Object.fromEntries(
    FIELDS_DOCUMENT.map((field) => [
      field,
      document?.[field] == null ? '' : String(document[field]),
    ]),
  ) as DocumentFormValues
  initial.tipo = initialDocumentType({ document, type })
  initial.tipo_comprobante = document?.tipo_comprobante ?? 'FA'
  const invoice = initialContext.facturas.find((item) => item.id === invoiceId)
  // El pago de una factura compartida arranca con el saldo de la parte de este trabajo (el que muestra la ficha), no
  // con el de toda la factura: el resto lo debe otro trabajo. Sin saldo en esta parte, o con el saldo por determinar
  // (cobros heredados sin trabajo), no se precarga nada.
  const share = invoice ? sharedInvoicePart(props) : null
  if (share) {
    if (
      !share.indeterminate &&
      (parseDecimalCents(share.balance) ?? BigInt(0)) > BigInt(0)
    )
      initial.monto = formatFinancialAmount(share.balance).slice(2)
  } else if (
    invoice?.exact_balance &&
    parseDecimalCents(invoice.exact_balance) !== BigInt(0)
  )
    initial.monto = formatFinancialAmount(invoice.exact_balance).slice(2)
  else if (document?.tipo === 'factura') {
    const finance = initialContext.financeByDocument[document.id]
    const rows = finance?.invoiceAllocations
    if (rows?.length)
      initial.monto = formatFinancialAmount(
        centsToDecimal(
          sumCents(
            rows.map((row) => parseDecimalCents(row.amount) ?? BigInt(0)),
          ),
        ),
      ).slice(2)
    else if (document.monto) initial.monto = formatAmountTable(document.monto)
  } else if (document?.monto) initial.monto = formatAmountTable(document.monto)
  return initial
}

export function initialDeliveryNotes({
  document,
  initialContext = EMPTY_DOCUMENT_CONTEXT,
  deliveryNoteId,
}: DocumentFormProps): string[] {
  return document
    ? initialContext.documentos
        .filter((item) => item.factura_id === document.id)
        .map((item) => item.id)
    : deliveryNoteId
      ? [deliveryNoteId]
      : []
}

export function invoiceCoversBudgets(
  context: DocumentContext,
  invoiceId: string,
  budgetIds: string[],
) {
  const invoiceBudgets = context.invoiceBudgetIds[invoiceId] ?? []
  return (
    budgetIds.length > 0 && budgetIds.every((id) => invoiceBudgets.includes(id))
  )
}

export function matchingDeliveryNoteInvoices(
  context: DocumentContext,
  budgetIds: string[],
) {
  return context.facturas.filter(
    (invoice) =>
      invoice.tipo_comprobante !== 'NC' &&
      invoiceCoversBudgets(context, invoice.id, budgetIds),
  )
}

export const sameIds = (left: string[], right: string[]) =>
  left.length === right.length && left.every((id) => right.includes(id))

export const CREDIT_NOTE_NOTICE =
  'Las notas de crédito se guardan como respaldo y todavía no modifican saldos ni la facturación.'
export const CREDIT_NOTE_DELIVERY_NOTES_NOTICE =
  'Una nota de crédito no cubre remitos: desmarcalos y guardá.'

/** Una nota de crédito se guarda como respaldo: no cubre remitos ni se distribuye entre trabajos. */
export const isCreditNote = (
  values: Pick<DocumentFormValues, 'tipo' | 'tipo_comprobante'>,
) => values.tipo === 'factura' && values.tipo_comprobante === 'NC'

/**
 * Remitos que puede conservar una NC: solo los que ya tenía vinculados al abrirla (lo permitía un error anterior),
 * para destildarlos a la vista. En un alta no hay vinculados, así que se destildan todos.
 */
export const creditNoteDeliveryNotes = (selected: string[], linked: string[]) =>
  selected.filter((id) => linked.includes(id))

/**
 * «Remitos que cubre» de una factura: `select` en cualquier comprobante que no sea NC; `unlink` al editar una NC que
 * ya tenía remitos vinculados (muestra solo esos, con un aviso); `hidden` en el resto de las NC.
 */
export function invoiceDeliveryNotesMode(
  values: Pick<DocumentFormValues, 'tipo' | 'tipo_comprobante'>,
  linked: string[],
): 'select' | 'unlink' | 'hidden' {
  if (!isCreditNote(values)) return 'select'
  return linked.length ? 'unlink' : 'hidden'
}

export function documentFormSelections({
  values,
  context,
  selectedBudgetIds,
  deliveryNotes,
  options,
  document,
}: {
  values: DocumentFormValues
  context: DocumentContext
  selectedBudgetIds: string[]
  deliveryNotes: string[]
  options: OptionBudget[]
  document?: Document
}) {
  const duplicate =
    values.numero &&
    context.documentos.some(
      (item) =>
        item.id !== document?.id &&
        !item.deleted_at &&
        item.tipo === values.tipo &&
        normalizeNumber(item.numero) === normalizeNumber(values.numero),
    )
  const clientBudgets = context.budgets.filter(
    (item) =>
      item.presupuesto_estado !== 'anulado' ||
      selectedBudgetIds.includes(item.id),
  )
  const activeInvoices = new Set(context.facturas.map((item) => item.id))
  const availableDeliveryNotes = context.documentos.filter(
    (item) =>
      item.tipo === 'remito' &&
      (deliveryNotes.includes(item.id) ||
        (!item.deleted_at &&
          (!item.factura_id ||
            item.factura_id === document?.id ||
            !activeInvoices.has(item.factura_id)))),
  )
  const visibleOptions = options
    .filter((item) => item.presupuesto_estado !== 'anulado')
    .toSorted(
      (a, b) =>
        Number(b.presupuesto_estado === 'en_curso') -
          Number(a.presupuesto_estado === 'en_curso') || b.numero - a.numero,
    )
  return { duplicate, clientBudgets, availableDeliveryNotes, visibleOptions }
}

export const changeList = (list: string[], id: string, checked: boolean) =>
  checked ? [...list, id] : list.filter((item) => item !== id)
