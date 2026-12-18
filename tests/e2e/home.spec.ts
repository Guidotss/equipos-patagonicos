import { expect, test } from '@playwright/test'
import { removeOwnedFinancialData, withBase } from './database'
import { validateEnvTests } from '../../scripts/test-env.mjs'
import { E2E_NAME } from './credentials'
import { iniciarSession, sufijoUnico } from './helpers'

const marca = `inicio-e2e-${sufijoUnico()}`
const razonSocial = `Grúas Ñandú ${marca}`
const numberDeliveryNote = `R-${marca}-001`
const numberInvoice = `F-${marca}-002`
const longDeliveryNoteNumber = 'N'.repeat(100)
let clientId: string
let budgetId: string
let quoteId: string
let deliveryNoteId: string
let longDeliveryNoteId: string
let invoiceId: string
let dismissBudgetId: string
let dismissBudgetNumber: string

test.beforeAll(async () => {
  await withBase(async (db) => {
    const cliente = await db.query<{ id: string }>(
      `insert into public.clientes (razon_social, telefono, email, notas) values ($1, '299 555-1223', 'contacto@inicio.test', $2) returning id`,
      [razonSocial, marca],
    )
    clientId = cliente.rows[0].id
    const budget = await db.query<{ id: string }>(
      `insert into public.cotizaciones
        (cliente_id, origen, formato, asunto, notas, fecha, estado, fecha_aprobacion, presupuesto_estado, fecha_proxima_actualizacion)
       values ($1, 'directa', 'jornada', 'Izaje en Añelo', $2, '2018-01-01', 'aprobada', '2018-01-01', 'en_curso', '2018-02-01') returning id`,
      [clientId, marca],
    )
    budgetId = budget.rows[0].id
    const quote = await db.query<{ id: string }>(
      `insert into public.cotizaciones (cliente_id, formato, asunto, notas, fecha, estado)
       values ($1, 'jornada', 'Seguimiento de obra', $2, '2018-01-01', 'enviada') returning id`,
      [clientId, marca],
    )
    quoteId = quote.rows[0].id
    // Un presupuesto propio para omitir y restaurar sin tocar el de las demás pruebas.
    const dismissBudget = await db.query<{ id: string; numero: string }>(
      `insert into public.cotizaciones
        (cliente_id, origen, formato, asunto, notas, fecha, estado, fecha_aprobacion, presupuesto_estado)
       values ($1, 'directa', 'jornada', 'Servicio histórico sin OC', $2, '2018-01-01', 'aprobada', '2018-01-01', 'en_curso')
       returning id, numero`,
      [clientId, marca],
    )
    dismissBudgetId = dismissBudget.rows[0].id
    dismissBudgetNumber = String(dismissBudget.rows[0].numero)
    const deliveryNote = await db.query<{ id: string }>(
      `insert into public.documentos (cliente_id, tipo, numero, fecha, notas)
       values ($1, 'remito', $2, '2018-01-01', $3) returning id`,
      [clientId, numberDeliveryNote, marca],
    )
    deliveryNoteId = deliveryNote.rows[0].id
    const longDeliveryNote = await db.query<{ id: string }>(
      `insert into public.documentos (cliente_id, tipo, numero, fecha, notas)
       values ($1, 'remito', $2, '2018-01-01', $3) returning id`,
      [clientId, longDeliveryNoteNumber, marca],
    )
    longDeliveryNoteId = longDeliveryNote.rows[0].id
    await db.query('begin')
    const invoice = await db.query<{ id: string }>(
      `insert into public.documentos (cliente_id, tipo, numero, fecha, monto, tipo_comprobante, notas)
       values ($1, 'factura', $2, '2018-01-01', 125000, 'FA', $3) returning id`,
      [clientId, numberInvoice, marca],
    )
    invoiceId = invoice.rows[0].id
    await db.query(
      'insert into public.documento_presupuestos values ($1, $3), ($2, $3), ($4, $3)',
      [deliveryNoteId, invoiceId, budgetId, longDeliveryNoteId],
    )
    await db.query(
      "insert into public.invoice_allocations (invoice_id, budget_id, budget_number, budget_subject, equipment_status, amount, historical_settled_amount, source) select $1, id, numero, asunto, 'unknown', 125000, 0, 'explicit' from public.cotizaciones where id = $2",
      [invoiceId, budgetId],
    )
    await db.query('commit')
  })
})

