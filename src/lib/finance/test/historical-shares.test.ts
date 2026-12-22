import { describe, expect, it } from 'vitest'
import type { DocumentContext } from '@/lib/documents/screens'
import {
  effectiveHistorical,
  historicalShareKey,
  historicalShares,
} from '.././historical-shares'

const row = (budgetId: string | null, historicalSettledAmount: string) => ({
  budgetId,
  amount: historicalSettledAmount,
  historicalSettledAmount,
})
const instrument = (id: string, status: string) => ({ id, status })
const payment = (
  instrumentId: string,
  budgetId: string | null,
  invoiceId: string | null,
  amount: string,
) => ({ instrumentId, budgetId, invoiceId, amount })

function context(
  finance: Record<string, object>,
  documents: object[] = [],
): DocumentContext {
  return {
    documentos: [
      { id: 'FA1', tipo: 'factura', deleted_at: null },
      ...Object.keys(finance)
        .filter((id) => id.startsWith('OP'))
        .map((id) => ({ id, tipo: 'orden_pago', deleted_at: null })),
      ...documents,
    ],
    financeByDocument: finance,
  } as unknown as DocumentContext
}

describe('cobro histórico efectivo por factura y trabajo', () => {
  it('lo que aplican o reservan las OP reemplaza al cobro histórico, sin bajar de cero', () => {
    const shares = historicalShares(
      context({
        FA1: {
          invoiceAllocations: [row('work', '1000.00'), row('other', '200.00')],
        },
        OP1: {
          paymentInstruments: [
            instrument('cash', 'confirmed'),
            instrument('check', 'pending'),
            instrument('rejected', 'rejected'),
            instrument('voided', 'voided'),
          ],
          paymentAllocations: [
            payment('cash', 'work', 'FA1', '300.00'),
            payment('check', 'work', 'FA1', '150.00'),
            payment('rejected', 'work', 'FA1', '400.00'),
            payment('voided', 'work', 'FA1', '400.00'),
            payment('cash', 'other', null, '50.00'),
          ],
        },
        OP2: {
          paymentInstruments: [instrument('transfer', 'confirmed')],
          paymentAllocations: [payment('transfer', 'other', 'FA1', '250.00')],
        },
      }),
    )
    expect(shares.get(historicalShareKey('FA1', 'work'))).toEqual({
      historical: BigInt(100000),
      identified: BigInt(45000),
      effective: BigInt(55000),
    })
    expect(effectiveHistorical(shares, 'FA1', 'other')).toBe(BigInt(0))
  })

  it('agrupa las filas del mismo trabajo antes de restar y deja afuera las OP anuladas o excluidas', () => {
    const finance = {
      FA1: {
        invoiceAllocations: [row('work', '600.00'), row('work', '400.00')],
      },
      OP1: {
        paymentInstruments: [instrument('cash', 'confirmed')],
        paymentAllocations: [payment('cash', 'work', 'FA1', '700.00')],
      },
      OP9: {
        paymentInstruments: [instrument('old', 'confirmed')],
        paymentAllocations: [payment('old', 'work', 'FA1', '300.00')],
      },
    }
    const documents = context(finance).documentos.map((document) =>
      document.id === 'OP9'
        ? { ...document, deleted_at: '2026-12-01' }
        : document,
    )
    const withVoided = { ...context(finance), documentos: documents }
    expect(
      effectiveHistorical(historicalShares(withVoided), 'FA1', 'work'),
    ).toBe(BigInt(30000))
    expect(
      effectiveHistorical(
        historicalShares(withVoided, { excludeOpIds: ['OP1'] }),
        'FA1',
        'work',
      ),
    ).toBe(BigInt(100000))
  })

  it('cuenta la parte sin trabajo y las facturas anuladas', () => {
    const shares = historicalShares(
      context(
        {
          FA1: { invoiceAllocations: [row(null, '80.00')] },
          FA2: { invoiceAllocations: [row('work', '90.00')] },
          OP1: {
            paymentInstruments: [
              instrument('legacy', 'legacy_recognized'),
              instrument('cash', 'confirmed'),
            ],
            paymentAllocations: [
              payment('legacy', null, 'FA1', '30.00'),
              payment('cash', 'work', 'FA2', '10.00'),
            ],
          },
        },
        [{ id: 'FA2', tipo: 'factura', deleted_at: '2026-12-01' }],
      ),
    )
    expect(effectiveHistorical(shares, 'FA1', null)).toBe(BigInt(5000))
    expect(effectiveHistorical(shares, 'FA2', 'work')).toBe(BigInt(8000))
    expect(effectiveHistorical(shares, 'FA3', 'work')).toBe(BigInt(0))
  })
})

describe('cobro histórico con un borrador sin guardar', () => {
  it('suma lo que identifica el borrador (importes como se escriben) en vez de la versión guardada', () => {
    const finance = {
      FA1: { invoiceAllocations: [row('work', '1000.00')] },
      OP1: {
        paymentInstruments: [instrument('cash', 'confirmed')],
        paymentAllocations: [payment('cash', 'work', 'FA1', '1000.00')],
      },
    }
    const draft = {
      paymentInstruments: [
        instrument('cash', 'confirmed'),
        instrument('check', 'rejected'),
      ],
      paymentAllocations: [
        payment('cash', 'work', 'FA1', '250,50'),
        payment('check', 'work', 'FA1', '100.00'),
      ],
    } as never
    expect(
      effectiveHistorical(
        historicalShares(context(finance), {
          excludeOpIds: ['OP1'],
          drafts: [draft],
        }),
        'FA1',
        'work',
      ),
    ).toBe(BigInt(74950))
  })
})
