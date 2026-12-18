import { describe, expect, it } from 'vitest'
import type { Document, DocumentContext } from '@/lib/documents/screens'
import type { DocumentFinance } from '@/lib/finance/contracts'
import {
  blockText,
  documentHeadingNumber,
  documentHeadingTitle,
  documentTypeChangeBlock as blockParts,
  documentTypeChangeQuestion,
  documentTypeChangeSummary,
  typeChangeFinance,
  typeChangeNeedsReason,
} from '../document-type-change'

const EMPTY_FINANCE: DocumentFinance = {
  invoiceAllocations: [],
  paymentInstruments: [],
  paymentAllocations: [],
}
const doc = (fields: Partial<Document>) =>
  ({
    numero: '',
    tipo_comprobante: null,
    factura_id: null,
    deleted_at: null,
    ...fields,
  }) as Document
const invoice = doc({
  id: 'factura-1',
  tipo: 'factura',
  numero: '0001-00000101',
  tipo_comprobante: 'FA',
})
const payment = doc({ id: 'op-1', tipo: 'orden_pago', numero: '0001-00000201' })
const instrument = (status: string) =>
  ({
    id: `medio-${status}`,
    kind: 'cash',
    status,
    amount: '100',
    receivedOn: null,
    dueOn: null,
    settledOn: null,
    reference: '',
    bank: '',
  }) as DocumentFinance['paymentInstruments'][number]
/** El bloqueo como texto plano (los números de documento van aparte, como tramos). */
const documentTypeChangeBlock = (...args: Parameters<typeof blockParts>) => {
  const parts = blockParts(...args)
  return parts && blockText(parts)
}
const context = (
  documentos: Document[],
  financeByDocument: DocumentContext['financeByDocument'] = {},
) => ({ documentos, financeByDocument })

