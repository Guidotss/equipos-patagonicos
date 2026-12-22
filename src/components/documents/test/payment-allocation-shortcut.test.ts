import { describe, expect, it } from 'vitest'
import type { DocumentContext } from '@/lib/documents/screens'
import type {
  DocumentFinance,
  PaymentAllocation,
  PaymentInstrument,
} from '@/lib/finance/contracts'
import {
  paymentAllocationShortcut,
  paymentOrderHint,
  paymentShortcutAction,
  paymentShortcutHelp,
  rowHistoricalInvoices,
  rowHistoricalNote,
  shortcutAppliedNotice,
} from '../payment-allocation-shortcut'
import { paymentInvoiceLedger } from '../payment-capacity'

const instrument = (
  id: string,
  kind: PaymentInstrument['kind'],
  status: PaymentInstrument['status'],
  amount: string,
): PaymentInstrument => ({
  id,
  kind,
  status,
  amount,
  receivedOn: null,
  dueOn: kind === 'transfer' && status === 'pending' ? '2026-12-30' : null,
  settledOn: ['confirmed', 'cleared'].includes(status) ? '2026-11-20' : null,
  reference: '',
  bank: '',
})
const allocation = (
  id: string,
  instrumentId: string,
  budgetId: string | null,
  invoiceId: string | null,
  amount: string,
): PaymentAllocation => ({ id, instrumentId, budgetId, invoiceId, amount })

type Invoice = {
  id: string
  numero?: string
  tipo_comprobante?: string
  /** Anulada: queda en los documentos del cliente, pero no en v_facturas. */
  voided?: boolean
  available: string
  rows: { budgetId: string | null; amount: string; historical?: string }[]
}

/** Cliente con un trabajo (N° 101), sus facturas y otras órdenes de pago. */
function context({
  invoices = [
    {
      id: 'FA1',
      numero: '0001-00000001',
      available: '100.00',
      rows: [{ budgetId: 'work', amount: '100.00' }],
    },
  ],
  orders = {},
  budgets = [{ id: 'work', numero: 101, presupuesto_estado: 'en_curso' }],
  links = {},
  orderBudgets = {},
}: {
  invoices?: Invoice[]
  orders?: Record<string, Partial<DocumentFinance>>
  budgets?: { id: string; numero: number; presupuesto_estado: string }[]
  /** Trabajos vinculados a cada factura (documento_presupuestos). */
  links?: Record<string, string[]>
  /** Trabajos vinculados a cada orden; sin dato, el trabajo N° 101. */
  orderBudgets?: Record<string, string[]>
} = {}): DocumentContext {
  return {
    budgets: budgets.map((budget) => ({
      ...budget,
      cliente_id: 'client',
      cliente_razon_social: 'Cliente',
      asunto: 'Trabajo',
      equipmentId: null,
    })),
    documentos: [
      ...invoices.map((invoice) => ({
        id: invoice.id,
        tipo: 'factura',
        tipo_comprobante: invoice.tipo_comprobante ?? 'FA',
        numero: invoice.numero ?? invoice.id,
        deleted_at: invoice.voided ? '2026-12-01T14:00:00Z' : null,
      })),
      ...Object.keys(orders).map((id) => ({
        id,
        tipo: 'orden_pago',
        numero: id,
        deleted_at: null,
      })),
    ],
    facturas: invoices
      .filter((invoice) => !invoice.voided)
      .map((invoice) => ({
        id: invoice.id,
        numero: invoice.numero ?? invoice.id,
        tipo_comprobante: invoice.tipo_comprobante ?? 'FA',
        exact_available: invoice.available,
      })),
    invoiceBudgetIds: links,
    paymentOrderBudgetIds: Object.fromEntries(
      Object.keys(orders).map((id) => [id, orderBudgets[id] ?? ['work']]),
    ),
    financeByDocument: {
      ...Object.fromEntries(
        invoices.map((invoice) => [
          invoice.id,
          {
            invoiceAllocations: invoice.rows.map((row) => ({
              budgetId: row.budgetId,
              equipmentId: null,
              equipmentStatus: 'unknown',
              amount: row.amount,
              historicalSettledAmount: row.historical ?? '0',
            })),
            paymentInstruments: [],
            paymentAllocations: [],
          },
        ]),
      ),
      ...Object.fromEntries(
        Object.entries(orders).map(([id, finance]) => [
          id,
          {
            invoiceAllocations: [],
            paymentInstruments: [],
            paymentAllocations: [],
            ...finance,
          },
        ]),
      ),
    },
    equipos: [],
  } as unknown as DocumentContext
}

const draft = (
  paymentInstruments: PaymentInstrument[],
  paymentAllocations: PaymentAllocation[] = [],
): DocumentFinance => ({
  invoiceAllocations: [],
  paymentInstruments,
  paymentAllocations,
})

