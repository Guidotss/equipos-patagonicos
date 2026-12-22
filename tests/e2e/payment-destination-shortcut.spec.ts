import { createClient } from '@supabase/supabase-js'
import { expect, test, type Page } from '@playwright/test'
import { validateEnvTests } from '../../scripts/test-env.mjs'
import { withBase } from './database'
import { E2E_EMAIL, E2E_PASSWORD } from './credentials'
import { iniciarSession } from './helpers'

// «Destino del cobro»: el atajo que completa los destinos de una orden de pago y el reemplazo del cobro histórico.
const marker = `destino-del-cobro-${crypto.randomUUID()}`
const suffix = crypto.randomUUID().slice(0, 8)
const HISTORICAL_NOTE =
  'Esta factura figura cobrada en la carga histórica. Lo que apliques acá reemplaza ese cobro, no se suma.'
let clientId: string

type Budget = { id: string; numero: number }

const client = () =>
  createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    { auth: { persistSession: false } },
  )

const instrument = (
  id: string,
  kind: 'cash' | 'transfer' | 'check' | 'withholding',
  status: 'confirmed' | 'pending' | 'cleared',
  amount: string,
) => ({
  id,
  kind,
  status,
  amount,
  receivedOn: null,
  dueOn: status === 'pending' ? '2030-01-15' : null,
  settledOn: status === 'pending' ? null : '2024-06-20',
  reference: '',
  bank: '',
})

async function createBudget(subject: string): Promise<Budget> {
  const [row] = await withBase(
    async (db) =>
      (
        await db.query<{ id: string; numero: string }>(
          `insert into public.cotizaciones (cliente_id, origen, formato, asunto, notas, estado, fecha_aprobacion, presupuesto_estado)
          values ($1, 'directa', 'jornada', $2, $3, 'aprobada', current_date, 'en_curso') returning id, numero`,
          [clientId, subject, marker],
        )
      ).rows,
  )
  return { id: row.id, numero: Number(row.numero) }
}

/** Como la carga histórica de octubre: la factura entra cobrada, sin orden de pago (requiere service_role). */
async function createHistoricalInvoice(
  budget: Budget,
  number: string,
  amount: string,
): Promise<string> {
  return withBase(async (db) => {
    await db.query('begin')
    try {
      const invoice = (
        await db.query<{ id: string }>(
          `insert into public.documentos (cliente_id, tipo, numero, monto, tipo_comprobante, notas)
          values ($1, 'factura', $2, $3, 'FA', 'Carga histórica') returning id`,
          [clientId, number, amount],
        )
      ).rows[0].id
      await db.query(
        'insert into public.documento_presupuestos (documento_id, cotizacion_id) values ($1, $2)',
        [invoice, budget.id],
      )
      await db.query(
        `insert into public.facturas_historicas (factura_id, cotizacion_id, sha256, lote, cobrado, confirmacion_cobro, entrada)
        values ($1, $2, $3, 'prueba', $4, 'Cobro confirmado', $5::jsonb)`,
        [
          invoice,
          budget.id,
          (crypto.randomUUID() + crypto.randomUUID()).replaceAll('-', ''),
          amount,
          JSON.stringify({ emisor_cuit: '20123456789', numero: number }),
        ],
      )
      await db.query(
        `insert into public.invoice_allocations (invoice_id, budget_id, budget_number, budget_subject, equipment_status, amount, historical_settled_amount, source)
        select $1, id, numero, asunto, 'unknown', $3, $3, 'historical_import' from public.cotizaciones where id = $2`,
        [invoice, budget.id, amount],
      )
      await db.query('commit')
      return invoice
    } catch (error) {
      await db.query('rollback')
      throw error
    }
  })
}

let register: (
  type: 'factura' | 'orden_pago',
  amount: string,
  budgets: string[],
  finance: object,
  number: string,
) => Promise<string>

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
  const supabase = client()
  const login = await supabase.auth.signInWithPassword({
    email: E2E_EMAIL,
    password: E2E_PASSWORD,
  })
  if (login.error) throw login.error
  register = async (type, amount, budgets, finance, number) => {
    const path = `documentos/${clientId}/${crypto.randomUUID()}.pdf`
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
      p_presupuestos: budgets,
      p_archivos: [{ path, nombre_original: `${number}.pdf` }],
    })
    if (result.error) throw result.error
    return result.data as string
  }
})