test.afterAll(async () => {
  if (!clientId) return
  validateEnvTests()
  await withBase(async (db) => {
    await db.query('begin')
    try {
      await removeOwnedFinancialData(db, clientId)
      await db.query(
        `delete from public.home_dismissals where item_id in (
           select id from public.cotizaciones where cliente_id = $1
           union all select id from public.documentos where cliente_id = $1)`,
        [clientId],
      )
      await db.query('delete from public.documentos where cliente_id = $1', [
        clientId,
      ])
      await db.query('delete from public.cotizaciones where cliente_id = $1', [
        clientId,
      ])
      await db.query('delete from public.clientes where id = $1', [clientId])
      await db.query('commit')
    } catch (error) {
      await db.query('rollback')
      throw error
    }
  })
})

test('búsqueda global encuentra cliente sin acentos y documento, y abre cada registro', async ({
  page,
}) => {
  await iniciarSession(page)
  const search = page
    .locator('aside')
    .getByRole('search', { name: 'Búsqueda global' })
  await search
    .getByLabel('Buscar en todo el sistema')
    .fill(`gruas nandu ${marca}`)
  await search.getByRole('button', { name: 'Buscar', exact: true }).click()
  const clientes = page.getByRole('region', { name: 'Clientes', exact: true })
  await clientes.getByRole('link', { name: new RegExp(razonSocial) }).click()
  await expect(page).toHaveURL(`/clientes/${clientId}`)
  await expect(
    page.getByRole('heading', { name: razonSocial, exact: true }),
  ).toBeVisible()

  await search
    .getByLabel('Buscar en todo el sistema')
    .fill(numberDeliveryNote.replaceAll('-', ''))
  await search.getByRole('button', { name: 'Buscar', exact: true }).click()
  await page
    .getByRole('region', { name: 'Remitos', exact: true })
    .getByRole('link', { name: new RegExp(numberDeliveryNote) })
    .click()
  await expect(page).toHaveURL(`/documentos/${deliveryNoteId}`)
  await expect(
    page.getByLabel('Número (opcional)', { exact: true }),
  ).toHaveValue(numberDeliveryNote)
})

