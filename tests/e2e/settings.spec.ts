import { expect, test } from '@playwright/test'
import { iniciarSession, sufijoUnico } from './helpers'
import { withBase } from './database'

const signersCreados: string[] = []
const equipmentCreados: string[] = []

test.afterEach(async () => {
  await withBase(async (db) => {
    await db.query(
      'delete from public.firmantes where nombre = any($1::text[])',
      [signersCreados],
    )
    await db.query(
      'delete from public.equipos where nombre = any($1::text[])',
      [equipmentCreados],
    )
  })
  signersCreados.length = 0
  equipmentCreados.length = 0
})

test('firmantes: alta y edición', async ({ page }) => {
  const nombre = `Firmante ${sufijoUnico()}`
  signersCreados.push(nombre)
  await iniciarSession(page)
  await page.goto('/configuracion/firmantes')

  await page.getByRole('link', { name: 'Nuevo firmante' }).click()
  await expect(page).toHaveURL(/\/configuracion\/firmantes\/nuevo$/)
  await page.getByLabel('Nombre').fill(nombre)
  await page.getByLabel('Cargo').fill('Contrataciones / Logística')
  await page.getByRole('button', { name: 'Guardar firmante' }).click()
  // Esperar la lista: en el alta la vista previa de la firma también muestra el nombre.
  await expect(page).toHaveURL(/\/configuracion\/firmantes$/)
  await expect(page.getByText(nombre)).toBeVisible()

  await page.getByRole('link', { name: `Editar a ${nombre}` }).click()
  await expect(page.getByRole('heading', { name: nombre })).toBeVisible()
  await page.getByLabel('Teléfono').fill('299 000 0000')
  await page.getByRole('button', { name: 'Guardar cambios' }).click()
  await expect(page).toHaveURL(/\/configuracion\/firmantes$/)
  // Acotado al firmante creado por esta prueba.
  await expect(
    page
      .getByRole('listitem')
      .filter({ hasText: nombre })
      .getByText('299 000 0000'),
  ).toBeVisible()
})

test('equipos: valida la capacidad y acepta decimales con coma', async ({
  page,
}) => {
  const nombre = `Grúa prueba ${sufijoUnico()}`
  equipmentCreados.push(nombre)
  await iniciarSession(page)
  await page.goto('/configuracion/equipos')

  await page.getByRole('link', { name: 'Nuevo equipo' }).click()
  await expect(page).toHaveURL(/\/configuracion\/equipos\/nuevo$/)
  await page.getByLabel('Nombre').fill(nombre)
  await page.getByLabel('Capacidad (TN)').fill('0')
  await page.getByRole('button', { name: 'Guardar equipo' }).click()
  await expect(
    page.getByText('Ingresá una capacidad en toneladas mayor a 0'),
  ).toBeVisible()
  await expect(page).toHaveURL(/\/configuracion\/equipos\/nuevo$/)
  await expect(page.getByLabel('Nombre')).toHaveValue(nombre)

  await page.getByLabel('Capacidad (TN)').fill('60,5')
  await page.getByRole('button', { name: 'Guardar equipo' }).click()
  await expect(page).toHaveURL(/\/configuracion\/equipos$/)
  await expect(page.getByText(nombre)).toBeVisible()
  // Acotado al equipo creado por esta prueba.
  await expect(
    page.getByRole('listitem').filter({ hasText: nombre }).getByText('60,5 TN'),
  ).toBeVisible()
})

test('plantillas iniciales: mensual y por jornada con sus textos', async ({
  page,
}) => {
  await iniciarSession(page)
  await page.goto('/configuracion/plantillas')
  await expect(
    page.getByRole('link', { name: 'Por jornada - Grúa con operador' }),
  ).toBeVisible()

  await page.getByRole('link', { name: 'Mensual - Grúa con operador' }).click()
  await expect(
    page.getByText(
      'CONDICIONES PARTICULARES DEL SERVICIO DE GRÚAS CON OPERADOR',
    ),
  ).toBeVisible()
  await expect(
    page.getByText('Alquiler mensual Grúa {{capacidad}} TN'),
  ).toBeVisible()
})

