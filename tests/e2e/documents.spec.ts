import { validateEnvTests } from '../../scripts/test-env.mjs'
import { createClient } from '@supabase/supabase-js'
import { expect, test, type Page } from '@playwright/test'
import { removeOwnedFinancialData, withBase } from './database'
import { E2E_EMAIL, E2E_PASSWORD } from './credentials'
import { iniciarSession, sufijoUnico } from './helpers'

const marca = `documentos-e2e-${sufijoUnico()}`
const razonSocial = `Grúas Ñandú Documentos ${marca}`
let clientId: string
let budgetId: string
let historicEquipmentId: string

test.beforeAll(async () => {
  historicEquipmentId = await withBase(
    async (db) =>
      (
        await db.query<{ id: string }>(
          'insert into public.equipos (nombre, activo) values ($1, false) returning id',
          [`Grúa histórica ${marca}`],
        )
      ).rows[0].id,
  )
  clientId = await withBase(
    async (db) =>
      (
        await db.query<{ id: string }>(
          'insert into public.clientes (razon_social, notas) values ($1, $2) returning id',
          [razonSocial, marca],
        )
      ).rows[0].id,
  )
})
test.afterAll(async () => {
  validateEnvTests()
  const admin = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SECRET_KEY!,
    {
      auth: { persistSession: false },
    },
  )
  const { data: objects } = await admin.storage
    .from('documentos')
    .list(`documentos/${clientId}`, { limit: 1000 })
  if (objects?.length)
    await admin.storage
      .from('documentos')
      .remove(objects.map((item) => `documentos/${clientId}/${item.name}`))
  await withBase(async (db) => {
    await db.query('begin')
    try {
      await removeOwnedFinancialData(db, clientId)
      await db.query(
        'update public.documentos set factura_id = null where cliente_id = $1',
        [clientId],
      )
      await db.query('delete from public.documentos where cliente_id = $1', [
        clientId,
      ])
      await db.query('delete from public.cotizaciones where cliente_id = $1', [
        clientId,
      ])
      await db.query('delete from public.clientes where id = $1', [clientId])
      await db.query('delete from public.equipos where id = $1', [
        historicEquipmentId,
      ])
      await db.query('commit')
    } catch (error) {
      await db.query('rollback')
      throw error
    }
  })
})

async function readyNewDocumentForm(page: Page) {
  // Sin tipo en la entrada no hay uno por defecto: hasta elegirlo solo se ve «Presupuesto y tipo».
  await expect(
    page.getByText('Elegí qué documento vas a cargar.', { exact: true }),
  ).toBeVisible()
  await expect(page.getByRole('radio', { checked: true })).toHaveCount(0)
  await expect(
    page.getByRole('heading', { name: 'Adjuntar archivos', exact: true }),
  ).toHaveCount(0)
  // Verifica los eventos de React antes de cambiar el selector nativo.
  await page.getByRole('radio', { name: 'Factura', exact: true }).click()
  await expect(
    page.getByLabel('Monto total con IVA', { exact: true }),
  ).toBeVisible()
  await page.getByRole('radio', { name: 'Remito', exact: true }).click()
  await expect(page.getByLabel('Equipo', { exact: true })).toHaveValue(
    'Seleccioná un presupuesto',
  )
}

async function attach(page: Page, nombre: string) {
  await page
    .getByLabel('Seleccionar archivos del documento', { exact: true })
    .setInputFiles({
      name: nombre,
      mimeType: 'application/pdf',
      buffer: Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\n%%EOF'),
    })
  await expect(
    page.getByText('Listo para guardar', { exact: true }),
  ).toBeVisible()
}
async function save(page: Page) {
  await page
    .getByRole('button', { name: 'Guardar documento', exact: true })
    .click()
  await expect(page).toHaveURL(new RegExp(`/presupuestos/${budgetId}$`))
}

