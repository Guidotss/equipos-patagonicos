import { DOCUMENT_TYPES, type DocumentType } from '@/lib/documents/schemas'
import {
  numberDocument,
  type Document,
  type DocumentContext,
} from '@/lib/documents/screens'
import type { DocumentFinance, FinanceInput } from '@/lib/finance/contracts'

/**
 * Cambiar el tipo de un documento guardado (DOC-4). La base lo permite (actualizar_documento) salvo que el documento
 * tenga vínculos; acá se anticipa lo mismo que frena la base y se explica qué se quita, antes de tocar el formulario.
 */

export const isDocumentType = (type: string): type is DocumentType =>
  Object.hasOwn(DOCUMENT_TYPES, type)

export const isFinancialType = (type: string) =>
  type === 'factura' || type === 'orden_pago'

/** El tipo como sustantivo dentro de una oración: «a remito», «a orden de pago». */
export const documentTypeNoun = (type: DocumentType) =>
  DOCUMENT_TYPES[type].toLowerCase()

const THIS_DOCUMENT: Record<DocumentType, string> = {
  orden_compra: 'esta orden de compra',
  remito: 'este remito',
  factura: 'esta factura',
  orden_pago: 'esta orden de pago',
}

const list = (items: string[]) =>
  new Intl.ListFormat('es', { type: 'conjunction' }).format(items)

/** Lo que solo existe en un tipo: al pasar el documento a otro, se descarta al guardar. */
function ownData(type: DocumentType, markedDeliveryNotes: boolean): string[] {
  switch (type) {
    case 'factura':
      return [
        'la distribución entre trabajos',
        'el comprobante',
        'el vencimiento',
        'la OC de referencia',
        ...(markedDeliveryNotes ? ['los remitos marcados'] : []),
      ]
    case 'orden_pago':
      return ['la condición de pago']
    case 'remito':
      return ['el equipo', 'el período']
    case 'orden_compra':
      return []
  }
}

export function documentTypeChangeQuestion(type: DocumentType) {
  return `¿Cambiar el tipo de ${THIS_DOCUMENT[type]}?`
}

export function documentTypeBlockedTitle(type: DocumentType) {
  return `No se puede cambiar el tipo de ${THIS_DOCUMENT[type]}`
}

/** La base exige motivo para quitar la distribución de una factura. */
export const typeChangeNeedsReason = (savedType: string) =>
  savedType === 'factura'

/**
 * Un tramo del texto de un bloqueo: texto suelto o un número de documento, que se muestra sin cortarse en el guion y,
 * con `href`, como enlace al documento donde hay que corregir.
 */
export type BlockPart = string | { number: string; href?: string }

/** El texto plano de un bloqueo (para pruebas y lectores). */
export const blockText = (parts: BlockPart[]) =>
  parts.map((part) => (typeof part === 'string' ? part : part.number)).join('')

/** «a», «a y b», «a, b y c» con tramos. */
function listParts(items: BlockPart[][]): BlockPart[] {
  return items.flatMap((item, index) =>
    index === 0 ? item : [index === items.length - 1 ? ' y ' : ', ', ...item],
  )
}

/**
 * Por qué la base no dejaría cambiar el tipo, con las mismas reglas que actualizar_documento: medios de pago en una
 * orden de pago, pagos aplicados a una factura, remitos que cubre una factura o una factura vigente que cubre al
 * remito. `null` si se puede cambiar. Mira lo guardado, no lo editado: el bloqueo se levanta guardando. Cada paso es
 * una oración, con su propio guardado: corregir la orden de pago se guarda allá; desmarcar remitos, en esta factura.
 */
