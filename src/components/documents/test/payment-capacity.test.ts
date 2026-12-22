import { describe, expect, it } from 'vitest'
import type { DocumentContext } from '@/lib/documents/screens'
import type {
  DocumentFinance,
  PaymentAllocation,
  PaymentInstrument,
} from '@/lib/finance/contracts'
import {
  paymentInvoiceCapacity,
  paymentInvoiceLedger,
} from '.././payment-capacity'

const instrument: PaymentInstrument = {
  id: 'own',
  kind: 'cash',
  status: 'confirmed',
  amount: '100.01',
  receivedOn: null,
  dueOn: null,
  settledOn: '2024-06-20',
  reference: '',
  bank: '',
}
const allocation: PaymentAllocation = {
  id: 'allocation',
  instrumentId: 'own',
  invoiceId: 'invoice',
  budgetId: 'work',
  amount: '100.01',
}
const finance: DocumentFinance = {
  invoiceAllocations: [],
  paymentInstruments: [instrument],
  paymentAllocations: [allocation],
}
const context = {
  facturas: [{ id: 'invoice', exact_available: '0.00' }],
  documentos: [
    { id: 'invoice', tipo: 'factura', deleted_at: null },
    { id: 'op', tipo: 'orden_pago', deleted_at: null },
  ],
  financeByDocument: {
    invoice: {
      invoiceAllocations: [
        { budgetId: 'work', amount: '100.01', historicalSettledAmount: '0' },
      ],
    },
    op: finance,
  },
} as unknown as DocumentContext

describe('capacidad de factura al editar una OP', () => {
  it('devuelve la reserva propia al deseleccionar una factura totalmente cubierta', () => {
    const row = { ...allocation, invoiceId: null }
    const capacity = paymentInvoiceCapacity(context, new Set(['own']), {
      ...finance,
      paymentAllocations: [row],
    })
    expect(capacity('invoice', row)).toBe(BigInt(10001))
  })

  it('descuenta las otras filas del borrador una sola vez y mantiene centavos exactos', () => {
    const row = { ...allocation, amount: '60,00' }
    const second = {
      ...allocation,
      id: 'second',
      instrumentId: 'new',
      amount: '40,01',
    }
    const draft = {
      ...finance,
      paymentInstruments: [instrument, { ...instrument, id: 'new' }],
      paymentAllocations: [row, second],
    }
    const capacity = paymentInvoiceCapacity(context, new Set(['own']), draft)
    expect(capacity('invoice', row)).toBe(BigInt(6000))
    expect(capacity('invoice', { ...second, invoiceId: null })).toBe(BigInt(0))
    expect(capacity('invoice', second)).toBe(BigInt(4001))
  })

  it('respeta reservas ajenas y el límite global entre trabajos; el cobro histórico no ocupa lugar', () => {
    const other = {
      ...instrument,
      id: 'other',
      status: 'pending' as const,
      kind: 'check' as const,
    }
    const shared = {
      ...context,
      facturas: [{ id: 'invoice', exact_available: '10.00' }],
      documentos: [
        ...context.documentos,
        { id: 'other-op', tipo: 'orden_pago', deleted_at: null },
      ],
      financeByDocument: {
        ...context.financeByDocument,
        invoice: {
          invoiceAllocations: [
            {
              budgetId: 'work',
              amount: '100.01',
              historicalSettledAmount: '20.00',
            },
            {
              budgetId: 'other-work',
              amount: '100.00',
              historicalSettledAmount: '0',
            },
          ],
        },
        'other-op': {
          paymentInstruments: [other],
          paymentAllocations: [
            { ...allocation, instrumentId: 'other', amount: '30.00' },
          ],
        },
      },
    } as unknown as DocumentContext
    const row = { ...allocation, invoiceId: null }
    const capacity = paymentInvoiceCapacity(shared, new Set(['own']), {
      ...finance,
      paymentAllocations: [],
    })
    // 100,01 de la parte del trabajo menos 30,00 reservados por otra orden: los 20,00 históricos se reemplazan.
    expect(capacity('invoice', row)).toBe(BigInt(7001))
    expect(capacity('invoice', { ...row, budgetId: 'other-work' })).toBe(
      BigInt(10000),
    )
    const freshCapacity = paymentInvoiceCapacity(shared, new Set(), {
      ...finance,
      paymentAllocations: [],
    })
    expect(freshCapacity('invoice', { ...row, budgetId: 'other-work' })).toBe(
      BigInt(1000),
    )
  })
})