test('presupuesto directo → OC → remito → factura → pago; saldo y anulación/restauración', async ({
  page,
}, testInfo) => {
  await iniciarSession(page)
  await page.goto('/cotizaciones/directo')
  await page.getByRole('combobox', { name: 'Cliente', exact: true }).click()
  await page.getByPlaceholder('Razón social, CUIT o contacto').fill(razonSocial)
  await page.getByRole('option', { name: new RegExp(razonSocial) }).click()
  await page
    .getByLabel('Descripción del trabajo', { exact: true })
    .fill('Izaje y montaje de estructura en Añelo')
  await page
    .getByRole('button', { name: 'Crear presupuesto', exact: true })
    .click()
  await expect(page).toHaveURL(/\/presupuestos\/[0-9a-f-]{36}$/)
  budgetId = page.url().split('/').at(-1)!
  await withBase((db) =>
    db.query(
      `insert into public.cotizaciones
    (cliente_id, origen, formato, asunto, notas, estado, fecha_aprobacion, presupuesto_estado)
    values ($1, 'directa', 'jornada', 'Trabajo fuera de la factura', $2, 'aprobada', current_date, 'en_curso')`,
      [clientId, marca],
    ),
  )
  await expect(page.getByTestId('saldo-presupuesto')).toHaveText('$ 0,00')

  await page
    .getByRole('link', { name: 'Agregar Orden de compra', exact: true })
    .click()
  // La ficha ya define presupuesto y tipo: un encabezado reemplaza a «Presupuesto y tipo».
  await expect(
    page.getByRole('heading', {
      name: /^Nueva orden de compra · Presupuesto N° \d+$/,
    }),
  ).toBeVisible()
  await expect(
    page.getByRole('radio', { name: 'Orden de compra', exact: true }),
  ).toHaveCount(0)
  await page.getByLabel('Número (opcional)', { exact: true }).fill('OC-101')
  await attach(page, 'Orden de compra.pdf')
  await save(page)
  await expect(
    page.getByRole('heading', { name: 'Órdenes de compra · 1', exact: true }),
  ).toBeVisible()

  await page.getByRole('link', { name: 'Agregar Remito', exact: true }).click()
  await expect(page.getByLabel('Equipo', { exact: true })).toHaveValue(
    'Sin equipo asignado',
  )
  await expect(page.getByLabel('Equipo', { exact: true })).toHaveAttribute(
    'readonly',
    '',
  )
  await page.getByLabel('Número (opcional)', { exact: true }).fill('R-102')
  await attach(page, 'Remito.pdf')
  await save(page)
  const deliveryNote = page
    .locator('[data-documento]')
    .filter({ hasText: 'R-102' })
  await expect(
    deliveryNote.getByText('Sin facturar', { exact: true }),
  ).toBeVisible()
  await deliveryNote
    .getByRole('link', { name: 'Facturar', exact: true })
    .click()
  await expect(
    page.getByRole('checkbox', { name: 'Remito R-102', exact: true }),
  ).toBeChecked()
  await page.getByLabel('Número (opcional)', { exact: true }).fill('F-103')
  await page.getByLabel('Monto total con IVA', { exact: true }).fill('abc')
  await attach(page, 'Factura.pdf')
  await page
    .getByRole('button', { name: 'Guardar documento', exact: true })
    .click()
  await expect(page.getByText('Monto inválido', { exact: true })).toBeVisible()
  await expect(
    page.getByLabel('Número (opcional)', { exact: true }),
  ).toHaveValue('F-103')
  await expect(
    page.getByText('Listo para guardar', { exact: true }),
  ).toBeVisible()
  await page.getByLabel('Monto total con IVA', { exact: true }).fill('1.000,00')
  await expect(
    page.getByRole('checkbox', { name: /Asignar el total al presupuesto/ }),
  ).toBeChecked()
  await expect(
    page.getByText('Distribuido: $ 1.000,00 de $ 1.000,00 · completo', {
      exact: true,
    }),
  ).toBeVisible()
  await save(page)
  await expect(page.getByTestId('saldo-presupuesto')).toHaveText('$ 1.000,00')
  await expect(
    deliveryNote.getByText('Facturado', { exact: true }),
  ).toBeVisible()

  const invoiceId = await withBase(
    async (db) =>
      (
        await db.query<{ id: string }>(
          "select id from public.documentos where cliente_id = $1 and numero = 'F-103'",
          [clientId],
        )
      ).rows[0].id,
  )
  const invoice = page.locator(`[data-documento="${invoiceId}"]`)
  const earlierInvoiceEditor = await page.context().newPage()
  await earlierInvoiceEditor.goto(`/documentos/${invoiceId}`)
  await expect(
    earlierInvoiceEditor.getByRole('checkbox', {
      name: 'Remito R-102',
      exact: true,
    }),
  ).toBeChecked()
  await page.getByRole('link', { name: 'Agregar Remito', exact: true }).click()
  const existingInvoice = page.getByLabel('Factura existente (opcional)', {
    exact: true,
  })
  await expect(existingInvoice).toHaveValue('')
  await existingInvoice.selectOption(invoiceId)
  const unrelatedBudget = page.getByRole('checkbox', {
    name: /Trabajo fuera de la factura/,
  })
  await unrelatedBudget.check()
  await expect(existingInvoice).toHaveCount(0)
  await unrelatedBudget.uncheck()
  await expect(existingInvoice).toHaveValue('')
  await existingInvoice.selectOption(invoiceId)
  await page
    .getByLabel('Número (opcional)', { exact: true })
    .fill('R-POSTERIOR')
  for (const [width, height] of [
    [1200, 805],
    [390, 844],
  ]) {
    await page.setViewportSize({ width, height })
    await existingInvoice.scrollIntoViewIfNeeded()
    await page.screenshot({
      path: testInfo.outputPath(`factura-existente-${width}.png`),
      animations: 'disabled',
    })
  }
  await page.setViewportSize({ width: 1200, height: 805 })
  await attach(page, 'Remito posterior.pdf')
  await save(page)
  const lateNote = page
    .locator('[data-documento]')
    .filter({ hasText: 'R-POSTERIOR' })
  await expect(lateNote.getByText('Facturado', { exact: true })).toBeVisible()
  await expect(
    lateNote.getByRole('link', { name: 'Factura FA F-103', exact: true }),
  ).toHaveAttribute('href', `/documentos/${invoiceId}`)

  await earlierInvoiceEditor
    .getByLabel('Notas (opcional)', { exact: true })
    .fill('Comprobante revisado')
  await earlierInvoiceEditor
    .getByRole('button', { name: 'Guardar cambios', exact: true })
    .click()
  await expect(earlierInvoiceEditor).toHaveURL(
    new RegExp(`/presupuestos/${budgetId}$`),
  )
  await earlierInvoiceEditor.close()
  const coveredNotes = await withBase(async (db) =>
    (
      await db.query<{ numero: string }>(
        'select numero from public.documentos where factura_id = $1 order by numero',
        [invoiceId],
      )
    ).rows.map((row) => row.numero),
  )
  expect(coveredNotes).toEqual(['R-102', 'R-POSTERIOR'])

  await lateNote.getByRole('link', { name: 'Editar', exact: true }).click()
  await unrelatedBudget.check()
  await page
    .getByRole('button', { name: 'Guardar cambios', exact: true })
    .click()
  await expect(
    page.getByRole('alert').filter({
      hasText:
        'La factura tiene que incluir todos los presupuestos seleccionados',
    }),
  ).toBeVisible()
  // El presupuesto tildado sigue sin guardar: Cancelar pregunta antes de descartarlo.
  await page.getByRole('link', { name: 'Cancelar', exact: true }).click()
  await page
    .getByRole('dialog', { name: '¿Salir sin guardar?' })
    .getByRole('button', { name: 'Salir sin guardar', exact: true })
    .click()
  await expect(page).toHaveURL(new RegExp(`/presupuestos/${budgetId}$`))

  await invoice
    .getByRole('link', { name: 'Registrar pago', exact: true })
    .click()
  await expect(
    page.getByRole('heading', {
      name: /^Registrar pago de FA F-103 · Presupuesto N° \d+$/,
    }),
  ).toBeVisible()
  await expect(
    page.getByLabel('Monto de la orden de pago', { exact: true }),
  ).toHaveValue('1.000,00')
  await page.getByLabel('Número (opcional)', { exact: true }).fill('OP-104')
  await attach(page, 'Orden de pago.pdf')
  await page.getByLabel('Nuevo medio').selectOption('cash')
  await page.getByRole('button', { name: 'Agregar medio' }).click()
  await page.getByLabel('Importe', { exact: true }).first().fill('1.000,00')
  await page.getByLabel('Fecha de acreditación').fill('2024-06-20')
  await page.getByRole('button', { name: 'Agregar destino' }).click()
  await page.getByLabel('Trabajo', { exact: true }).selectOption(budgetId)
  await page.getByLabel('Factura (opcional)').selectOption(invoiceId)
  await page.getByLabel('Importe', { exact: true }).last().fill('1.000,00')
  await save(page)
  await expect(page.getByTestId('saldo-presupuesto')).toHaveText('$ 0,00')
  await expect(invoice.getByText('Cancelada', { exact: true })).toBeVisible()

  const pago = page.locator('[data-documento]').filter({ hasText: 'OP-104' })
  await pago.getByRole('button', { name: 'Anular', exact: true }).click()
  await pago.getByLabel('Motivo').fill('Orden incorrecta')
  await pago
    .getByRole('button', { name: 'Confirmar anulación', exact: true })
    .click()
  await expect(page.getByTestId('saldo-presupuesto')).toHaveText('$ 1.000,00')
  await pago.getByRole('button', { name: 'Restaurar', exact: true }).click()
  await pago.getByLabel('Motivo').fill('Orden verificada')
  await pago
    .getByRole('button', { name: 'Confirmar restauración', exact: true })
    .click()
  await expect(page.getByTestId('saldo-presupuesto')).toHaveText('$ 0,00')
  await expect(invoice.getByText('Cancelada', { exact: true })).toBeVisible()

  await page.setViewportSize({ width: 1200, height: 805 })
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.waitForFunction(() => window.scrollY === 0)
  await page.screenshot({
    path: testInfo.outputPath('presupuesto-escritorio.png'),
    fullPage: true,
  })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(`/documentos/nuevo?presupuesto=${budgetId}`)
  await expect(
    page.getByRole('radio', { name: 'Remito', exact: true }),
  ).toBeVisible()
  await page.screenshot({
    path: testInfo.outputPath('documento-movil.png'),
    fullPage: true,
  })
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true)
  // Sin tipo elegido no se guarda nada: ni como remito por defecto.
  await page
    .getByRole('button', { name: 'Guardar documento', exact: true })
    .click()
  await expect(
    page.getByText('Elegí el tipo de documento.', { exact: true }),
  ).toBeVisible()
  await expect(
    page.getByRole('radio', { name: 'Orden de compra', exact: true }),
  ).toBeFocused()

  await page.goto(`/documentos/nuevo?tipo=orden_pago&presupuesto=${budgetId}`)
  await expect(
    page.getByRole('heading', {
      name: /^Nueva orden de pago · Presupuesto N° \d+$/,
    }),
  ).toBeVisible()
  await expect(
    page.getByLabel('Monto de la orden de pago', { exact: true }),
  ).toBeVisible()
})