function ids() {
  let next = 0
  return () => `new-${++next}`
}

function shortcut(
  finance: DocumentFinance,
  options: {
    context?: DocumentContext
    budgets?: string[]
    persisted?: string[]
    documentId?: string
  } = {},
) {
  return paymentAllocationShortcut({
    context: options.context ?? context(),
    selectedBudgetIds: options.budgets ?? ['work'],
    draft: finance,
    persistedIds: new Set(options.persisted ?? []),
    documentId: options.documentId,
    newId: ids(),
  })
}

describe('atajo de «Destino del cobro»', () => {
  it('con un trabajo y una sola factura, arma un destino por medio con lo que le falta', () => {
    const result = shortcut(
      draft([
        instrument('check', 'check', 'pending', '80.00'),
        instrument('withholding', 'withholding', 'confirmed', '20,00'),
      ]),
    )
    expect(result).toEqual({
      kind: 'invoice',
      unassigned: BigInt(10000),
      budgetId: 'work',
      budgetNumber: 101,
      invoiceId: 'FA1',
      invoiceLabel: 'FA 0001-00000001',
      historical: BigInt(0),
      allocations: [
        allocation('new-1', 'check', 'work', 'FA1', '80.00'),
        allocation('new-2', 'withholding', 'work', 'FA1', '20.00'),
      ],
    })
    expect(paymentShortcutAction(result)).toBe(
      'Aplicar todo a la factura FA 0001-00000001',
    )
    expect(paymentShortcutHelp(result)).toBe(
      'Falta asignar $ 100,00. Podés aplicarlo todo a la factura FA 0001-00000001 del trabajo N° 101.',
    )
  })

  it('cubre cheques por acreditar y acreditados, retenciones y transferencias programadas; ignora anulados y rechazados', () => {
    const result = shortcut(
      draft([
        instrument('pending-check', 'check', 'pending', '30.00'),
        instrument('cleared-check', 'check', 'cleared', '25.00'),
        instrument('withholding', 'withholding', 'confirmed', '5.00'),
        instrument('scheduled', 'transfer', 'pending', '40.00'),
        instrument('rejected', 'check', 'rejected', '30.00'),
        instrument('voided', 'cash', 'voided', '30.00'),
      ]),
    )
    expect(result).toMatchObject({ kind: 'invoice', unassigned: BigInt(10000) })
    expect(
      result.kind === 'invoice' &&
        result.allocations.map((row) => [row.instrumentId, row.amount]),
    ).toEqual([
      ['pending-check', '30.00'],
      ['cleared-check', '25.00'],
      ['withholding', '5.00'],
      ['scheduled', '40.00'],
    ])
  })

  it('completa solo lo que falta y suma en el destino igual en vez de repetirlo', () => {
    const existing = [
      allocation('same', 'cash', 'work', 'FA1', '30,00'),
      allocation('advance', 'cash', 'work', null, '20.00'),
      allocation('done', 'check', 'work', 'FA1', '40.00'),
    ]
    const result = shortcut(
      draft(
        [
          instrument('cash', 'cash', 'confirmed', '100.00'),
          instrument('check', 'check', 'pending', '40.00'),
        ],
        existing,
      ),
      {
        context: context({
          invoices: [
            {
              id: 'FA1',
              available: '200.00',
              rows: [{ budgetId: 'work', amount: '200.00' }],
            },
          ],
        }),
      },
    )
    expect(result).toMatchObject({ kind: 'invoice', unassigned: BigInt(5000) })
    expect(result.kind === 'invoice' && result.allocations).toEqual([
      allocation('same', 'cash', 'work', 'FA1', '80.00'),
      existing[1],
      existing[2],
    ])
    // Aplicar dos veces da lo mismo: la lista reemplaza a la anterior y ya no falta nada.
    expect(
      result.kind === 'invoice' &&
        shortcut(
          draft(
            [
              instrument('cash', 'cash', 'confirmed', '100.00'),
              instrument('check', 'check', 'pending', '40.00'),
            ],
            result.allocations,
          ),
        ),
    ).toEqual({ kind: 'none' })
  })

  it('sin facturas del trabajo, lo deja como pago sin factura; una NC o una factura de otro trabajo no cuentan', () => {
    const result = shortcut(
      draft(
        [instrument('cash', 'cash', 'confirmed', '50.00')],
        [allocation('advance', 'cash', 'work', null, '10.00')],
      ),
      {
        context: context({
          invoices: [
            {
              id: 'NC1',
              tipo_comprobante: 'NC',
              available: '0',
              rows: [{ budgetId: 'work', amount: '50.00' }],
            },
            {
              id: 'FA-OTHER',
              available: '50.00',
              rows: [{ budgetId: 'other', amount: '50.00' }],
            },
          ],
        }),
      },
    )
    expect(result).toEqual({
      kind: 'advance',
      unassigned: BigInt(4000),
      budgetId: 'work',
      budgetNumber: 101,
      allocations: [allocation('advance', 'cash', 'work', null, '50.00')],
    })
    expect(paymentShortcutAction(result)).toBe(
      'Aplicar todo al trabajo N° 101 como pago sin factura',
    )
    expect(paymentShortcutHelp(result)).toBe(
      'Falta asignar $ 40,00. El trabajo N° 101 no tiene facturas para aplicarle el pago: podés dejarlo como pago sin factura del trabajo.',
    )
  })

  it('no lo deja como pago sin factura si el trabajo tiene una factura vinculada que no le reparte importe', () => {
    const finance = draft([instrument('cash', 'cash', 'confirmed', '1000.00')])
    // Factura de dos trabajos creada sin distribución (o heredada): su única fila no tiene trabajo.
    const undistributed = shortcut(finance, {
      context: context({
        invoices: [
          {
            id: 'FA1000',
            numero: '0001-00001000',
            available: '1000.00',
            rows: [{ budgetId: null, amount: '1000.00' }],
          },
        ],
        links: { FA1000: ['work', 'other'] },
      }),
    })
    expect(undistributed).toEqual({
      kind: 'manual',
      reason: 'undistributed_invoice',
      unassigned: BigInt(100000),
      budgetNumber: 101,
      invoiceLabel: 'FA 0001-00001000',
    })
    expect(paymentShortcutAction(undistributed)).toBeNull()
    expect(paymentShortcutHelp(undistributed)).toBe(
      'Falta asignar $ 1.000,00. La factura FA 0001-00001000 está vinculada al trabajo N° 101, pero en «Distribución de factura» no le asigna importe. Si este pago es de esa factura, primero corregí su distribución; si no, tocá «Agregar destino» y dejalo sin factura.',
    )
    // Lo mismo si la factura vinculada se repartió solo a otros trabajos.
    expect(
      shortcut(finance, {
        context: context({
          invoices: [
            {
              id: 'FA1000',
              numero: '0001-00001000',
              available: '1000.00',
              rows: [{ budgetId: 'other', amount: '1000.00' }],
            },
          ],
          links: { FA1000: ['work', 'other'] },
        }),
      }),
    ).toMatchObject({ kind: 'manual', reason: 'undistributed_invoice' })
    // Una factura vinculada pero anulada (sin cobro histórico) o una NC vinculada no cambian nada.
    expect(
      shortcut(finance, {
        context: context({
          invoices: [
            {
              id: 'FA-VOID',
              voided: true,
              available: '0',
              rows: [{ budgetId: null, amount: '1000.00' }],
            },
            {
              id: 'NC1',
              tipo_comprobante: 'NC',
              available: '0',
              rows: [{ budgetId: null, amount: '1000.00' }],
            },
          ],
          links: { 'FA-VOID': ['work'], NC1: ['work'] },
        }),
      }).kind,
    ).toBe('advance')
  })

  it('no lo deja como pago sin factura si una factura anulada del trabajo sigue cobrada en la carga histórica', () => {
    const finance = draft([
      instrument('transfer', 'transfer', 'confirmed', '100.00'),
    ])
    const voided = {
      id: 'FA100',
      numero: '0001-00000100',
      voided: true,
      available: '0',
      rows: [{ budgetId: 'work', amount: '100.00', historical: '100.00' }],
    }
    const result = shortcut(finance, {
      context: context({ invoices: [voided], links: { FA100: ['work'] } }),
    })
    expect(result).toEqual({
      kind: 'manual',
      reason: 'voided_historical',
      unassigned: BigInt(10000),
      budgetNumber: 101,
      invoiceLabel: 'FA 0001-00000100',
    })
    expect(paymentShortcutAction(result)).toBeNull()
    expect(paymentShortcutHelp(result)).toBe(
      'Falta asignar $ 100,00. La factura FA 0001-00000100 de este trabajo está anulada, pero figura cobrada en la carga histórica. Si este pago es ese cobro, restaurá la factura y después elegila en «Factura»; si no, tocá «Agregar destino» y dejalo sin factura.',
    )
    // Si otra orden ya reemplazó ese cobro histórico, no hay nada que se cuente dos veces.
    expect(
      shortcut(finance, {
        context: context({
          invoices: [voided],
          orders: {
            REAL: {
              paymentInstruments: [
                instrument('real', 'transfer', 'confirmed', '100.00'),
              ],
              paymentAllocations: [
                allocation('r', 'real', 'work', 'FA100', '100.00'),
              ],
            },
          },
        }),
      }).kind,
    ).toBe('advance')
  })

  it('una factura histórica no resta lugar: el pago la reemplaza y avisa cuánto', () => {
    const result = shortcut(
      draft([instrument('transfer', 'transfer', 'confirmed', '11400000.00')]),
      {
        context: context({
          invoices: [
            {
              id: 'FA1401',
              numero: '00002-00001401',
              available: '11400000.00',
              rows: [
                {
                  budgetId: 'work',
                  amount: '11400000.00',
                  historical: '11400000.00',
                },
              ],
            },
          ],
        }),
      },
    )
    expect(result).toMatchObject({
      kind: 'invoice',
      invoiceLabel: 'FA 00002-00001401',
      historical: BigInt(1140000000),
    })
  })

  it('no supone una factura si hay varias, ni la usa si no entra todo', () => {
    const finance = draft([instrument('cash', 'cash', 'confirmed', '100.00')])
    const second = {
      id: 'FA2',
      numero: '0001-00000002',
      available: '100.00',
      rows: [{ budgetId: 'work', amount: '100.00' }],
    }
    const several = shortcut(finance, {
      context: context({
        invoices: [
          {
            id: 'FA1',
            available: '100.00',
            rows: [{ budgetId: 'work', amount: '100.00' }],
          },
          second,
        ],
      }),
    })
    expect(several).toEqual({
      kind: 'manual',
      reason: 'several_invoices',
      unassigned: BigInt(10000),
      budgetNumber: 101,
    })
    expect(paymentShortcutAction(several)).toBeNull()
    expect(paymentShortcutHelp(several)).toBe(
      'Falta asignar $ 100,00. El trabajo N° 101 tiene varias facturas: tocá «Agregar destino» por cada medio y elegí qué factura paga.',
    )
    const small = shortcut(finance, {
      context: context({ invoices: [{ ...second, available: '99.99' }] }),
    })
    expect(small).toEqual({
      kind: 'manual',
      reason: 'no_capacity',
      unassigned: BigInt(10000),
      budgetNumber: 101,
      invoiceLabel: 'FA 0001-00000002',
      available: BigInt(9999),
    })
    expect(paymentShortcutHelp(small)).toBe(
      'Falta asignar $ 100,00. A la factura FA 0001-00000002 le quedan $ 99,99: tocá «Agregar destino» y dejá sin factura lo que no entre.',
    )
  })

  it('el cheque por acreditar de otra orden ocupa lugar en la parte del trabajo', () => {
    const result = shortcut(
      draft([instrument('cash', 'cash', 'confirmed', '100.00')]),
      {
        context: context({
          invoices: [
            {
              id: 'FA1',
              available: '170.00',
              rows: [
                { budgetId: 'work', amount: '100.00' },
                { budgetId: 'other', amount: '100.00' },
              ],
            },
          ],
          orders: {
            OTHER: {
              paymentInstruments: [
                instrument('other-check', 'check', 'pending', '30.00'),
              ],
              paymentAllocations: [
                allocation('x', 'other-check', 'work', 'FA1', '30.00'),
              ],
            },
          },
        }),
      },
    )
    expect(result).toMatchObject({
      kind: 'manual',
      reason: 'no_capacity',
      available: BigInt(7000),
    })
  })

  it('en una orden guardada, su propia reserva no le quita lugar', () => {
    const own = draft(
      [instrument('check', 'check', 'pending', '100.00')],
      [allocation('saved', 'check', 'work', null, '40.00')],
    )
    const result = shortcut(own, {
      // La vista descuenta lo que esta orden ya reserva en la factura: nada, el destino guardado no tiene factura.
      context: context({ orders: { OP: own } }),
      persisted: ['check'],
      documentId: 'OP',
    })
    expect(result).toMatchObject({ kind: 'invoice', unassigned: BigInt(6000) })
  })

  it('en una orden guardada, el cheque por acreditar que ya reserva la factura no se descuenta dos veces', () => {
    const own = draft(
      [
        instrument('check', 'check', 'pending', '60.00'),
        instrument('withholding', 'withholding', 'confirmed', '40.00'),
      ],
      [allocation('saved', 'check', 'work', 'FA1', '60.00')],
    )
    const saved = context({
      // La vista ya descuenta los 60 que reserva el cheque de esta misma orden.
      invoices: [
        {
          id: 'FA1',
          numero: '0001-00000001',
          available: '40.00',
          rows: [{ budgetId: 'work', amount: '100.00' }],
        },
      ],
      orders: { OP: own },
    })
    const result = shortcut(own, {
      context: saved,
      persisted: ['check', 'withholding'],
      documentId: 'OP',
    })
    expect(result).toEqual({
      kind: 'invoice',
      unassigned: BigInt(4000),
      budgetId: 'work',
      budgetNumber: 101,
      invoiceId: 'FA1',
      invoiceLabel: 'FA 0001-00000001',
      historical: BigInt(0),
      allocations: [
        allocation('saved', 'check', 'work', 'FA1', '60.00'),
        allocation('new-1', 'withholding', 'work', 'FA1', '40.00'),
      ],
    })
    // La retención recibe su primer destino: no corrige nada, no pide motivo.
    expect(paymentOrderHint(saved, 'OP')).toEqual({
      action: 'Aplicar todo a la factura FA 0001-00000001',
      reason: false,
    })
  })

  it('pide elegir a mano con varios trabajos, sin trabajo, con el trabajo anulado o con cobros anteriores al sistema', () => {
    const finance = draft([instrument('cash', 'cash', 'confirmed', '100.00')])
    expect(shortcut(finance, { budgets: ['work', 'other'] })).toMatchObject({
      kind: 'manual',
      reason: 'several_budgets',
    })
    expect(
      paymentShortcutHelp(shortcut(finance, { budgets: ['work', 'other'] })),
    ).toBe(
      'Falta asignar $ 100,00. Esta orden está vinculada a varios trabajos: tocá «Agregar destino» por cada medio y elegí a qué trabajo va.',
    )
    expect(paymentShortcutHelp(shortcut(finance, { budgets: [] }))).toBe(
      'Falta asignar $ 100,00. Primero marcá el trabajo en «Presupuestos vinculados».',
    )
    const cancelled = shortcut(finance, {
      context: context({
        budgets: [{ id: 'work', numero: 101, presupuesto_estado: 'anulado' }],
      }),
    })
    expect(paymentShortcutHelp(cancelled)).toBe(
      'Falta asignar $ 100,00. El trabajo N° 101 está anulado: no se le pueden asignar pagos.',
    )
    const legacy = shortcut(
      draft([
        instrument(
          'legacy',
          'legacy_unidentified',
          'legacy_recognized',
          '10.00',
        ),
        instrument('cash', 'cash', 'confirmed', '100.00'),
      ]),
    )
    expect(legacy).toEqual({
      kind: 'manual',
      reason: 'legacy',
      unassigned: BigInt(11000),
    })
    expect(paymentShortcutHelp(legacy)).toBe(
      'Falta asignar $ 110,00. Hay cobros anteriores al sistema sin asignar: revisalos a mano.',
    )
  })

  it('un cobro anterior al sistema sin clasificar no admite destino: pide clasificarlo en «Medios de pago», con motivo', () => {
    const unclassified = shortcut(
      draft([
        instrument(
          'legacy',
          'legacy_unidentified',
          'legacy_unclassified',
          '10.00',
        ),
        instrument('cash', 'cash', 'confirmed', '100.00'),
      ]),
    )
    expect(unclassified).toEqual({
      kind: 'manual',
      reason: 'legacy_unclassified',
      unassigned: BigInt(11000),
    })
    expect(paymentShortcutHelp(unclassified)).toBe(
      'Falta asignar $ 110,00. Hay un cobro anterior al sistema sin clasificar: en «Medios de pago», elegí qué medio fue y su fecha, y después asignalo acá. Antes de guardar, escribí un motivo.',
    )
  })

  it('otra orden con los mismos medios e importes no quita el atajo; avisa si puede ser el mismo pago', () => {
    const finance = draft([
      instrument('check', 'check', 'pending', '80.00'),
      instrument('withholding', 'withholding', 'confirmed', '20.00'),
    ])
    const twinInstruments = [
      instrument('twin-check', 'check', 'cleared', '80.00'),
      instrument('twin-withholding', 'withholding', 'confirmed', '20.00'),
    ]
    // Abono mensual: la orden del mes anterior, ya asignada a su propio trabajo, no es un duplicado.
    const previousMonth = shortcut(finance, {
      context: context({
        orders: {
          'OP-OCT': {
            paymentInstruments: twinInstruments,
            paymentAllocations: [
              allocation('a', 'twin-check', 'october', 'FA-OCT', '80.00'),
              allocation('b', 'twin-withholding', 'october', 'FA-OCT', '20.00'),
            ],
          },
        },
        orderBudgets: { 'OP-OCT': ['october'] },
      }),
    })
    expect(previousMonth).toMatchObject({ kind: 'invoice', invoiceId: 'FA1' })
    expect(previousMonth).not.toHaveProperty('duplicateLabel')
    expect(paymentShortcutHelp(previousMonth)).toBe(
      'Falta asignar $ 100,00. Podés aplicarlo todo a la factura FA 0001-00000001 del trabajo N° 101.',
    )
    // Vinculada al mismo trabajo: puede ser el mismo pago cargado dos veces. Se avisa, pero el botón queda.
    const sameBudget = shortcut(finance, {
      context: context({
        orders: { 'OP-TWIN': { paymentInstruments: twinInstruments } },
      }),
    })
    expect(sameBudget).toMatchObject({
      kind: 'invoice',
      duplicateLabel: 'OP-TWIN',
    })
    expect(paymentShortcutAction(sameBudget)).toBe(
      'Aplicar todo a la factura FA 0001-00000001',
    )
    expect(paymentShortcutHelp(sameBudget)).toBe(
      'Falta asignar $ 100,00. Podés aplicarlo todo a la factura FA 0001-00000001 del trabajo N° 101. La orden de pago OP-TWIN tiene los mismos medios e importes: fijate que no sea el mismo pago cargado dos veces.',
    )
    // De otro trabajo pero todavía sin asignar: también puede ser el mismo pago.
    expect(
      shortcut(finance, {
        context: context({
          orders: { 'OP-TWIN': { paymentInstruments: twinInstruments } },
          orderBudgets: { 'OP-TWIN': ['other'] },
        }),
      }),
    ).toMatchObject({ kind: 'invoice', duplicateLabel: 'OP-TWIN' })
    // Una orden anulada no cuenta.
    const voidedTwin = context({
      orders: { 'OP-TWIN': { paymentInstruments: twinInstruments } },
    })
    voidedTwin.documentos = voidedTwin.documentos.map((document) =>
      document.id === 'OP-TWIN'
        ? { ...document, deleted_at: '2026-12-01T14:00:00Z' }
        : document,
    )
    expect(shortcut(finance, { context: voidedTwin })).not.toHaveProperty(
      'duplicateLabel',
    )
  })

  it('el aviso de «Listo» dura mientras los destinos y los medios sean los que completó el atajo', () => {
    const instruments = [instrument('cash', 'cash', 'confirmed', '100.00')]
    const allocations = [allocation('a', 'cash', 'work', 'FA1', '100.00')]
    const applied = { reason: true, instruments, allocations }
    expect(
      shortcutAppliedNotice(applied, {
        invoiceAllocations: [],
        paymentInstruments: instruments,
        paymentAllocations: allocations,
      }),
    ).toEqual({ reason: true })
    // Bajar el importe del medio o tocar un destino (aunque quede igual a mano) lo saca.
    expect(
      shortcutAppliedNotice(applied, {
        invoiceAllocations: [],
        paymentInstruments: [{ ...instruments[0], amount: '80.00' }],
        paymentAllocations: allocations,
      }),
    ).toBeNull()
    expect(
      shortcutAppliedNotice(applied, {
        invoiceAllocations: [],
        paymentInstruments: instruments,
        paymentAllocations: [...allocations],
      }),
    ).toBeNull()
    expect(
      shortcutAppliedNotice(null, {
        invoiceAllocations: [],
        paymentInstruments: instruments,
        paymentAllocations: allocations,
      }),
    ).toBeNull()
  })

  it('el aviso de un pago sin factura solo nombra facturas históricas que todavía puede reemplazar', () => {
    const historical = context({
      invoices: [
        {
          id: 'FA1',
          numero: '0001-00000001',
          available: '100.00',
          rows: [{ budgetId: 'work', amount: '100.00', historical: '100.00' }],
        },
      ],
    })
    const advance = allocation('b', 'cash', 'work', null, '10.00')
    const rows = (finance: DocumentFinance) =>
      rowHistoricalInvoices(
        historical,
        paymentInvoiceLedger(historical, new Set(), finance),
        advance,
      ).map((invoice) => invoice.id)
    // Solo el pago sin factura: puede ser el comprobante del cobro histórico.
    expect(
      rows(
        draft([instrument('cash', 'cash', 'confirmed', '10.00')], [advance]),
      ),
    ).toEqual(['FA1'])
    // Otro destino de esta orden ya reemplaza todo el cobro histórico: la factura no está en «Factura» de esta fila.
    expect(
      rows(
        draft(
          [
            instrument('transfer', 'transfer', 'confirmed', '100.00'),
            instrument('cash', 'cash', 'confirmed', '10.00'),
          ],
          [allocation('a', 'transfer', 'work', 'FA1', '100.00'), advance],
        ),
      ),
    ).toEqual([])
    // Si reemplaza solo una parte, todavía queda lugar para esta fila.
    expect(
      rows(
        draft(
          [
            instrument('transfer', 'transfer', 'confirmed', '60.00'),
            instrument('cash', 'cash', 'confirmed', '10.00'),
          ],
          [allocation('a', 'transfer', 'work', 'FA1', '60.00'), advance],
        ),
      ),
    ).toEqual(['FA1'])
  })

  it('el aviso de un pago sin factura pide motivo solo si elegir la factura corrige un destino guardado que ya cuenta', () => {
    const historical = context({
      invoices: [
        {
          id: 'FA1',
          numero: '0001-00000001',
          available: '100.00',
          rows: [{ budgetId: 'work', amount: '100.00', historical: '100.00' }],
        },
      ],
    })
    const note = (
      current: DocumentFinance,
      persisted: DocumentFinance,
      index = 0,
    ) =>
      rowHistoricalNote({
        context: historical,
        ledger: paymentInvoiceLedger(
          historical,
          new Set(persisted.paymentInstruments.map((item) => item.id)),
          current,
        ),
        persisted,
        draft: current,
        index,
      })
    const cash = instrument('cash', 'cash', 'confirmed', '10.00')
    const advance = allocation('b', 'cash', 'work', null, '10.00')
    const withAdvance = draft([cash], [advance])
    // Destino nuevo de un pago guardado sin destino: elegir la factura solo le da destino.
    expect(note(withAdvance, draft([cash]))).toBe(
      'La factura FA 0001-00000001 de este trabajo figura cobrada en la carga histórica. Si este pago es ese mismo cobro, elegila en «Factura»: así no se cuenta dos veces.',
    )
    // Como el presupuesto 112789: el destino sin factura de un pago acreditado ya está guardado. Cambiarle la factura
    // lo redirige: pide motivo, igual que la ficha.
    expect(note(withAdvance, withAdvance)).toBe(
      'La factura FA 0001-00000001 de este trabajo figura cobrada en la carga histórica. Si este pago es ese mismo cobro, elegila en «Factura». Después escribí un motivo y guardá: así no se cuenta dos veces.',
    )
    // Un cheque por acreditar todavía no cuenta: su destino guardado se cambia sin motivo.
    const check = draft(
      [instrument('cash', 'check', 'pending', '10.00')],
      [advance],
    )
    expect(note(check, check)).toBe(
      'La factura FA 0001-00000001 de este trabajo figura cobrada en la carga histórica. Si este pago es ese mismo cobro, elegila en «Factura»: así no se cuenta dos veces.',
    )
    // Con factura no hay aviso.
    const applied = draft(
      [cash],
      [allocation('b', 'cash', 'work', 'FA1', '10.00')],
    )
    expect(note(applied, applied)).toBeNull()
    // Varias facturas: el mismo paso, con motivo.
    const several = context({
      invoices: ['FA1', 'FA2'].map((id, index) => ({
        id,
        numero: `0001-0000000${index + 1}`,
        available: '100.00',
        rows: [{ budgetId: 'work', amount: '100.00', historical: '100.00' }],
      })),
    })
    expect(
      rowHistoricalNote({
        context: several,
        ledger: paymentInvoiceLedger(several, new Set(['cash']), withAdvance),
        persisted: withAdvance,
        draft: withAdvance,
        index: 0,
      }),
    ).toBe(
      'Las facturas FA 0001-00000001, FA 0001-00000002 de este trabajo figuran cobradas en la carga histórica. Si este pago es uno de esos cobros, elegí esa factura en «Factura». Después escribí un motivo y guardá: así no se cuenta dos veces.',
    )
  })

  it('sin nada pendiente no propone nada; con un importe a medio escribir, espera', () => {
    expect(
      shortcut(
        draft(
          [instrument('cash', 'cash', 'confirmed', '100.00')],
          [allocation('a', 'cash', 'work', 'FA1', '100.00')],
        ),
      ),
    ).toEqual({ kind: 'none' })
    expect(
      shortcut(draft([instrument('cash', 'cash', 'confirmed', '')])),
    ).toEqual({ kind: 'none' })
    expect(
      shortcut(draft([instrument('cash', 'cash', 'confirmed', '1.0,0')])),
    ).toEqual({ kind: 'incomplete' })
    expect(
      shortcut(
        draft(
          [instrument('cash', 'cash', 'confirmed', '100.00')],
          [allocation('a', 'cash', 'work', null, '50,')],
        ),
      ),
    ).toEqual({ kind: 'incomplete' })
    expect(paymentShortcutHelp({ kind: 'incomplete' })).toBeNull()
  })
})