test('cinco colas accionables con selección de remito/factura y navegación móvil', async ({
  page,
}, testInfo) => {
  await iniciarSession(page)
  await page.setViewportSize({ width: 1200, height: 805 })
  for (const nombre of [
    'Seguimiento',
    'Falta OC',
    'Para facturar',
    'Cobranzas',
    'Actualización de tarifa',
  ]) {
    await expect(
      page.getByRole('heading', { name: nombre, exact: true }),
    ).toBeVisible()
  }
  await expect(page.getByTestId('total-cobranzas')).toContainText('$')
  await expect(
    page.getByText('Facturas por cobrar', { exact: true }),
  ).toBeVisible()
  await expect(
    page.getByRole('link', { name: 'Subir documento', exact: true }).first(),
  ).toHaveAttribute('href', '/documentos/nuevo')
  await page.screenshot({
    path: testInfo.outputPath('inicio-escritorio.png'),
    fullPage: true,
    animations: 'disabled',
    caret: 'initial',
  })

  await page.goto('/?cola=falta_oc')
  const loadPurchaseOrder = page
    .locator(`[data-pendiente="${budgetId}"]`)
    .getByRole('link', { name: /Cargar OC/ })
  await expect(loadPurchaseOrder).toHaveAttribute(
    'href',
    `/presupuestos/${budgetId}?nuevo=orden_compra#nuevo-documento`,
  )
  await loadPurchaseOrder.click()
  await expect(page).toHaveURL(
    new RegExp(`/presupuestos/${budgetId}\\?nuevo=orden_compra`),
  )
  // La entrada ya define presupuesto y tipo: un encabezado reemplaza a «Presupuesto y tipo».
  await expect(
    page.getByRole('heading', {
      name: /^Nueva orden de compra · Presupuesto N° \d+$/,
    }),
  ).toBeVisible()
  await expect(
    page.getByRole('radio', { name: 'Orden de compra', exact: true }),
  ).toHaveCount(0)

  await page.goto('/?cola=para_facturar')
  const pendingNote = page.locator(`[data-pendiente="${deliveryNoteId}"]`)
  await expect(
    pendingNote.getByRole('link', { name: /Vincular factura/ }),
  ).toHaveAttribute(
    'href',
    `/documentos/${deliveryNoteId}#delivery-note-invoice`,
  )
  await expect(
    pendingNote.getByRole('link', { name: /Nueva factura/ }),
  ).toHaveAttribute(
    'href',
    `/presupuestos/${budgetId}?nuevo=factura&remito=${deliveryNoteId}#nuevo-documento`,
  )
  await pendingNote.getByRole('link', { name: /Nueva factura/ }).click()
  await expect(
    page.getByRole('heading', {
      name: /^Nueva factura · Presupuesto N° \d+$/,
    }),
  ).toBeVisible()
  await expect(
    page.getByRole('checkbox', {
      name: `Remito ${numberDeliveryNote}`,
      exact: true,
    }),
  ).toBeChecked()

  await page.goto('/?cola=cobranzas')
  const registerPayment = page
    .locator(`[data-pendiente="${invoiceId}"]`)
    .getByRole('link', { name: /Registrar pago/ })
  await expect(registerPayment).toHaveAttribute(
    'href',
    `/presupuestos/${budgetId}?nuevo=orden_pago&factura=${invoiceId}#nuevo-documento`,
  )
  await registerPayment.click()
  await expect(
    page.getByRole('heading', {
      name: `Registrar pago de FA ${numberInvoice} · Presupuesto N°`,
    }),
  ).toBeVisible()
  await expect(
    page.getByLabel('Monto de la orden de pago', { exact: true }),
  ).toHaveValue('125.000,00')
  await page.getByLabel('Nuevo medio').selectOption('cash')
  await page.getByRole('button', { name: 'Agregar medio' }).click()
  await page.getByRole('button', { name: 'Agregar destino' }).click()
  await page.getByLabel('Trabajo', { exact: true }).selectOption(budgetId)
  await expect(
    page
      .getByLabel('Factura (opcional)')
      .locator(`option[value="${invoiceId}"]`),
  ).toHaveText(new RegExp(numberInvoice))

  await page.goto('/?cola=seguimiento')
  await page
    .locator(`[data-pendiente="${quoteId}"]`)
    .getByRole('link', { name: /Registrar respuesta/ })
    .click()
  await expect(page).toHaveURL(`/cotizaciones/${quoteId}`)

  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  await expect(
    page.getByRole('heading', { name: 'Inicio', exact: true }),
  ).toBeVisible()
  const longDeliveryNote = page.locator(
    `[data-pendiente="${longDeliveryNoteId}"]`,
  )
  await expect(
    longDeliveryNote.getByText(`Remito ${longDeliveryNoteNumber}`, {
      exact: true,
    }),
  ).toBeVisible()
  await page.waitForFunction(() => document.fonts.status === 'loaded')
  await testInfo.attach('ancho-colas-movil', {
    body: JSON.stringify(
      await page.evaluate(() => ({
        viewportWidth: window.innerWidth,
        documentWidth: document.documentElement.scrollWidth,
        queues: [...document.querySelectorAll('[data-cola]')].map((queue) => ({
          name: queue.getAttribute('data-cola'),
          width: queue.getBoundingClientRect().width,
        })),
      })),
      null,
      2,
    ),
    contentType: 'application/json',
  })
  await expect
    .poll(() =>
      page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    )
    .toBe(true)
  await page.screenshot({
    path: testInfo.outputPath('inicio-movil.png'),
    fullPage: true,
    animations: 'disabled',
    caret: 'initial',
  })
  await page
    .getByRole('button', { name: 'Abrir búsqueda global', exact: true })
    .click()
  const dialog = page.getByRole('dialog', {
    name: 'Buscar en todo el sistema',
    exact: true,
  })
  await dialog.getByLabel('Buscar en todo el sistema').fill(numberInvoice)
  await dialog.getByRole('button', { name: 'Buscar', exact: true }).click()
  await page
    .getByRole('region', { name: 'Facturas', exact: true })
    .getByRole('link', { name: new RegExp(numberInvoice) })
    .click()
  await expect(page).toHaveURL(`/documentos/${invoiceId}`)
  await expect(
    page.getByLabel('Número (opcional)', { exact: true }),
  ).toHaveValue(numberInvoice)
  const longDeliveryNoteOption = page.getByRole('checkbox', {
    name: `Remito ${longDeliveryNoteNumber}`,
    exact: true,
  })
  await expect(longDeliveryNoteOption).toBeVisible()
  await expect
    .poll(() =>
      page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    )
    .toBe(true)
})