test('subida móvil múltiple, compresión de foto, reintento y edición de archivos/vínculos', async ({
  page,
}, testInfo) => {
  const budget = await withBase(
    async (db) =>
      (
        await db.query<{ id: string; numero: string }>(
          `insert into public.cotizaciones (cliente_id, origen, formato, asunto, notas, estado, fecha_aprobacion, presupuesto_estado, equipo_id) values ($1, 'directa', 'jornada', 'Segundo frente de trabajo', $2, 'aprobada', current_date, 'en_curso', $3) returning id, numero`,
          [clientId, marca, historicEquipmentId],
        )
      ).rows[0],
  )
  await iniciarSession(page)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/documentos/nuevo')
  await readyNewDocumentForm(page)
  await expect(
    page.getByLabel('Buscar presupuesto', { exact: true }),
  ).toHaveCount(0)
  await expect(page.getByLabel('Presupuesto', { exact: true })).toHaveAttribute(
    'required',
    '',
  )
  await page.getByLabel('Presupuesto', { exact: true }).selectOption(budget.id)
  await expect(page.getByLabel('Equipo', { exact: true })).toHaveValue(
    `Grúa histórica ${marca}`,
  )
  await expect(
    page.getByLabel('Factura existente (opcional)', { exact: true }),
  ).toHaveCount(0)
  await expect(page.getByLabel('Equipo', { exact: true })).toHaveAttribute(
    'readonly',
    '',
  )
  await expect(
    page.getByLabel('Tomar foto del documento', { exact: true }),
  ).toHaveAttribute('capture', 'environment')
  await expect(
    page.getByLabel('Seleccionar archivos del documento', { exact: true }),
  ).toHaveAttribute('multiple', '')
  const foto = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 3000
    canvas.height = 2400
    const contexto = canvas.getContext('2d')!
    contexto.fillStyle = '#eeeeee'
    contexto.fillRect(0, 0, 3000, 2400)
    contexto.fillStyle = '#333333'
    contexto.font = '80px sans-serif'
    contexto.fillText('Remito de prueba', 100, 200)
    return canvas.toDataURL('image/png').split(',')[1]
  })
  let interrumpido = false
  await page.route('**/storage/v1/object/upload/sign/**', async (path) => {
    if (path.request().method() === 'PUT' && !interrumpido) {
      interrumpido = true
      await path.abort('internetdisconnected')
    } else await path.continue()
  })
  // El selector se abre desde React: evita seleccionar archivos antes de que se conecten los eventos del formulario.
  const fileChooserPromise = page.waitForEvent('filechooser')
  await page
    .getByRole('button', { name: 'Seleccionar archivos', exact: true })
    .click()
  const fileChooser = await fileChooserPromise
  await fileChooser.setFiles([
    {
      name: 'Remito foto.png',
      mimeType: 'image/png',
      buffer: Buffer.from(foto, 'base64'),
    },
    {
      name: 'Segunda hoja.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.from('%PDF-1.4 prueba'),
    },
  ])
  await expect(
    page.getByRole('button', { name: 'Reintentar', exact: true }),
  ).toBeVisible()
  await page.getByRole('button', { name: 'Reintentar', exact: true }).click()
  await expect(
    page.getByText('Listo para guardar', { exact: true }),
  ).toHaveCount(2)
  const amount = page.getByLabel('Monto (opcional)', { exact: true })
  await amount.fill('5612000')
  // Mientras se escribe no se reformatea (el cursor no salta); al salir queda con formato.
  await expect(amount).toHaveValue('5612000')
  await amount.press('Tab')
  await expect(amount).toHaveValue('5.612.000,00')
  // Borrar una cifra en el medio del importe con formato deja los puntos fuera de lugar: se lee el número que quedó.
  await amount.focus()
  await amount.evaluate((input: HTMLInputElement) =>
    input.setSelectionRange(4, 4),
  )
  await amount.press('Backspace')
  await expect(amount).toHaveValue('5.62.000,00')
  await amount.press('Tab')
  await expect(amount).toHaveValue('562.000,00')
  // Pegado con «$», el campo no repite el símbolo que ya muestra aparte.
  await amount.fill('$ 5.612.000,00')
  await expect(amount).toHaveValue('5.612.000,00')
  await amount.press('Tab')
  await expect(amount).toHaveValue('5.612.000,00')
  await page.screenshot({
    path: testInfo.outputPath('documento-equipo-movil.png'),
    fullPage: true,
  })
  await page
    .getByLabel('Número (opcional)', { exact: true })
    .fill('R-MOVIL-105')
  await page
    .getByRole('button', { name: 'Guardar documento', exact: true })
    .click()
  await expect(page).toHaveURL(new RegExp(`/presupuestos/${budget.id}$`))
  const deliveryNote = page
    .locator('[data-documento]')
    .filter({ hasText: 'R-MOVIL-105' })
  await expect(
    deliveryNote.getByRole('link', { name: 'Remito foto.png', exact: true }),
  ).toBeVisible()
  const archivo = await withBase(
    async (db) =>
      (
        await db.query<{ mime: string; tamano: string; amount: string }>(
          `select a.mime, a.tamano, d.monto::text as amount from public.documento_archivos a join public.documentos d on d.id = a.documento_id where d.cliente_id = $1 and d.numero = 'R-MOVIL-105' and a.nombre_original = 'Remito foto.png'`,
          [clientId],
        )
      ).rows[0],
  )
  expect(archivo.mime).toBe('image/jpeg')
  expect(archivo.amount).toBe('5612000.00')
  expect(Number(archivo.tamano)).toBeLessThan(10 * 1024 * 1024)
  await deliveryNote.getByRole('link', { name: 'Editar', exact: true }).click()
  await expect(page.getByLabel('Equipo', { exact: true })).toHaveValue(
    `Grúa histórica ${marca}`,
  )
  await page
    .getByLabel('Número (opcional)', { exact: true })
    .fill('R-MOVIL-106')
  const segundaSheet = page
    .getByRole('listitem')
    .filter({ hasText: 'Segunda hoja.pdf' })
  await segundaSheet
    .getByRole('button', { name: 'Quitar', exact: true })
    .click()
  await attach(page, 'Hoja corregida.pdf')
  await page
    .getByRole('button', { name: 'Guardar cambios', exact: true })
    .click()
  await expect(page).toHaveURL(/\/presupuestos\/[0-9a-f-]{36}$/)
  const actualizado = page
    .locator('[data-documento]')
    .filter({ hasText: 'R-MOVIL-106' })
  await expect(
    actualizado.getByRole('link', { name: 'Hoja corregida.pdf', exact: true }),
  ).toBeVisible()
  await expect(
    actualizado.getByRole('link', { name: 'Segunda hoja.pdf', exact: true }),
  ).toHaveCount(0)
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.screenshot({
    path: testInfo.outputPath('presupuesto-movil.png'),
    fullPage: true,
  })
})

