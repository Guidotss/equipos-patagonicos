'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { requireStaff } from '@/lib/auth'
import { DISMISSIBLE_QUEUES } from '@/lib/home/model'
import { messageForUser, type Result } from '@/lib/result'
import { createClient } from '@/lib/supabase/server'

const itemSchema = z.object({
  queue: z.enum(DISMISSIBLE_QUEUES),
  itemId: z.uuid(),
})

/**
 * Omite un pendiente de Inicio para todo el personal. `changed: false` si otra persona ya lo había omitido: se
 * conserva esa omisión. Las reglas (Cobranzas no se omite, el pendiente tiene que seguir en la cola) las valida la base.
 */
export async function dismissHomeItem(
  input: unknown,
): Promise<Result<{ changed: boolean }>> {
  await requireStaff()
  const parsed = itemSchema
    .extend({ reason: z.string().trim().max(500).default('') })
    .safeParse(input)
  if (!parsed.success)
    return {
      ok: false,
      message:
        parsed.error.issues[0]?.path[0] === 'reason'
          ? 'Revisá el motivo (máximo 500 caracteres).'
          : 'No se encontró el pendiente.',
    }
  const { data, error } = await (
    await createClient()
  ).rpc('dismiss_home_item', {
    p_queue: parsed.data.queue,
    p_item_id: parsed.data.itemId,
    p_reason: parsed.data.reason,
  })
  if (error) return { ok: false, message: messageForUser(error) }
  revalidatePath('/')
  return { ok: true, datos: { changed: data } }
}

/** Vuelve a mostrar un pendiente omitido. `changed: false` si ya se estaba mostrando. */
export async function restoreHomeItem(
  input: unknown,
): Promise<Result<{ changed: boolean }>> {
  await requireStaff()
  const parsed = itemSchema.safeParse(input)
  if (!parsed.success)
    return { ok: false, message: 'No se encontró el pendiente omitido.' }
  const { data, error } = await (
    await createClient()
  ).rpc('restore_home_item', {
    p_queue: parsed.data.queue,
    p_item_id: parsed.data.itemId,
  })
  if (error) return { ok: false, message: messageForUser(error) }
  revalidatePath('/')
  return { ok: true, datos: { changed: data } }
}
