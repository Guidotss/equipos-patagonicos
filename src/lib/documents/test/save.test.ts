import { describe, expect, it, vi } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import { approveWithPurchaseOrder } from '@/lib/quotes/service'
import { schemaSaveDocument } from '../screens'
import { ErrorDocument } from '../service'
import { saveDocumentRecord } from '../save'

vi.mock('@/lib/quotes/service', () => ({
  approveWithPurchaseOrder: vi.fn(async () => DOCUMENT_ID),
}))

const DOCUMENT_ID = '11111111-1111-4111-8111-111111111111'
const CLIENT_ID = '22222222-2222-4222-8222-222222222222'
const OTHER_CLIENT_ID = '33333333-3333-4333-8333-333333333333'
const BUDGET_ID = '44444444-4444-4444-8444-444444444444'
const INVOICE_ID = '55555555-5555-4555-8555-555555555555'

function input(
  type: 'factura' | 'remito' | 'orden_compra',
  budgets: string[] = [],
) {
  return schemaSaveDocument.parse({
    id: DOCUMENT_ID,
    clientId: CLIENT_ID,
    budgets,
    datos: {
      tipo: type,
      numero: '123',
      fecha: '2026-12-04',
      monto: type === 'factura' ? '1000' : '',
      tipo_comprobante: type === 'factura' ? 'FA' : '',
      fecha_vencimiento: '',
      numero_oc_ref: '',
      periodo_desde: '',
      periodo_hasta: '',
      equipo_id: '',
      notas: '',
    },
    archivos: [],
    quitar: [],
  })
}

function client(
  existing: { cliente_id: string; tipo: string },
  linkedBudgets: string[] = [],
) {
  const tables: string[] = []
  const rpc = vi.fn(async (name: string) => ({
    data:
      name === 'save_delivery_note_with_invoice' ||
      name === 'registrar_documento'
        ? DOCUMENT_ID
        : null,
    error: null,
  }))
  const supabase = {
    from(table: string) {
      tables.push(table)
      return {
        select: () => ({
          eq: () => ({
            single: async () => ({ data: existing, error: null }),
            limit: async () => ({
              data: linkedBudgets.map((cotizacion_id) => ({ cotizacion_id })),
              error: null,
            }),
          }),
        }),
      }
    },
    rpc,
  } as unknown as SupabaseClient<Database>
  return { supabase, tables, rpc }
}

describe('guardado de documentos', () => {
  it('permite editar una factura originalmente sin presupuesto sin crear un vínculo', async () => {
    const { supabase, tables, rpc } = client({
      cliente_id: CLIENT_ID,
      tipo: 'factura',
    })

    await expect(saveDocumentRecord(supabase, input('factura'))).resolves.toBe(
      DOCUMENT_ID,
    )
    expect(tables).toEqual(['documentos', 'documento_presupuestos'])
    expect(rpc).toHaveBeenCalledWith(
      'actualizar_documento_con_archivos',
      expect.not.objectContaining({ p_presupuestos: expect.anything() }),
    )
  })

  it('rechaza un documento de otro cliente antes de escribir', async () => {
    const { supabase, tables, rpc } = client({
      cliente_id: OTHER_CLIENT_ID,
      tipo: 'factura',
    })

    await expect(
      saveDocumentRecord(supabase, input('factura')),
    ).rejects.toThrow('El documento pertenece a otro cliente')
    expect(tables).toEqual(['documentos'])
    expect(rpc).not.toHaveBeenCalled()
  })

  it('impide dejar sin presupuesto un documento que antes no era factura', async () => {
    const { supabase, rpc } = client({
      cliente_id: CLIENT_ID,
      tipo: 'orden_pago',
    })

    await expect(
      saveDocumentRecord(supabase, input('factura')),
    ).rejects.toThrow(ErrorDocument)
    expect(rpc).not.toHaveBeenCalled()
  })

  it('guarda un remito existente mediante la operación atómica de vinculación', async () => {
    const { supabase, tables, rpc } = client({
      cliente_id: CLIENT_ID,
      tipo: 'remito',
    })

    await expect(
      saveDocumentRecord(supabase, input('remito', [BUDGET_ID])),
    ).resolves.toBe(DOCUMENT_ID)
    expect(tables).toEqual(['documentos'])
    expect(rpc).toHaveBeenCalledWith(
      'save_delivery_note_with_invoice',
      expect.objectContaining({ p_id: DOCUMENT_ID }),
    )
  })

  it('crea un remito vinculado a una factura en una sola operación', async () => {
    const { supabase, tables, rpc } = client({
      cliente_id: CLIENT_ID,
      tipo: 'remito',
    })
    const record = {
      ...input('remito', [BUDGET_ID]),
      id: undefined,
      linkedInvoiceId: INVOICE_ID,
    }

    await expect(saveDocumentRecord(supabase, record)).resolves.toBe(
      DOCUMENT_ID,
    )
    expect(tables).toEqual([])
    expect(rpc).toHaveBeenCalledWith(
      'save_delivery_note_with_invoice',
      expect.objectContaining({ p_factura_id: INVOICE_ID }),
    )
  })

  it('crea un documento común con la RPC de registro', async () => {
    const { supabase, rpc } = client({
      cliente_id: CLIENT_ID,
      tipo: 'orden_compra',
    })
    const record = { ...input('orden_compra', [BUDGET_ID]), id: undefined }

    await expect(saveDocumentRecord(supabase, record)).resolves.toBe(
      DOCUMENT_ID,
    )
    expect(rpc).toHaveBeenCalledWith(
      'registrar_documento',
      expect.objectContaining({ p_presupuestos: [BUDGET_ID] }),
    )
  })

  it('aprueba una cotización con la orden de compra sin registrar otro documento', async () => {
    const { supabase, tables, rpc } = client({
      cliente_id: CLIENT_ID,
      tipo: 'orden_compra',
    })
    const quote = { id: BUDGET_ID, version: '2026-12-04T12:00:00Z' }
    const record = {
      ...input('orden_compra', [BUDGET_ID]),
      id: undefined,
      cotizacion: quote,
    }

    await expect(saveDocumentRecord(supabase, record)).resolves.toBe(
      DOCUMENT_ID,
    )
    expect(approveWithPurchaseOrder).toHaveBeenCalledWith(
      supabase,
      quote.id,
      quote.version,
      record.datos,
      record.archivos,
    )
    expect(tables).toEqual([])
    expect(rpc).not.toHaveBeenCalled()
  })
})