for (const uploadState of ['completed', 'pending'] as const) {
  test(`reintenta el contexto sin perder un archivo ${uploadState === 'completed' ? 'listo' : 'en curso'} y lo guarda`, async ({
    page,
  }) => {
    const budget = await withBase(
      async (db) =>
        (
          await db.query<{ id: string }>(
            `insert into public.cotizaciones (cliente_id, origen, formato, asunto, notas, estado, fecha_aprobacion, presupuesto_estado, equipo_id)
       values ($1, 'directa', 'jornada', 'Reintento de contexto', $2, 'aprobada', current_date, 'en_curso', $3) returning id`,
            [clientId, marca, historicEquipmentId],
          )
        ).rows[0],
    )
    await iniciarSession(page)
    await page.goto('/documentos/nuevo')
    await readyNewDocumentForm(page)
    let interrupted = false
    await page.route('**/documentos/nuevo', async (route) => {
      if (
        route.request().method() === 'POST' &&
        route.request().headers()['next-action'] &&
        !interrupted
      ) {
        interrupted = true
        await route.abort('internetdisconnected')
      } else await route.continue()
    })
    await page
      .getByLabel('Presupuesto', { exact: true })
      .selectOption(budget.id)
    await expect(
      page.getByText(
        'No se pudieron cargar los documentos del cliente. Volvé a seleccionar el presupuesto.',
        { exact: true },
      ),
    ).toBeVisible()
    expect(interrupted).toBe(true)
    await expect(page.getByLabel('Presupuesto', { exact: true })).toHaveValue(
      '',
    )
    const submit = page.getByRole('button', {
      name: 'Guardar documento',
      exact: true,
    })
    await expect(submit).toBeDisabled()

    let releaseUpload = () => {}
    let observeUpload = () => {}
    const uploadGate = new Promise<void>((resolve) => {
      releaseUpload = resolve
    })
    const uploadStarted = new Promise<void>((resolve) => {
      observeUpload = resolve
    })
    if (uploadState === 'pending') {
      await page.route('**/storage/v1/object/upload/sign/**', async (route) => {
        if (route.request().method() === 'PUT') {
          observeUpload()
          await uploadGate
        }
        await route.continue()
      })
    }
    const fileName = `Remito conservado ${uploadState}.pdf`
    try {
      await page
        .getByLabel('Seleccionar archivos del documento', { exact: true })
        .setInputFiles({
          name: fileName,
          mimeType: 'application/pdf',
          buffer: Buffer.from('%PDF-1.4 reintento de contexto'),
        })
      if (uploadState === 'pending') await uploadStarted
      else
        await expect(
          page.getByText('Listo para guardar', { exact: true }),
        ).toBeVisible()
      await page
        .getByLabel('Presupuesto', { exact: true })
        .selectOption(budget.id)
      await expect(page.getByLabel('Equipo', { exact: true })).toHaveValue(
        `Grúa histórica ${marca}`,
      )
      await expect(page.getByText(fileName, { exact: true })).toBeVisible()
      if (uploadState === 'pending') {
        await expect(submit).toBeDisabled()
        await expect(
          page.getByRole('progressbar', {
            name: `Subiendo ${fileName}`,
            exact: true,
          }),
        ).toBeVisible()
        releaseUpload()
      }
      await expect(
        page.getByText('Listo para guardar', { exact: true }),
      ).toBeVisible()
      await expect(submit).toBeEnabled()
      await submit.click()
      await expect(page).toHaveURL(new RegExp(`/presupuestos/${budget.id}$`))
      await expect(
        page.getByRole('link', { name: fileName, exact: true }),
      ).toBeVisible()
      const saved = await withBase(
        async (db) =>
          (
            await db.query<{ nombre_original: string; equipo_id: string }>(
              `select a.nombre_original, d.equipo_id from public.documentos d
         join public.documento_presupuestos dp on dp.documento_id = d.id
         join public.documento_archivos a on a.documento_id = d.id where dp.cotizacion_id = $1`,
              [budget.id],
            )
          ).rows,
      )
      expect(saved).toEqual([
        { nombre_original: fileName, equipo_id: historicEquipmentId },
      ])
    } finally {
      releaseUpload()
    }
  })
}

