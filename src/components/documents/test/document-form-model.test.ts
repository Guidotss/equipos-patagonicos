import { describe, expect, it } from 'vitest'
import type {
  Document,
  DocumentContext,
  Invoice,
  OptionBudget,
} from '@/lib/documents/screens'
import {
  creditNoteDeliveryNotes,
  documentEntryNotes,
  documentEntryTitle,
  documentTypeErrors,
  EMPTY_DOCUMENT_CONTEXT,
  initialDocumentType,
  initialDocumentValues,
  invoiceDeliveryNotesMode,
  isCreditNote,
} from '.././document-form-model'

const budget: OptionBudget = {
  id: 'presupuesto-1',
  numero: 120,
  cliente_id: 'cliente-1',
  cliente_razon_social: 'Grúas del Sur',
  asunto: 'Izaje en Añelo',
  presupuesto_estado: 'en_curso',
}
const invoice = {
  id: 'factura-1',
  numero: '0001-00000123',
  tipo_comprobante: 'FA',
  exact_balance: '0',
} as Invoice
const context: DocumentContext = {
  ...EMPTY_DOCUMENT_CONTEXT,
  facturas: [invoice],
}
const savedDocument = { id: 'documento-1', tipo: 'factura' } as Document

describe('tipo inicial según la entrada', () => {
  it('sin entrada el tipo arranca sin elegir; nunca vuelve a «Remito» por defecto', () => {
    expect(initialDocumentType({})).toBe('')
    expect(initialDocumentValues({ options: [budget] }).tipo).toBe('')
    expect(
      initialDocumentValues({ options: [budget], budgetId: budget.id }).tipo,
    ).toBe('')
  })

  it('toma el tipo de la entrada y, al editar, el del documento', () => {
    expect(initialDocumentType({ type: 'factura' })).toBe('factura')
    expect(
      initialDocumentValues({ options: [budget], type: 'orden_pago' }).tipo,
    ).toBe('orden_pago')
    expect(
      initialDocumentType({ type: 'remito', document: savedDocument }),
    ).toBe('factura')
  })

  it('exige elegir un tipo válido antes de guardar', () => {
    expect(documentTypeErrors({ tipo: '' })).toEqual({
      'datos.tipo': 'Elegí el tipo de documento.',
    })
    expect(documentTypeErrors({ tipo: 'presupuesto' })).toEqual({
      'datos.tipo': 'Elegí el tipo de documento.',
    })
    expect(documentTypeErrors({ tipo: 'remito' })).toEqual({})
  })
})

