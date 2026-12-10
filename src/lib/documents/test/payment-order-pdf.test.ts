import type { SupabaseClient } from '@supabase/supabase-js'
import { readFileSync } from 'node:fs'
import pathModule from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Database } from '@/lib/supabase/database.types'

const clientId = '11111111-1111-4111-8111-111111111111'
const fileId = '22222222-2222-4222-8222-222222222222'
const path = `documentos/${clientId}/${fileId}.pdf`
const pdfBytes = new TextEncoder().encode('%PDF-1.7\n')

const { extractText, getDocumentProxy, requireStaff, createClient } =
  vi.hoisted(() => ({
    extractText: vi.fn(),
    getDocumentProxy: vi.fn(),
    requireStaff: vi.fn(),
    createClient: vi.fn(),
  }))

vi.mock('unpdf', () => ({ extractText, getDocumentProxy }))
vi.mock('@/lib/auth', () => ({ requireStaff }))
vi.mock('@/lib/supabase/server', () => ({ createClient }))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('next/navigation', () => ({ unstable_rethrow: vi.fn() }))

import { readPaymentOrderPdf } from '../payment-order-pdf'
import { previewPaymentOrder } from '@/app/(app)/documentos/actions'

const download = vi.fn()
const from = vi.fn(() => ({ download }))
const supabase = {
  storage: { from },
} as unknown as SupabaseClient<Database>

beforeEach(() => {
  vi.clearAllMocks()
  requireStaff.mockResolvedValue({})
  createClient.mockResolvedValue(supabase)
  download.mockResolvedValue({ data: new Blob([pdfBytes]), error: null })
  getDocumentProxy.mockResolvedValue({ numPages: 4, destroy: vi.fn() })
  extractText.mockResolvedValue({ text: 'Texto sin formato reconocido' })
})

describe('readPaymentOrderPdf', () => {
  it('rechaza una ruta fuera de la carpeta exacta antes de descargar', async () => {
    for (const invalidPath of [
      `documentos/33333333-3333-4333-8333-333333333333/${fileId}.pdf`,
      `documentos/${clientId}/../${fileId}.pdf`,
      `documentos/${clientId}/${fileId}.pdf/otro`,
      `documentos/${clientId}/${fileId}.png`,
    ]) {
      await expect(
        readPaymentOrderPdf(supabase, clientId, invalidPath),
      ).rejects.toThrow('Ruta del PDF inválida')
    }
    expect(download).not.toHaveBeenCalled()
  })

  it('limita el tamaño antes de leer bytes o procesar el PDF', async () => {
    const arrayBuffer = vi.fn()
    download.mockResolvedValue({
      data: { size: 10 * 1024 * 1024 + 1, arrayBuffer },
      error: null,
    })
    await expect(readPaymentOrderPdf(supabase, clientId, path)).rejects.toThrow(
      'supera los 10 MB',
    )
    expect(arrayBuffer).not.toHaveBeenCalled()
    expect(getDocumentProxy).not.toHaveBeenCalled()
  })

  it('rechaza contenido que no comienza con la firma PDF', async () => {
    download.mockResolvedValue({
      data: new Blob(['otro archivo']),
      error: null,
    })
    await expect(readPaymentOrderPdf(supabase, clientId, path)).rejects.toThrow(
      'PDF válido',
    )
    expect(getDocumentProxy).not.toHaveBeenCalled()
  })

  it('rechaza demasiadas páginas antes de extraer texto', async () => {
    getDocumentProxy.mockResolvedValue({ numPages: 51, destroy: vi.fn() })
    await expect(readPaymentOrderPdf(supabase, clientId, path)).rejects.toThrow(
      '50 páginas',
    )
    expect(extractText).not.toHaveBeenCalled()
  })

  it('lee un PDF admitido y ofrece carga manual si el texto es desconocido', async () => {
    await expect(readPaymentOrderPdf(supabase, clientId, path)).rejects.toThrow(
      'carga manual',
    )
    expect(from).toHaveBeenCalledWith('documentos')
    expect(download).toHaveBeenCalledWith(path)
    expect(getDocumentProxy).toHaveBeenCalledWith(new Uint8Array(pdfBytes))
    expect(extractText).toHaveBeenCalledWith(
      expect.objectContaining({ numPages: 4 }),
      { mergePages: true },
    )
  })

  it('devuelve una propuesta estructurada sin exponer el texto del PDF', async () => {
    const text = readFileSync(
      pathModule.resolve(
        process.cwd(),
        'tests/fixtures/payment-orders/ieb.txt',
      ),
      'utf8',
    )
    extractText.mockResolvedValue({ text })

    const result = await previewPaymentOrder({ clientId, path })

    expect(result).toMatchObject({
      ok: true,
      datos: { format: 'ieb', number: '123456', total: '5566000.00' },
    })
    expect(JSON.stringify(result)).not.toContain('ORDPAG')
  })

  it('devuelve un mensaje claro cuando falla la descarga', async () => {
    download.mockResolvedValue({ data: null, error: new Error('privado') })
    await expect(readPaymentOrderPdf(supabase, clientId, path)).rejects.toThrow(
      'No se pudo leer el PDF',
    )
  })
})

describe('previewPaymentOrder', () => {
  it('autoriza antes de validar y no accede a Storage si no hay sesión staff', async () => {
    requireStaff.mockRejectedValue(new Error('Sin acceso'))
    await expect(previewPaymentOrder({ clientId, path })).rejects.toThrow(
      'Sin acceso',
    )
    expect(createClient).not.toHaveBeenCalled()
    expect(download).not.toHaveBeenCalled()
  })

  it('rechaza UUID y rutas inválidas antes de crear el cliente de sesión', async () => {
    expect(
      await previewPaymentOrder({ clientId: 'invalido', path }),
    ).toMatchObject({
      ok: false,
    })
    expect(
      await previewPaymentOrder({ clientId, path: `${path}/extra` }),
    ).toMatchObject({ ok: false })
    expect(createClient).not.toHaveBeenCalled()
    expect(download).not.toHaveBeenCalled()
  })
})