test('la nota de crédito se guarda como respaldo, sin remitos ni distribución ni saldo', async ({
  page,
}) => {
  const { budget, deliveryNote } = await withBase(async (db) => {
    const budget = (
      await db.query<{ id: string }>(
        `insert into public.cotizaciones (cliente_id, origen, formato, asunto, notas, estado, fecha_aprobacion, presupuesto_estado)
        values ($1, 'directa', 'jornada', 'Trabajo con nota de crédito', $2, 'aprobada', current_date, 'en_curso') returning id`,
        [clientId, marca],
      )
    ).rows[0].id
    const deliveryNote = (
      await db.query<{ id: string }>(
        `insert into public.documentos (cliente_id, tipo, numero, notas) values ($1, 'remito', 'R-NC-201', $2) returning id`,
        [clientId, marca],
      )
    ).rows[0].id
    await db.query(
      'insert into public.documento_presupuestos (documento_id, cotizacion_id) values ($1, $2)',
      [deliveryNote, budget],
    )
    return { budget, deliveryNote }
  })
  await iniciarSession(page)
  await page.goto(
    `/presupuestos/${budget}?nuevo=factura&remito=${deliveryNote}#nuevo-documento`,
  )
  await expect(
    page.getByRole('checkbox', { name: 'Remito R-NC-201', exact: true }),
  ).toBeChecked()
  await expect(
    page.getByRole('heading', {
      name: /^Nueva factura · Presupuesto N° \d+$/,
    }),
  ).toBeVisible()
  // «Cambiar» vuelve a mostrar «Presupuesto y tipo» con lo que definió la entrada.
  await page
    .getByRole('button', {
      name: 'Cambiar presupuesto o tipo de documento',
      exact: true,
    })
    .click()
  await expect(page.getByLabel('Presupuesto', { exact: true })).toBeFocused()
  await expect(page.getByLabel('Presupuesto', { exact: true })).toHaveValue(
    budget,
  )
  await expect(
    page.getByRole('radio', { name: 'Factura', exact: true }),
  ).toBeChecked()
  await page
    .getByLabel('Comprobante', { exact: true })
    .selectOption({ label: 'Nota de crédito' })
  await expect(
    page.getByText(
      'Las notas de crédito se guardan como respaldo y todavía no modifican saldos ni la facturación.',
      { exact: true },
    ),
  ).toBeVisible()
  await expect(
    page.getByRole('heading', { name: 'Remitos que cubre', exact: true }),
  ).toHaveCount(0)
  await expect(
    page.getByRole('heading', { name: 'Distribución de factura', exact: true }),
  ).toHaveCount(0)
  await page.getByLabel('Número (opcional)', { exact: true }).fill('NC-201')
  await page.getByLabel('Monto total con IVA', { exact: true }).fill('300,00')
  await attach(page, 'Nota de crédito.pdf')
  await page
    .getByRole('button', { name: 'Guardar documento', exact: true })
    .click()
  await expect(page).toHaveURL(new RegExp(`/presupuestos/${budget}$`))

  const creditNoteId = await withBase(
    async (db) =>
      (
        await db.query<{ id: string }>(
          "select id from public.documentos where cliente_id = $1 and numero = 'NC-201'",
          [clientId],
        )
      ).rows[0].id,
  )
  const creditNote = page.locator(`[data-documento="${creditNoteId}"]`)
  await expect(
    creditNote.getByText('No resta saldo', { exact: true }),
  ).toBeVisible()
  await expect(
    creditNote.getByText('Sin fecha · Total $ 300,00', { exact: true }),
  ).toBeVisible()
  await expect(
    creditNote.getByText(/Saldo \$|Saldo por determinar|Vence/),
  ).toHaveCount(0)
  await expect(
    creditNote.getByRole('link', { name: 'Registrar pago', exact: true }),
  ).toHaveCount(0)
  await expect(
    page
      .locator(`[data-documento="${deliveryNote}"]`)
      .getByText('Sin facturar', { exact: true }),
  ).toBeVisible()
  const allocations = async () =>
    withBase(
      async (db) =>
        (
          await db.query(
            `select budget_id, equipment_status, amount::text, historical_settled_amount::text
            from public.invoice_allocations where invoice_id = $1`,
            [creditNoteId],
          )
        ).rows,
    )
  const savedAllocations = await allocations()
  expect(savedAllocations).toEqual([
    {
      budget_id: null,
      equipment_status: 'unknown',
      amount: '300.00',
      historical_settled_amount: '0.00',
    },
  ])

  // Una NC que ya cubría remitos (lo permitía un error anterior) los muestra para destildarlos.
  await withBase((db) =>
    db.query('update public.documentos set factura_id = $1 where id = $2', [
      creditNoteId,
      deliveryNote,
    ]),
  )
  await page.goto(`/documentos/${creditNoteId}`)
  await expect(
    page.getByText(
      'Una nota de crédito no cubre remitos: desmarcalos y guardá.',
      { exact: true },
    ),
  ).toBeVisible()
  await expect(
    page.getByRole('heading', { name: 'Distribución de factura', exact: true }),
  ).toHaveCount(0)
  const linkedNote = page.getByRole('checkbox', {
    name: 'Remito R-NC-201',
    exact: true,
  })
  await expect(linkedNote).toBeChecked()
  await linkedNote.uncheck()
  await page
    .getByRole('button', { name: 'Guardar cambios', exact: true })
    .click()
  await expect(page).toHaveURL(new RegExp(`/presupuestos/${budget}$`))
  const coveredBy = await withBase(
    async (db) =>
      (
        await db.query<{ factura_id: string | null }>(
          'select factura_id from public.documentos where id = $1',
          [deliveryNote],
        )
      ).rows[0].factura_id,
  )
  expect(coveredBy).toBeNull()
  expect(await allocations()).toEqual(savedAllocations)
})

