import { createClient } from '@supabase/supabase-js'
import { expect, test } from '@playwright/test'
import { validateEnvTests } from '../../scripts/test-env.mjs'
import { withBase } from './database'
import { E2E_EMAIL, E2E_PASSWORD } from './credentials'
import { iniciarSession } from './helpers'

const marker = `resumen-financiero-${crypto.randomUUID()}`
let clientId: string
let budgetIds: string[]
let budgetNumbers: number[]
let paymentId: string
let sharedInvoiceId: string
const paths: string[] = []

const client = () =>
  createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    { auth: { persistSession: false } },
  )

test.beforeAll(async () => {
  validateEnvTests()
  clientId = await withBase(
    async (db) =>
      (
        await db.query<{ id: string }>(
          'insert into public.clientes (razon_social) values ($1) returning id',
          [marker],
        )
      ).rows[0].id,
  )
  const budgets = await withBase(
    async (db) =>
      (
        await db.query<{ id: string; numero: number }>(
          `insert into public.cotizaciones (cliente_id, origen, formato, asunto, notas, estado, fecha_aprobacion, presupuesto_estado)
    select $1, 'directa', 'jornada', $2 || n, $2, 'aprobada', current_date, 'en_curso' from generate_series(1,7) n returning id, numero`,
          [clientId, marker],
        )
      ).rows,
  )
  budgetIds = budgets.map((row) => row.id)
  budgetNumbers = budgets.map((row) => row.numero)
  const supabase = client()
  const login = await supabase.auth.signInWithPassword({
    email: E2E_EMAIL,
    password: E2E_PASSWORD,
  })
  if (login.error) throw login.error
  async function register(
    type: 'factura' | 'orden_pago',
    amount: string,
    budget: string | string[],
    finance: object,
    number: string,
  ) {
    const path = `documentos/${clientId}/${crypto.randomUUID()}.pdf`
    paths.push(path)
    const upload = await supabase.storage
      .from('documentos')
      .upload(path, Buffer.from('%PDF-1.4\n%%EOF'), {
        contentType: 'application/pdf',
      })
    if (upload.error) throw upload.error
    const result = await supabase.rpc('registrar_documento', {
      p_datos: {
        cliente_id: clientId,
        tipo: type,
        numero: number,
        monto: amount,
        tipo_comprobante: type === 'factura' ? 'FA' : null,
        finance,
      },
      p_presupuestos: Array.isArray(budget) ? budget : [budget],
      p_archivos: [{ path, nombre_original: `${number}.pdf` }],
    })
    if (result.error) throw result.error
    return result.data
  }
  const invoice = await register(
    'factura',
    '1000',
    budgetIds[0],
    {
      invoiceAllocations: [
        {
          budgetId: budgetIds[0],
          equipmentId: null,
          equipmentStatus: 'unknown',
          amount: '1000',
          historicalSettledAmount: '0',
        },
      ],
    },
    'FA-SUM',
  )
  const cash = crypto.randomUUID(),
    withholding = crypto.randomUUID(),
    check = crypto.randomUUID()
  const instrument = (
    id: string,
    kind: string,
    status: string,
    amount: string,
  ) => ({
    id,
    kind,
    status,
    amount,
    receivedOn: null,
    dueOn: null,
    settledOn: status === 'confirmed' ? '2024-06-20' : null,
    reference: '',
    bank: '',
  })
  paymentId = await register(
    'orden_pago',
    '550',
    budgetIds[0],
    {
      paymentInstruments: [
        instrument(cash, 'cash', 'confirmed', '400'),
        instrument(withholding, 'withholding', 'confirmed', '50'),
        instrument(check, 'check', 'pending', '100'),
      ],
      paymentAllocations: [cash, withholding, check].map((id, index) => ({
        instrumentId: id,
        budgetId: budgetIds[0],
        invoiceId: invoice,
        amount: ['400', '50', '100'][index],
      })),
    },
    'OP-SUM',
  )
  const advance = crypto.randomUUID()
  await register(
    'orden_pago',
    '100',
    budgetIds[1],
    {
      paymentInstruments: [instrument(advance, 'cash', 'confirmed', '100')],
      paymentAllocations: [
        {
          instrumentId: advance,
          budgetId: budgetIds[1],
          invoiceId: null,
          amount: '100',
        },
      ],
    },
    'OP-CRED',
  )
  await register(
    'factura',
    '999999999999.99',
    budgetIds[3],
    {
      invoiceAllocations: [
        {
          budgetId: budgetIds[3],
          equipmentId: null,
          equipmentStatus: 'unknown',
          amount: '999999999999.99',
          historicalSettledAmount: '0',
        },
      ],
    },
    'FA-MAX',
  )
  await register(
    'factura',
    '200',
    budgetIds[2],
    {
      invoiceAllocations: [
        {
          budgetId: null,
          equipmentId: null,
          equipmentStatus: 'unknown',
          amount: '200',
          historicalSettledAmount: '0',
        },
      ],
    },
    'FA-PEND',
  )
  await register(
    'factura',
    '2783000',
    budgetIds[4],
    {
      invoiceAllocations: [
        {
          budgetId: budgetIds[4],
          equipmentId: null,
          equipmentStatus: 'unknown',
          amount: '2783000',
          historicalSettledAmount: '0',
        },
      ],
    },
    'FA-SIN-COBRO',
  )
  await register(
    'orden_pago',
    '2783000',
    budgetIds[4],
    {
      paymentInstruments: [
        instrument(crypto.randomUUID(), 'transfer', 'confirmed', '2783000'),
      ],
      paymentAllocations: [],
    },
    'OP-SIN-APLICAR',
  )
  // Una factura repartida entre dos trabajos, como la FA 0001-00000102 del ejemplo local: 600 a uno y 300 al otro.
  sharedInvoiceId = await register(
    'factura',
    '900',
    [budgetIds[5], budgetIds[6]],
    {
      invoiceAllocations: [budgetIds[5], budgetIds[6]].map((id, index) => ({
        budgetId: id,
        equipmentId: null,
        equipmentStatus: 'unknown',
        amount: ['600', '300'][index],
        historicalSettledAmount: '0',
      })),
    },
    'FA-COMP',
  )
  const sharedAdvance = crypto.randomUUID()
  await register(
    'orden_pago',
    '150',
    budgetIds[5],
    {
      paymentInstruments: [
        instrument(sharedAdvance, 'cash', 'confirmed', '150'),
      ],
      paymentAllocations: [
        {
          instrumentId: sharedAdvance,
          budgetId: budgetIds[5],
          invoiceId: null,
          amount: '150',
        },
      ],
    },
    'OP-ANTICIPO',
  )
  const sharedPayment = crypto.randomUUID()
  await register(
    'orden_pago',
    '100',
    budgetIds[6],
    {
      paymentInstruments: [
        instrument(sharedPayment, 'cash', 'confirmed', '100'),
      ],
      paymentAllocations: [
        {
          instrumentId: sharedPayment,
          budgetId: budgetIds[6],
          invoiceId: sharedInvoiceId,
          amount: '100',
        },
      ],
    },
    'OP-COMP',
  )
})

