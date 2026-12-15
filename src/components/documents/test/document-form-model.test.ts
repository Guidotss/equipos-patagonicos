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