test('empresa: muestra los datos reales', async ({ page }, testInfo) => {
  await iniciarSession(page)
  await page.goto('/configuracion/empresa')
  await expect(page.getByLabel('Razón social')).toHaveValue(
    'Equipos Patagónicos',
  )
  await expect(page.getByLabel('Ciudad')).toHaveValue('Neuquén')
  for (const viewport of [
    { width: 1440, height: 1000 },
    { width: 390, height: 844 },
  ]) {
    await page.setViewportSize(viewport)
    await expect(
      page.getByRole('heading', { name: 'Equipos Patagónicos', exact: true }),
    ).toBeVisible()
    await expect(page.getByLabel('Razón social')).toHaveValue(
      'Equipos Patagónicos',
    )
    await expect(page.getByLabel('Ciudad')).toHaveValue('Neuquén')
    await expect(
      page.getByText('Cargando sección…', { exact: true }),
    ).toHaveCount(0)
    await expect(
      page.getByRole('button', { name: 'Guardar cambios', exact: true }),
    ).toBeVisible()
    await page.screenshot({
      path: testInfo.outputPath(`company-${viewport.width}.png`),
      fullPage: true,
    })
  }
})

test('empresa: guarda el email sin borrar los valores históricos de tarifas', async ({
  page,
}) => {
  const initial = await withBase(async (db) => {
    const result = await db.query<{
      email: string
      indice_base: string
      proxima_actualizacion: string
    }>(
      'select email, indice_base, proxima_actualizacion from public.empresa_config where id = true',
    )
    await db.query(
      "update public.empresa_config set indice_base = 'julio 2024', proxima_actualizacion = 'enero de 2025' where id = true",
    )
    return result.rows[0]
  })
  try {
    await iniciarSession(page)
    await page.goto('/configuracion/empresa')
    await expect(
      page.getByText('Actualización de tarifas', { exact: true }),
    ).toHaveCount(0)
    await page
      .getByLabel('Email', { exact: true })
      .fill('administracion@equipos.test')
    await page
      .getByRole('button', { name: 'Guardar cambios', exact: true })
      .click()
    await expect(
      page.getByText('Datos de la empresa guardados', { exact: true }),
    ).toBeVisible()
    const saved = await withBase(
      async (db) =>
        (
          await db.query(
            'select email, indice_base, proxima_actualizacion from public.empresa_config where id = true',
          )
        ).rows[0],
    )
    expect(saved).toEqual({
      email: 'administracion@equipos.test',
      indice_base: 'julio 2024',
      proxima_actualizacion: 'enero de 2025',
    })
  } finally {
    await withBase(async (db) => {
      await db.query(
        'update public.empresa_config set email = $1, indice_base = $2, proxima_actualizacion = $3 where id = true',
        [initial.email, initial.indice_base, initial.proxima_actualizacion],
      )
    })
  }
})

test('equipos: salir con cambios sin guardar pregunta, y sin cambios no', async ({
  page,
}) => {
  await iniciarSession(page)
  await page.goto('/configuracion/equipos/nuevo')
  const name = page.getByLabel('Nombre')
  const dialog = page.getByRole('dialog', { name: '¿Salir sin guardar?' })
  await name.fill('Grúa a medio cargar')

  await page
    .getByRole('navigation', { name: 'Principal' })
    .getByRole('link', { name: 'Gruistas', exact: true })
    .click()
  await expect(dialog).toContainText('Si salís ahora, perdés el equipo nuevo.')
  await dialog
    .getByRole('button', { name: 'Seguir editando', exact: true })
    .click()
  await expect(page).toHaveURL(/\/configuracion\/equipos\/nuevo$/)
  await expect(name).toHaveValue('Grúa a medio cargar')

  // Lo escrito se borró: el formulario quedó como estaba y Cancelar sale directo.
  await name.fill('')
  await page.getByRole('link', { name: 'Cancelar', exact: true }).click()
  await expect(page).toHaveURL(/\/configuracion\/equipos$/)
  await expect(dialog).toHaveCount(0)
})