describe('encabezado de un alta con presupuesto y tipo definidos', () => {
  const entry = { options: [budget], budgetId: budget.id }

  it('nombra el documento y el presupuesto de cada tipo', () => {
    expect(documentEntryTitle({ ...entry, type: 'factura' })).toBe(
      'Nueva factura · Presupuesto N° 120',
    )
    expect(documentEntryTitle({ ...entry, type: 'remito' })).toBe(
      'Nuevo remito · Presupuesto N° 120',
    )
    expect(documentEntryTitle({ ...entry, type: 'orden_compra' })).toBe(
      'Nueva orden de compra · Presupuesto N° 120',
    )
    expect(documentEntryTitle({ ...entry, type: 'orden_pago' })).toBe(
      'Nueva orden de pago · Presupuesto N° 120',
    )
  })

  it('al registrar el pago de una factura la nombra con su comprobante', () => {
    expect(
      documentEntryTitle({
        ...entry,
        type: 'orden_pago',
        invoiceId: invoice.id,
        initialContext: context,
      }),
    ).toBe('Registrar pago de FA 0001-00000123 · Presupuesto N° 120')
    expect(
      documentEntryTitle({
        ...entry,
        type: 'orden_pago',
        invoiceId: 'factura-anulada',
        initialContext: context,
      }),
    ).toBe('Nueva orden de pago · Presupuesto N° 120')
  })

  it('la OC de una cotización nombra la cotización', () => {
    expect(
      documentEntryTitle({
        ...entry,
        type: 'orden_compra',
        quote: { id: budget.id, version: '2026-12-01T10:00:00Z' },
      }),
    ).toBe('Nueva orden de compra · Cotización N° 120')
  })

  it('sin tipo, sin presupuesto conocido o al editar hay que mostrar «Presupuesto y tipo»', () => {
    expect(documentEntryTitle(entry)).toBeNull()
    expect(documentEntryTitle({ options: [budget], type: 'factura' })).toBe(
      null,
    )
    expect(
      documentEntryTitle({
        options: [budget],
        budgetId: 'presupuesto-anulado',
        type: 'factura',
      }),
    ).toBeNull()
    expect(
      documentEntryTitle({
        ...entry,
        type: 'factura',
        document: savedDocument,
      }),
    ).toBeNull()
  })

  it('nombra al cliente debajo del encabezado, salvo en la OC de una cotización', () => {
    expect(documentEntryNotes({ ...entry, type: 'factura' })).toEqual({
      client: 'Grúas del Sur',
      help: null,
    })
    expect(
      documentEntryNotes({
        ...entry,
        type: 'orden_compra',
        quote: { id: budget.id, version: '2026-12-01T10:00:00Z' },
      }),
    ).toEqual({ client: null, help: null })
    expect(documentEntryNotes(entry)).toEqual({ client: null, help: null })
  })

  it('al registrar el pago de una factura explica cómo aplicarlo a ella', () => {
    expect(
      documentEntryNotes({
        ...entry,
        type: 'orden_pago',
        invoiceId: invoice.id,
        initialContext: context,
      }).help,
    ).toBe(
      'Para aplicar el pago a FA 0001-00000123, cargá los medios y elegila en «Destino del cobro».',
    )
    expect(
      documentEntryNotes({
        ...entry,
        type: 'orden_pago',
        invoiceId: 'factura-anulada',
        initialContext: context,
      }).help,
    ).toBeNull()
  })
})