/** Siembra por la API, como el personal (con archivo, como exige la base), para no recorrer la carga entera. */
async function signedInClient() {
  validateEnvTests()
  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    { auth: { persistSession: false } },
  )
  const { error } = await supabase.auth.signInWithPassword({
    email: E2E_EMAIL,
    password: E2E_PASSWORD,
  })
  if (error) throw error
  return supabase
}

test('un documento guardado no cambia de tipo con un clic: «Cambiar tipo» confirma lo que se quita o explica por qué no se puede', async ({
  page,
}) => {
  const budget = await withBase(
    async (db) =>
      (
        await db.query<{ id: string }>(
          `insert into public.cotizaciones (cliente_id, origen, formato, asunto, notas, estado, fecha_aprobacion, presupuesto_estado)
        values ($1, 'directa', 'jornada', 'Trabajo con cambio de tipo', $2, 'aprobada', current_date, 'en_curso') returning id`,
          [clientId, marca],
        )
      ).rows[0].id,
  )
  const supabase = await signedInClient()
  async function register(datos: Record<string, unknown>) {
    const path = `documentos/${clientId}/${crypto.randomUUID()}.pdf`
    const upload = await supabase.storage
      .from('documentos')
      .upload(path, Buffer.from('%PDF-1.4\n%%EOF'), {
        contentType: 'application/pdf',
      })
    if (upload.error) throw upload.error
    const { data, error } = await supabase.rpc('registrar_documento', {
      p_datos: { cliente_id: clientId, ...datos },
      p_presupuestos: [budget],
      p_archivos: [{ path, nombre_original: `${String(datos.numero)}.pdf` }],
    })
    if (error) throw error
    return data as string
  }
  const invoiceFinance = {
    invoiceAllocations: [
      {
        budgetId: budget,
        equipmentId: null,
        equipmentStatus: 'unknown',
        amount: '1000',
        historicalSettledAmount: '0',
      },
    ],
  }
  const invoice = await register({
    tipo: 'factura',
    numero: '0001-00000801',
    monto: '1000',
    tipo_comprobante: 'FA',
    finance: invoiceFinance,
  })
  const paidInvoice = await register({
    tipo: 'factura',
    numero: '0001-00000802',
    monto: '1000',
    tipo_comprobante: 'FA',
    finance: invoiceFinance,
  })
  const cash = crypto.randomUUID()
  const paymentOrder = await register({
    tipo: 'orden_pago',
    numero: '0001-00000901',
    monto: '400',
    finance: {
      paymentInstruments: [
        {
          id: cash,
          kind: 'cash',
          status: 'confirmed',
          amount: '400',
          receivedOn: null,
          dueOn: null,
          settledOn: '2024-06-20',
          reference: '',
          bank: '',
        },
      ],
      paymentAllocations: [
        {
          instrumentId: cash,
          budgetId: budget,
          invoiceId: paidInvoice,
          amount: '400',
        },
      ],
    },
  })

  await iniciarSession(page)
  await page.goto(`/documentos/${invoice}`)
  const heading = page.getByRole('heading', { level: 1 })
  const crumbs = page.getByRole('navigation', { name: 'Ruta de navegación' })
  const savedType = page.getByTestId('tipo-documento-guardado')
  const typeChips = page.getByRole('radio', {
    name: /^(Orden de compra|Remito|Factura|Orden de pago)$/,
  })
  const distribution = page.getByRole('heading', {
    name: 'Distribución de factura',
    exact: true,
  })
  await expect(heading).toHaveText('Factura · FA 0001-00000801')
  // Guardado, el tipo es un dato: no hay fichas que lo cambien con un clic.
  await expect(savedType).toHaveText('Factura')
  await expect(typeChips).toHaveCount(0)
  await expect(distribution).toBeVisible()

  const changeType = page.getByRole('button', {
    name: 'Cambiar tipo',
    exact: true,
  })
  const confirmation = page.getByRole('group', {
    name: '¿Cambiar el tipo de esta factura?',
    exact: true,
  })
  const confirm = confirmation.getByRole('button', {
    name: 'Pasar a remito',
    exact: true,
  })
  await changeType.click()
  await expect(confirmation).toContainText(
    'Al pasarla a otro tipo se quitan la distribución entre trabajos, el comprobante, el vencimiento y la OC de referencia.',
  )
  await expect(
    confirmation.getByRole('radio', { name: 'Factura', exact: true }),
  ).toHaveCount(0)
  // En el celular, las fichas del tipo nuevo se tocan en 44 px, como «Cancelar» y «Pasar a …» del mismo bloque.
  const desktopSize = page.viewportSize()!
  await page.setViewportSize({ width: 390, height: 844 })
  // Las fichas tienen transition-all: la altura llega a 44 px después de la transición, por eso se espera.
  for (const name of ['Orden de compra', 'Remito', 'Orden de pago']) {
    const chip = confirmation.getByRole('radio', { name, exact: true })
    await expect
      .poll(async () => (await chip.boundingBox())?.height ?? 0, {
        message: name,
      })
      .toBeGreaterThanOrEqual(44)
  }
  await page.setViewportSize(desktopSize)
  await confirmation.getByRole('radio', { name: 'Remito', exact: true }).click()
  await expect(confirmation).toContainText(
    'Al pasarla a remito se quitan la distribución entre trabajos',
  )
  // La base pide motivo para quitar la distribución de una factura: sin él no se confirma.
  await expect(confirm).toBeDisabled()
  // Pero el motivo vacío de una confirmación abierta no frena «Guardar cambios» con el aviso del navegador.
  await expect
    .poll(() =>
      page
        .locator('form#nuevo-documento')
        .evaluate((form: HTMLFormElement) => form.checkValidity()),
    )
    .toBe(true)
  await confirmation
    .getByLabel('Motivo del cambio', { exact: true })
    .fill('Era un remito')
  await expect(confirm).toBeEnabled()
  // Hasta confirmar, el formulario sigue siendo de factura.
  await expect(distribution).toBeVisible()
  await expect(heading).toHaveText('Factura · FA 0001-00000801')
  await confirmation
    .getByRole('button', { name: 'Cancelar', exact: true })
    .click()
  await expect(confirmation).toHaveCount(0)
  await expect(changeType).toBeFocused()
  await expect(savedType).toHaveText('Factura')
  await expect(distribution).toBeVisible()

  async function changeToDeliveryNote() {
    await changeType.click()
    await confirmation
      .getByRole('radio', { name: 'Remito', exact: true })
      .click()
    await confirmation
      .getByLabel('Motivo del cambio', { exact: true })
      .fill('Era un remito')
    await confirm.click()
    await expect(confirmation).toHaveCount(0)
  }
  await changeToDeliveryNote()
  // Confirmado, el formulario y el encabezado pasan a remito; se aplica al guardar.
  await expect(savedType).toHaveText('Remito')
  await expect(
    page.getByText('Guardado como factura. El cambio se aplica al guardar.', {
      exact: true,
    }),
  ).toBeVisible()
  await expect(heading).toHaveText('Remito · 0001-00000801')
  await expect(crumbs).toContainText('0001-00000801')
  await expect(crumbs).not.toContainText('FA 0001-00000801')
  await expect(distribution).toHaveCount(0)
  await expect(
    page.getByRole('heading', { name: 'Remitos que cubre', exact: true }),
  ).toHaveCount(0)
  await expect(
    page.getByLabel('Monto (opcional)', { exact: true }),
  ).toBeVisible()
  // Salir avisa que se pierden los cambios de lo guardado (una factura), incluido el cambio de tipo.
  const leave = page.getByRole('dialog', { name: '¿Salir sin guardar?' })
  await page
    .getByRole('navigation', { name: 'Principal' })
    .getByRole('link', { name: 'Inicio', exact: true })
    .click()
  await expect(leave).toContainText(
    'Si salís ahora, perdés los cambios de la factura (incluido el cambio a remito).',
  )
  await leave
    .getByRole('button', { name: 'Seguir editando', exact: true })
    .click()
  await expect(leave).toBeHidden()
  // «Volver a factura» lo deshace mientras no se guarde.
  await page
    .getByRole('button', { name: 'Volver a factura', exact: true })
    .click()
  await expect(changeType).toBeFocused()
  await expect(heading).toHaveText('Factura · FA 0001-00000801')
  await expect(savedType).toHaveText('Factura')
  await expect(distribution).toBeVisible()

  await changeToDeliveryNote()
  await page
    .getByRole('button', { name: 'Guardar cambios', exact: true })
    .click()
  await expect(page).toHaveURL(new RegExp(`/presupuestos/${budget}$`))
  const saved = await withBase(
    async (db) =>
      (
        await db.query(
          `select d.tipo, d.tipo_comprobante,
            (select count(*) from public.invoice_allocations a where a.invoice_id = d.id)::int as allocations,
            (select e.reason from public.financial_events e where e.document_id = d.id
              order by e.after_version desc limit 1) as reason
          from public.documentos d where d.id = $1`,
          [invoice],
        )
      ).rows[0],
  )
  expect(saved).toEqual({
    tipo: 'remito',
    tipo_comprobante: null,
    allocations: 0,
    reason: 'Era un remito',
  })

  // Con pagos vinculados no se ofrece el cambio: lo explica de entrada, con qué corregir, sin esperar al guardar.
  await page.goto(`/documentos/${paidInvoice}`)
  await expect(heading).toHaveText('Factura · FA 0001-00000802')
  await changeType.click()
  const blocked = page.getByRole('group', {
    name: 'No se puede cambiar el tipo de esta factura',
    exact: true,
  })
  await expect(blocked).toContainText(
    'Tiene pagos vinculados (OP 0001-00000901). Para cambiar el tipo, primero quitá esta factura de «Destino del cobro» en esa orden de pago y guardala.',
  )
  // La orden de pago donde hay que corregir es un enlace, y su número no se corta en el guion.
  const paymentLink = blocked.getByRole('link', {
    name: 'OP 0001-00000901',
    exact: true,
  })
  await expect(paymentLink).toHaveAttribute(
    'href',
    `/documentos/${paymentOrder}`,
  )
  await expect(paymentLink).toHaveCSS('white-space', 'nowrap')
  await expect(typeChips).toHaveCount(0)
  await expect(page.getByRole('button', { name: /^Pasar a/ })).toHaveCount(0)
  await blocked.getByRole('button', { name: 'Entendido', exact: true }).click()
  await expect(blocked).toHaveCount(0)
  await expect(changeType).toBeFocused()
  await expect(savedType).toHaveText('Factura')
  await expect(distribution).toBeVisible()
})

