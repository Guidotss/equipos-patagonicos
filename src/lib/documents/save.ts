import type { SupabaseClient } from '@supabase/supabase-js'
import type { z } from 'zod'
import type { Database } from '@/lib/supabase/database.types'
import { approveWithPurchaseOrder } from '@/lib/quotes/service'
import { financialDocumentData } from '@/lib/finance/service'
import { schemaSaveDocument } from './screens'
import {
  ErrorDocument,
  registerDocument,
  saveDeliveryNoteWithInvoice,
} from './service'

type Client = SupabaseClient<Database>
type SaveDocumentInput = z.output<typeof schemaSaveDocument>
type ExistingDocumentInput = SaveDocumentInput & { id: string }

async function requireEditableDocument(
  client: Client,
  input: ExistingDocumentInput,
) {
  const { data: document, error } = await client
    .from('documentos')
    .select('cliente_id, tipo')
    .eq('id', input.id)
    .single()
  if (error) throw error
  if (document.cliente_id !== input.clientId)
    throw new ErrorDocument('El documento pertenece a otro cliente')
  return document
}

async function requireValidBudgetRemoval(
  client: Client,
  input: ExistingDocumentInput,
  previousType: string,
) {
  if (input.budgets.length) return
  const { data: existingLinks, error } = await client
    .from('documento_presupuestos')
    .select('cotizacion_id')
    .eq('documento_id', input.id)
    .limit(1)
  if (error) throw error
  if (previousType !== 'factura' || existingLinks.length)
    throw new ErrorDocument('Elegí al menos un presupuesto')
}

async function updateRegularDocument(
  client: Client,
  input: ExistingDocumentInput,
  previousType: string,
) {
  if (input.linkedInvoiceId)
    throw new ErrorDocument('Solo podés vincular la factura desde un remito')
  await requireValidBudgetRemoval(client, input, previousType)
  const { error } = await client.rpc('actualizar_documento_con_archivos', {
    p_id: input.id,
    p_datos: financialDocumentData(
      input.datos,
      input.finance,
      input.paymentCondition,
    ),
    ...(input.budgets.length ? { p_presupuestos: input.budgets } : {}),
    ...(input.datos.tipo === 'factura'
      ? { p_remitos: input.remitos }
      : { p_remitos: [] }),
    p_aplicaciones:
      input.finance !== undefined
        ? null
        : input.datos.tipo === 'orden_pago'
          ? (input.aplicaciones ?? null)
          : [],
    p_archivos: input.archivos,
    p_quitar: input.quitar,
  })
  if (error) throw error
}

async function updateDocument(client: Client, input: ExistingDocumentInput) {
  const document = await requireEditableDocument(client, input)
  if (document.tipo === 'remito' && input.datos.tipo === 'remito') {
    await saveDeliveryNoteWithInvoice(client, input)
  } else {
    await updateRegularDocument(client, input, document.tipo)
  }
  return input.id
}

async function createDocument(client: Client, input: SaveDocumentInput) {
  if (input.linkedInvoiceId) return saveDeliveryNoteWithInvoice(client, input)
  if (input.cotizacion)
    return approveWithPurchaseOrder(
      client,
      input.cotizacion.id,
      input.cotizacion.version,
      input.datos,
      input.archivos,
    )
  return registerDocument(client, {
    ...input,
    remitos: input.datos.tipo === 'factura' ? input.remitos : [],
    ...(input.finance !== undefined
      ? {}
      : {
          aplicaciones:
            input.datos.tipo === 'orden_pago' ? (input.aplicaciones ?? []) : [],
        }),
  })
}

export async function saveDocumentRecord(
  client: Client,
  input: SaveDocumentInput,
): Promise<string> {
  if (!input.id) return createDocument(client, input)
  return updateDocument(client, { ...input, id: input.id })
}
