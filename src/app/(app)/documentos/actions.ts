'use server'

import { revalidatePath } from 'next/cache'
import { unstable_rethrow } from 'next/navigation'
import { z } from 'zod'
import { requireStaff } from '@/lib/auth'
import { ErrorQuote } from '@/lib/quotes/service'
import { contextoDocument } from '@/lib/documents/queries'
import { schemaSaveDocument } from '@/lib/documents/screens'
import { ErrorDocument, prepareUpload } from '@/lib/documents/service'
import { saveDocumentRecord } from '@/lib/documents/save'
import {
  isPaymentOrderPdfPath,
  readPaymentOrderPdf,
} from '@/lib/documents/payment-order-pdf'
import type { PaymentOrderProposal } from '@/lib/documents/payment-order-extraction'
import { errorsByPath, databaseErrorMessage } from '@/lib/forms'
import type { Result } from '@/lib/result'
import {
  changeDocumentLifecycle,
  changePaymentStatus,
} from '@/lib/finance/service'
import { financialErrorMessage } from '@/lib/finance/messages'
import { EQUIPMENT_REVENUE_PATH } from '@/lib/finance/report'
import {
  documentLifecycleSchema,
  paymentStatusActionSchema,
} from '@/lib/finance/schemas'
import { createClient } from '@/lib/supabase/server'

/** Las reglas financieras de la base llegan con el texto del glosario (financialErrorMessage). */
function fallo(error: unknown): Result<never> {
  unstable_rethrow(error)
  if (error instanceof ErrorDocument || error instanceof ErrorQuote)
    return { ok: false, message: financialErrorMessage(error.message) }
  if (
    typeof error === 'object' &&
    error &&
    'code' in error &&
    'message' in error
  ) {
    return {
      ok: false,
      message: financialErrorMessage(
        databaseErrorMessage(error as { code: string; message: string }),
      ),
    }
  }
  console.error(error)
  return {
    ok: false,
    message:
      'No se pudo completar la operación. Podés reintentar sin perder los datos.',
  }
}

function actualizarScreens() {
  revalidatePath('/presupuestos', 'layout')
  revalidatePath('/documentos', 'layout')
  revalidatePath(EQUIPMENT_REVENUE_PATH)
  revalidatePath('/')
}

export async function prepareFile(
  entrada: unknown,
): Promise<Result<{ path: string; signedUrl: string }>> {
  await requireStaff()
  const validado = z
    .object({
      clientId: z.uuid(),
      mime: z.string().max(100),
      tamano: z
        .number()
        .int()
        .positive()
        .max(10 * 1024 * 1024),
    })
    .safeParse(entrada)
  if (!validado.success)
    return {
      ok: false,
      message: 'Revisá el tipo y el tamaño del archivo (máximo 10 MB).',
    }
  try {
    return {
      ok: true,
      datos: await prepareUpload(await createClient(), validado.data),
    }
  } catch (error) {
    return fallo(error)
  }
}

export async function previewPaymentOrder(
  input: unknown,
): Promise<Result<PaymentOrderProposal>> {
  await requireStaff()
  const parsed = z
    .object({ clientId: z.uuid(), path: z.string() })
    .safeParse(input)
  if (
    !parsed.success ||
    !isPaymentOrderPdfPath(parsed.data.clientId, parsed.data.path)
  )
    return { ok: false, message: 'Ruta del PDF inválida para este cliente.' }

  try {
    const proposal = await readPaymentOrderPdf(
      await createClient(),
      parsed.data.clientId,
      parsed.data.path,
    )
    return { ok: true, datos: proposal }
  } catch (error) {
    return fallo(error)
  }
}

export async function readDocumentContext(clientId: unknown) {
  await requireStaff()
  const id = z.uuid().safeParse(clientId)
  if (!id.success) return { ok: false as const, message: 'Cliente inválido' }
  try {
    return {
      ok: true as const,
      datos: await contextoDocument(await createClient(), id.data),
    }
  } catch (error) {
    return fallo(error)
  }
}

export async function saveDocument(
  entrada: unknown,
): Promise<Result<{ id: string; presupuesto: string | null }>> {
  await requireStaff()
  const validado = schemaSaveDocument.safeParse(entrada)
  if (!validado.success)
    return {
      ok: false,
      message: 'Revisá los datos marcados',
      errors: errorsByPath(validado.error),
    }
  try {
    const id = await saveDocumentRecord(await createClient(), validado.data)
    actualizarScreens()
    return {
      ok: true,
      datos: { id, presupuesto: validado.data.budgets[0] ?? null },
    }
  } catch (error) {
    return fallo(error)
  }
}

export async function changeVoidingDocument(
  id: unknown,
  restore: unknown,
  finance?: { expectedVersion?: number; correctionReason?: string },
): Promise<Result> {
  await requireStaff()
  const validado = documentLifecycleSchema.safeParse({
    id,
    restore,
    ...finance,
  })
  if (!validado.success) return { ok: false, message: 'Documento inválido' }
  try {
    await changeDocumentLifecycle(await createClient(), validado.data)
    actualizarScreens()
    return { ok: true, datos: null }
  } catch (error) {
    return fallo(error)
  }
}

export async function changeInstrumentStatus(
  input: unknown,
): Promise<Result<{ financialVersion: number }>> {
  await requireStaff()
  const parsed = paymentStatusActionSchema.safeParse(input)
  if (!parsed.success)
    return {
      ok: false,
      message: 'Revisá los datos marcados',
      errors: errorsByPath(parsed.error),
    }
  try {
    const data = await changePaymentStatus(await createClient(), parsed.data)
    const result = z
      .object({ financialVersion: z.number().int().positive() })
      .parse(data)
    actualizarScreens()
    return { ok: true, datos: result }
  } catch (error) {
    return fallo(error)
  }
}