test('«Cancelar» con una orden de pago a medio cargar pregunta antes de descartarla', async ({
  page,
}) => {
  const budget = await withBase(
    async (db) =>
      (
        await db.query<{ id: string }>(
          `insert into public.cotizaciones (cliente_id, origen, formato, asunto, notas, estado, fecha_aprobacion, presupuesto_estado)
          values ($1, 'directa', 'jornada', 'Trabajo con una OP a medio cargar', $2, 'aprobada', current_date, 'en_curso') returning id`,
          [clientId, marca],
        )
      ).rows[0].id,
  )
  await iniciarSession(page)
  await page.goto(`/documentos/nuevo?tipo=orden_pago&presupuesto=${budget}`)
  await expect(
    page.getByRole('heading', {
      name: /^Nueva orden de pago · Presupuesto N° \d+$/,
    }),
  ).toBeVisible()
  const amount = page.getByLabel('Monto de la orden de pago', { exact: true })
  await amount.fill('1.950.000,00')
  await page
    .getByLabel('Número (opcional)', { exact: true })
    .fill('OP-A-MEDIAS')

  const cancel = page.getByRole('link', { name: 'Cancelar', exact: true })
  const dialog = page.getByRole('dialog', { name: '¿Salir sin guardar?' })
  await cancel.click()
  await expect(dialog).toContainText(
    'Si salís ahora, perdés la orden de pago a medio cargar.',
  )
  await expect(
    dialog.getByRole('button', { name: 'Seguir editando', exact: true }),
  ).toBeFocused()
  // En el celular, «Seguir editando» queda arriba y el botón rojo que descarta, abajo.
  const desktop = page.viewportSize()!
  await page.setViewportSize({ width: 390, height: 844 })
  const [stayBox, leaveBox] = await Promise.all(
    ['Seguir editando', 'Salir sin guardar'].map((name) =>
      dialog.getByRole('button', { name, exact: true }).boundingBox(),
    ),
  )
  expect(stayBox!.y).toBeLessThan(leaveBox!.y)
  await page.setViewportSize(desktop)
  await dialog
    .getByRole('button', { name: 'Seguir editando', exact: true })
    .click()
  await expect(dialog).toBeHidden()
  await expect(page).toHaveURL(/\/documentos\/nuevo\?/)
  await expect(amount).toHaveValue('1.950.000,00')

  await cancel.click()
  await dialog
    .getByRole('button', { name: 'Salir sin guardar', exact: true })
    .click()
  await expect(page).toHaveURL(new RegExp(`/presupuestos/${budget}$`))
  const saved = await withBase((db) =>
    db.query("select 1 from public.documentos where numero = 'OP-A-MEDIAS'"),
  )
  expect(saved.rowCount).toBe(0)
})

