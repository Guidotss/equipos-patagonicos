import { describe, expect, it } from 'vitest'
import type { DocumentContext } from '@/lib/documents/screens'
import {
  invoiceReconciliation,
  invoiceSharesForBudget,
  type InvoiceShare,
} from '../invoice-shares'

// Los dos trabajos del ejemplo local: la FA 102 ($ 900.000) se reparte 600.000 al N° 116139 y 300.000 al N° 116138.
const B38 = 'budget-116138'
const B39 = 'budget-116139'

const allocation = (
  budgetId: string | null,
  amount: string,
  historicalSettledAmount = '0',
) => ({ budgetId, amount, historicalSettledAmount })
const instrument = (id: string, kind: string, status: string) => ({
  id,
  kind,
  status,
})
const payment = (
  instrumentId: string,
  budgetId: string | null,
  invoiceId: string | null,
  amount: string,
) => ({ instrumentId, budgetId, invoiceId, amount })

function context(
  overrides: Partial<Record<string, object>> = {},
  documents: object[] = [],
): DocumentContext {
  return {
    budgets: [
      { id: B38, numero: 116138 },
      { id: B39, numero: 116139 },
    ],
    documentos: [
      {
        id: 'FA101',
        tipo: 'factura',
        tipo_comprobante: 'FA',
        deleted_at: null,
      },
      {
        id: 'FA102',
        tipo: 'factura',
        tipo_comprobante: 'FA',
        deleted_at: null,
      },
      { id: 'NC5', tipo: 'factura', tipo_comprobante: 'NC', deleted_at: null },
      { id: 'OP201', tipo: 'orden_pago', deleted_at: null },
      { id: 'OP202', tipo: 'orden_pago', deleted_at: null },
      ...documents,
    ],
    financeByDocument: {
      FA101: { invoiceAllocations: [allocation(B38, '1210000.00')] },
      FA102: {
        invoiceAllocations: [
          allocation(B39, '600000.00'),
          allocation(B38, '300000.00'),
        ],
      },
      NC5: { invoiceAllocations: [allocation(null, '50000.00')] },
      OP201: {
        paymentInstruments: [
          instrument('cheque-pendiente', 'check', 'pending'),
          instrument('cheque-acreditado', 'check', 'cleared'),
          instrument('retencion', 'withholding', 'confirmed'),
        ],
        paymentAllocations: [
          payment('cheque-pendiente', B38, 'FA101', '500000.00'),
          payment('cheque-acreditado', B38, 'FA101', '200000.00'),
          payment('retencion', B38, 'FA101', '100000.00'),
        ],
      },
      OP202: {
        paymentInstruments: [
          instrument('efectivo', 'cash', 'confirmed'),
          instrument('transferencia', 'transfer', 'pending'),
        ],
        paymentAllocations: [
          payment('efectivo', B39, null, '150000.00'),
          payment('transferencia', B39, 'FA102', '100000.00'),
        ],
      },
      ...overrides,
    },
  } as unknown as DocumentContext
}