describe('cambiar el tipo de un documento guardado: lo que frena la base', () => {
  it('una factura sin pagos ni remitos se puede cambiar', () => {
    expect(
      documentTypeChangeBlock(invoice, context([invoice]), EMPTY_FINANCE),
    ).toBeNull()
  })

  it('una factura con pagos vinculados no: nombra la orden de pago y qué corregir', () => {
    const block = documentTypeChangeBlock(
      invoice,
      context([invoice, payment], {
        [payment.id]: {
          ...EMPTY_FINANCE,
          paymentAllocations: [
            {
              id: 'aplicacion-1',
              instrumentId: 'medio-1',
              budgetId: null,
              invoiceId: invoice.id,
              amount: '100',
            },
          ],
        },
      }),
      EMPTY_FINANCE,
    )
    expect(block).toBe(
      'Tiene pagos vinculados (OP 0001-00000201). Para cambiar el tipo, primero quitá esta factura de «Destino del cobro» en esa orden de pago y guardala.',
    )
  })

  it('con pagos de una orden de pago anulada, explica que hay que restaurarla antes de corregirla', () => {
    const voided = doc({
      id: 'op-anulada',
      tipo: 'orden_pago',
      numero: '0001-00000203',
      deleted_at: '2026-12-10T12:00:00Z',
    })
    const allocation = (instrumentId: string) => ({
      instrumentId,
      budgetId: null,
      invoiceId: invoice.id,
      amount: '100',
    })
    const finance = {
      [voided.id]: {
        ...EMPTY_FINANCE,
        paymentAllocations: [allocation('medio-anulada')],
      },
    }
    // La orden anulada no muestra el formulario: «quitá la factura y guardala» no se puede seguir sin restaurarla.
    expect(
      documentTypeChangeBlock(
        invoice,
        context([invoice, voided], finance),
        EMPTY_FINANCE,
      ),
    ).toBe(
      'Tiene pagos de una orden de pago anulada (OP 0001-00000203). Para cambiar el tipo, primero restaurá la orden de pago anulada, quitá esta factura de «Destino del cobro», guardala y volvé a anularla.',
    )
    expect(
      documentTypeChangeBlock(
        invoice,
        context([invoice, payment, voided], {
          ...finance,
          [payment.id]: {
            ...EMPTY_FINANCE,
            paymentAllocations: [allocation('medio-1')],
          },
        }),
        EMPTY_FINANCE,
      ),
    ).toBe(
      'Tiene pagos vinculados (OP 0001-00000201) y pagos de una orden de pago anulada (OP 0001-00000203). Para cambiar el tipo, primero quitá esta factura de «Destino del cobro» en esa orden de pago y guardala. Después restaurá la orden de pago anulada, quitá esta factura de «Destino del cobro», guardala y volvé a anularla.',
    )
    // El número de la orden anulada también es un enlace: su página ofrece «Restaurar».
    const parts = blockParts(
      invoice,
      context([invoice, voided], finance),
      EMPTY_FINANCE,
    )
    expect(parts).toContainEqual({
      number: 'OP 0001-00000203',
      href: '/documentos/op-anulada',
    })
  })

  it('una factura que cubre remitos no, y junta los motivos en una sola explicación', () => {
    const covered = doc({
      id: 'remito-1',
      tipo: 'remito',
      numero: 'R-1',
      factura_id: invoice.id,
    })
    expect(
      documentTypeChangeBlock(
        invoice,
        context([invoice, covered]),
        EMPTY_FINANCE,
      ),
    ).toBe(
      'Cubre el remito R-1. Para cambiar el tipo, primero desmarcá el remito en «Remitos que cubre» y guardá.',
    )
    const block = documentTypeChangeBlock(
      invoice,
      context([invoice, covered, payment], {
        [payment.id]: {
          ...EMPTY_FINANCE,
          paymentAllocations: [
            {
              instrumentId: 'medio-1',
              budgetId: null,
              invoiceId: invoice.id,
              amount: '100',
            },
          ],
        },
      }),
      EMPTY_FINANCE,
    )
    // Un paso por oración, cada uno con su guardado: la orden de pago se guarda allá; los remitos, en esta factura.
    expect(block).toBe(
      'Tiene pagos vinculados (OP 0001-00000201) y cubre el remito R-1. Para cambiar el tipo, primero quitá esta factura de «Destino del cobro» en esa orden de pago y guardala. Después desmarcá el remito en «Remitos que cubre» y guardá esta factura.',
    )
  })

  it('los números no se cortan en el guion y las órdenes de pago y la factura que cubre son enlaces', () => {
    const other = doc({
      id: 'op-2',
      tipo: 'orden_pago',
      numero: '0001-00000202',
    })
    const allocation = {
      instrumentId: 'medio-1',
      budgetId: null,
      invoiceId: invoice.id,
      amount: '100',
    }
    const covered = doc({
      id: 'remito-1',
      tipo: 'remito',
      numero: '0001-00000451',
      factura_id: invoice.id,
    })
    expect(
      blockParts(
        invoice,
        context([invoice, payment, other, covered], {
          [payment.id]: {
            ...EMPTY_FINANCE,
            paymentAllocations: [allocation],
          },
          [other.id]: {
            ...EMPTY_FINANCE,
            paymentAllocations: [allocation],
          },
        }),
        EMPTY_FINANCE,
      ),
    ).toEqual([
      'Tiene pagos vinculados (',
      { number: 'OP 0001-00000201', href: '/documentos/op-1' },
      ' y ',
      { number: 'OP 0001-00000202', href: '/documentos/op-2' },
      ')',
      ' y ',
      'cubre el remito ',
      { number: '0001-00000451' },
      '. Para cambiar el tipo, primero quitá esta factura de «Destino del cobro» en esas órdenes de pago y guardalas.',
      ' Después desmarcá el remito en «Remitos que cubre» y guardá esta factura.',
    ])
    expect(
      blockParts(covered, context([invoice, covered]), EMPTY_FINANCE),
    ).toEqual([
      'Lo cubre la factura ',
      { number: 'FA 0001-00000101', href: '/documentos/factura-1' },
      '. Para cambiar el tipo, primero desmarcalo en «Remitos que cubre» de esa factura y guardala.',
    ])
  })

  it('un remito cubierto por una factura vigente no; si la factura está anulada, sí', () => {
    const deliveryNote = doc({
      id: 'remito-1',
      tipo: 'remito',
      factura_id: invoice.id,
    })
    expect(
      documentTypeChangeBlock(
        deliveryNote,
        context([invoice, deliveryNote]),
        EMPTY_FINANCE,
      ),
    ).toMatch(/^Lo cubre la factura FA 0001-00000101\./)
    expect(
      documentTypeChangeBlock(
        deliveryNote,
        context([{ ...invoice, deleted_at: '2026-12-01' }, deliveryNote]),
        EMPTY_FINANCE,
      ),
    ).toBeNull()
  })

  it('una orden de pago con medios no, ni con todos anulados (la base no los borra); sin medios, sí', () => {
    const blocked =
      'Tiene medios de pago cargados, que quedan como registro del cobro aunque estén anulados. Si la cargaste con el tipo equivocado, anulá la orden y cargá el documento de nuevo con el tipo que corresponde.'
    expect(
      documentTypeChangeBlock(payment, context([payment]), {
        paymentInstruments: [instrument('voided'), instrument('pending')],
      }),
    ).toBe(blocked)
    expect(
      documentTypeChangeBlock(payment, context([payment]), {
        paymentInstruments: [instrument('voided')],
      }),
    ).toBe(blocked)
    expect(
      documentTypeChangeBlock(payment, context([payment]), EMPTY_FINANCE),
    ).toBeNull()
  })
})