describe('saldo de cada factura en «Destino del cobro»', () => {
  const second = {
    ...allocation,
    id: 'second',
    instrumentId: 'new',
    amount: '40,01',
  }
  const draft = (amount: string) => ({
    ...finance,
    paymentInstruments: [instrument, { ...instrument, id: 'new' }],
    paymentAllocations: [{ ...allocation, amount }, second],
  })

  it('muestra el mismo disponible en todas las filas y una sola línea por factura y trabajo', () => {
    const ledger = paymentInvoiceLedger(
      context,
      new Set(['own']),
      draft('60,00'),
    )
    expect(ledger.available('invoice', 'work')).toBe(BigInt(10001))
    expect(ledger.balances()).toEqual([
      {
        invoiceId: 'invoice',
        budgetId: 'work',
        available: BigInt(10001),
        applied: BigInt(10001),
        pending: BigInt(0),
        remaining: BigInt(0),
        historical: BigInt(0),
      },
    ])
  })

  it('separa lo que esta orden tiene por acreditar: ocupa lugar en la factura pero todavía no baja su saldo', () => {
    const check = {
      ...instrument,
      id: 'new',
      kind: 'check' as const,
      status: 'pending' as const,
    }
    const [balance] = paymentInvoiceLedger(context, new Set(['own']), {
      ...finance,
      paymentInstruments: [instrument, check],
      paymentAllocations: [{ ...allocation, amount: '60,00' }, second],
    }).balances()
    expect(balance).toMatchObject({
      applied: BigInt(10001),
      pending: BigInt(4001),
      remaining: BigInt(0),
    })
    // Sin otras órdenes por acreditar, el saldo de la ficha y de Inicio es lo que queda más lo que está por acreditar.
    expect(balance.remaining + balance.pending).toBe(BigInt(4001))
  })

  it('el cobro histórico no resta del disponible: muestra cuánto reemplaza esta orden, sin lo que ya reemplazaron otras', () => {
    const own = {
      ...finance,
      paymentAllocations: [{ ...allocation, amount: '70.01' }],
    }
    const historicalContext = {
      ...context,
      // La vista ya descuenta lo que aplican esta orden (70,01) y la otra (30,00); la parte histórica no ocupa lugar.
      facturas: [{ id: 'invoice', exact_available: '0.00' }],
      documentos: [
        ...context.documentos,
        { id: 'other-op', tipo: 'orden_pago', deleted_at: null },
      ],
      financeByDocument: {
        ...context.financeByDocument,
        op: own,
        invoice: {
          invoiceAllocations: [
            {
              budgetId: 'work',
              amount: '100.01',
              historicalSettledAmount: '100.01',
            },
          ],
        },
        // Otra orden ya aplicó 30,00 a la misma factura y trabajo: de lo histórico quedan 70,01 por reemplazar.
        'other-op': {
          paymentInstruments: [{ ...instrument, id: 'other' }],
          paymentAllocations: [
            { ...allocation, instrumentId: 'other', amount: '30.00' },
          ],
        },
      },
    } as unknown as DocumentContext
    const ledger = paymentInvoiceLedger(
      historicalContext,
      new Set(['own']),
      own,
    )
    expect(ledger.historical('invoice', 'work')).toBe(BigInt(7001))
    expect(ledger.balances()).toEqual([
      {
        invoiceId: 'invoice',
        budgetId: 'work',
        available: BigInt(7001),
        applied: BigInt(7001),
        pending: BigInt(0),
        remaining: BigInt(0),
        historical: BigInt(7001),
      },
    ])
    // Un rechazo en la otra orden devuelve su parte: el cobro histórico vuelve a contar entero.
    const rejected = paymentInvoiceLedger(
      {
        ...historicalContext,
        financeByDocument: {
          ...historicalContext.financeByDocument,
          'other-op': {
            paymentInstruments: [
              {
                ...instrument,
                id: 'other',
                kind: 'check',
                status: 'rejected',
              },
            ],
            paymentAllocations: [
              { ...allocation, instrumentId: 'other', amount: '30.00' },
            ],
          },
        },
      } as unknown as DocumentContext,
      new Set(['own']),
      own,
    )
    expect(rejected.historical('invoice', 'work')).toBe(BigInt(10001))
  })

  it('avisa cuánto se pasan los destinos', () => {
    const [balance] = paymentInvoiceLedger(
      context,
      new Set(['own']),
      draft('70,00'),
    ).balances()
    expect(balance.remaining).toBe(BigInt(-1000))
  })
})