describe('parte de cada factura que corresponde a un trabajo', () => {
  it('reparte la factura compartida y marca con quién se comparte', () => {
    const shares = invoiceSharesForBudget(context(), B39)
    expect(shares.FA102).toEqual({
      amount: '600000.00',
      // La transferencia programada reserva pero no cancela: igual que «Saldo a cobrar».
      balance: '600000.00',
      indeterminate: false,
      collected: false,
      sharedWith: [{ id: B38, number: 116138 }],
      undistributed: '0.00',
      split: true,
    })
    expect(invoiceSharesForBudget(context(), B38).FA102).toMatchObject({
      amount: '300000.00',
      balance: '300000.00',
      sharedWith: [{ id: B39, number: 116139 }],
      split: true,
    })
  })

  it('una factura de un solo trabajo no está repartida y descuenta lo acreditado y retenido', () => {
    expect(invoiceSharesForBudget(context(), B38).FA101).toEqual({
      amount: '1210000.00',
      balance: '910000.00',
      indeterminate: false,
      collected: true,
      sharedWith: [],
      undistributed: '0.00',
      split: false,
    })
  })

  it('deja afuera la NC y las facturas anuladas', () => {
    const shares = invoiceSharesForBudget(
      context({ FA103: { invoiceAllocations: [allocation(B39, '10.00')] } }, [
        {
          id: 'FA103',
          tipo: 'factura',
          tipo_comprobante: 'FA',
          deleted_at: '2026-12-01',
        },
      ]),
      B39,
    )
    expect(shares.NC5).toBeUndefined()
    expect(shares.FA103).toBeUndefined()
  })

  it('el cobro heredado reconocido reemplaza al anterior al sistema; no cuentan los anulados ni las OP anuladas', () => {
    const shares = invoiceSharesForBudget(
      context(
        {
          FA102: {
            invoiceAllocations: [
              allocation(B39, '600000.00', '50000.00'),
              allocation(B38, '300000.00'),
            ],
          },
          OP203: {
            paymentInstruments: [
              instrument(
                'heredado',
                'legacy_unidentified',
                'legacy_recognized',
              ),
              instrument('anulado', 'cash', 'voided'),
            ],
            paymentAllocations: [
              payment('heredado', B39, 'FA102', '25000.00'),
              payment('anulado', B39, 'FA102', '1000.00'),
            ],
          },
          OP204: {
            paymentInstruments: [
              instrument('efectivo-op-anulada', 'cash', 'confirmed'),
            ],
            paymentAllocations: [
              payment('efectivo-op-anulada', B39, 'FA102', '7000.00'),
            ],
          },
        },
        [
          { id: 'OP203', tipo: 'orden_pago', deleted_at: null },
          { id: 'OP204', tipo: 'orden_pago', deleted_at: '2026-12-10' },
        ],
      ),
      B39,
    )
    // Lo que las OP aplican o reservan en (FA102, N° 116139) reemplaza los 50.000 históricos: 25.000 reconocidos más
    // la transferencia programada de 100.000 de la base. Queda 600.000 − 25.000 reconocidos.
    expect(shares.FA102).toMatchObject({
      balance: '575000.00',
      collected: true,
    })
  })

  it('una parte sin trabajo también reparte la factura, sin marcarla como compartida', () => {
    const shares = invoiceSharesForBudget(
      context({
        FA102: {
          invoiceAllocations: [
            allocation(B39, '600000.00'),
            allocation(null, '300000.00'),
          ],
        },
      }),
      B39,
    )
    expect(shares.FA102).toMatchObject({
      sharedWith: [],
      undistributed: '300000.00',
      split: true,
    })
    // Sin parte para este trabajo y sin otros trabajos, se ve como hoy: es la factura a distribuir.
    expect(
      invoiceSharesForBudget(
        context({
          FA102: { invoiceAllocations: [allocation(null, '900000.00')] },
        }),
        B39,
      ).FA102.split,
    ).toBe(false)
  })

  it('un cobro heredado sin trabajo aplicado a la factura deja la parte por determinar, no a cobrar', () => {
    // La migración dejó la factura heredada sin trabajo y su cobro como «Trabajo desconocido»; después se repartió.
    const legacy = (status: string) =>
      context(
        {
          OP203: {
            paymentInstruments: [
              instrument('heredado', 'legacy_unidentified', status),
            ],
            paymentAllocations: [
              payment('heredado', null, 'FA102', '900000.00'),
            ],
          },
        },
        [{ id: 'OP203', tipo: 'orden_pago', deleted_at: null }],
      )
    expect(
      invoiceSharesForBudget(legacy('legacy_recognized'), B39).FA102,
    ).toMatchObject({
      amount: '600000.00',
      indeterminate: true,
      split: true,
    })
    // Un cheque o una transferencia por acreditar sin trabajo también la dejan por determinar, como en
    // v_presupuestos; un medio anulado o sin clasificar, no.
    const pending = context(
      {
        OP203: {
          paymentInstruments: [instrument('cheque', 'check', 'pending')],
          paymentAllocations: [payment('cheque', null, 'FA102', '10.00')],
        },
      },
      [{ id: 'OP203', tipo: 'orden_pago', deleted_at: null }],
    )
    expect(invoiceSharesForBudget(pending, B39).FA102.indeterminate).toBe(true)
    expect(
      invoiceSharesForBudget(legacy('legacy_unclassified'), B39).FA102
        .indeterminate,
    ).toBe(false)
    expect(
      invoiceSharesForBudget(legacy('voided'), B39).FA102.indeterminate,
    ).toBe(false)
    // Solo la factura a la que se aplicó el cobro; una OP anulada no cuenta.
    expect(
      invoiceSharesForBudget(legacy('legacy_recognized'), B38).FA101
        .indeterminate,
    ).toBe(false)
    const voidedOrder = context(
      {
        OP203: {
          paymentInstruments: [
            instrument('heredado', 'legacy_unidentified', 'legacy_recognized'),
          ],
          paymentAllocations: [payment('heredado', null, 'FA102', '900000.00')],
        },
      },
      [{ id: 'OP203', tipo: 'orden_pago', deleted_at: '2026-12-10' }],
    )
    expect(invoiceSharesForBudget(voidedOrder, B39).FA102.indeterminate).toBe(
      false,
    )
  })

  it('si el otro trabajo no está entre los del cliente, lo deja sin número', () => {
    const shares = invoiceSharesForBudget(
      context({
        FA102: {
          invoiceAllocations: [
            allocation(B39, '600000.00'),
            allocation('otro', '300000.00'),
          ],
        },
      }),
      B39,
    )
    expect(shares.FA102.sharedWith).toEqual([{ id: 'otro', number: null }])
  })
})

