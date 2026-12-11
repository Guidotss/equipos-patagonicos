import type { SupabaseClient } from '@supabase/supabase-js'
import { readFileSync } from 'node:fs'
import pathModule from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Database } from '@/lib/supabase/database.types'

const clientId = '11111111-1111-4111-8111-111111111111'
const fileId = '22222222-2222-4222-8222-222222222222'
const path = `documentos/${clientId}/${fileId}.pdf`
const pdfBytes = new TextEncoder().encode('%PDF-1.7\n')

const {
  getDocumentProxy,
  getPage,
  getTextContent,
  destroy,
  requireStaff,
  createClient,
} = vi.hoisted(() => ({
  getDocumentProxy: vi.fn(),
  getPage: vi.fn(),
  getTextContent: vi.fn(),
  destroy: vi.fn(),
  requireStaff: vi.fn(),
  createClient: vi.fn(),
}))

vi.mock('unpdf', () => ({ getDocumentProxy }))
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
  getPage.mockResolvedValue({ getTextContent })
  getTextContent.mockResolvedValue({
    items: [{ str: 'Texto sin formato reconocido', hasEOL: false }],
  })
  getDocumentProxy.mockResolvedValue({
    numPages: 4,
    getPage,
    loadingTask: { destroy },
  })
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
    getDocumentProxy.mockResolvedValue({
      numPages: 9,
      getPage,
      loadingTask: { destroy },
    })
    await expect(readPaymentOrderPdf(supabase, clientId, path)).rejects.toThrow(
      '8 páginas',
    )
    expect(getPage).not.toHaveBeenCalled()
    expect(destroy).toHaveBeenCalledOnce()
  })

  it('lee un PDF admitido y ofrece carga manual si el texto es desconocido', async () => {
    await expect(readPaymentOrderPdf(supabase, clientId, path)).rejects.toThrow(
      'carga manual',
    )
    expect(from).toHaveBeenCalledWith('documentos')
    expect(download).toHaveBeenCalledWith(path)
    expect(getDocumentProxy).toHaveBeenCalledWith(new Uint8Array(pdfBytes))
    expect(getPage.mock.calls.map(([pageNumber]) => pageNumber)).toEqual([
      1, 2, 3, 4,
    ])
    expect(destroy).toHaveBeenCalledOnce()
  })

  it('devuelve una propuesta estructurada sin exponer el texto del PDF', async () => {
    const text = readFileSync(
      pathModule.resolve(
        process.cwd(),
        'tests/fixtures/payment-orders/ieb.txt',
      ),
      'utf8',
    )
    getTextContent.mockResolvedValueOnce({
      items: text.split('\n').map((str) => ({ str, hasEOL: true })),
    })
    getTextContent.mockResolvedValue({ items: [] })

    const result = await previewPaymentOrder({ clientId, path })

    expect(result).toMatchObject({
      ok: true,
      datos: { format: 'ieb', number: '123456', total: '5566000.00' },
    })
    expect(JSON.stringify(result)).not.toContain('ORDPAG')
    expect(destroy).toHaveBeenCalledOnce()
  })

  it('libera el proxy si falla la extracción de texto', async () => {
    getTextContent.mockRejectedValue(new Error('PDF ilegible'))
    await expect(readPaymentOrderPdf(supabase, clientId, path)).rejects.toThrow(
      'carga manual',
    )
    expect(destroy).toHaveBeenCalledOnce()
  })

  it('limita el texto extraído antes de analizarlo y libera el proxy', async () => {
    getTextContent.mockResolvedValue({
      items: [{ str: 'x'.repeat(100_001), hasEOL: false }],
    })
    await expect(readPaymentOrderPdf(supabase, clientId, path)).rejects.toThrow(
      'texto del PDF supera',
    )
    expect(destroy).toHaveBeenCalledOnce()
    expect(getPage).toHaveBeenCalledOnce()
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