test.afterAll(async () => {
  validateEnvTests()
  const admin = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SECRET_KEY!,
    { auth: { persistSession: false } },
  )
  if (paths.length) {
    const result = await admin.storage.from('documentos').remove(paths)
    if (result.error) throw result.error
  }
  await withBase(async (db) => {
    await db.query('begin')
    try {
      await db.query('set local session_replication_role = replica')
      await db.query(
        'delete from public.financial_events where document_id in (select id from public.documentos where cliente_id = $1)',
        [clientId],
      )
      await db.query(
        'delete from public.payment_allocations where instrument_id in (select id from public.payment_instruments where op_id in (select id from public.documentos where cliente_id = $1))',
        [clientId],
      )
      await db.query(
        'delete from public.payment_instruments where op_id in (select id from public.documentos where cliente_id = $1)',
        [clientId],
      )
      await db.query(
        'delete from public.invoice_allocations where invoice_id in (select id from public.documentos where cliente_id = $1)',
        [clientId],
      )
      await db.query('set local session_replication_role = origin')
      await db.query(
        'delete from public.op_facturas where op_id in (select id from public.documentos where cliente_id = $1) or factura_id in (select id from public.documentos where cliente_id = $1)',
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

test('resumen exacto y anulación y restauración con motivo', async ({
  page,
}, testInfo) => {
  await iniciarSession(page)
  await page.goto(`/presupuestos/${budgetIds[0]}`)
  const summary = page.getByRole('region', { name: 'Resumen financiero' })
  await expect(summary).toContainText('Facturado$ 1.000,00')
  await expect(summary).toContainText('Cancelado$ 450,00')
  await expect(summary).toContainText('Por acreditar$ 100,00')
  await expect(page.getByTestId('saldo-presupuesto')).toHaveText('$ 550,00')
  await expect(
    page.getByText(
      '0 órdenes de compra · 0 remitos · 1 factura · 1 orden de pago',
    ),
  ).toBeVisible()
  await page.setViewportSize({ width: 1200, height: 805 })
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({
    path: testInfo.outputPath('resumen-desktop.png'),
    fullPage: true,
    animations: 'disabled',
  })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.screenshot({
    path: testInfo.outputPath('resumen-mobile.png'),
    fullPage: true,
    animations: 'disabled',
  })
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true)
  const stalePage = await page.context().newPage()
  await stalePage.goto(`/presupuestos/${budgetIds[0]}`)
  const stalePayment = stalePage
    .locator('[data-documento]')
    .filter({ hasText: 'OP-SUM' })
  await expect(
    stalePayment.getByRole('button', { name: 'Anular', exact: true }),
  ).toBeVisible()
  const payment = page.locator('[data-documento]').filter({ hasText: 'OP-SUM' })
  const trigger = payment.getByRole('button', { name: 'Anular', exact: true })
  await trigger.focus()
  await page.keyboard.press('Enter')
  await page.keyboard.press('Escape')
  await expect(trigger).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(
    payment.getByRole('button', { name: 'Cancelar', exact: true }),
  ).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(trigger).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(
    payment.getByRole('button', { name: 'Confirmar anulación' }),
  ).toBeDisabled()
  await payment.getByLabel('Motivo').fill('Error en el comprobante')
  await payment.getByRole('button', { name: 'Confirmar anulación' }).focus()
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('saldo-presupuesto')).toHaveText('$ 1.000,00')
  await expect(payment.getByRole('button', { name: 'Restaurar' })).toBeFocused()
  await stalePayment
    .getByRole('button', { name: 'Anular', exact: true })
    .click()
  await stalePayment.getByLabel('Motivo').fill('Intento con versión anterior')
  await stalePayment
    .getByRole('button', { name: 'Confirmar anulación' })
    .click()
  await expect(stalePayment.getByRole('alert')).toBeVisible()
  await stalePage.close()
  await payment.getByRole('button', { name: 'Restaurar' }).click()
  await payment.getByLabel('Motivo').fill('Comprobante verificado')
  await payment.getByRole('button', { name: 'Confirmar restauración' }).focus()
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('saldo-presupuesto')).toHaveText('$ 550,00')
  await expect(
    payment.getByRole('button', { name: 'Anular', exact: true }),
  ).toBeFocused()
  const record = await withBase(
    async (db) =>
      (
        await db.query<{
          financial_version: string
          deleted_at: string | null
        }>(
          'select financial_version, deleted_at from public.documentos where id = $1',
          [paymentId],
        )
      ).rows[0],
  )
  expect(Number(record.financial_version)).toBe(3)
  expect(record.deleted_at).toBeNull()
  await page.goto(`/presupuestos/${budgetIds[1]}`)
  await expect(
    page.getByRole('region', { name: 'Resumen financiero' }),
  ).toContainText('Crédito a favor$ 100,00')
  await expect(page.getByText('Incluye pagos sin factura')).toBeVisible()
  await page.screenshot({
    path: testInfo.outputPath('resumen-credito-mobile.png'),
    fullPage: true,
    animations: 'disabled',
  })
  await page.goto(`/presupuestos/${budgetIds[2]}`)
  await expect(page.getByTestId('saldo-presupuesto')).toHaveText(
    'Saldo pendiente de distribución',
  )
  await expect(
    page
      .getByRole('region', { name: 'Resumen financiero' })
      .getByRole('link', { name: 'FA-PEND' }),
  ).toBeVisible()
  await page.screenshot({
    path: testInfo.outputPath('resumen-indeterminado-mobile.png'),
    fullPage: true,
    animations: 'disabled',
  })
  await page.goto(`/presupuestos/${budgetIds[3]}`)
  await expect(page.getByTestId('saldo-presupuesto')).toHaveText(
    '$ 999.999.999.999,99',
  )
  for (const width of [390, 768, 1024]) {
    await page.setViewportSize({ width, height: 844 })
    const bounds = await page
      .getByRole('region', { name: 'Resumen financiero' })
      .evaluate((element) => {
        const container = element.getBoundingClientRect()
        const values = Array.from(element.querySelectorAll('p, dt, dd')).map(
          (item) => {
            const range = document.createRange()
            range.selectNodeContents(item)
            return range.getBoundingClientRect()
          },
        )
        return {
          overflow: values.some(
            (rect) =>
              rect.left < container.left || rect.right > container.right,
          ),
          overlap: values.some((rect, index) =>
            values
              .slice(index + 1)
              .some(
                (other) =>
                  rect.width > 0 &&
                  other.width > 0 &&
                  rect.left < other.right &&
                  rect.right > other.left &&
                  rect.top < other.bottom &&
                  rect.bottom > other.top,
              ),
          ),
        }
      })
    expect(bounds, `Importes legibles a ${width}px`).toEqual({
      overflow: false,
      overlap: false,
    })
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true)
    if (width === 768)
      await page.screenshot({
        path: testInfo.outputPath('resumen-maximo-tablet.png'),
        fullPage: true,
        animations: 'disabled',
      })
  }
  await page.goto(`/presupuestos/${budgetIds[4]}`)
  await expect(page.getByTestId('saldo-presupuesto')).toHaveText(
    'Pago pendiente de asignar',
  )
  await expect(
    page.getByRole('region', { name: 'Resumen financiero' }),
  ).toContainText(
    'Hay $ 2.783.000,00 de medios de pago sin asignar a un trabajo.',
  )
  // Dice qué tocar en la orden: el mismo atajo de «Destino del cobro» que va a encontrar al abrirla.
  await expect(page.locator('[data-payment-order-hint]')).toHaveText(
    'Abrí la orden de pago OP-SIN-APLICAR y tocá «Aplicar todo a la factura FA FA-SIN-COBRO» en «Destino del cobro». Después guardá.',
  )
  await expect(
    page
      .getByRole('region', { name: 'Resumen financiero' })
      .getByRole('link', { name: 'OP-SIN-APLICAR' }),
  ).toBeVisible()
  await expect(page.getByText('Por cobrar', { exact: true })).toBeVisible()
  await page.goto(`/presupuestos?q=${encodeURIComponent(marker)}`)
  await expect(
    page
      .getByText('Pago pendiente de asignar', { exact: true })
      .filter({ visible: true }),
  ).toHaveCount(1)
  await expect(
    page
      .getByText('Saldo pendiente de distribución', { exact: true })
      .filter({ visible: true }),
  ).toHaveCount(1)
})

test('factura compartida: cada trabajo ve su parte y la cuenta cierra con el saldo', async ({
  page,
}, testInfo) => {
  await iniciarSession(page)
  await page.setViewportSize({ width: 1200, height: 805 })
  await page.goto(`/presupuestos/${budgetIds[5]}`)
  await expect(page.getByTestId('saldo-presupuesto')).toHaveText('$ 450,00')
  const invoice = page.locator(`[data-documento="${sharedInvoiceId}"]`)
  // Primero la parte de este trabajo; el total y el saldo de la factura completa, como dato secundario.
  await expect(invoice).toContainText('Este trabajo $ 600,00 · Saldo $ 600,00')
  await expect(invoice).toContainText(
    'Total de la factura $ 900,00 · Saldo de la factura $ 800,00',
  )
  await expect(invoice).toContainText(`Compartida con N° ${budgetNumbers[6]}`)
  await expect(invoice.getByText('Por cobrar', { exact: true })).toBeVisible()
  await expect(
    invoice.getByRole('link', { name: 'Registrar pago', exact: true }),
  ).toBeVisible()
  // Los pagos sin factura explican por qué la factura no da el saldo a cobrar.
  await expect(page.getByTestId('conciliacion-facturas')).toHaveText(
    'Saldos de facturas $ 600,00 − pagos sin factura $ 150,00 = saldo a cobrar $ 450,00',
  )
  await page.screenshot({
    path: testInfo.outputPath('factura-compartida-desktop.png'),
    fullPage: true,
    animations: 'disabled',
  })
  await page.setViewportSize({ width: 390, height: 844 })
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true)
  await page.screenshot({
    path: testInfo.outputPath('factura-compartida-mobile.png'),
    fullPage: true,
    animations: 'disabled',
  })
  // En el celular, el enlace al otro trabajo se toca en 44 px de alto aunque el texto de la pastilla sea chico.
  const sharedLink = invoice.getByRole('link', {
    name: `N° ${budgetNumbers[6]}`,
    exact: true,
  })
  const target = await sharedLink.evaluate((link) => {
    link.scrollIntoView({ block: 'center' })
    const box = link.getBoundingClientRect()
    const x = box.left + box.width / 2
    return [box.top - 10, box.bottom + 10].map((y) =>
      link.contains(document.elementFromPoint(x, y)),
    )
  })
  expect(target).toEqual([true, true])
  await page.setViewportSize({ width: 1200, height: 805 })
  await invoice
    .getByRole('link', { name: `N° ${budgetNumbers[6]}`, exact: true })
    .click()
  await expect(page).toHaveURL(new RegExp(`/presupuestos/${budgetIds[6]}$`))
  await expect(page.getByTestId('saldo-presupuesto')).toHaveText('$ 200,00')
  const otherInvoice = page.locator(`[data-documento="${sharedInvoiceId}"]`)
  await expect(otherInvoice).toContainText(
    'Este trabajo $ 300,00 · Saldo $ 200,00',
  )
  await expect(otherInvoice).toContainText(
    `Compartida con N° ${budgetNumbers[5]}`,
  )
  await expect(otherInvoice.getByText('Parcial', { exact: true })).toBeVisible()
  // Sin pagos sin factura, el saldo de la factura ya es el saldo a cobrar: no hace falta la cuenta.
  await expect(page.getByTestId('conciliacion-facturas')).toHaveCount(0)
  // «Registrar pago» precarga el saldo de la parte de este trabajo ($ 200,00), no el de toda la factura ($ 800,00), y
  // avisa que la factura es compartida.
  await otherInvoice
    .getByRole('link', { name: 'Registrar pago', exact: true })
    .click()
  await expect(
    page.getByLabel('Monto de la orden de pago', { exact: true }),
  ).toHaveValue('200,00')
  await expect(
    page.getByText(
      `Esta factura es compartida con N° ${budgetNumbers[5]}: el monto precargado es el saldo de la parte de este trabajo.`,
    ),
  ).toBeVisible()
})