describe('indicación de la ficha del presupuesto para una orden de pago sin asignar', () => {
  it('nombra el mismo botón que va a encontrar en la orden; darle destino a lo que no lo tenía no pide motivo', () => {
    const confirmed = context({
      orders: {
        OP: {
          paymentInstruments: [
            instrument('withholding', 'withholding', 'confirmed', '20.00'),
            instrument('check', 'check', 'pending', '80.00'),
          ],
        },
      },
    })
    expect(paymentOrderHint(confirmed, 'OP')).toEqual({
      action: 'Aplicar todo a la factura FA 0001-00000001',
      reason: false,
    })
    const pendingOnly = context({
      orders: {
        OP: {
          paymentInstruments: [
            instrument('check', 'check', 'pending', '80.00'),
          ],
        },
      },
    })
    expect(paymentOrderHint(pendingOnly, 'OP')).toEqual({
      action: 'Aplicar todo a la factura FA 0001-00000001',
      reason: false,
    })
    const twoBudgets = {
      ...confirmed,
      paymentOrderBudgetIds: { OP: ['work', 'other'] },
    }
    expect(paymentOrderHint(twoBudgets, 'OP')).toEqual({
      action: null,
      reason: false,
    })
  })

  it('el atajo que suma lo que falta al mismo destino guardado de un medio acreditado tampoco pide motivo', () => {
    const own = {
      paymentInstruments: [
        instrument('transfer', 'transfer', 'confirmed', '100.00'),
      ],
      paymentAllocations: [
        allocation('saved', 'transfer', 'work', 'FA1', '60.00'),
      ],
    }
    const saved = context({
      invoices: [
        {
          id: 'FA1',
          numero: '0001-00000001',
          available: '40.00',
          rows: [{ budgetId: 'work', amount: '100.00' }],
        },
      ],
      orders: { OP: own },
    })
    expect(
      shortcut(draft(own.paymentInstruments, own.paymentAllocations), {
        context: saved,
        persisted: ['transfer'],
        documentId: 'OP',
      }),
    ).toMatchObject({
      kind: 'invoice',
      allocations: [allocation('saved', 'transfer', 'work', 'FA1', '100.00')],
    })
    expect(paymentOrderHint(saved, 'OP')).toEqual({
      action: 'Aplicar todo a la factura FA 0001-00000001',
      reason: false,
    })
  })

  it('sin atajo solo avisa el motivo si hay que clasificar un cobro anterior al sistema', () => {
    for (const [instruments, expected] of [
      [
        [instrument('cash', 'cash', 'confirmed', '100.00')],
        { action: null, reason: false },
      ],
      [
        [instrument('check', 'check', 'cleared', '100.00')],
        { action: null, reason: false },
      ],
      [
        [instrument('check', 'check', 'pending', '100.00')],
        { action: null, reason: false },
      ],
      [
        [
          instrument(
            'legacy',
            'legacy_unidentified',
            'legacy_recognized',
            '100.00',
          ),
        ],
        { action: null, reason: false },
      ],
      // Para asignarlo hay que clasificarlo en «Medios de pago», y eso cambia el medio: la ficha nombra ese paso.
      [
        [
          instrument(
            'legacy',
            'legacy_unidentified',
            'legacy_unclassified',
            '100.00',
          ),
        ],
        { action: null, reason: true, classify: true },
      ],
    ] as const)
      expect(
        paymentOrderHint(
          context({
            orders: { OP: { paymentInstruments: [...instruments] } },
            orderBudgets: { OP: ['work', 'other'] },
          }),
          'OP',
        ),
      ).toEqual(expected)
  })

  it('un cobro anterior sin clasificar junto a un reconocido ya asignado pide clasificarlo, aunque haya un solo trabajo', () => {
    // Como dejó la migración las órdenes heredadas: lo reconocido asignado al trabajo y el resto sin clasificar.
    expect(
      paymentOrderHint(
        context({
          invoices: [],
          orders: {
            OP: {
              paymentInstruments: [
                instrument(
                  'recognized',
                  'legacy_unidentified',
                  'legacy_recognized',
                  '300.00',
                ),
                instrument(
                  'unclassified',
                  'legacy_unidentified',
                  'legacy_unclassified',
                  '200.00',
                ),
              ],
              paymentAllocations: [
                allocation('legacy', 'recognized', 'work', null, '300.00'),
              ],
            },
          },
        }),
        'OP',
      ),
    ).toEqual({ action: null, reason: true, classify: true })
  })

  it('avisa en la ficha si otra orden puede ser el mismo pago', () => {
    const instruments = [instrument('cash', 'cash', 'confirmed', '100.00')]
    expect(
      paymentOrderHint(
        context({
          orders: {
            OP: { paymentInstruments: instruments },
            'OP-TWIN': {
              paymentInstruments: [
                instrument('twin', 'cash', 'confirmed', '100.00'),
              ],
            },
          },
        }),
        'OP',
      ),
    ).toEqual({
      action: 'Aplicar todo a la factura FA 0001-00000001',
      reason: false,
      duplicate: 'OP-TWIN',
    })
  })
})