export function documentTypeChangeBlock(
  document: Pick<Document, 'id' | 'tipo' | 'factura_id'>,
  context: Pick<DocumentContext, 'documentos' | 'financeByDocument'>,
  persisted: Pick<DocumentFinance, 'paymentInstruments'>,
): BlockPart[] | null {
  // Los medios de pago no se borran, ni anulados: son el registro del cobro y la base no los deja en otro tipo.
  if (document.tipo === 'orden_pago' && persisted.paymentInstruments.length)
    return [
      'Tiene medios de pago cargados, que quedan como registro del cobro aunque estén anulados. Si la cargaste con el tipo equivocado, anulá la orden y cargá el documento de nuevo con el tipo que corresponde.',
    ]
  // Qué lo frena (una oración aunque haya más de un vínculo) y qué hacer (una oración por paso).
  const facts: BlockPart[][] = []
  const steps: string[] = []
  if (document.tipo === 'factura') {
    const payments = context.documentos.filter(
      (item) =>
        item.tipo === 'orden_pago' &&
        context.financeByDocument[item.id]?.paymentAllocations.some(
          (allocation) => allocation.invoiceId === document.id,
        ),
    )
    // La base cuenta también los pagos de una orden anulada, pero esa orden no se edita: hay que restaurarla primero.
    const active = payments.filter((item) => !item.deleted_at)
    const voided = payments.filter((item) => item.deleted_at)
    const orderLinks = (items: typeof payments) =>
      listParts(
        items.map((item) => [
          {
            number: `OP ${numberDocument(item)}`,
            href: `/documentos/${item.id}`,
          },
        ]),
      )
    if (active.length) {
      facts.push(['tiene pagos vinculados (', ...orderLinks(active), ')'])
      steps.push(
        `quitá esta factura de «Destino del cobro» en ${active.length === 1 ? 'esa orden de pago y guardala' : 'esas órdenes de pago y guardalas'}`,
      )
    }
    if (voided.length) {
      const one = voided.length === 1
      facts.push([
        `${active.length ? '' : 'tiene '}pagos de ${one ? 'una orden de pago anulada' : 'órdenes de pago anuladas'} (`,
        ...orderLinks(voided),
        ')',
      ])
      steps.push(
        one
          ? 'restaurá la orden de pago anulada, quitá esta factura de «Destino del cobro», guardala y volvé a anularla'
          : 'restaurá las órdenes de pago anuladas, quitá esta factura de «Destino del cobro» en cada una, guardalas y volvé a anularlas',
      )
    }
    const deliveryNotes = context.documentos.filter(
      (item) => item.factura_id === document.id,
    )
    if (deliveryNotes.length) {
      const one = deliveryNotes.length === 1
      facts.push([
        `cubre ${one ? 'el remito' : 'los remitos'} `,
        ...listParts(
          deliveryNotes.map((item) => [{ number: numberDocument(item) }]),
        ),
      ])
      steps.push(
        `desmarcá ${one ? 'el remito' : 'los remitos'} en «Remitos que cubre» y guardá${payments.length ? ' esta factura' : ''}`,
      )
    }
  }
  if (document.tipo === 'remito' && document.factura_id) {
    // Una factura anulada ya no lo cubre (la base lo trata como libre).
    const invoice = context.documentos.find(
      (item) => item.id === document.factura_id && !item.deleted_at,
    )
    if (invoice) {
      facts.push([
        'lo cubre la factura ',
        {
          number: numberDocument(invoice),
          href: `/documentos/${invoice.id}`,
        },
      ])
      steps.push('desmarcalo en «Remitos que cubre» de esa factura y guardala')
    }
  }
  if (!facts.length) return null
  const [first, ...rest] = listParts(facts)
  const opening =
    typeof first === 'string'
      ? `${first[0].toUpperCase()}${first.slice(1)}`
      : first
  const [firstStep, ...nextSteps] = steps
  return [
    opening,
    ...rest,
    `. Para cambiar el tipo, primero ${firstStep}.`,
    ...nextSteps.map((step) => ` Después ${step}.`),
  ]
}

/**
 * Qué pasa al cambiar el tipo: lo que se quita depende del tipo guardado; lo que falta completar, del tipo nuevo.
 * Sin tipo nuevo elegido todavía, explica lo que se quita al pasar a cualquier otro.
 */
export function documentTypeChangeSummary({
  from,
  to,
  markedDeliveryNotes = false,
  hasBudgets = true,
}: {
  from: DocumentType
  to?: DocumentType | null
  markedDeliveryNotes?: boolean
  hasBudgets?: boolean
}): string {
  const lost = ownData(from, markedDeliveryNotes)
  const target = to ? `a ${documentTypeNoun(to)}` : 'a otro tipo'
  const pronoun = from === 'remito' ? 'lo' : 'la'
  const sentences = [
    lost.length
      ? `Al pasar${pronoun} ${target} se ${lost.length === 1 ? 'quita' : 'quitan'} ${list(lost)}.`
      : `Al pasar${pronoun} ${target} no se quita nada de lo cargado.`,
    'Se conservan el número, la fecha, el monto, las notas, los archivos y los presupuestos.',
  ]
  if (to === 'factura')
    sentences.push(
      'Como factura, el monto total con IVA es obligatorio y se distribuye entre trabajos.',
    )
  if (to === 'orden_pago')
    sentences.push('Como orden de pago, cargá sus medios de pago.')
  if (to && to !== 'factura' && !hasBudgets)
    sentences.push('Vinculá un presupuesto antes de guardar.')
  sentences.push('El cambio se aplica al guardar.')
  return sentences.join(' ')
}

/**
 * Al pasar una factura o una orden de pago guardada a un tipo sin datos financieros, la base igual pide la versión
 * financiera leída y el motivo (quita la distribución de la factura). Sin colecciones: no hay nada que distribuir.
 */
export function typeChangeFinance(
  savedType: string | undefined,
  type: string,
  version: number | undefined,
  reason: string,
): FinanceInput | undefined {
  if (
    !savedType ||
    !isFinancialType(savedType) ||
    isFinancialType(type) ||
    version === undefined
  )
    return undefined
  return { expectedVersion: version, correctionReason: reason }
}

/** H1 de la página del documento: «Factura · FA 0001-00000101». El comprobante es solo de las facturas. */
export function documentHeadingTitle({
  type,
  invoiceType,
  number,
}: {
  type: string
  invoiceType: string | null
  number: string
}) {
  return `${isDocumentType(type) ? DOCUMENT_TYPES[type] : 'Documento'} · ${documentHeadingNumber({ type, invoiceType, number })}`
}

/** Última miga de la página del documento: el número, con el comprobante si es factura. */
export function documentHeadingNumber({
  type,
  invoiceType,
  number,
}: {
  type: string
  invoiceType: string | null
  number: string
}) {
  return numberDocument({
    numero: number,
    tipo_comprobante: type === 'factura' ? invoiceType || null : null,
  })
}