describe('«Registrar pago» de una factura compartida entre trabajos', () => {
  const other: OptionBudget = { ...budget, id: 'presupuesto-2', numero: 118 }
  const shared = {
    ...invoice,
    id: 'factura-compartida',
    numero: '0001-00000102',
    exact_balance: '900000.00',
  } as Invoice
  const sharedContext = (
    allocations: { budgetId: string | null; amount: string }[],
  ): DocumentContext => ({
    ...EMPTY_DOCUMENT_CONTEXT,
    budgets: [budget, other].map((item) => ({ ...item, equipmentId: null })),
    facturas: [shared],
    documentos: [
      {
        id: shared.id,
        tipo: 'factura',
        tipo_comprobante: 'FA',
        numero: shared.numero,
        deleted_at: null,
      } as Document,
    ],
    financeByDocument: {
      [shared.id]: {
        paymentInstruments: [],
        paymentAllocations: [],
        invoiceAllocations: allocations.map((row) => ({
          ...row,
          equipmentId: null,
          equipmentStatus: 'unknown' as const,
          historicalSettledAmount: '0',
        })),
      },
    },
  })
  const props = (initialContext: DocumentContext) => ({
    options: [budget, other],
    budgetId: budget.id,
    type: 'orden_pago' as const,
    invoiceId: shared.id,
    initialContext,
  })

  it('precarga el saldo de la parte de este trabajo, no el de toda la factura, y lo explica', () => {
    const context = sharedContext([
      { budgetId: budget.id, amount: '600000.00' },
      { budgetId: other.id, amount: '300000.00' },
    ])
    expect(initialDocumentValues(props(context)).monto).toBe('600.000,00')
    expect(documentEntryNotes(props(context)).help).toBe(
      'Esta factura es compartida con N° 118: el monto precargado es el saldo de la parte de este trabajo. Para aplicar el pago a FA 0001-00000102, cargá los medios y elegila en «Destino del cobro».',
    )
  })

  it('si la parte de este trabajo no tiene saldo, no precarga el de la otra', () => {
    const context = sharedContext([
      { budgetId: budget.id, amount: '0.00' },
      { budgetId: other.id, amount: '900000.00' },
    ])
    expect(initialDocumentValues(props(context)).monto).toBe('')
    expect(documentEntryNotes(props(context)).help).toMatch(
      /^Esta factura es compartida con N° 118, y la parte de este trabajo no tiene saldo\. /,
    )
  })

  it('con un cobro heredado sin trabajo, el saldo de la parte está por determinar: no precarga nada', () => {
    const context = sharedContext([
      { budgetId: budget.id, amount: '600000.00' },
      { budgetId: other.id, amount: '300000.00' },
    ])
    const legacy = {
      ...context,
      documentos: [
        ...context.documentos,
        {
          id: 'op-anterior',
          tipo: 'orden_pago',
          numero: '0001-00000050',
          deleted_at: null,
        } as Document,
      ],
      financeByDocument: {
        ...context.financeByDocument,
        'op-anterior': {
          invoiceAllocations: [],
          paymentInstruments: [
            {
              id: 'heredado',
              kind: 'legacy_unidentified',
              status: 'legacy_recognized',
              amount: '900000.00',
              receivedOn: null,
              dueOn: null,
              settledOn: null,
              reference: '',
              bank: '',
            },
          ],
          paymentAllocations: [
            {
              instrumentId: 'heredado',
              budgetId: null,
              invoiceId: shared.id,
              amount: '900000.00',
            },
          ],
        },
      },
    } as DocumentContext
    expect(initialDocumentValues(props(legacy)).monto).toBe('')
    expect(documentEntryNotes(props(legacy)).help).toMatch(
      /^Esta factura es compartida con N° 118, y el saldo de la parte de este trabajo está por determinar \(tiene cobros anteriores al sistema sin trabajo\): cargá el monto que corresponda\. /,
    )
  })

  it('una factura solo de este trabajo sigue precargando su saldo', () => {
    const context = sharedContext([
      { budgetId: budget.id, amount: '900000.00' },
    ])
    expect(initialDocumentValues(props(context)).monto).toBe('900.000,00')
    expect(documentEntryNotes(props(context)).help).toBe(
      'Para aplicar el pago a FA 0001-00000102, cargá los medios y elegila en «Destino del cobro».',
    )
  })
})

describe('nota de crédito en el formulario de factura', () => {
  it('solo es NC una factura con comprobante NC', () => {
    expect(isCreditNote({ tipo: 'factura', tipo_comprobante: 'NC' })).toBe(true)
    expect(isCreditNote({ tipo: 'factura', tipo_comprobante: 'FA' })).toBe(
      false,
    )
    // El comprobante queda en los valores al cambiar de tipo, pero solo aplica a facturas.
    expect(isCreditNote({ tipo: 'remito', tipo_comprobante: 'NC' })).toBe(false)
  })

  it('oculta «Remitos que cubre» en una NC salvo que ya tuviera remitos vinculados', () => {
    expect(
      invoiceDeliveryNotesMode({ tipo: 'factura', tipo_comprobante: 'FA' }, []),
    ).toBe('select')
    expect(
      invoiceDeliveryNotesMode({ tipo: 'factura', tipo_comprobante: 'ND' }, [
        'remito-1',
      ]),
    ).toBe('select')
    expect(
      invoiceDeliveryNotesMode({ tipo: 'factura', tipo_comprobante: 'NC' }, []),
    ).toBe('hidden')
    expect(
      invoiceDeliveryNotesMode({ tipo: 'factura', tipo_comprobante: 'NC' }, [
        'remito-1',
      ]),
    ).toBe('unlink')
  })

  it('en un alta destilda todos los remitos; al editar conserva solo los ya vinculados', () => {
    expect(creditNoteDeliveryNotes(['remito-1', 'remito-2'], [])).toEqual([])
    expect(
      creditNoteDeliveryNotes(['remito-1', 'remito-nuevo'], ['remito-1']),
    ).toEqual(['remito-1'])
  })
})
