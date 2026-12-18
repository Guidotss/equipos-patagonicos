import { describe, expect, it } from 'vitest'
import {
  canRegisterPayment,
  collectionStatusPill,
  documentSummaryLine,
  invoiceTotalParts,
  reconciliationParts,
  shareCollectionStatus,
} from '../sections-documents-model'

const invoice = {
  tipo: 'factura',
  tipo_comprobante: 'FA',
  fecha: '2026-11-04',
  monto: 1000,
  fecha_vencimiento: '2026-12-04',
}
const creditNote = { ...invoice, tipo_comprobante: 'NC' }
/** Los importes pueden llevar espacio duro entre «$» y el número; acá se compara el texto. */
const plain = (text: string) => text.replace(/\u00a0/g, ' ')
const plainAll = (texts: string[]) => texts.map(plain)

describe('facturas en la ficha del presupuesto', () => {
  it('muestra la NC con una pastilla neutra «No resta saldo»', () => {
    expect(collectionStatusPill('no_aplica')).toEqual({
      text: 'No resta saldo',
      tone: 'neutro',
    })
    expect(collectionStatusPill('cobrada').tone).toBe('exito')
    expect(collectionStatusPill('parcial').tone).toBe('info')
    expect(collectionStatusPill('vencida').tone).toBe('aviso')
    expect(collectionStatusPill('pendiente').tone).toBe('aviso')
  })

  it('nombra el estado de cobro con el glosario: Por cobrar, Parcial, Vencida, Cancelada', () => {
    expect(
      ['pendiente', 'parcial', 'vencida', 'cobrada'].map(
        (status) => collectionStatusPill(status).text,
      ),
    ).toEqual(['Por cobrar', 'Parcial', 'Vencida', 'Cancelada'])
  })

  it('la línea de la NC lleva solo la fecha y el total, sin saldo ni vencimiento', () => {
    expect(documentSummaryLine(creditNote, { exact_balance: '0.00' })).toBe(
      '04/11/2026 · Total $ 1.000,00',
    )
  })

  it('la línea de una factura sigue mostrando saldo y vencimiento', () => {
    expect(documentSummaryLine(invoice, { exact_balance: '250.50' })).toBe(
      '04/11/2026 · Total $ 1.000,00 · Saldo $ 250,50 · Vence 04/12/2026',
    )
    expect(documentSummaryLine(invoice, { exact_balance: null })).toContain(
      'Saldo por determinar',
    )
    expect(
      documentSummaryLine({
        ...invoice,
        tipo: 'remito',
        tipo_comprobante: null,
        fecha: null,
        monto: null,
        fecha_vencimiento: null,
      }),
    ).toBe('Sin fecha')
  })

  it('ofrece «Registrar pago» solo con saldo a cobrar y nunca en una NC', () => {
    expect(canRegisterPayment(invoice, { exact_balance: '250.50' })).toBe(true)
    expect(canRegisterPayment(invoice, { exact_balance: '0.00' })).toBe(false)
    expect(canRegisterPayment(invoice, { exact_balance: '-10.00' })).toBe(false)
    expect(canRegisterPayment(invoice, { exact_balance: null })).toBe(false)
    expect(canRegisterPayment(invoice)).toBe(false)
    expect(canRegisterPayment(creditNote, { exact_balance: '1000.00' })).toBe(
      false,
    )
  })

  describe('factura repartida entre trabajos', () => {
    const shared = {
      ...invoice,
      fecha: '2026-12-01',
      monto: 900000,
      fecha_vencimiento: '2026-12-31',
    }
    const share = {
      amount: '600000.00',
      balance: '600000.00',
      indeterminate: false,
      collected: false,
      split: true,
      undistributed: '0.00',
    }
    const whole = { exact_balance: '900000.00' }

    it('muestra primero la parte de este trabajo y su saldo atribuido', () => {
      expect(plain(documentSummaryLine(shared, whole, share))).toBe(
        '01/12/2026 · Este trabajo $ 600.000,00 · Saldo $ 600.000,00 · Vence 31/12/2026',
      )
    })

    it('deja el total y el saldo de la factura completa como dato secundario', () => {
      expect(plainAll(invoiceTotalParts(shared, whole, share))).toEqual([
        'Total de la factura $ 900.000,00',
        'Saldo de la factura $ 900.000,00',
      ])
      expect(
        plainAll(
          invoiceTotalParts(
            shared,
            { exact_balance: null },
            {
              ...share,
              undistributed: '100000.00',
            },
          ),
        ),
      ).toEqual([
        'Total de la factura $ 900.000,00',
        'Saldo de la factura por determinar',
        'Sin distribuir $ 100.000,00',
      ])
    })

    it('una factura de un solo trabajo se ve como siempre, sin dato secundario', () => {
      const own = { ...share, amount: '900000.00', split: false }
      expect(plain(documentSummaryLine(shared, whole, own))).toBe(
        '01/12/2026 · Total $ 900.000,00 · Saldo $ 900.000,00 · Vence 31/12/2026',
      )
      expect(invoiceTotalParts(shared, whole, own)).toEqual([])
      expect(invoiceTotalParts(shared, whole)).toEqual([])
    })

    it('si la factura no le distribuyó nada a este trabajo, lo dice en lugar de un saldo', () => {
      expect(
        documentSummaryLine(shared, whole, {
          ...share,
          amount: '0.00',
          balance: '0.00',
        }),
      ).toBe('01/12/2026 · Sin importe para este trabajo · Vence 31/12/2026')
    })

    it('el estado de cobro es el de la parte de este trabajo', () => {
      const today = '2026-12-17'
      expect(shareCollectionStatus(share, '2026-12-31', today)).toBe(
        'pendiente',
      )
      expect(shareCollectionStatus(share, '2026-12-01', today)).toBe('vencida')
      expect(
        shareCollectionStatus(
          { ...share, balance: '400000.00', collected: true },
          '2026-12-01',
          today,
        ),
      ).toBe('parcial')
      expect(
        shareCollectionStatus(
          { ...share, balance: '0.00', collected: true },
          '2026-12-01',
          today,
        ),
      ).toBe('cobrada')
      // Sin parte para este trabajo, o sin repartir, queda el estado de la factura.
      expect(
        shareCollectionStatus({ ...share, amount: '0.00' }, null, today),
      ).toBeNull()
      expect(
        shareCollectionStatus({ ...share, split: false }, null, today),
      ).toBeNull()
    })

    it('con un cobro heredado sin trabajo, la parte queda por determinar y manda la factura', () => {
      // La factura ya está cobrada por una OP heredada sin trabajo: no se reclama la parte como si estuviera impaga.
      const legacy = { ...share, indeterminate: true }
      const paid = { exact_balance: '0.00' }
      expect(plain(documentSummaryLine(shared, paid, legacy))).toBe(
        '01/12/2026 · Este trabajo $ 600.000,00 · Saldo por determinar · Vence 31/12/2026',
      )
      expect(plainAll(invoiceTotalParts(shared, paid, legacy))).toEqual([
        'Total de la factura $ 900.000,00',
        'Saldo de la factura $ 0,00',
      ])
      expect(shareCollectionStatus(legacy, '2026-12-01', '2026-12-17')).toBe(
        null,
      )
      expect(canRegisterPayment(shared, paid, legacy)).toBe(false)
      expect(canRegisterPayment(shared, whole, legacy)).toBe(true)
    })

    it('«Registrar pago» depende del saldo de este trabajo, no del de la factura', () => {
      expect(
        canRegisterPayment(shared, whole, { ...share, balance: '0.00' }),
      ).toBe(false)
      expect(
        canRegisterPayment(
          shared,
          { exact_balance: '0.00' },
          { ...share, balance: '600000.00' },
        ),
      ).toBe(true)
      expect(
        canRegisterPayment(shared, whole, { ...share, split: false }),
      ).toBe(true)
    })
  })

  it('arma la cuenta de saldos de facturas, pagos sin factura y saldo a cobrar', () => {
    expect(
      plainAll(
        reconciliationParts({
          invoices: '600000.00',
          advances: '150000.00',
          unlinked: '0.00',
          balance: '450000.00',
        }),
      ),
    ).toEqual([
      'Saldos de facturas $ 600.000,00',
      '− pagos sin factura $ 150.000,00',
      '= saldo a cobrar $ 450.000,00',
    ])
    expect(
      plainAll(
        reconciliationParts({
          invoices: '0.00',
          advances: '150000.00',
          unlinked: '0.00',
          balance: '-150000.00',
        }),
      ),
    ).toEqual([
      'Saldos de facturas $ 0,00',
      '− pagos sin factura $ 150.000,00',
      '= crédito a favor $ 150.000,00',
    ])
    expect(
      plainAll(
        reconciliationParts({
          invoices: '300000.00',
          advances: '0.00',
          unlinked: '910000.00',
          balance: '1210000.00',
        }),
      ),
    ).toEqual([
      'Saldos de facturas $ 300.000,00',
      '+ otras facturas de este trabajo $ 910.000,00',
      '= saldo a cobrar $ 1.210.000,00',
    ])
  })
})