test('«Actualizar» de Actualización de tarifa baja hasta la fecha de la próxima actualización y la enfoca', async ({
  page,
}) => {
  await iniciarSession(page)
  await page.setViewportSize({ width: 1200, height: 805 })
  await page.goto('/?cola=actualizacion')
  const row = page.locator(`[data-pendiente="${budgetId}"]`)
  // La fila dice cuándo venció; el verbo queda solo en la acción.
  await expect(
    row.getByText('Venció el 01/02/2018', { exact: true }),
  ).toBeVisible()
  await expect(row.getByText(/^Actualizar · \d{2}\/\d{2}\/\d{4}$/)).toHaveCount(
    0,
  )
  const update = row.getByRole('link', { name: /^Actualizar/ })
  await expect(update).toHaveAttribute(
    'href',
    `/cotizaciones/${budgetId}#seguimiento-interno`,
  )
  await update.click()
  await expect(page).toHaveURL(new RegExp(`/cotizaciones/${budgetId}`))
  const date = page.getByLabel('Próxima actualización de tarifa', {
    exact: true,
  })
  await expect(date).toBeFocused()
  await expect(date).toBeInViewport()
  await expect(date).toHaveValue('2018-02-01')
})

test('vincula un remito pendiente desde Inicio eligiendo la factura existente', async ({
  page,
}) => {
  await iniciarSession(page)
  await page.goto('/?cola=para_facturar')
  await page
    .locator(`[data-pendiente="${deliveryNoteId}"]`)
    .getByRole('link', { name: /Vincular factura/ })
    .click()
  const invoice = page.getByLabel('Factura existente (opcional)', {
    exact: true,
  })
  await expect(invoice).toHaveValue('')
  await invoice.selectOption(invoiceId)
  await page
    .getByRole('button', { name: 'Guardar cambios', exact: true })
    .click()
  await expect(page).toHaveURL(`/presupuestos/${budgetId}`)
  const notes = page.locator('[data-documento]')
  await expect(
    notes
      .filter({ hasText: numberDeliveryNote })
      .getByText('Facturado', { exact: true }),
  ).toBeVisible()
  await page.goto('/?cola=para_facturar')
  await expect(
    page.getByRole('heading', { name: 'Para facturar', exact: true }),
  ).toBeVisible()
  await expect(
    page.locator(`[data-pendiente="${deliveryNoteId}"]`),
  ).toHaveCount(0)
  await expect(
    page.locator(`[data-pendiente="${longDeliveryNoteId}"]`),
  ).toBeVisible()
})

