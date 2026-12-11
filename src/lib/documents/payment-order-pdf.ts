import type { SupabaseClient } from '@supabase/supabase-js'
import { getDocumentProxy } from 'unpdf'
import { z } from 'zod'
import type { Database } from '@/lib/supabase/database.types'
import { ErrorDocument } from './service'
import {
  extractPaymentOrder,
  type PaymentOrderProposal,
} from './payment-order-extraction'

const MAX_PDF_BYTES = 10 * 1024 * 1024
const MAX_PDF_PAGES = 8
const MAX_TEXT_CHARS = 100_000
const FILE_ID =
  '[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}'

export function isPaymentOrderPdfPath(clientId: string, path: string): boolean {
  return (
    z.uuid().safeParse(clientId).success &&
    new RegExp(`^documentos/${clientId}/${FILE_ID}\\.pdf$`).test(path)
  )
}

async function extractBoundedText(
  pdf: Awaited<ReturnType<typeof getDocumentProxy>>,
): Promise<string> {
  const pages: string[] = []
  let length = 0
  for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
    const content = await (await pdf.getPage(pageNumber)).getTextContent()
    let pageText = ''
    for (const item of content.items) {
      if (!('str' in item)) continue
      const fragment = item.str + (item.hasEOL ? '\n' : '')
      length += fragment.length
      if (length + pageNumber - 1 > MAX_TEXT_CHARS)
        throw new ErrorDocument('El texto del PDF supera el límite permitido.')
      pageText += fragment
    }
    pages.push(pageText)
  }
  return pages
    .join('\n')
    .replace(/[^\S\n]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
}

export async function readPaymentOrderPdf(
  supabase: SupabaseClient<Database>,
  clientId: string,
  path: string,
): Promise<PaymentOrderProposal> {
  if (!isPaymentOrderPdfPath(clientId, path))
    throw new ErrorDocument('Ruta del PDF inválida para este cliente.')

  const { data, error } = await supabase.storage
    .from('documentos')
    .download(path)
  if (error || !data)
    throw new ErrorDocument(
      'No se pudo leer el PDF. Reintentá o seguí con la carga manual.',
    )
  if (data.size === 0 || data.size > MAX_PDF_BYTES)
    throw new ErrorDocument('El PDF está vacío o supera los 10 MB.')

  const buffer = await data.arrayBuffer()
  if (buffer.byteLength === 0 || buffer.byteLength > MAX_PDF_BYTES)
    throw new ErrorDocument('El PDF está vacío o supera los 10 MB.')
  const bytes = new Uint8Array(buffer)
  if (new TextDecoder().decode(bytes.subarray(0, 5)) !== '%PDF-')
    throw new ErrorDocument('El archivo no es un PDF válido.')

  let pdf: Awaited<ReturnType<typeof getDocumentProxy>>
  try {
    pdf = await getDocumentProxy(new Uint8Array(buffer))
  } catch {
    throw new ErrorDocument(
      'No se pudo leer el PDF. Reintentá o seguí con la carga manual.',
    )
  }

  try {
    if (pdf.numPages < 1 || pdf.numPages > MAX_PDF_PAGES)
      throw new ErrorDocument('El PDF debe tener entre 1 y 8 páginas.')

    let text: string
    try {
      text = await extractBoundedText(pdf)
    } catch (error) {
      if (error instanceof ErrorDocument) throw error
      throw new ErrorDocument(
        'No se pudo extraer el texto del PDF. Seguí con la carga manual.',
      )
    }
    const proposal = extractPaymentOrder(text)
    if (!proposal)
      throw new ErrorDocument(
        'No se reconoció el formato o el PDF no tiene texto seleccionable. Seguí con la carga manual.',
      )
    return proposal
  } finally {
    await pdf.loadingTask.destroy()
  }
}