describe('cuenta de los saldos de facturas contra «Saldo a cobrar»', () => {
  const shares = invoiceSharesForBudget(context(), B39)

  it('explica la diferencia con los pagos sin factura', () => {
    expect(
      invoiceReconciliation({
        shares,
        linkedInvoiceIds: ['FA102'],
        advances: '150000.00',
        balance: '450000.00',
      }),
    ).toEqual({
      invoices: '600000.00',
      advances: '150000.00',
      unlinked: '0.00',
      balance: '450000.00',
    })
  })

  it('no muestra nada si las facturas ya dan el saldo, si no hay facturas o si el saldo está indeterminado', () => {
    const own = invoiceSharesForBudget(context(), B38)
    expect(
      invoiceReconciliation({
        shares: own,
        linkedInvoiceIds: ['FA101', 'FA102', 'NC5'],
        advances: '0',
        balance: '1210000.00',
      }),
    ).toBeNull()
    expect(
      invoiceReconciliation({
        shares,
        linkedInvoiceIds: [],
        advances: '150000.00',
        balance: '-150000.00',
      }),
    ).toBeNull()
    expect(
      invoiceReconciliation({
        shares,
        linkedInvoiceIds: ['FA102'],
        advances: '150000.00',
        balance: null,
      }),
    ).toBeNull()
  })

  it('suma aparte una factura distribuida al trabajo que no está vinculada a él', () => {
    const own = invoiceSharesForBudget(context(), B38)
    expect(
      invoiceReconciliation({
        shares: own,
        linkedInvoiceIds: ['FA102'],
        advances: '0',
        balance: '1210000.00',
      }),
    ).toEqual({
      invoices: '300000.00',
      advances: '0.00',
      unlinked: '910000.00',
      balance: '1210000.00',
    })
  })

  it('con un crédito a favor, la cuenta da negativo', () => {
    const paid = {
      FA102: { ...shares.FA102, balance: '0.00' },
    } satisfies Record<string, InvoiceShare>
    expect(
      invoiceReconciliation({
        shares: paid,
        linkedInvoiceIds: ['FA102'],
        advances: '150000.00',
        balance: '-150000.00',
      }),
    ).toMatchObject({ invoices: '0.00', balance: '-150000.00' })
  })

  it('con la parte de una factura por determinar no explica nada', () => {
    expect(
      invoiceReconciliation({
        shares: { FA102: { ...shares.FA102, indeterminate: true } },
        linkedInvoiceIds: ['FA102'],
        advances: '150000.00',
        balance: '450000.00',
      }),
    ).toBeNull()
  })

  it('si la cuenta no cierra no explica nada', () => {
    expect(
      invoiceReconciliation({
        shares,
        linkedInvoiceIds: ['FA102'],
        advances: '100000.00',
        balance: '450000.00',
      }),
    ).toBeNull()
  })
})