test.afterAll(async () => {
  validateEnvTests()
  const admin = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SECRET_KEY!,
    { auth: { persistSession: false } },
  )
  const { data: objects, error } = await admin.storage
    .from('documentos')
    .list(`documentos/${clientId}`, { limit: 1000 })
  if (error) throw error
  if (objects?.length) {
    const removed = await admin.storage
      .from('documentos')
      .remove(objects.map((item) => `documentos/${clientId}/${item.name}`))
    if (removed.error) throw removed.error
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
      await db.query(
        'delete from public.facturas_historicas where factura_id in (select id from public.documentos where cliente_id = $1)',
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

const summary = (page: Page) =>
  page.getByRole('region', { name: 'Resumen financiero' })
const balance = (page: Page) => page.getByTestId('saldo-presupuesto')
const invoiceBalances = (page: Page) =>
  page.getByRole('region', { name: 'Disponible en las facturas', exact: true })

/** Darle destino a lo que no lo tenía no corrige nada: se guarda sin motivo y vuelve a la ficha. */
async function saveWithoutReason(page: Page, budget: Budget) {
  await expect(page.getByLabel('Motivo (cuando corresponda)')).toHaveValue('')
  await page.getByRole('button', { name: 'Guardar cambios' }).click()
  await expect(page).toHaveURL(new RegExp(`/presupuestos/${budget.id}$`))
}

/** Cambiar un destino guardado sí: sin motivo, el formulario lo pide antes de ir a la base y deja el foco ahí. */
async function saveWithReason(page: Page, budget: Budget, reason: string) {
  const reasonField = page.getByLabel('Motivo (cuando corresponda)')
  await page.getByRole('button', { name: 'Guardar cambios' }).click()
  await expect(reasonField).toBeFocused()
  await expect(page.getByRole('alert').first()).toHaveText(
    'Escribí un motivo antes de guardar: cambiaste pagos ya acreditados o retenidos, o destinos que ya tenían.',
  )
  await reasonField.fill(reason)
  await page.getByRole('button', { name: 'Guardar cambios' }).click()
  await expect(page).toHaveURL(new RegExp(`/presupuestos/${budget.id}$`))
}

test('factura histórica: el atajo aplica la orden a la factura y el cobro no se cuenta dos veces', async ({
  page,
}, testInfo) => {
  const budget = await createBudget(`${marker}-historico`)
  const invoiceNumber = `H${suffix}1401`
  const invoiceId = await createHistoricalInvoice(
    budget,
    invoiceNumber,
    '11400000',
  )
  const opNumber = `OP-HIST-${suffix}`
  const opId = await register(
    'orden_pago',
    '11400000',
    [budget.id],
    {
      paymentInstruments: [
        instrument(crypto.randomUUID(), 'transfer', 'confirmed', '11400000'),
      ],
      paymentAllocations: [],
    },
    opNumber,
  )
  await iniciarSession(page)
  await page.setViewportSize({ width: 1200, height: 805 })
  await page.goto(`/presupuestos/${budget.id}`)
  await expect(balance(page)).toHaveText('Pago pendiente de asignar')
  const hint = page.locator(`[data-payment-order-hint="${opId}"]`)
  await expect(hint).toHaveText(
    `Abrí la orden de pago ${opNumber} y tocá «Aplicar todo a la factura FA ${invoiceNumber}» en «Destino del cobro». Después guardá.`,
  )
  await hint.getByRole('link', { name: opNumber, exact: true }).click()
  await expect(page).toHaveURL(new RegExp(`/documentos/${opId}$`))

  const panel = page.locator('[data-payment-shortcut]')
  await expect(panel).toContainText(
    `Falta asignar $ 11.400.000,00. Podés aplicarlo todo a la factura FA ${invoiceNumber} del trabajo N° ${budget.numero}.`,
  )
  await expect(panel).toContainText(HISTORICAL_NOTE)
  // La transferencia ya está acreditada, pero recibe su primer destino: no corrige nada, no se pide motivo.
  await expect(panel).not.toContainText('motivo')
  await page.evaluate(() => document.fonts.ready)
  await panel.scrollIntoViewIfNeeded()
  await page.screenshot({
    path: testInfo.outputPath('atajo-historico-desktop.png'),
    fullPage: true,
    animations: 'disabled',
  })
  await panel
    .getByRole('button', {
      name: `Aplicar todo a la factura FA ${invoiceNumber}`,
      exact: true,
    })
    .click()
  // El botón se va con lo que faltaba asignar; el foco queda en el aviso que lo reemplaza.
  await expect(
    page.getByRole('status').filter({ hasText: 'Listo: completamos' }),
  ).toBeFocused()
  await expect(
    page.getByRole('status').filter({ hasText: 'Listo: completamos' }),
  ).toHaveText('Listo: completamos los destinos. Revisalos y guardá.')
  await expect(panel).toHaveCount(0)
  await expect(page.getByLabel('Factura (opcional)')).toHaveValue(invoiceId)
  await expect(page.getByText(HISTORICAL_NOTE, { exact: true })).toBeVisible()
  // La parte histórica no ocupa lugar: no «se pasa», se reemplaza.
  await expect(invoiceBalances(page)).toContainText(
    'disponible sin esta orden $ 11.400.000,00 · esta orden $ 11.400.000,00 · queda $ 0,00',
  )
  await expect(invoiceBalances(page)).toContainText(
    'Figura cobrada en la carga histórica por $ 11.400.000,00: lo que aplica esta orden reemplaza ese cobro, no se suma.',
  )
  await expect(invoiceBalances(page)).not.toContainText('se pasa por')
  await page.setViewportSize({ width: 390, height: 844 })
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true)
  await page.screenshot({
    path: testInfo.outputPath('atajo-historico-aplicado-mobile.png'),
    fullPage: true,
    animations: 'disabled',
  })
  await page.setViewportSize({ width: 1200, height: 805 })

  await saveWithoutReason(page, budget)
  await expect(summary(page)).toContainText('Facturado$ 11.400.000,00')
  await expect(summary(page)).toContainText('Cancelado$ 11.400.000,00')
  await expect(balance(page)).toHaveText('$ 0,00')
  await expect(summary(page)).not.toContainText('Crédito a favor')
  await expect(summary(page)).not.toContainText('Pago pendiente de asignar')
  await expect(summary(page)).not.toContainText('Cobros anteriores al sistema')
  // La constancia de la carga histórica no cambia: solo deja de contarse.
  const evidence = await withBase(
    async (db) =>
      (
        await db.query<{ cobrado: string; historical: string }>(
          `select h.cobrado::text, a.historical_settled_amount::text as historical
          from public.facturas_historicas h join public.invoice_allocations a on a.invoice_id = h.factura_id
          where h.factura_id = $1`,
          [invoiceId],
        )
      ).rows,
  )
  expect(evidence).toEqual([
    { cobrado: '11400000.00', historical: '11400000.00' },
  ])

  // Si la orden se anula, el cobro histórico vuelve a contar solo.
  const payment = page.locator('[data-documento]').filter({ hasText: opNumber })
  await payment.getByRole('button', { name: 'Anular', exact: true }).click()
  await payment.getByLabel('Motivo').fill('Orden cargada por error')
  await payment.getByRole('button', { name: 'Confirmar anulación' }).click()
  await expect(payment.getByRole('button', { name: 'Restaurar' })).toBeVisible()
  await expect(balance(page)).toHaveText('$ 0,00')
  await expect(summary(page)).toContainText('Cancelado$ 11.400.000,00')
  await expect(summary(page)).toContainText(
    'Cobros anteriores al sistema$ 11.400.000,00',
  )
})

test('pago ya cargado sin factura: la ficha lo señala y aplicarlo a la factura histórica quita el crédito', async ({
  page,
}) => {
  const budget = await createBudget(`${marker}-anticipo-historico`)
  const invoiceNumber = `H${suffix}2001`
  const invoiceId = await createHistoricalInvoice(
    budget,
    invoiceNumber,
    '5000000',
  )
  const cash = crypto.randomUUID()
  const opNumber = `OP-ANT-${suffix}`
  const opId = await register(
    'orden_pago',
    '5000000',
    [budget.id],
    {
      paymentInstruments: [instrument(cash, 'cash', 'confirmed', '5000000')],
      paymentAllocations: [
        {
          instrumentId: cash,
          budgetId: budget.id,
          invoiceId: null,
          amount: '5000000',
        },
      ],
    },
    opNumber,
  )
  await iniciarSession(page)
  await page.setViewportSize({ width: 1200, height: 805 })
  await page.goto(`/presupuestos/${budget.id}`)
  // Así está hoy el presupuesto 112789: el mismo cobro contado dos veces.
  await expect(summary(page)).toContainText('Cancelado$ 10.000.000,00')
  await expect(summary(page)).toContainText('Crédito a favor')
  const warning = page.locator('[data-historical-double-count]')
  await expect(warning).toHaveText(
    `La factura FA ${invoiceNumber} figura cobrada en la carga histórica y este trabajo también tiene pagos sin factura. Si son el mismo cobro, abrí la orden de pago ${opNumber} y, en «Destino del cobro», elegí esa factura en «Factura». Después escribí un motivo y guardá: así no se cuenta dos veces.`,
  )
  await warning.getByRole('link', { name: opNumber, exact: true }).click()
  await expect(page).toHaveURL(new RegExp(`/documentos/${opId}$`))
  // No falta asignar nada, así que no hay atajo: el destino ya está guardado como pago sin factura. Cambiarle la
  // factura lo redirige: el aviso de la fila pide el motivo, como la ficha.
  await expect(page.locator('[data-payment-shortcut]')).toHaveCount(0)
  await expect(
    page.getByText(
      `La factura FA ${invoiceNumber} de este trabajo figura cobrada en la carga histórica. Si este pago es ese mismo cobro, elegila en «Factura». Después escribí un motivo y guardá: así no se cuenta dos veces.`,
      { exact: true },
    ),
  ).toBeVisible()
  await page.getByRole('button', { name: 'Aplicar a una factura' }).click()
  const invoiceField = page.getByLabel('Factura (opcional)')
  await expect(invoiceField).toBeFocused()
  await expect(invoiceField.locator(`option[value="${invoiceId}"]`)).toHaveText(
    `FA ${invoiceNumber} · disponible $ 5.000.000,00`,
  )
  await invoiceField.selectOption(invoiceId)
  await expect(page.getByText(HISTORICAL_NOTE, { exact: true })).toBeVisible()
  await saveWithReason(page, budget, 'Era el comprobante del cobro histórico')
  await expect(summary(page)).toContainText('Cancelado$ 5.000.000,00')
  await expect(balance(page)).toHaveText('$ 0,00')
  await expect(summary(page)).not.toContainText('Crédito a favor')
  await expect(page.locator('[data-historical-double-count]')).toHaveCount(0)
})

test('varios medios sin asignar: el atajo completa todos los destinos y el saldo queda determinado', async ({
  page,
}, testInfo) => {
  const budget = await createBudget(`${marker}-varios-medios`)
  const invoiceNumber = `FA-N-${suffix}`
  const invoiceId = await register(
    'factura',
    '1000',
    [budget.id],
    {
      invoiceAllocations: [
        {
          budgetId: budget.id,
          equipmentId: null,
          equipmentStatus: 'unknown',
          amount: '1000',
          historicalSettledAmount: '0',
        },
      ],
    },
    invoiceNumber,
  )
  const opNumber = `OP-N-${suffix}`
  const opId = await register(
    'orden_pago',
    '1000',
    [budget.id],
    {
      paymentInstruments: [
        instrument(crypto.randomUUID(), 'check', 'pending', '400'),
        instrument(crypto.randomUUID(), 'check', 'cleared', '300'),
        instrument(crypto.randomUUID(), 'withholding', 'confirmed', '100'),
        instrument(crypto.randomUUID(), 'transfer', 'pending', '200'),
      ],
      paymentAllocations: [],
    },
    opNumber,
  )
  await iniciarSession(page)
  await page.setViewportSize({ width: 1200, height: 805 })
  await page.goto(`/presupuestos/${budget.id}`)
  await expect(balance(page)).toHaveText('Pago pendiente de asignar')
  await expect(summary(page)).toContainText(
    'Hay $ 1.000,00 de medios de pago sin asignar a un trabajo.',
  )
  const hint = page.locator(`[data-payment-order-hint="${opId}"]`)
  await expect(hint).toHaveText(
    `Abrí la orden de pago ${opNumber} y tocá «Aplicar todo a la factura FA ${invoiceNumber}» en «Destino del cobro». Después guardá.`,
  )
  await page.screenshot({
    path: testInfo.outputPath('ficha-pago-pendiente-desktop.png'),
    fullPage: true,
    animations: 'disabled',
  })
  await hint.getByRole('link', { name: opNumber, exact: true }).click()
  await expect(page).toHaveURL(new RegExp(`/documentos/${opId}$`))
  await expect(page.locator('[data-allocation-card]')).toHaveCount(0)
  await page
    .getByRole('button', {
      name: `Aplicar todo a la factura FA ${invoiceNumber}`,
      exact: true,
    })
    .click()
  await expect(page.locator('[data-allocation-card]')).toHaveCount(4)
  const invoices = page.getByLabel('Factura (opcional)')
  for (const index of [0, 1, 2, 3])
    await expect(invoices.nth(index)).toHaveValue(invoiceId)
  await expect(invoiceBalances(page)).toContainText(
    'disponible sin esta orden $ 1.000,00 · esta orden $ 1.000,00 (por acreditar $ 600,00) · queda $ 0,00',
  )
  await saveWithoutReason(page, budget)
  await expect(balance(page)).toHaveText('$ 600,00')
  await expect(summary(page)).toContainText('Cancelado$ 400,00')
  await expect(summary(page)).toContainText('Por acreditar$ 600,00')
  await expect(page.locator('[data-payment-order-hint]')).toHaveCount(0)
  const destinations = await withBase(
    async (db) =>
      (
        await db.query<{ count: string; total: string }>(
          `select count(*)::text as count, sum(a.amount)::text as total from public.payment_allocations a
          join public.payment_instruments i on i.id = a.instrument_id
          where i.op_id = $1 and a.budget_id = $2 and a.invoice_id = $3`,
          [opId, budget.id, invoiceId],
        )
      ).rows[0],
  )
  expect(destinations).toEqual({ count: '4', total: '1000.00' })
})

test('sin facturas queda como pago sin factura; con varios trabajos no hay atajo', async ({
  page,
}) => {
  const budget = await createBudget(`${marker}-sin-factura`)
  const opNumber = `OP-ADV-${suffix}`
  const opId = await register(
    'orden_pago',
    '500',
    [budget.id],
    {
      paymentInstruments: [
        instrument(crypto.randomUUID(), 'cash', 'confirmed', '500'),
      ],
      paymentAllocations: [],
    },
    opNumber,
  )
  const [first, second] = [
    await createBudget(`${marker}-primero`),
    await createBudget(`${marker}-segundo`),
  ]
  const sharedNumber = `OP-DOS-${suffix}`
  const sharedId = await register(
    'orden_pago',
    '100',
    [first.id, second.id],
    {
      paymentInstruments: [
        instrument(crypto.randomUUID(), 'cash', 'confirmed', '100'),
      ],
      paymentAllocations: [],
    },
    sharedNumber,
  )
  await iniciarSession(page)
  await page.setViewportSize({ width: 1200, height: 805 })
  await page.goto(`/presupuestos/${budget.id}`)
  const action = `Aplicar todo al trabajo N° ${budget.numero} como pago sin factura`
  await expect(page.locator(`[data-payment-order-hint="${opId}"]`)).toHaveText(
    `Abrí la orden de pago ${opNumber} y tocá «${action}» en «Destino del cobro». Después guardá.`,
  )
  await page.goto(`/documentos/${opId}`)
  await expect(page.locator('[data-payment-shortcut]')).toContainText(
    `Falta asignar $ 500,00. El trabajo N° ${budget.numero} no tiene facturas para aplicarle el pago: podés dejarlo como pago sin factura del trabajo.`,
  )
  await page.getByRole('button', { name: action, exact: true }).click()
  const applied = page
    .getByRole('status')
    .filter({ hasText: 'Listo: completamos' })
  await expect(applied).toBeVisible()
  // Si después se rehace el destino a mano, el aviso de «Listo» ya no corresponde: no lo completó el atajo.
  await page.getByRole('button', { name: 'Quitar destino 1' }).click()
  await expect(
    page.getByRole('button', { name: action, exact: true }),
  ).toBeVisible()
  await page.getByRole('button', { name: 'Agregar destino' }).click()
  await page.getByLabel('Importe', { exact: true }).last().fill('500,00')
  await expect(page.locator('[data-payment-shortcut]')).toHaveCount(0)
  await expect(applied).toHaveCount(0)
  await expect(page.getByLabel('Trabajo', { exact: true })).toHaveValue(
    budget.id,
  )
  await expect(page.getByLabel('Factura (opcional)')).toHaveValue('')
  await saveWithoutReason(page, budget)
  await expect(summary(page)).toContainText('Crédito a favor')
  await expect(balance(page)).toHaveText('$ 500,00')

  await page.goto(`/presupuestos/${first.id}`)
  await expect(
    page.locator(`[data-payment-order-hint="${sharedId}"]`),
  ).toHaveText(
    `Abrí la orden de pago ${sharedNumber} y, en «Destino del cobro», elegí a qué trabajo y factura va cada medio. Después guardá.`,
  )
  await page.goto(`/documentos/${sharedId}`)
  await expect(page.locator('[data-payment-shortcut]')).toHaveText(
    'Falta asignar $ 100,00. Esta orden está vinculada a varios trabajos: tocá «Agregar destino» por cada medio y elegí a qué trabajo va.',
  )
  await expect(page.getByRole('button', { name: /^Aplicar todo/ })).toHaveCount(
    0,
  )
})

test('cobro anterior sin clasificar: la ficha y la orden piden clasificarlo en «Medios de pago» antes de asignarlo, con motivo', async ({
  page,
}) => {
  const budget = await createBudget(`${marker}-sin-clasificar`)
  const legacy = crypto.randomUUID()
  const opNumber = `OP-LEG-${suffix}`
  const opId = await register(
    'orden_pago',
    '200',
    [budget.id],
    {
      paymentInstruments: [instrument(legacy, 'cash', 'confirmed', '200')],
      paymentAllocations: [],
    },
    opNumber,
  )
  // Como dejó la migración el resto de una orden heredada: un cobro anterior al sistema sin clasificar, sin fechas
  // (la base no deja crearlo, así que se arma directo).
  await withBase(async (db) => {
    await db.query('begin')
    try {
      await db.query('set local session_replication_role = replica')
      await db.query(
        `update public.payment_instruments set kind = 'legacy_unidentified', status = 'legacy_unclassified',
          received_on = null, due_on = null, settled_on = null where id = $1`,
        [legacy],
      )
      await db.query('commit')
    } catch (error) {
      await db.query('rollback')
      throw error
    }
  })
  await iniciarSession(page)
  await page.setViewportSize({ width: 1200, height: 805 })
  await page.goto(`/presupuestos/${budget.id}`)
  await expect(balance(page)).toHaveText('Pago pendiente de asignar')
  const hint = page.locator(`[data-payment-order-hint="${opId}"]`)
  await expect(hint).toHaveText(
    `Abrí la orden de pago ${opNumber} y, en «Medios de pago», elegí qué medio fue el cobro anterior sin clasificar y su fecha. Después, en «Destino del cobro», elegí a qué trabajo y factura va cada medio, escribí un motivo y guardá.`,
  )
  await hint.getByRole('link', { name: opNumber, exact: true }).click()
  await expect(page).toHaveURL(new RegExp(`/documentos/${opId}$`))
  await expect(page.locator('[data-payment-shortcut]')).toHaveText(
    'Falta asignar $ 200,00. Hay un cobro anterior al sistema sin clasificar: en «Medios de pago», elegí qué medio fue y su fecha, y después asignalo acá. Antes de guardar, escribí un motivo.',
  )
  // Lo que dicen los avisos: primero se clasifica con su fecha; recién ahí tiene destino, y cambiar el medio pide motivo.
  await page.locator(`#instrument-${legacy}-kind`).selectOption('cash')
  await page.locator(`#instrument-${legacy}-settled`).fill('2024-06-20')
  const action = `Aplicar todo al trabajo N° ${budget.numero} como pago sin factura`
  await expect(page.locator('[data-payment-shortcut]')).toContainText(
    'Como cambiaste pagos ya acreditados o retenidos, o destinos que ya tenían, al guardar te vamos a pedir un motivo.',
  )
  await page.getByRole('button', { name: action, exact: true }).click()
  await saveWithReason(page, budget, 'Era un pago en efectivo')
  await expect(page.locator('[data-payment-order-hint]')).toHaveCount(0)
  await expect(summary(page)).toContainText('Crédito a favor')
  const saved = await withBase(
    async (db) =>
      (
        await db.query<{
          kind: string
          status: string
          budget_id: string
          invoice_id: string | null
          amount: string
        }>(
          `select i.kind, i.status, a.budget_id, a.invoice_id, a.amount::text as amount
          from public.payment_instruments i join public.payment_allocations a on a.instrument_id = i.id
          where i.id = $1`,
          [legacy],
        )
      ).rows,
  )
  expect(saved).toEqual([
    {
      kind: 'cash',
      status: 'confirmed',
      budget_id: budget.id,
      invoice_id: null,
      amount: '200.00',
    },
  ])
})