test('elegir la factura de un remito guardado cuenta como cambio sin guardar', async ({
  page,
}) => {
  const { budget, deliveryNote } = await withBase(async (db) => {
    const budget = (
      await db.query<{ id: string }>(
        `insert into public.cotizaciones (cliente_id, origen, formato, asunto, notas, estado, fecha_aprobacion, presupuesto_estado)
        values ($1, 'directa', 'jornada', 'Trabajo con un remito sin facturar', $2, 'aprobada', current_date, 'en_curso') returning id`,
        [clientId, marca],
      )
    ).rows[0].id
    const deliveryNote = (
      await db.query<{ id: string }>(
        `insert into public.documentos (cliente_id, tipo, numero, notas) values ($1, 'remito', 'R-SIN-FACTURA', $2) returning id`,
        [clientId, marca],
      )
    ).rows[0].id
    await db.query(
      'insert into public.documento_presupuestos (documento_id, cotizacion_id) values ($1, $2)',
      [deliveryNote, budget],
    )
    return { budget, deliveryNote }
  })
  const supabase = await signedInClient()
  const path = `documentos/${clientId}/${crypto.randomUUID()}.pdf`
  const upload = await supabase.storage
    .from('documentos')
    .upload(path, Buffer.from('%PDF-1.4\n%%EOF'), {
      contentType: 'application/pdf',
    })
  if (upload.error) throw upload.error
  const { data: invoice, error } = await supabase.rpc('registrar_documento', {
    p_datos: {
      cliente_id: clientId,
      tipo: 'factura',
      numero: '0001-00000811',
      monto: '1000',
      tipo_comprobante: 'FA',
      finance: {
        invoiceAllocations: [
          {
            budgetId: budget,
            equipmentId: null,
            equipmentStatus: 'unknown',
            amount: '1000',
            historicalSettledAmount: '0',
          },
        ],
      },
    },
    p_presupuestos: [budget],
    p_archivos: [{ path, nombre_original: '0001-00000811.pdf' }],
  })
  if (error) throw error

  await iniciarSession(page)
  await page.goto(`/documentos/${deliveryNote}`)
  const existingInvoice = page.getByLabel('Factura existente (opcional)', {
    exact: true,
  })
  await expect(existingInvoice).toHaveValue('')
  await existingInvoice.selectOption(invoice as string)
  // «Guardar cambios» la grabaría: salir pregunta antes de perderla.
  const dialog = page.getByRole('dialog', { name: '¿Salir sin guardar?' })
  const home = page
    .getByRole('navigation', { name: 'Principal' })
    .getByRole('link', { name: 'Inicio', exact: true })
  await home.click()
  await expect(dialog).toContainText(
    'Si salís ahora, perdés los cambios del remito.',
  )
  await dialog
    .getByRole('button', { name: 'Seguir editando', exact: true })
    .click()
  await expect(dialog).toBeHidden()
  await expect(page).toHaveURL(new RegExp(`/documentos/${deliveryNote}$`))
  await expect(existingInvoice).toHaveValue(invoice as string)

  // Sin factura otra vez, no queda nada que perder: sale sin preguntar.
  await existingInvoice.selectOption('')
  await home.click()
  await expect(page).toHaveURL(/\/$/)
  await expect(dialog).toHaveCount(0)
  const saved = await withBase((db) =>
    db.query<{ factura_id: string | null }>(
      'select factura_id from public.documentos where id = $1',
      [deliveryNote],
    ),
  )
  expect(saved.rows[0].factura_id).toBeNull()
})