test('omite un presupuesto de Falta OC con motivo, lo lista en Omitidos y lo vuelve a mostrar; Cobranzas no se omite', async ({
  page,
}, testInfo) => {
  const label = `N° ${dismissBudgetNumber}`
  const omitName = `Omitir ${label} de Falta OC`
  const reason = 'Pagado, salió sin orden de compra'
  const today = new Intl.DateTimeFormat('es-AR', {
    timeZone: 'America/Argentina/Buenos_Aires',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(new Date())
  await iniciarSession(page)
  await page.setViewportSize({ width: 1200, height: 805 })
  await page.goto('/?cola=falta_oc')
  const queue = page.locator('[data-cola="falta_oc"]')
  // Otras specs corren en paralelo y crean presupuestos sin OC: el número exacto puede cambiar en cualquier momento.
  const count = queue.getByTestId('cantidad-falta_oc')
  await expect(count).toHaveText(/^\d+$/)
  await expect(queue.locator('[aria-live="polite"]')).toContainText(
    /\d+ pendientes/,
  )
  const item = page.locator(`[data-pendiente="${dismissBudgetId}"]`)

  await item.getByRole('button', { name: omitName, exact: true }).click()
  const confirmation = item.getByRole('group', {
    name: `¿Omitir ${label} de Falta OC?`,
  })
  await expect(
    confirmation.getByRole('button', { name: 'Cancelar', exact: true }),
  ).toBeFocused()
  // La confirmación dice de qué cola sale y que lo deja de ver todo el personal.
  await expect(confirmation).toContainText(
    'Deja de verse en Falta OC para todo el personal.',
  )
  await confirmation.getByLabel('Motivo (opcional)').fill(reason)
  await queue.screenshot({
    path: testInfo.outputPath('inicio-omitir-confirmacion.png'),
    animations: 'disabled',
    caret: 'initial',
  })
  await confirmation
    .getByRole('button', { name: 'Omitir', exact: true })
    .click()
  await expect(
    page.getByText(`${label} omitido de Falta OC`, { exact: true }),
  ).toBeVisible()
  await expect(item).toHaveCount(0)
  // El foco pasa al «Omitir» de otra fila (el presupuesto de las demás pruebas sigue en la cola).
  await expect(page.locator(':focus')).toHaveAttribute('data-row-action')

  await queue.getByRole('link', { name: /^Omitidos \(\d+\)$/ }).click()
  await expect(page).toHaveURL('/?cola=falta_oc&omitidos=1')
  await expect(
    page.getByRole('heading', { name: 'Falta OC · Omitidos', exact: true }),
  ).toBeVisible()
  await expect(
    page
      .getByRole('navigation', { name: 'Ruta de navegación' })
      .getByRole('link', { name: 'Falta OC', exact: true }),
  ).toHaveAttribute('href', '/?cola=falta_oc')
  const dismissed = page.locator(`[data-omitido="${dismissBudgetId}"]`)
  await expect(
    dismissed.getByRole('link', { name: new RegExp(label) }),
  ).toHaveAttribute('href', `/presupuestos/${dismissBudgetId}`)
  await expect(dismissed).toContainText(razonSocial)
  await expect(dismissed).toContainText('Servicio histórico sin OC')
  await expect(
    dismissed.getByText(`Omitido por ${E2E_NAME} el ${today}`, { exact: true }),
  ).toBeVisible()
  await expect(dismissed).toContainText(`Motivo: ${reason}`)

  await page.setViewportSize({ width: 390, height: 844 })
  await expect(dismissed).toBeVisible()
  await page.screenshot({
    path: testInfo.outputPath('inicio-omitidos-movil.png'),
    fullPage: true,
    animations: 'disabled',
    caret: 'initial',
  })
  await expect
    .poll(() =>
      page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    )
    .toBe(true)
  await page.setViewportSize({ width: 1200, height: 805 })

  await dismissed
    .getByRole('button', { name: `Volver a mostrar ${label}`, exact: true })
    .click()
  await expect(
    page.getByText(`${label} vuelve a Falta OC`, { exact: true }),
  ).toBeVisible()
  await expect(dismissed).toHaveCount(0)
  await expect(
    page.getByText(/^No hay pendientes omitidos en Falta OC\./),
  ).toBeVisible()
  await expect(
    page.getByRole('heading', { name: 'Falta OC · Omitidos', exact: true }),
  ).toBeFocused()

  await page
    .getByRole('link', { name: 'Volver a Falta OC', exact: true })
    .click()
  await expect(page).toHaveURL('/?cola=falta_oc')
  await expect(item).toBeVisible()
  await expect(queue.getByRole('link', { name: /^Omitidos/ })).toHaveCount(0)

  // «Deshacer» del aviso lo vuelve a mostrar sin recargar la página. Antes se espera que se vayan los avisos
  // anteriores (el de la primera omisión dura 10 s), que dicen lo mismo.
  await expect(page.locator('[data-sonner-toast]')).toHaveCount(0, {
    timeout: 15_000,
  })
  const omit = item.getByRole('button', { name: omitName, exact: true })
  await omit.click()
  await confirmation
    .getByRole('button', { name: 'Omitir', exact: true })
    .click()
  const omitted = page
    .locator('[data-sonner-toast]')
    .filter({ hasText: `${label} omitido de Falta OC` })
  await expect(item).toHaveCount(0)
  await omitted.getByRole('button', { name: 'Deshacer', exact: true }).click()
  await expect(
    page.getByText(`${label} vuelve a Falta OC`, { exact: true }),
  ).toBeVisible()
  await expect(item).toBeVisible()
  await expect(queue.getByRole('link', { name: /^Omitidos/ })).toHaveCount(0)

  // En el celular la confirmación entra sin desbordar y Escape devuelve el foco a «Omitir».
  await page.setViewportSize({ width: 390, height: 844 })
  await omit.click()
  await expect(confirmation.getByLabel('Motivo (opcional)')).toBeVisible()
  await expect
    .poll(() =>
      page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    )
    .toBe(true)
  await page.keyboard.press('Escape')
  await expect(confirmation).toHaveCount(0)
  await expect(omit).toBeFocused()

  // Cobranzas no ofrece «Omitir»: ahí se registra el pago o se anula la factura.
  await page.goto('/?cola=cobranzas')
  await expect(
    page
      .locator(`[data-pendiente="${invoiceId}"]`)
      .getByRole('link', { name: /Registrar pago/ }),
  ).toBeVisible()
  await expect(
    page
      .locator('[data-cola="cobranzas"]')
      .getByRole('button', { name: /Omitir/ }),
  ).toHaveCount(0)
  await page.goto('/')
  await expect(
    page
      .locator('[data-cola="falta_oc"]')
      .getByRole('button', { name: /^Omitir / })
      .first(),
  ).toBeVisible()
  await expect(
    page
      .locator('[data-cola="cobranzas"]')
      .getByRole('button', { name: /Omitir/ }),
  ).toHaveCount(0)
})
