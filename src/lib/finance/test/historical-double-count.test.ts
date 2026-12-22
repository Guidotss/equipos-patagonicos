import { describe, expect, it } from 'vitest'
import type { DocumentContext } from '@/lib/documents/screens'
import {
  historicalDoubleCount,
  historicalDoubleCountText,
} from '../historical-double-count'

const invoice = (id: string, extra: object = {}) => ({
  id,
  tipo: 'factura',
  tipo_comprobante: 'FA',
  numero: id,
  deleted_at: null,
  ...extra,
})
const order = (id: string, extra: object = {}) => ({
  id,
  tipo: 'orden_pago',
  numero: id,
  deleted_at: null,
  ...extra,
})
const historical = (budgetId: string, amount: string) => ({
  invoiceAllocations: [{ budgetId, amount, historicalSettledAmount: amount }],
})
const payment = (
  status: string,
  budgetId: string,
  invoiceId: string | null,
  amount = '100.00',
) => ({
  paymentInstruments: [{ id: `${status}-instrument`, status }],
  paymentAllocations: [
    { instrumentId: `${status}-instrument`, budgetId, invoiceId, amount },
  ],
})

function context(
  documentos: object[],
  financeByDocument: Record<string, object>,
): DocumentContext {
  return { documentos, financeByDocument } as unknown as DocumentContext
}

describe('pago sin factura que puede ser el cobro histórico', () => {
  it('lo señala cuando el trabajo tiene un pago sin factura y una factura que figura cobrada en la carga histórica', () => {
    const documents = [invoice('FA1401'), order('OP12995')]
    expect(
      historicalDoubleCount(
        context(documents, {
          FA1401: historical('work', '100.00'),
          OP12995: payment('confirmed', 'work', null),
        }),
        'work',
      ),
    ).toEqual({
      invoices: [documents[0]],
      paymentOrders: [documents[1]],
      reason: true,
    })
  })

  it('avisa el motivo si el destino guardado que hay que mover es de un pago ya acreditado o retenido', () => {
    const documents = [invoice('FA1401'), order('OP12995')]
    expect(
      historicalDoubleCount(
        context(documents, {
          FA1401: historical('work', '100.00'),
          OP12995: payment('pending', 'work', null),
        }),
        'work',
      ),
    ).toMatchObject({ reason: false })
    expect(
      historicalDoubleCount(
        context(documents, {
          FA1401: historical('work', '100.00'),
          OP12995: payment('cleared', 'work', null),
        }),
        'work',
      ),
    ).toMatchObject({ reason: true })
  })

  it('también señala una factura anulada que sigue cobrada en la carga histórica: hay que restaurarla', () => {
    const voided = invoice('FA1401', { deleted_at: '2026-12-01' })
    const documents = [voided, order('OP12995')]
    expect(
      historicalDoubleCount(
        context(documents, {
          FA1401: historical('work', '100.00'),
          OP12995: payment('confirmed', 'work', null),
        }),
        'work',
      ),
    ).toEqual({
      invoices: [voided],
      paymentOrders: [documents[1]],
      reason: true,
    })
  })

  it('no lo señala si el pago ya reemplaza al cobro histórico, si está anulado o rechazado, o si es de otro trabajo', () => {
    const documents = [invoice('FA1401'), order('OP12995')]
    for (const [finance, budget] of [
      [payment('confirmed', 'work', 'FA1401'), 'work'],
      [payment('rejected', 'work', null), 'work'],
      [payment('voided', 'work', null), 'work'],
      [payment('confirmed', 'other', null), 'work'],
    ] as const)
      expect(
        historicalDoubleCount(
          context(documents, {
            FA1401: historical('work', '100.00'),
            OP12995: finance,
          }),
          budget,
        ),
      ).toBeNull()
    expect(
      historicalDoubleCount(
        context(
          [invoice('FA1401'), order('OP12995', { deleted_at: '2026-12-01' })],
          {
            FA1401: historical('work', '100.00'),
            OP12995: payment('confirmed', 'work', null),
          },
        ),
        'work',
      ),
    ).toBeNull()
  })

  it('no lo señala sin cobro histórico vigente: NC o ya reemplazado por otra orden', () => {
    for (const document of [invoice('FA1401', { tipo_comprobante: 'NC' })])
      expect(
        historicalDoubleCount(
          context([document, order('OP12995')], {
            FA1401: historical('work', '100.00'),
            OP12995: payment('confirmed', 'work', null),
          }),
          'work',
        ),
      ).toBeNull()
    expect(
      historicalDoubleCount(
        context([invoice('FA1401'), order('OP12995'), order('OP-REAL')], {
          FA1401: historical('work', '100.00'),
          OP12995: payment('confirmed', 'work', null),
          'OP-REAL': payment('pending', 'work', 'FA1401'),
        }),
        'work',
      ),
    ).toBeNull()
  })
})

describe('texto del aviso en la ficha del presupuesto', () => {
  const sentence = (parts: { before: string; after: string }) =>
    `${parts.before}OP-1${parts.after}`
  const op = order('OP-1') as never

  it('una factura vigente: elegirla en «Factura» y guardar (con motivo si hace falta)', () => {
    expect(
      sentence(
        historicalDoubleCountText({
          invoices: [invoice('FA 1') as never],
          paymentOrders: [op],
          reason: false,
        }),
      ),
    ).toBe(
      'La factura FA FA 1 figura cobrada en la carga histórica y este trabajo también tiene pagos sin factura. Si son el mismo cobro, abrí la orden de pago OP-1 y, en «Destino del cobro», elegí esa factura en «Factura». Después guardá: así no se cuenta dos veces.',
    )
    expect(
      sentence(
        historicalDoubleCountText({
          invoices: [invoice('FA 1') as never],
          paymentOrders: [op],
          reason: true,
        }),
      ),
    ).toBe(
      'La factura FA FA 1 figura cobrada en la carga histórica y este trabajo también tiene pagos sin factura. Si son el mismo cobro, abrí la orden de pago OP-1 y, en «Destino del cobro», elegí esa factura en «Factura». Después escribí un motivo y guardá: así no se cuenta dos veces.',
    )
  })

  it('una factura anulada: primero restaurarla', () => {
    expect(
      sentence(
        historicalDoubleCountText({
          invoices: [invoice('FA 1', { deleted_at: '2026-12-01' }) as never],
          paymentOrders: [op],
          reason: true,
        }),
      ),
    ).toBe(
      'La factura FA FA 1 está anulada, pero figura cobrada en la carga histórica, y este trabajo también tiene pagos sin factura. Si son el mismo cobro, restaurá la factura, abrí la orden de pago OP-1 y, en «Destino del cobro», elegí esa factura en «Factura». Después escribí un motivo y guardá: así no se cuenta dos veces.',
    )
  })

  it('varias facturas: marca las anuladas', () => {
    expect(
      historicalDoubleCountText({
        invoices: [
          invoice('FA 1') as never,
          invoice('FA 2', { deleted_at: '2026-12-01' }) as never,
        ],
        paymentOrders: [op, order('OP-2') as never],
        reason: false,
      }),
    ).toEqual({
      before:
        'Las facturas FA FA 1, FA FA 2 (anulada) figuran cobradas en la carga histórica y este trabajo también tiene pagos sin factura. Si son el mismo cobro, restaurá la factura FA FA 2, abrí las órdenes de pago ',
      after:
        ' y, en «Destino del cobro», elegí la factura que corresponde en «Factura». Después guardá: así no se cuenta dos veces.',
    })
  })
})