describe('qué explica la confirmación', () => {
  it('de factura a remito: lo que se quita, lo que se conserva y cuándo se aplica', () => {
    expect(documentTypeChangeQuestion('factura')).toBe(
      '¿Cambiar el tipo de esta factura?',
    )
    expect(documentTypeChangeSummary({ from: 'factura', to: 'remito' })).toBe(
      'Al pasarla a remito se quitan la distribución entre trabajos, el comprobante, el vencimiento y la OC de referencia. Se conservan el número, la fecha, el monto, las notas, los archivos y los presupuestos. El cambio se aplica al guardar.',
    )
    expect(
      documentTypeChangeSummary({
        from: 'factura',
        to: 'orden_compra',
        markedDeliveryNotes: true,
      }),
    ).toContain('la OC de referencia y los remitos marcados.')
  })

  it('sin tipo nuevo elegido, explica lo que se quita al pasar a cualquier otro', () => {
    expect(documentTypeChangeSummary({ from: 'remito' })).toMatch(
      /^Al pasarlo a otro tipo se quitan el equipo y el período\./,
    )
  })

  it('avisa lo que pide el tipo nuevo y si falta el presupuesto', () => {
    expect(
      documentTypeChangeSummary({ from: 'orden_compra', to: 'factura' }),
    ).toBe(
      'Al pasarla a factura no se quita nada de lo cargado. Se conservan el número, la fecha, el monto, las notas, los archivos y los presupuestos. Como factura, el monto total con IVA es obligatorio y se distribuye entre trabajos. El cambio se aplica al guardar.',
    )
    expect(
      documentTypeChangeSummary({
        from: 'factura',
        to: 'remito',
        hasBudgets: false,
      }),
    ).toContain('Vinculá un presupuesto antes de guardar.')
    expect(
      documentTypeChangeSummary({
        from: 'orden_compra',
        to: 'factura',
        hasBudgets: false,
      }),
    ).not.toContain('Vinculá un presupuesto')
  })

  it('de una orden de pago sin medios solo se quita la condición de pago', () => {
    expect(
      documentTypeChangeSummary({ from: 'orden_pago', to: 'remito' }),
    ).toMatch(/^Al pasarla a remito se quita la condición de pago\./)
  })

  it('solo pide motivo al sacar una factura, como la base', () => {
    expect(typeChangeNeedsReason('factura')).toBe(true)
    expect(typeChangeNeedsReason('orden_pago')).toBe(false)
    expect(typeChangeNeedsReason('remito')).toBe(false)
  })
})

describe('lo que viaja al guardar', () => {
  it('al sacar una factura u orden de pago guardada de su tipo manda la versión leída y el motivo, sin colecciones', () => {
    expect(typeChangeFinance('factura', 'remito', 3, 'Era un remito')).toEqual({
      expectedVersion: 3,
      correctionReason: 'Era un remito',
    })
    expect(typeChangeFinance('orden_pago', 'orden_compra', 1, '')).toEqual({
      expectedVersion: 1,
      correctionReason: '',
    })
  })

  it('en los demás casos no manda nada (el formulario financiero manda lo suyo)', () => {
    expect(typeChangeFinance('factura', 'factura', 3, '')).toBeUndefined()
    expect(typeChangeFinance('factura', 'orden_pago', 3, '')).toBeUndefined()
    expect(typeChangeFinance('remito', 'orden_compra', 1, '')).toBeUndefined()
    expect(typeChangeFinance(undefined, 'remito', 1, '')).toBeUndefined()
    expect(
      typeChangeFinance('factura', 'remito', undefined, 'x'),
    ).toBeUndefined()
  })
})

describe('encabezado de la página del documento', () => {
  it('sigue al tipo: el comprobante solo acompaña a las facturas', () => {
    const number = '0001-00000101'
    expect(
      documentHeadingTitle({ type: 'factura', invoiceType: 'FA', number }),
    ).toBe('Factura · FA 0001-00000101')
    expect(
      documentHeadingTitle({ type: 'remito', invoiceType: 'FA', number }),
    ).toBe('Remito · 0001-00000101')
    expect(
      documentHeadingNumber({ type: 'remito', invoiceType: 'FA', number }),
    ).toBe('0001-00000101')
    expect(
      documentHeadingTitle({
        type: 'orden_pago',
        invoiceType: null,
        number: '',
      }),
    ).toBe('Orden de pago · Sin número')
  })
})
