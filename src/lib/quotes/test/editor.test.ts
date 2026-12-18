import type { SupabaseClient } from '@supabase/supabase-js'
import { describe, expect, expectTypeOf, it, vi } from 'vitest'
import { todayArgentina } from '@/lib/format/dates'
import { parsePrice } from '@/lib/format/amounts'
import type { Database } from '@/lib/supabase/database.types'
import { buildDocument } from '.././document'
import {
  SELECT_EDITOR,
  applyTemplate,
  schemaStatusEditor,
  statusFromRow,
  statusNew,
  sourceFromEditor,
  hasChanges,
  newKey,
  payloadSave,
  pendingListEditor,
  canSend,
  reduceEditor,
  textQuantity,
  textPrice,
  type CatalogsEditor,
  type StatusEditor,
  type RowEditor,
  type ItemEditor,
  type PendingList,
  type TemplateEditor,
} from '.././editor'
import { EXAMPLE_DAILY } from '.././examples'
import {
  MESSAGE_NEXT_UPDATE_BEFORE_DATE,
  monthFromText,
  nextUpdateOfCopy,
} from '.././editor/next-update'
import { orderWithRemoved, rowsGrid, sectionMates } from '.././grid'

const ID = '5a8d1c2e-1f4b-4c3a-9e7d-2b6f8a9c0d11'
const CLIENTE = {
  id: '0b0f6a43-5d1c-4c1e-9a52-6f1f4f6a2b10',
  razon_social: 'VERTICE SERVICIOS INTEGRALES S.R.L.',
  cuit: '30719529670',
}
const CONTACTO = '7c1e2d3f-4a5b-4c6d-8e9f-0a1b2c3d4e5f'
const EQUIPMENT_40 = '1d2e3f4a-5b6c-4d7e-8f9a-0b1c2d3e4f5a'
const EQUIPMENT_70 = '2e3f4a5b-6c7d-4e8f-9a0b-1c2d3e4f5a6b'
const FIRMANTE = '3f4a5b6c-7d8e-4f9a-8b1c-2d3e4f5a6b7c'
const TEMPLATE_DAILY_ID = '4a5b6c7d-8e9f-4a0b-9c2d-3e4f5a6b7c8d'
const TEMPLATE_MONTHLY_ID = '6c7d8e9f-0a1b-4c2d-8e4f-5a6b7c8d9e0f'
const ANTERIOR = '8e9f0a1b-2c3d-4e4f-9a6b-7c8d9e0f1a2b'

// Las plantillas de los datos iniciales, recortadas a lo que importa para estos tests.
const DESCRIPTIONS_DAILY = [
  'Alquiler jornada de Grúa Telescópica de {{capacidad}} TN (lunes a sábado)',
  'Movilización y desmovilización de Grúa Telescópica',
  'Jornadas diarias (8 hs) adicionales, domingos y feriados',
]

const TEMPLATE_DAILY: TemplateEditor = {
  id: TEMPLATE_DAILY_ID,
  nombre: 'Por jornada - Grúa con operador',
  formato: 'jornada',
  asunto:
    'Cotización N° {{numero}} alquiler de 1 (una) Grúa Telescópica capacidad {{capacidad}} TN con operador.',
  intro:
    'Alquiler de 1 (una) Grúa Telescópica de {{capacidad}} TN para servicios de izajes en {{ubicacion}}.',
  validez_dias: 30,
  bloques: [
    {
      titulo: 'Equipo ofrecido',
      contenido: '{{equipo_descripcion}}',
      hidden: false,
    },
    {
      titulo: 'Alcance',
      contenido:
        'Horario de {{horario}}.\nTiempo estimado: {{duracion_estimada}}.',
      hidden: false,
    },
    {
      titulo: '',
      contenido:
        '**Forma de pago:** {{forma_pago}}.\n**Disponibilidad:** {{disponibilidad}}.',
      hidden: false,
    },
  ],
  items: [
    {
      seccion: 'Precios Jornada',
      descripcion: DESCRIPTIONS_DAILY[0],
      unidad: 'JORNADA',
      cantidad: 1,
    },
    {
      seccion: 'Precios Jornada',
      descripcion: DESCRIPTIONS_DAILY[1],
      unidad: 'VIAJE',
      cantidad: 1,
    },
    {
      seccion: 'Precios Jornada Adicional',
      descripcion: DESCRIPTIONS_DAILY[2],
      unidad: 'JORNADA',
      cantidad: 1,
    },
  ],
}

const TEMPLATE_MONTHLY: TemplateEditor = {
  id: TEMPLATE_MONTHLY_ID,
  nombre: 'Mensual - Grúa con operador',
  formato: 'mensual',
  asunto: '',
  intro: '',
  validez_dias: 15,
  bloques: [
    {
      titulo: 'RENEGOCIACIÓN DE TARIFAS',
      contenido: 'Próxima actualización: {{proxima_actualizacion}}.',
      hidden: false,
    },
  ],
  items: [
    {
      seccion: '',
      descripcion: 'Alquiler mensual Grúa {{capacidad}} TN',
      unidad: 'UNIDAD',
      cantidad: 1,
    },
  ],
}

const CATALOGOS: CatalogsEditor = {
  plantillas: [TEMPLATE_MONTHLY, TEMPLATE_DAILY],
  equipos: [
    {
      id: EQUIPMENT_40,
      nombre: 'Grúa telescópica XCMG QY70K-1 40 TN',
      capacidad_tn: 40,
      descripcion: 'Grúa XCMG QY70K-1 de 40 TN.',
      activo: true,
    },
    {
      id: EQUIPMENT_70,
      nombre: 'Grúa XCMG 70 TN',
      capacidad_tn: 70,
      descripcion: 'Grúa XCMG de 70 TN.',
      activo: false,
    },
  ],
  firmantes: [
    {
      id: FIRMANTE,
      nombre: 'Thomas Cravero',
      cargo: 'Contrataciones / Logística',
      telefono: '299 418 3985',
      activo: true,
    },
  ],
  empresa: EXAMPLE_DAILY.empresa,
}

const DATA_COMPLETOS = {
  ubicacion: 'Ruta 7 y Ruta 5, Neuquén',
  horario: '08:30 hs a 17:30 hs',
  plazo_entrega: '',
  duracion_estimada: '1 jornada',
  forma_pago: 'a 30 - 45 días F.F.',
  disponibilidad: 'a confirmar',
  indice_base: '',
  proxima_actualizacion: '',
}

/** Una por jornada nueva con todo completo y precios, lista para guardar. */
function complete(): StatusEditor {
  const estado = statusNew({
    plantilla: TEMPLATE_DAILY,
    firmanteId: FIRMANTE,
    today: '2026-10-25',
  })
  const prices = ['1.950.000', '2.800.000', '2530000']
  return {
    ...estado,
    cliente: CLIENTE,
    contactoId: CONTACTO,
    equipoId: EQUIPMENT_40,
    datos: DATA_COMPLETOS,
    items: estado.items.map((item, index) => ({
      ...item,
      precio: prices[index],
    })),
  }
}

/** El estado sin las claves (que son aleatorias), para comparar. */
function withoutKeys(estado: StatusEditor) {
  return {
    ...estado,
    items: estado.items.map(({ clave, ...item }) => ({
      ...item,
      clave: typeof clave,
    })),
    bloques: estado.bloques.map(({ clave, ...block }) => ({
      ...block,
      clave: typeof clave,
    })),
  }
}

function keys(items: { clave: string }[]) {
  return items.map((item) => item.clave)
}

function item(changes: Partial<ItemEditor>): ItemEditor {
  return {
    clave: newKey(),
    seccion: '',
    descripcion: 'Jornada',
    cantidad: '1',
    precio: '',
    unidad: 'JORNADA',
    ...changes,
  }
}

function withItems(items: ItemEditor[]): StatusEditor {
  return { ...complete(), items }
}

function errors(estado: StatusEditor) {
  const result = payloadSave(estado)
  if (result.ok) throw new Error('debería fallar')
  return result.errors
}

function payload(estado: StatusEditor) {
  const result = payloadSave(estado)
  if (!result.ok)
    throw new Error(`no debería fallar: ${JSON.stringify(result.errors)}`)
  return result.payload
}

const FILA: RowEditor = {
  id: ID,
  numero: 112712,
  estado: 'enviada',
  origen: 'app',
  fecha: '2026-10-20',
  formato: 'jornada',
  asunto: 'Cotización N° {{numero}}',
  intro: 'Intro',
  datos: { ubicacion: '  Añelo ', horario: 8, otra: 'x' },
  bloques: [
    { titulo: 'Alcance', contenido: '- Item' },
    { titulo: 'Notas', contenido: 'Oculto', hidden: true },
  ],
  validez_dias: 15,
  mostrar_total: true,
  fecha_proxima_actualizacion: '2026-11-01',
  contacto_id: null,
  plantilla_id: TEMPLATE_DAILY_ID,
  equipo_id: EQUIPMENT_40,
  firmante_id: null,
  reemplaza_a: ANTERIOR,
  fecha_aprobacion: null,
  archivo_original_path: null,
  updated_at: '2026-10-20T15:04:05.123456+00:00',
  cliente: CLIENTE,
  items: [
    {
      orden: 2,
      seccion: 'Precios',
      descripcion: 'Movilización',
      cantidad: 1.5,
      precio_unitario: null,
      unidad: 'VIAJE',
    },
    {
      orden: 1,
      seccion: 'Precios',
      descripcion: 'Jornada',
      cantidad: 1,
      precio_unitario: 1_950_000.5,
      unidad: 'JORNADA',
    },
  ],
  envios: [
    {
      id: '9f0a1b2c-3d4e-4f5a-8b7c-8d9e0f1a2b3c',
      enviada_at: '2026-10-21T10:00:00+00:00',
    },
  ],
}

describe('FilaEditor', () => {
  it('encaja con lo que devuelve la consulta de SELECT_EDITOR (lo comprueba npm run typecheck)', () => {
    // No se ejecuta ninguna consulta: solo se compara el tipo que infiere supabase-js con FilaEditor.
    const consulta = (supabase: SupabaseClient<Database>) =>
      supabase
        .from('cotizaciones')
        .select(SELECT_EDITOR)
        .eq('id', ID)
        .maybeSingle()
    expectTypeOf(consulta)
      .returns.resolves.toHaveProperty('data')
      .exclude<null>()
      .toExtend<RowEditor>()
  })
})

describe('nuevaClave', () => {
  it('genera claves UUID distintas', () => {
    const [a, b] = [newKey(), newKey()]
    expect(a).toMatch(/^[0-9a-f-]{36}$/)
    expect(a).not.toBe(b)
  })

  it('sin crypto.randomUUID (el dev server abierto por la IP de la red, sin HTTPS) igual da claves distintas', () => {
    vi.stubGlobal('crypto', {})
    try {
      const [a, b] = [newKey(), newKey()]
      expect(a).not.toBe(b)
      expect(a).toMatch(/^[0-9a-z-]{1,64}$/)
    } finally {
      vi.unstubAllGlobals()
    }
  })
})

describe('textoPrecio y textoCantidad', () => {
  it('escriben los números como se tipean en la grilla', () => {
    expect(textPrice(39_000_000)).toBe('39.000.000')
    expect(textPrice(1_950_000.5)).toBe('1.950.000,50')
    expect(textPrice(0)).toBe('0')
    expect(textQuantity(1)).toBe('1')
    expect(textQuantity(1.5)).toBe('1,5')
    expect(textQuantity(0.25)).toBe('0,25')
  })

  it.each([
    0, 1, 950, 1_950, 260_000, 1_950_000.5, 39_000_000, 999_999_999_999.99, 0.5,
  ])('parsePrecio vuelve a leer el precio %d', (price) => {
    expect(parsePrice(textPrice(price))).toBe(price)
  })

  it.each([1, 1.5, 2.25, 12, 1000, 999_999])(
    'parsePrecio vuelve a leer la cantidad %d',
    (cantidad) => {
      expect(parsePrice(textQuantity(cantidad))).toBe(cantidad)
    },
  )
})

describe('estadoNuevo', () => {
  it('con plantilla: borrador de la app con asunto, textos, validez e ítems sin precio', () => {
    const estado = statusNew({
      plantilla: TEMPLATE_DAILY,
      firmanteId: FIRMANTE,
      today: '2026-10-25',
    })
    expect(withoutKeys(estado)).toEqual({
      id: null,
      version: null,
      numero: null,
      estado: 'borrador',
      origen: 'app',
      cliente: null,
      contactoId: '',
      templateId: TEMPLATE_DAILY_ID,
      formato: 'jornada',
      equipoId: '',
      firmanteId: FIRMANTE,
      fecha: '2026-10-25',
      validezDias: '30',
      mostrarTotal: false,
      proximaActualizacion: '',
      asunto: TEMPLATE_DAILY.asunto,
      intro: TEMPLATE_DAILY.intro,
      datos: {
        ubicacion: '',
        horario: '',
        plazo_entrega: '',
        duracion_estimada: '',
        forma_pago: '',
        disponibilidad: '',
        indice_base: '',
        proxima_actualizacion: '',
      },
      items: TEMPLATE_DAILY.items.map((item) => ({
        seccion: item.seccion,
        descripcion: item.descripcion,
        cantidad: '1',
        precio: '',
        isComplimentary: false,
        unidad: item.unidad,
        clave: 'string',
      })),
      bloques: TEMPLATE_DAILY.bloques.map((block) => ({
        ...block,
        clave: 'string',
      })),
      replacesA: null,
    })
    expect(new Set([...keys(estado.items), ...keys(estado.bloques)]).size).toBe(
      6,
    )
  })

  it('sin plantilla: vacía, mensual y con la validez por defecto de la base', () => {
    const estado = statusNew({
      plantilla: null,
      firmanteId: '',
      today: '2026-10-25',
    })
    expect(estado).toMatchObject({
      templateId: '',
      formato: 'mensual',
      validezDias: '30',
      items: [],
      bloques: [],
    })
  })
})

describe('estadoDesdeFila', () => {
  it('convierte la fila guardada al estado del editor', () => {
    expect(withoutKeys(statusFromRow(FILA))).toEqual({
      id: ID,
      version: '2026-10-20T15:04:05.123456+00:00',
      numero: 112712,
      estado: 'enviada',
      origen: 'app',
      cliente: CLIENTE,
      contactoId: '',
      templateId: TEMPLATE_DAILY_ID,
      formato: 'jornada',
      equipoId: EQUIPMENT_40,
      firmanteId: '',
      fecha: '2026-10-20',
      validezDias: '15',
      mostrarTotal: true,
      proximaActualizacion: '2026-11',
      asunto: 'Cotización N° {{numero}}',
      intro: 'Intro',
      datos: {
        ubicacion: 'Añelo',
        horario: '',
        plazo_entrega: '',
        duracion_estimada: '',
        forma_pago: '',
        disponibilidad: '',
        indice_base: '',
        proxima_actualizacion: '',
      },
      items: [
        {
          seccion: 'Precios',
          descripcion: 'Jornada',
          cantidad: '1',
          precio: '1.950.000,50',
          unidad: 'JORNADA',
          isComplimentary: false,
          clave: 'string',
        },
        {
          seccion: 'Precios',
          descripcion: 'Movilización',
          cantidad: '1,5',
          precio: '',
          unidad: 'VIAJE',
          isComplimentary: false,
          clave: 'string',
        },
      ],
      bloques: [
        {
          titulo: 'Alcance',
          contenido: '- Item',
          hidden: false,
          clave: 'string',
        },
        { titulo: 'Notas', contenido: 'Oculto', hidden: true, clave: 'string' },
      ],
      replacesA: ANTERIOR,
    })
  })

  it('sin fecha de próxima actualización el mes queda vacío', () => {
    expect(
      statusFromRow({ ...FILA, fecha_proxima_actualizacion: null })
        .proximaActualizacion,
    ).toBe('')
  })

  it('leer dos veces la misma fila no cuenta como cambio (las claves no importan)', () => {
    expect(hasChanges(statusFromRow(FILA), statusFromRow(FILA))).toBe(false)
  })

  it('un valor que la base no permite es un error de programación', () => {
    expect(() => statusFromRow({ ...FILA, estado: 'anulada' })).toThrow(
      'Estado desconocido: anulada',
    )
    expect(() => statusFromRow({ ...FILA, formato: 'semanal' })).toThrow(
      'Formato desconocido: semanal',
    )
    expect(() =>
      statusFromRow({
        ...FILA,
        items: [{ ...FILA.items[0], unidad: 'LITRO' }],
      }),
    ).toThrow('Unidad desconocida: LITRO')
    expect(() => statusFromRow({ ...FILA, bloques: [{ titulo: 1 }] })).toThrow()
  })
})

describe('aplicarPlantilla', () => {
  it('reemplaza formato, asunto, introducción, textos, validez e ítems; conserva lo demás', () => {
    const antes = {
      ...complete(),
      proximaActualizacion: '2026-11',
      mostrarTotal: true,
    }
    const despues = applyTemplate(antes, TEMPLATE_MONTHLY)
    expect(despues).toMatchObject({
      templateId: TEMPLATE_MONTHLY_ID,
      formato: 'mensual',
      asunto: '',
      intro: '',
      validezDias: '15',
      cliente: CLIENTE,
      contactoId: CONTACTO,
      equipoId: EQUIPMENT_40,
      firmanteId: FIRMANTE,
      fecha: '2026-10-25',
      datos: DATA_COMPLETOS,
      proximaActualizacion: '2026-11',
      mostrarTotal: true,
    })
    expect(
      despues.items.map(({ descripcion, precio: price, unidad }) => ({
        descripcion,
        precio: price,
        unidad,
      })),
    ).toEqual([
      {
        descripcion: 'Alquiler mensual Grúa {{capacidad}} TN',
        precio: '',
        unidad: 'UNIDAD',
      },
    ])
    expect(despues.bloques.map((block) => block.titulo)).toEqual([
      'RENEGOCIACIÓN DE TARIFAS',
    ])
  })
})

describe('reducirEditor', () => {
  it('campo: cambia el campo pedido sin tocar el estado anterior', () => {
    const antes = complete()
    const despues = reduceEditor(antes, {
      tipo: 'campo',
      campo: 'asunto',
      value: 'Otro asunto',
    })
    expect(despues.asunto).toBe('Otro asunto')
    expect(antes.asunto).toBe(TEMPLATE_DAILY.asunto)
    expect(
      reduceEditor(antes, { tipo: 'campo', campo: 'validezDias', value: '45' })
        .validezDias,
    ).toBe('45')
    const month = reduceEditor(antes, {
      tipo: 'campo',
      campo: 'proximaActualizacion',
      value: '2026-11',
    })
    expect(month.proximaActualizacion).toBe('2026-11')
    expect(
      reduceEditor(antes, { tipo: 'campo', campo: 'equipoId', value: '' })
        .equipoId,
    ).toBe('')
  })

  it('próxima actualización: el mes escribe también el texto del PDF y vaciarlo lo borra (decisión 7)', () => {
    const withText = {
      ...complete(),
      datos: { ...DATA_COMPLETOS, proxima_actualizacion: 'marzo de 2027' },
    }
    const month = reduceEditor(withText, {
      tipo: 'campo',
      campo: 'proximaActualizacion',
      value: '2026-11',
    })
    expect(month).toMatchObject({
      proximaActualizacion: '2026-11',
      datos: { proxima_actualizacion: 'noviembre de 2026' },
    })
    const empty = reduceEditor(month, {
      tipo: 'campo',
      campo: 'proximaActualizacion',
      value: '',
    })
    expect(empty).toMatchObject({
      proximaActualizacion: '',
      datos: { proxima_actualizacion: '' },
    })
    // Sin fecha ni texto, el PDF usa el de la empresa: lo mismo antes y después de recargar.
    expect(payload(empty).p_datos).toMatchObject({
      fecha_proxima_actualizacion: null,
      datos: { proxima_actualizacion: '' },
    })
  })

  it('dato: cambia una variable de la cotización', () => {
    const despues = reduceEditor(complete(), {
      tipo: 'dato',
      campo: 'ubicacion',
      value: 'Añelo',
    })
    expect(despues.datos).toEqual({ ...DATA_COMPLETOS, ubicacion: 'Añelo' })
  })

  it('mostrarTotal', () => {
    expect(
      reduceEditor(complete(), { tipo: 'mostrarTotal', value: true })
        .mostrarTotal,
    ).toBe(true)
  })

  it('cliente: cambia el cliente y el contacto juntos', () => {
    const otro = { id: ANTERIOR, razon_social: 'Milicic S.A.', cuit: null }
    expect(
      reduceEditor(complete(), {
        tipo: 'cliente',
        cliente: otro,
        contactoId: '',
      }),
    ).toMatchObject({
      cliente: otro,
      contactoId: '',
    })
    expect(
      reduceEditor(complete(), {
        tipo: 'cliente',
        cliente: null,
        contactoId: '',
      }).cliente,
    ).toBeNull()
  })

  it('plantilla: aplica la plantilla', () => {
    const despues = reduceEditor(complete(), {
      tipo: 'plantilla',
      plantilla: TEMPLATE_MONTHLY,
    })
    expect(despues).toMatchObject({
      templateId: TEMPLATE_MONTHLY_ID,
      formato: 'mensual',
      validezDias: '15',
    })
  })

  describe('agregarItem', () => {
    it('sin referencia agrega al final copiando sección y unidad de la última fila', () => {
      const antes = complete()
      const despues = reduceEditor(antes, { tipo: 'agregarItem' })
      expect(despues.items).toHaveLength(4)
      expect(despues.items.slice(0, 3)).toEqual(antes.items)
      expect(despues.items[3]).toEqual({
        clave: expect.any(String),
        seccion: 'Precios Jornada Adicional',
        descripcion: '',
        cantidad: '1',
        precio: '',
        isComplimentary: false,
        unidad: 'JORNADA',
      })
    })

    it('después de una fila: la agrega debajo, con su sección y su unidad', () => {
      const antes = complete()
      const despues = reduceEditor(antes, {
        tipo: 'agregarItem',
        despuesOf: antes.items[1].clave,
      })
      expect(keys(despues.items).indexOf(antes.items[1].clave)).toBe(1)
      expect(despues.items[2]).toMatchObject({
        seccion: 'Precios Jornada',
        unidad: 'VIAJE',
        descripcion: '',
      })
      expect(despues.items[3]).toEqual(antes.items[2])
    })

    it('con sección explícita la usa', () => {
      const despues = reduceEditor(complete(), {
        tipo: 'agregarItem',
        seccion: 'Otros',
      })
      expect(despues.items.at(-1)?.seccion).toBe('Otros')
    })

    it('con una fila que ya no existe agrega al final', () => {
      const despues = reduceEditor(complete(), {
        tipo: 'agregarItem',
        despuesOf: 'no-existe',
      })
      expect(despues.items).toHaveLength(4)
      expect(despues.items[3].descripcion).toBe('')
    })

    it('en una grilla vacía usa la unidad del formato', () => {
      const daily = { ...complete(), items: [] }
      expect(
        reduceEditor(daily, { tipo: 'agregarItem' }).items[0],
      ).toMatchObject({ seccion: '', unidad: 'JORNADA' })
      const monthly = { ...daily, formato: 'mensual' as const }
      expect(
        reduceEditor(monthly, { tipo: 'agregarItem' }).items[0].unidad,
      ).toBe('UNIDAD')
    })
  })

  it('item: cambia solo esa fila y conserva su clave', () => {
    const antes = complete()
    const clave = antes.items[1].clave
    const despues = reduceEditor(antes, {
      tipo: 'item',
      clave,
      changes: { precio: '3.000.000', unidad: 'JORNADA' },
    })
    expect(despues.items[1]).toEqual({
      ...antes.items[1],
      precio: '3.000.000',
      unidad: 'JORNADA',
    })
    expect(despues.items[0]).toBe(antes.items[0])
    const withKey = { precio: '1', clave: 'otra' } as Partial<
      Omit<ItemEditor, 'clave'>
    >
    expect(
      reduceEditor(antes, { tipo: 'item', clave, changes: withKey }).items[1]
        .clave,
    ).toBe(clave)
  })

  describe('moverItem', () => {
    it('mueve una fila de lugar', () => {
      const antes = withItems([
        item({ descripcion: 'a' }),
        item({ descripcion: 'b' }),
        item({ descripcion: 'c' }),
      ])
      const despues = reduceEditor(antes, {
        tipo: 'moverItem',
        desde: 2,
        hasta: 0,
      })
      expect(despues.items.map((row) => row.descripcion)).toEqual([
        'c',
        'a',
        'b',
      ])
    })

    it('fuera de rango o al mismo lugar no cambia nada', () => {
      const antes = withItems([item({}), item({})])
      expect(
        reduceEditor(antes, { tipo: 'moverItem', desde: 0, hasta: 5 }),
      ).toBe(antes)
      expect(
        reduceEditor(antes, { tipo: 'moverItem', desde: -1, hasta: 0 }),
      ).toBe(antes)
      expect(
        reduceEditor(antes, { tipo: 'moverItem', desde: 1, hasta: 1 }),
      ).toBe(antes)
    })

    it('si cae en el medio de otro grupo, se suma a ese grupo', () => {
      const antes = withItems([
        item({ seccion: 'A', descripcion: 'a1' }),
        item({ seccion: 'B', descripcion: 'b1' }),
        item({ seccion: 'B', descripcion: 'b2' }),
      ])
      const despues = reduceEditor(antes, {
        tipo: 'moverItem',
        desde: 0,
        hasta: 1,
      })
      expect(
        despues.items.map((row) => `${row.seccion}:${row.descripcion}`),
      ).toEqual(['B:b1', 'B:a1', 'B:b2'])
    })

    it('en el borde entre dos grupos conserva su sección', () => {
      const antes = withItems([
        item({ seccion: 'A', descripcion: 'a1' }),
        item({ seccion: 'A', descripcion: 'a2' }),
        item({ seccion: 'B', descripcion: 'b1' }),
        item({ seccion: 'C', descripcion: 'c1' }),
      ])
      const onFinal = reduceEditor(antes, {
        tipo: 'moverItem',
        desde: 0,
        hasta: 3,
      })
      expect(
        onFinal.items.map((row) => `${row.seccion}:${row.descripcion}`),
      ).toEqual(['A:a2', 'B:b1', 'C:c1', 'A:a1'])
      const betweenGroups = reduceEditor(antes, {
        tipo: 'moverItem',
        desde: 3,
        hasta: 2,
      })
      expect(betweenGroups.items.map((row) => row.seccion)).toEqual([
        'A',
        'A',
        'C',
        'B',
      ])
    })
  })

  it('quitarItem', () => {
    const antes = complete()
    const despues = reduceEditor(antes, {
      tipo: 'quitarItem',
      clave: antes.items[0].clave,
    })
    expect(despues.items).toEqual(antes.items.slice(1))
  })

  it('restoreItem: «Deshacer» vuelve a poner el ítem borrado en su posición, con sus datos', () => {
    const antes = withItems([
      item({ seccion: 'A', descripcion: 'Primera', precio: '100' }),
      item({
        seccion: 'A',
        descripcion: 'Segunda',
        cantidad: '2',
        precio: '1.950.000',
        unidad: 'VIAJE',
      }),
      item({ seccion: 'B', descripcion: 'Tercera' }),
    ])
    const removed = antes.items[1]
    const sin = reduceEditor(antes, {
      tipo: 'quitarItem',
      clave: removed.clave,
    })
    const restored = reduceEditor(sin, {
      tipo: 'restoreItem',
      item: removed,
      index: 1,
    })
    expect(restored.items).toEqual(antes.items)
    expect(hasChanges(antes, restored)).toBe(false)
    // Si mientras tanto se borraron otras filas, va al final; si la fila ya está, no cambia nada.
    const empty = reduceEditor(antes, {
      tipo: 'removeSectionItems',
      itemKeys: keys(antes.items),
    })
    expect(
      reduceEditor(empty, { tipo: 'restoreItem', item: removed, index: 1 })
        .items,
    ).toEqual([removed])
    expect(
      reduceEditor(restored, { tipo: 'restoreItem', item: removed, index: 0 }),
    ).toBe(restored)
    // Ya aprobada (o rechazada, o importada) la cotización es de solo lectura: un «Deshacer» tardío no hace nada.
    for (const locked of [
      { estado: 'aprobada' as const },
      { estado: 'rechazada' as const },
      { origen: 'importada' as const, estado: 'enviada' as const },
    ]) {
      const readOnly = { ...sin, ...locked }
      expect(
        reduceEditor(readOnly, {
          tipo: 'restoreItem',
          item: removed,
          index: 1,
        }),
      ).toBe(readOnly)
    }
  })

  describe('«Deshacer» de varios borrados (como lo usa CardItems)', () => {
    // Lo mismo que CardItems: en cada borrado actualiza el orden recordado y guarda las vecinas de su racha.
    function grid(rows: ItemEditor[]) {
      let state = withItems(rows)
      let order: string[] = []
      const removed = new Map<
        string,
        { item: ItemEditor; index: number; mates: string[] }
      >()
      return {
        remove(description: string) {
          const index = state.items.findIndex(
            (row) => row.descripcion === description,
          )
          const target = state.items[index]
          order = orderWithRemoved(order, keys(state.items))
          removed.set(description, {
            item: target,
            index,
            mates: sectionMates(state.items, target.clave),
          })
          state = reduceEditor(state, {
            tipo: 'quitarItem',
            clave: target.clave,
          })
        },
        undo(description: string) {
          const { item, index, mates } = removed.get(description)!
          state = reduceEditor(state, {
            tipo: 'restoreItem',
            item,
            index,
            order,
            sectionMates: mates,
          })
        },
        apply(action: Parameters<typeof reduceEditor>[1]) {
          state = reduceEditor(state, action)
        },
        get state() {
          return state
        },
        rows: () =>
          state.items.map((row) => `${row.seccion}:${row.descripcion}`),
        sections: () =>
          rowsGrid(state.items).flatMap((row) =>
            row.type === 'seccion' ? [row.section] : [],
          ),
      }
    }
    const crane = () => [
      item({ seccion: 'Grúa', descripcion: 'G1' }),
      item({ seccion: 'Grúa', descripcion: 'G2' }),
      item({ seccion: 'Traslado', descripcion: 'T1' }),
      item({ seccion: 'Traslado', descripcion: 'T2' }),
    ]

    it('deshacer el más viejo primero no parte la sección de al lado', () => {
      const editor = grid(crane())
      editor.remove('G2')
      editor.remove('G1')
      editor.undo('G2')
      expect(editor.rows()).toEqual(['Grúa:G2', 'Traslado:T1', 'Traslado:T2'])
      expect(editor.sections()).toEqual(['Grúa', 'Traslado'])
      editor.undo('G1')
      expect(editor.rows()).toEqual([
        'Grúa:G1',
        'Grúa:G2',
        'Traslado:T1',
        'Traslado:T2',
      ])
    })

    it('después de mover una vecina a otra sección, vuelve con ella sin partir esa sección', () => {
      const editor = grid(crane())
      editor.remove('G2')
      // G1 cae entre T1 y T2: moveItem lo pasa a Traslado.
      editor.apply({ tipo: 'moverItem', desde: 0, hasta: 1 })
      expect(editor.rows()).toEqual([
        'Traslado:T1',
        'Traslado:G1',
        'Traslado:T2',
      ])
      editor.undo('G2')
      expect(editor.sections()).toEqual(['Traslado'])
      expect(editor.rows()).toEqual([
        'Traslado:T1',
        'Traslado:G1',
        'Traslado:G2',
        'Traslado:T2',
      ])
    })

    it('si la sección se renombró mientras tanto, vuelve con el nombre nuevo', () => {
      const editor = grid(crane())
      editor.remove('G2')
      editor.apply({
        tipo: 'renombrarSeccion',
        clave: editor.state.items[0].clave,
        seccion: 'Grúa 70 TN',
      })
      editor.undo('G2')
      expect(editor.rows()).toEqual([
        'Grúa 70 TN:G1',
        'Grúa 70 TN:G2',
        'Traslado:T1',
        'Traslado:T2',
      ])
      expect(editor.sections()).toEqual(['Grúa 70 TN', 'Traslado'])
    })

    it('en el borde entre dos secciones, sin vecinas de la suya, conserva su sección', () => {
      const editor = grid(crane())
      editor.remove('G1')
      editor.remove('G2')
      editor.undo('G1')
      expect(editor.rows()).toEqual(['Grúa:G1', 'Traslado:T1', 'Traslado:T2'])
    })

    it('el único ítem de una sección entre dos tramos de otra vuelve con su sección', () => {
      // Al borrarlo, los dos tramos se juntan; deshacer enseguida lo devuelve como estaba, aunque los vuelva a partir.
      for (const [above, below] of [
        ['', ''],
        ['Grúa', 'Grúa'],
      ]) {
        const rows = [
          item({ seccion: above, descripcion: 'A' }),
          item({ seccion: 'Adicionales', descripcion: 'B' }),
          item({ seccion: below, descripcion: 'C' }),
        ]
        const editor = grid(rows)
        const before = editor.state
        editor.remove('B')
        editor.undo('B')
        expect(editor.rows()).toEqual([
          `${above}:A`,
          'Adicionales:B',
          `${below}:C`,
        ])
        expect(hasChanges(before, editor.state)).toBe(false)
      }
    })

    it('si otra fila quedó en el medio de sus vecinas, se suma a esa sección para no partirla', () => {
      const editor = grid([
        item({ seccion: '', descripcion: 'A' }),
        item({ seccion: 'Adicionales', descripcion: 'B' }),
        item({ seccion: '', descripcion: 'C' }),
        item({ seccion: '', descripcion: 'D' }),
      ])
      editor.remove('B')
      // D pasa entre A y C: B ya no vuelve entre las dos filas que tenía alrededor.
      editor.apply({ tipo: 'moverItem', desde: 2, hasta: 1 })
      editor.undo('B')
      expect(editor.rows()).toEqual([':A', ':B', ':D', ':C'])
    })

    it('deshacer fuera de orden devuelve cada fila a su lugar, sea cual sea el orden', () => {
      const monthly = () =>
        ['A', 'B', 'C', 'D', 'E', 'F'].map((descripcion) =>
          item({ descripcion }),
        )
      const original = ['A', 'B', 'C', 'D', 'E', 'F'].map((row) => `:${row}`)
      // El caso del informe: se borra C y después E (que era la quinta), y se deshace primero el más viejo.
      for (const [removals, undos] of [
        [
          ['C', 'E'],
          ['C', 'E'],
        ],
        [
          ['C', 'E'],
          ['E', 'C'],
        ],
        // Borradas seguidas hacia abajo y hacia arriba, deshechas en los dos órdenes.
        [
          ['B', 'C'],
          ['B', 'C'],
        ],
        [
          ['B', 'C'],
          ['C', 'B'],
        ],
        [
          ['C', 'B'],
          ['C', 'B'],
        ],
        [
          ['C', 'B'],
          ['B', 'C'],
        ],
        [
          ['A', 'B', 'F'],
          ['A', 'F', 'B'],
        ],
      ]) {
        const editor = grid(monthly())
        for (const description of removals) editor.remove(description)
        for (const description of undos) editor.undo(description)
        expect(editor.rows(), `${removals} / ${undos}`).toEqual(original)
      }
    })
  })

  it('elimina las claves solicitadas aunque el nombre se haya unido a la sección vecina', () => {
    const before = withItems([
      item({ seccion: 'A' }),
      item({ seccion: 'B' }),
      item({ seccion: 'A' }),
    ])
    const itemKeys = [before.items[1].clave]
    const merged = reduceEditor(before, {
      tipo: 'renombrarSeccion',
      clave: itemKeys[0],
      seccion: 'A',
    })
    const after = reduceEditor(merged, {
      tipo: 'removeSectionItems',
      itemKeys,
    })
    expect(after.items).toEqual([merged.items[0], merged.items[2]])
    expect(before.items).toHaveLength(3)
    expect(reduceEditor(after, { tipo: 'removeSectionItems', itemKeys })).toBe(
      after,
    )
  })

  it('elimina una racha concreta de nombres repetidos y permite dejar la grilla vacía', () => {
    const before = withItems([
      item({ seccion: 'A' }),
      item({ seccion: 'A' }),
      item({ seccion: 'B' }),
      item({ seccion: 'A' }),
    ])
    const after = reduceEditor(before, {
      tipo: 'removeSectionItems',
      itemKeys: before.items.slice(0, 2).map((row) => row.clave),
    })
    expect(after.items).toEqual(before.items.slice(2))
    expect(
      reduceEditor(after, {
        tipo: 'removeSectionItems',
        itemKeys: after.items.map((row) => row.clave),
      }).items,
    ).toEqual([])
  })

  it('con una clave que ya no existe, item, quitarItem y bloque devuelven el mismo estado', () => {
    const antes = complete()
    expect(
      reduceEditor(antes, {
        tipo: 'item',
        clave: 'no-existe',
        changes: { precio: '1' },
      }),
    ).toBe(antes)
    expect(
      reduceEditor(antes, { tipo: 'quitarItem', clave: 'no-existe' }),
    ).toBe(antes)
    expect(
      reduceEditor(antes, {
        tipo: 'bloque',
        clave: 'no-existe',
        changes: { hidden: true },
      }),
    ).toBe(antes)
  })

  it('duplicarItem: la copia va debajo con otra clave', () => {
    const antes = complete()
    const despues = reduceEditor(antes, {
      tipo: 'duplicarItem',
      clave: antes.items[0].clave,
    })
    expect(despues.items).toHaveLength(4)
    expect(despues.items[1]).toEqual({
      ...antes.items[0],
      clave: expect.any(String),
    })
    expect(despues.items[1].clave).not.toBe(antes.items[0].clave)
    expect(
      reduceEditor(antes, { tipo: 'duplicarItem', clave: 'no-existe' }),
    ).toBe(antes)
  })

  it('renombrarSeccion: renombra solo el grupo consecutivo de esa fila', () => {
    const antes = withItems([
      item({ seccion: 'A' }),
      item({ seccion: 'A' }),
      item({ seccion: 'B' }),
      item({ seccion: 'A' }),
    ])
    const despues = reduceEditor(antes, {
      tipo: 'renombrarSeccion',
      clave: antes.items[1].clave,
      seccion: 'Precios',
    })
    expect(despues.items.map((row) => row.seccion)).toEqual([
      'Precios',
      'Precios',
      'B',
      'A',
    ])
    expect(
      reduceEditor(antes, {
        tipo: 'renombrarSeccion',
        clave: 'no-existe',
        seccion: 'X',
      }),
    ).toBe(antes)
  })

  it('agregarSeccion: agrega una fila vacía en una sección nueva al final', () => {
    const despues = reduceEditor(complete(), {
      tipo: 'agregarSeccion',
      nombre: '  Horas extra ',
    })
    expect(despues.items.at(-1)).toMatchObject({
      seccion: 'Horas extra',
      descripcion: '',
      unidad: 'JORNADA',
    })
    const withoutName = reduceEditor(complete(), {
      tipo: 'agregarSeccion',
      nombre: ' ',
    })
    expect(withoutName.items.at(-1)?.seccion).toBe('Nueva sección')
  })

  it('bloque: cambia texto u oculto de un bloque', () => {
    const antes = complete()
    const clave = antes.bloques[1].clave
    const despues = reduceEditor(antes, {
      tipo: 'bloque',
      clave,
      changes: { hidden: true },
    })
    expect(despues.bloques[1]).toEqual({ ...antes.bloques[1], hidden: true })
    expect(despues.bloques[0]).toBe(antes.bloques[0])
  })

  it('moverBloque: sube o baja uno; en los extremos no cambia', () => {
    const antes = complete()
    const [first, segundo, tercero] = keys(antes.bloques)
    expect(
      keys(
        reduceEditor(antes, {
          tipo: 'moverBloque',
          clave: segundo,
          direccion: -1,
        }).bloques,
      ),
    ).toEqual([segundo, first, tercero])
    expect(
      keys(
        reduceEditor(antes, {
          tipo: 'moverBloque',
          clave: segundo,
          direccion: 1,
        }).bloques,
      ),
    ).toEqual([first, tercero, segundo])
    expect(
      reduceEditor(antes, { tipo: 'moverBloque', clave: first, direccion: -1 }),
    ).toBe(antes)
    expect(
      reduceEditor(antes, {
        tipo: 'moverBloque',
        clave: tercero,
        direccion: 1,
      }),
    ).toBe(antes)
  })

  it('restaurarBloques: reemplaza los bloques por los dados, con claves nuevas', () => {
    const despues = reduceEditor(complete(), {
      tipo: 'restaurarBloques',
      bloques: TEMPLATE_MONTHLY.bloques,
    })
    expect(despues.bloques).toEqual([
      { ...TEMPLATE_MONTHLY.bloques[0], clave: expect.any(String) },
    ])
  })

  it('guardado: anota id, versión y número sin tocar el contenido', () => {
    const antes = complete()
    const version = '2026-10-25T12:00:00+00:00'
    const despues = reduceEditor(antes, {
      tipo: 'guardado',
      id: ID,
      version,
      numero: 112713,
    })
    expect(despues).toEqual({ ...antes, id: ID, version, numero: 112713 })
  })

  it('reemplazar: devuelve el estado dado', () => {
    const otro = statusFromRow(FILA)
    expect(reduceEditor(complete(), { tipo: 'reemplazar', estado: otro })).toBe(
      otro,
    )
  })
})

describe('hayCambios', () => {
  it('el mismo estado no tiene cambios', () => {
    const estado = complete()
    expect(hasChanges(estado, estado)).toBe(false)
  })

  it('cambiar algo y volverlo atrás', () => {
    const saved = complete()
    const edited = reduceEditor(saved, {
      tipo: 'dato',
      campo: 'ubicacion',
      value: 'Añelo',
    })
    expect(hasChanges(saved, edited)).toBe(true)
    const revertido = reduceEditor(edited, {
      tipo: 'dato',
      campo: 'ubicacion',
      value: DATA_COMPLETOS.ubicacion,
    })
    expect(hasChanges(saved, revertido)).toBe(false)
  })

  it('lo que no cambia lo guardado no cuenta: formato del precio, espacios de más y el número asignado', () => {
    const saved = complete()
    const clave = saved.items[2].clave
    const price = reduceEditor(saved, {
      tipo: 'item',
      clave,
      changes: { precio: '2.530.000,00' },
    })
    expect(hasChanges(saved, price)).toBe(false)
    expect(hasChanges(saved, { ...saved, asunto: `${saved.asunto}  ` })).toBe(
      false,
    )
    const withNumber = reduceEditor(saved, {
      tipo: 'guardado',
      id: ID,
      version: 'v2',
      numero: 112713,
    })
    expect(hasChanges(saved, withNumber)).toBe(false)
  })

  it('reordenar ítems u ocultar un bloque sí es un cambio', () => {
    const saved = complete()
    expect(
      hasChanges(
        saved,
        reduceEditor(saved, { tipo: 'moverItem', desde: 0, hasta: 1 }),
      ),
    ).toBe(true)
    const clave = saved.bloques[0].clave
    expect(
      hasChanges(
        saved,
        reduceEditor(saved, {
          tipo: 'bloque',
          clave,
          changes: { hidden: true },
        }),
      ),
    ).toBe(true)
  })

  it('con algo a medio escribir compara el contenido', () => {
    const saved = complete()
    const clave = saved.items[0].clave
    expect(
      hasChanges(
        saved,
        reduceEditor(saved, {
          tipo: 'item',
          clave,
          changes: { precio: 'abc' },
        }),
      ),
    ).toBe(true)
    const nueva = statusNew({
      plantilla: TEMPLATE_DAILY,
      firmanteId: FIRMANTE,
      today: '2026-10-25',
    })
    expect(hasChanges(nueva, nueva)).toBe(false)
    expect(
      hasChanges(
        nueva,
        reduceEditor(nueva, { tipo: 'campo', campo: 'asunto', value: 'x' }),
      ),
    ).toBe(true)
  })
})

describe('payloadGuardar', () => {
  it('arma la cabecera completa y los ítems que espera guardar_cotizacion', () => {
    const estado: StatusEditor = {
      ...complete(),
      asunto: '  Cotización N° {{numero}}  ',
      validezDias: ' 45 ',
      proximaActualizacion: '2026-11',
      mostrarTotal: true,
      replacesA: ANTERIOR,
      items: [
        item({
          seccion: ' Precios Jornada ',
          descripcion: ' Jornada ',
          cantidad: '1,5',
          precio: '39.000.000,00',
        }),
        item({
          seccion: '',
          descripcion: 'Movilización',
          cantidad: '2',
          precio: '',
          unidad: 'VIAJE',
        }),
      ],
    }
    expect(payload(estado)).toEqual({
      p_datos: {
        cliente_id: CLIENTE.id,
        contacto_id: CONTACTO,
        formato: 'jornada',
        plantilla_id: TEMPLATE_DAILY_ID,
        equipo_id: EQUIPMENT_40,
        firmante_id: FIRMANTE,
        fecha: '2026-10-25',
        asunto: 'Cotización N° {{numero}}',
        intro: TEMPLATE_DAILY.intro,
        datos: {
          ...DATA_COMPLETOS,
          proxima_actualizacion: 'noviembre de 2026',
        },
        bloques: TEMPLATE_DAILY.bloques,
        validez_dias: 45,
        mostrar_total: true,
        fecha_proxima_actualizacion: '2026-11-01',
        reemplaza_a: ANTERIOR,
      },
      p_items: [
        {
          seccion: 'Precios Jornada',
          descripcion: 'Jornada',
          cantidad: 1.5,
          precio_unitario: 39e6,
          is_complimentary: false,
          unidad: 'JORNADA',
        },
        {
          seccion: '',
          descripcion: 'Movilización',
          cantidad: 2,
          precio_unitario: null,
          is_complimentary: false,
          unidad: 'VIAJE',
        },
      ],
    })
  })

  it('los uuid vacíos van como null', () => {
    const datos = payload({
      ...complete(),
      contactoId: '',
      equipoId: '',
      firmanteId: '',
      templateId: '',
    }).p_datos
    expect(datos).toMatchObject({
      contacto_id: null,
      equipo_id: null,
      firmante_id: null,
      plantilla_id: null,
    })
  })

  it('sin mes de actualización: la fecha va en null y se conserva el texto que hubiera', () => {
    const estado = {
      ...complete(),
      datos: { ...DATA_COMPLETOS, proxima_actualizacion: 'marzo de 2027' },
    }
    expect(payload(estado).p_datos).toMatchObject({
      fecha_proxima_actualizacion: null,
      datos: { proxima_actualizacion: 'marzo de 2027' },
    })
  })

  it('si el texto usa la próxima actualización, un mes anterior al de la fecha no se guarda (decisión 7)', () => {
    const monthly: StatusEditor = {
      ...complete(),
      formato: 'mensual',
      bloques: [
        {
          clave: newKey(),
          titulo: 'RENEGOCIACIÓN DE TARIFAS',
          contenido: 'Próxima actualización: {{proxima_actualizacion}}.',
          hidden: false,
        },
      ],
    }
    expect(errors({ ...monthly, proximaActualizacion: '2026-09' })).toEqual({
      proximaActualizacion: MESSAGE_NEXT_UPDATE_BEFORE_DATE,
    })
    // Se informa junto con los demás errores, no recién cuando se corrigen.
    expect(
      errors({ ...monthly, cliente: null, proximaActualizacion: '2026-09' }),
    ).toEqual({
      cliente: 'Elegí el cliente',
      proximaActualizacion: MESSAGE_NEXT_UPDATE_BEFORE_DATE,
    })
    // Un mes mal escrito conserva su propio mensaje.
    expect(errors({ ...monthly, proximaActualizacion: '2026-13' })).toEqual({
      proximaActualizacion: 'Elegí un mes válido',
    })
    // El mismo mes de la fecha sirve; vacío se guarda (falta para enviar, no para guardar un borrador).
    expect(
      payload({ ...monthly, proximaActualizacion: '2026-10' }).p_datos
        .fecha_proxima_actualizacion,
    ).toBe('2026-10-01')
    expect(payload(monthly).p_datos.fecha_proxima_actualizacion).toBeNull()
    // Por jornada (el texto no la usa) no cambia nada.
    expect(
      payload({ ...complete(), proximaActualizacion: '2026-09' }).p_datos
        .fecha_proxima_actualizacion,
    ).toBe('2026-09-01')
  })

  it('los bloques ocultos viajan con oculto: true y sin las claves', () => {
    const estado = complete()
    const hidden = reduceEditor(estado, {
      tipo: 'bloque',
      clave: estado.bloques[1].clave,
      changes: { hidden: true },
    })
    expect(payload(hidden).p_datos.bloques).toEqual([
      TEMPLATE_DAILY.bloques[0],
      { ...TEMPLATE_DAILY.bloques[1], hidden: true },
      TEMPLATE_DAILY.bloques[2],
    ])
  })

  it('el contenido de un bloque no se recorta (dos espacios al principio son una subviñeta)', () => {
    const estado = complete()
    const withSangria = reduceEditor(estado, {
      tipo: 'bloque',
      clave: estado.bloques[0].clave,
      changes: { titulo: '  Equipo  ', contenido: '  - Grúa\n' },
    })
    expect(
      (
        payload(withSangria).p_datos.bloques as {
          titulo: string
          contenido: string
        }[]
      )[0],
    ).toMatchObject({
      titulo: 'Equipo',
      contenido: '  - Grúa\n',
    })
  })

  it('una cotización sin ítems se puede guardar (borrador)', () => {
    expect(payload({ ...complete(), items: [] }).p_items).toEqual([])
  })

  it('exige el cliente', () => {
    expect(errors({ ...complete(), cliente: null })).toEqual({
      cliente: 'Elegí el cliente',
    })
    expect(errors({ ...complete(), cliente: { ...CLIENTE, id: 'x' } })).toEqual(
      { cliente: 'Elegí el cliente' },
    )
  })

  it.each(['', '0', '366', 'abc', '30.5', '-3'])(
    'rechaza la validez %j',
    (validityDays) => {
      expect(errors({ ...complete(), validezDias: validityDays })).toEqual({
        validezDias: 'Ingresá una validez de 1 a 365 días',
      })
    },
  )

  it('valida fecha, mes, formato e identificadores', () => {
    expect(errors({ ...complete(), fecha: '2026-02-30' })).toEqual({
      fecha: 'Ingresá una fecha válida',
    })
    expect(errors({ ...complete(), fecha: '' })).toEqual({
      fecha: 'Ingresá una fecha válida',
    })
    expect(errors({ ...complete(), proximaActualizacion: '2026-13' })).toEqual({
      proximaActualizacion: 'Elegí un mes válido',
    })
    expect(errors({ ...complete(), formato: 'semanal' as never })).toEqual({
      formato: 'Elegí el formato',
    })
    expect(
      errors({ ...complete(), equipoId: 'x', contactoId: 'y', replacesA: 'z' }),
    ).toEqual({
      equipoId: 'Equipo inválido',
      contactoId: 'Contacto inválido',
      replacesA: 'Cotización anterior inválida',
    })
  })

  it('marca cada celda con error con su fila', () => {
    const estado = withItems([
      item({ descripcion: 'Bien', precio: '100' }),
      item({ descripcion: '  ', cantidad: '', precio: 'abc' }),
      item({ cantidad: '0', precio: '-5' }),
      item({ cantidad: 'dos', precio: '1.000.000.000.000' }),
      item({ unidad: 'LITRO' as never }),
    ])
    expect(errors(estado)).toEqual({
      'items.1.descripcion': 'Falta la descripción',
      'items.1.cantidad': 'Ingresá la cantidad',
      'items.1.precio': 'Precio inválido',
      'items.2.cantidad': 'La cantidad tiene que ser mayor a 0',
      'items.2.precio': 'Precio inválido',
      'items.3.cantidad': 'Cantidad inválida',
      'items.3.precio': 'El precio es demasiado grande',
      'items.4.unidad': 'Elegí la unidad',
    })
  })

  it('rechaza una fila cuyo total no entra en la base', () => {
    const estado = withItems([
      item({ cantidad: '999.999', precio: '999.999.999' }),
    ])
    expect(errors(estado)).toEqual({
      'items.0.precio': 'El total de la fila es demasiado grande',
    })
  })

  it('valida el largo de los datos y los textos', () => {
    const largo = 'x'.repeat(501)
    expect(
      errors({
        ...complete(),
        asunto: largo,
        datos: { ...DATA_COMPLETOS, ubicacion: largo },
      }),
    ).toEqual({
      asunto: 'Máximo 500 caracteres',
      'datos.ubicacion': 'Máximo 500 caracteres',
    })
  })

  it('junta todos los errores a la vez', () => {
    const estado = {
      ...complete(),
      cliente: null,
      validezDias: '',
      items: [item({ descripcion: '' })],
    }
    expect(Object.keys(errors(estado))).toEqual([
      'cliente',
      'validezDias',
      'items.0.descripcion',
    ])
  })

  it('no explota con datos mal formados (la Server Action recibe lo que mande el navegador)', () => {
    const broken = {
      ...complete(),
      items: 'nada',
      bloques: null,
      datos: 3,
    } as unknown as StatusEditor
    expect(Object.keys(errors(broken))).toEqual(['datos', 'items', 'bloques'])
    expect(errors(null as unknown as StatusEditor)).toHaveProperty('')
  })
})

describe('esquemaEstadoEditor', () => {
  it('acepta el CUIT textual del cliente sin limitarlo al formato fiscal', () => {
    const estado = {
      ...complete(),
      cliente: { ...CLIENTE, cuit: 'identificación informada por el cliente' },
    }
    expect(schemaStatusEditor.parse(estado).cliente?.cuit).toBe(
      estado.cliente.cuit,
    )
  })

  it('acepta cualquier estado que arma el editor, aunque no se pueda guardar', () => {
    const nueva = statusNew({
      plantilla: TEMPLATE_DAILY,
      firmanteId: '',
      today: '2026-10-25',
    })
    expect(schemaStatusEditor.parse(nueva)).toEqual(nueva)
    const leida = statusFromRow(FILA)
    expect(schemaStatusEditor.parse(leida)).toEqual(leida)
    const aMedias = {
      ...complete(),
      fecha: '',
      validezDias: 'x',
      items: [item({ precio: 'abc', cantidad: '' })],
    }
    expect(schemaStatusEditor.safeParse(aMedias).success).toBe(true)
  })

  it('rechaza lo que no es un estado del editor', () => {
    const estado = complete()
    for (const broken of [
      null,
      { ...estado, items: 'nada' },
      { ...estado, cliente: { ...CLIENTE, id: 'x' } },
      { ...estado, equipoId: 'x' },
      { ...estado, estado: 'anulada' },
      { ...estado, items: [{ ...estado.items[0], unidad: 'LITRO' }] },
      { ...estado, intro: 'x'.repeat(20_001) },
      { ...estado, items: Array.from({ length: 501 }, () => item({})) },
    ]) {
      expect(schemaStatusEditor.safeParse(broken).success).toBe(false)
    }
  })
})

describe('fuenteDesdeEditor', () => {
  it('arma el documento con los catálogos, el contacto y el estado sin guardar', () => {
    const estado = {
      ...complete(),
      numero: 112713,
      proximaActualizacion: '2026-12',
    }
    const source = sourceFromEditor(estado, CATALOGOS, {
      nombre: 'Yanina Colman',
      email: 'yanina@vertice.com.ar',
    })
    expect(source).toEqual({
      cotizacion: {
        numero: 112713,
        fecha: '2026-10-25',
        formato: 'jornada',
        asunto: TEMPLATE_DAILY.asunto,
        intro: TEMPLATE_DAILY.intro,
        validez_dias: 30,
        mostrar_total: false,
        datos: {
          ...DATA_COMPLETOS,
          proxima_actualizacion: 'diciembre de 2026',
        },
        bloques: TEMPLATE_DAILY.bloques,
      },
      items: TEMPLATE_DAILY.items.map((item, index) => ({
        orden: index + 1,
        seccion: item.seccion,
        descripcion: item.descripcion,
        cantidad: 1,
        precio_unitario: [1_950_000, 2_800_000, 2_530_000][index],
        is_complimentary: false,
        unidad: item.unidad,
      })),
      cliente: { razon_social: CLIENTE.razon_social, cuit: CLIENTE.cuit },
      contacto: { nombre: 'Yanina Colman', email: 'yanina@vertice.com.ar' },
      equipo: { capacidad_tn: 40, descripcion: 'Grúa XCMG QY70K-1 de 40 TN.' },
      firmante: {
        nombre: 'Thomas Cravero',
        cargo: 'Contrataciones / Logística',
        telefono: '299 418 3985',
      },
      empresa: EXAMPLE_DAILY.empresa,
    })
    const doc = buildDocument(source)
    expect(doc.asunto).toBe(
      'Cotización N° 112713 alquiler de 1 (una) Grúa Telescópica capacidad 40 TN con operador.',
    )
    expect(doc.destinatario).toMatchObject({
      cuit: '30-71952967-0',
      atencion: 'Yanina Colman',
    })
  })

  it('lo que está a medio escribir no rompe el documento', () => {
    const estado = {
      ...complete(),
      cliente: null,
      fecha: '',
      validezDias: '',
      equipoId: 'no-existe',
      items: [item({ cantidad: 'x', precio: 'y' })],
    }
    const source = sourceFromEditor(estado, CATALOGOS, null)
    expect(source.cotizacion).toMatchObject({
      fecha: todayArgentina(),
      validez_dias: 0,
      numero: null,
    })
    expect(source.items[0]).toMatchObject({
      cantidad: 1,
      precio_unitario: null,
    })
    expect(source).toMatchObject({
      cliente: { razon_social: '', cuit: null },
      equipo: null,
    })
    expect(() => buildDocument(source)).not.toThrow()
  })
})

describe('pendientesEditor y puedeEnviar', () => {
  const guardada = (estado: StatusEditor): StatusEditor => ({
    ...estado,
    id: ID,
    numero: 112713,
  })

  it('una cotización completa no tiene pendientes y se puede enviar', () => {
    const pendingList = pendingListEditor(guardada(complete()), CATALOGOS)
    expect(pendingList).toEqual({
      variables: [],
      desconocidas: [],
      itemsWithoutPrice: 0,
      withoutItems: false,
    })
    expect(canSend(pendingList)).toBe(true)
  })

  it('sin guardar, el número no figura como pendiente', () => {
    expect(pendingListEditor(complete(), CATALOGOS).variables).toEqual([])
  })

  it('informa las variables sin valor, en el orden en que aparecen', () => {
    const datos = { ...DATA_COMPLETOS, ubicacion: '', forma_pago: ' ' }
    const estado = guardada({ ...complete(), equipoId: '', datos })
    expect(pendingListEditor(estado, CATALOGOS).variables).toEqual([
      'capacidad',
      'ubicacion',
      'equipo_descripcion',
      'forma_pago',
    ])
  })

  it('un equipo inactivo que ya estaba elegido sigue resolviendo sus variables', () => {
    expect(
      pendingListEditor(
        guardada({ ...complete(), equipoId: EQUIPMENT_70 }),
        CATALOGOS,
      ).variables,
    ).toEqual([])
  })

  it('las variables de un bloque oculto no cuentan', () => {
    const estado = guardada({
      ...complete(),
      datos: { ...DATA_COMPLETOS, horario: '', duracion_estimada: '' },
    })
    expect(pendingListEditor(estado, CATALOGOS).variables).toEqual([
      'horario',
      'duracion_estimada',
    ])
    const hidden = reduceEditor(estado, {
      tipo: 'bloque',
      clave: estado.bloques[1].clave,
      changes: { hidden: true },
    })
    expect(pendingListEditor(hidden, CATALOGOS).variables).toEqual([])
  })

  it('si el texto usa la próxima actualización, falta mientras no haya un mes elegido (decisión 7, 17/12/2026)', () => {
    const monthly = guardada({
      ...complete(),
      formato: 'mensual',
      bloques: [
        {
          clave: newKey(),
          titulo: '',
          contenido: 'Próxima: {{proxima_actualizacion}}.',
          hidden: false,
        },
      ],
    })
    // Ni el texto de la empresa ni el que trajo la fila alcanzan: sin el mes, el presupuesto no entra en la cola de
    // «Actualización de tarifa» de Inicio.
    expect(CATALOGOS.empresa.proxima_actualizacion).not.toBe('')
    expect(pendingListEditor(monthly, CATALOGOS).variables).toEqual([
      'proxima_actualizacion',
    ])
    const withRowText = {
      ...monthly,
      datos: { ...monthly.datos, proxima_actualizacion: 'marzo de 2027' },
    }
    expect(pendingListEditor(withRowText, CATALOGOS).variables).toEqual([
      'proxima_actualizacion',
    ])
    expect(canSend(pendingListEditor(monthly, CATALOGOS))).toBe(false)
    const withoutCompany = {
      ...CATALOGOS,
      empresa: { ...CATALOGOS.empresa, proxima_actualizacion: '' },
    }
    expect(pendingListEditor(monthly, withoutCompany).variables).toEqual([
      'proxima_actualizacion',
    ])
    // Un año a medio escribir o un mes anterior al de la fecha (25/10/2026) tampoco sirven.
    for (const month of ['0002-11', '2026-09']) {
      expect(
        pendingListEditor(
          { ...monthly, proximaActualizacion: month },
          CATALOGOS,
        ).variables,
      ).toEqual(['proxima_actualizacion'])
    }
    // El mes de la fecha o uno posterior, sí (aunque la empresa no tenga texto).
    for (const month of ['2026-10', '2026-11']) {
      const chosen = { ...monthly, proximaActualizacion: month }
      expect(pendingListEditor(chosen, withoutCompany).variables).toEqual([])
      expect(canSend(pendingListEditor(chosen, CATALOGOS))).toBe(true)
    }
  })

  it('el mes no hace falta si el texto no usa la próxima actualización (por jornada o en un bloque oculto)', () => {
    const daily = guardada(complete())
    expect(pendingListEditor(daily, CATALOGOS).variables).toEqual([])
    expect(
      pendingListEditor(
        { ...daily, proximaActualizacion: '2026-01' },
        CATALOGOS,
      ).variables,
    ).toEqual([])
    const hidden = guardada({
      ...complete(),
      bloques: [
        {
          clave: newKey(),
          titulo: '',
          contenido: 'Próxima: {{proxima_actualizacion}}.',
          hidden: true,
        },
      ],
    })
    expect(pendingListEditor(hidden, CATALOGOS).variables).toEqual([])
  })

  it('informa las variables mal escritas', () => {
    const estado = guardada({
      ...complete(),
      intro: 'Servicios en {{ubicación}}.',
    })
    const pendingList = pendingListEditor(estado, CATALOGOS)
    expect(pendingList.desconocidas).toEqual(['ubicación'])
    expect(canSend(pendingList)).toBe(false)
  })

  it('cuenta los ítems sin precio (vacíos o mal escritos) y si no hay ítems', () => {
    const estado = guardada(
      withItems([
        item({ precio: '100' }),
        item({ precio: '' }),
        item({ precio: 'abc' }),
      ]),
    )
    expect(pendingListEditor(estado, CATALOGOS)).toMatchObject({
      itemsWithoutPrice: 2,
      withoutItems: false,
    })
    expect(
      pendingListEditor(guardada({ ...complete(), items: [] }), CATALOGOS),
    ).toMatchObject({
      itemsWithoutPrice: 0,
      withoutItems: true,
    })
  })

  it('con fecha o validez a medio escribir no explota', () => {
    expect(() =>
      pendingListEditor(
        { ...complete(), fecha: '2026-1', validezDias: 'x' },
        CATALOGOS,
      ),
    ).not.toThrow()
  })

  it('puedeEnviar exige que no falte nada', () => {
    const nada: PendingList = {
      variables: [],
      desconocidas: [],
      itemsWithoutPrice: 0,
      withoutItems: false,
    }
    expect(canSend(nada)).toBe(true)
    expect(canSend({ ...nada, variables: ['ubicacion'] })).toBe(false)
    expect(canSend({ ...nada, desconocidas: ['ubicación'] })).toBe(false)
    expect(canSend({ ...nada, itemsWithoutPrice: 1 })).toBe(false)
    expect(canSend({ ...nada, withoutItems: true })).toBe(false)
  })
})

describe('ítems bonificados', () => {
  it('distingue cero normal, precio faltante y marca explícita antigua ausente', () => {
    const state = complete()
    state.items[0] = { ...state.items[0], precio: '0' }
    expect(payloadSave(state)).toMatchObject({
      ok: true,
      payload: {
        p_items: [{ precio_unitario: 0, is_complimentary: false }, {}, {}],
      },
    })
    expect(
      statusFromRow(FILA).items.every((item) => item.isComplimentary === false),
    ).toBe(true)
    const parsed = schemaStatusEditor.parse(state)
    expect(parsed.items[0].isComplimentary).toBe(false)
    expect(
      schemaStatusEditor.safeParse({
        ...state,
        items: [{ ...state.items[0], isComplimentary: 'true' }],
      }).success,
    ).toBe(false)
  })

  it.each(['1.500', '', 'BONIFICADA'])(
    'normaliza el precio manipulado %s y conserva la cantidad y el contenido',
    (precio) => {
      const state = complete()
      state.items = [
        { ...state.items[0], cantidad: '2', precio, isComplimentary: true },
      ]
      expect(payloadSave(state)).toMatchObject({
        ok: true,
        payload: {
          p_items: [
            { cantidad: 2, precio_unitario: 0, is_complimentary: true },
          ],
        },
      })
      const source = sourceFromEditor(state, CATALOGOS, null)
      expect(source.items[0]).toMatchObject({
        cantidad: 2,
        precio_unitario: 0,
        is_complimentary: true,
      })
      expect(buildDocument(source).items[0]).toMatchObject({
        priceUnitario: 0,
        total: 0,
        isComplimentary: true,
      })
      expect(pendingListEditor(state, CATALOGOS).itemsWithoutPrice).toBe(0)
      expect(
        payloadSave({
          ...state,
          items: [{ ...state.items[0], cantidad: 'inválida' }],
        }).ok,
      ).toBe(false)
    },
  )

  it('marca, duplica y desmarca: vuelve a pedir tarifa después de reabrir', () => {
    const state = complete()
    const key = state.items[0].clave
    const marked = reduceEditor(state, {
      tipo: 'item',
      clave: key,
      changes: { isComplimentary: true },
    })
    expect(marked.items[0]).toEqual({
      ...state.items[0],
      isComplimentary: true,
      precio: '0',
      priceBeforeComplimentary: '1.950.000',
    })
    expect(
      reduceEditor(marked, { tipo: 'duplicarItem', clave: key }).items[1],
    ).toMatchObject({ isComplimentary: true, precio: '0' })
    const reopened = statusFromRow({
      ...FILA,
      items: [{ ...FILA.items[0], precio_unitario: 0, is_complimentary: true }],
    })
    const cleared = reduceEditor(reopened, {
      tipo: 'item',
      clave: reopened.items[0].clave,
      changes: { isComplimentary: false },
    })
    expect(cleared.items[0].precio).toBe('')
    expect(pendingListEditor(cleared, CATALOGOS).itemsWithoutPrice).toBe(1)
  })

  it('la marca cuenta como cambio incluso con otros campos inválidos', () => {
    for (const cliente of [CLIENTE, null]) {
      const state = { ...complete(), cliente }
      state.items[0] = {
        ...state.items[0],
        precio: '0',
        isComplimentary: false,
      }
      const marked = {
        ...state,
        items: state.items.map((item, index) =>
          index ? item : { ...item, isComplimentary: true },
        ),
      }
      expect(hasChanges(state, marked)).toBe(true)
    }
  })
})

describe('memoria del precio al bonificar', () => {
  it('bonificar guarda el precio escrito y desmarcar lo devuelve, sin contar como cambio', () => {
    const state = complete()
    const key = state.items[0].clave
    const marked = reduceEditor(state, {
      tipo: 'item',
      clave: key,
      changes: { isComplimentary: true },
    })
    expect(marked.items[0]).toMatchObject({
      isComplimentary: true,
      precio: '0',
      priceBeforeComplimentary: '1.950.000',
    })
    // Cambiar otra celda de la fila bonificada no pierde el precio guardado.
    const edited = reduceEditor(marked, {
      tipo: 'item',
      clave: key,
      changes: { cantidad: '2' },
    })
    expect(edited.items[0].priceBeforeComplimentary).toBe('1.950.000')
    const unmarked = reduceEditor(edited, {
      tipo: 'item',
      clave: key,
      changes: { isComplimentary: false },
    })
    expect(unmarked.items[0]).toEqual({ ...state.items[0], cantidad: '2' })
    expect(
      hasChanges(
        state,
        reduceEditor(marked, {
          tipo: 'item',
          clave: key,
          changes: { isComplimentary: false },
        }),
      ),
    ).toBe(false)
  })

  it('el precio guardado no viaja al servidor', () => {
    const state = complete()
    const marked = reduceEditor(state, {
      tipo: 'item',
      clave: state.items[0].clave,
      changes: { isComplimentary: true },
    })
    expect(payload(marked).p_items[0]).toMatchObject({
      precio_unitario: 0,
      is_complimentary: true,
    })
    expect(schemaStatusEditor.parse(marked).items[0]).not.toHaveProperty(
      'priceBeforeComplimentary',
    )
  })
})

describe('próxima actualización precargada (decisión 7, 17/12/2026)', () => {
  const nueva = (companyNextUpdate?: string, plantilla = TEMPLATE_MONTHLY) =>
    statusNew({
      plantilla,
      firmanteId: FIRMANTE,
      today: '2026-12-17',
      companyNextUpdate,
    })

  it('lee el mes del texto de la empresa', () => {
    expect(monthFromText('noviembre de 2026')).toBe('2026-11')
    expect(monthFromText('  Septiembre del 2027. ')).toBe('2027-09')
    expect(monthFromText('setiembre 2027')).toBe('2027-09')
    expect(monthFromText('MARZO DE 2027')).toBe('2027-03')
    for (const text of [
      '',
      'a definir',
      'noviembre',
      '11/2026',
      'noviembre de 26',
      'brumario de 2026',
      'noviembre de 0999',
    ]) {
      expect(monthFromText(text)).toBeNull()
    }
  })

  it('una nueva mensual arranca con el mes de la empresa si no es anterior al de la fecha', () => {
    expect(nueva('marzo de 2027')).toMatchObject({
      proximaActualizacion: '2027-03',
      datos: { proxima_actualizacion: 'marzo de 2027' },
    })
    expect(nueva('diciembre de 2026').proximaActualizacion).toBe('2026-12')
    // Vencido o ilegible: queda vacío y cuenta como faltante.
    for (const text of ['noviembre de 2026', 'a definir', '']) {
      const state = nueva(text)
      expect(state).toMatchObject({
        proximaActualizacion: '',
        datos: { proxima_actualizacion: '' },
      })
      expect(pendingListEditor(state, CATALOGOS).variables).toContain(
        'proxima_actualizacion',
      )
    }
    // Sin el texto de la empresa (el editor de plantillas) no precarga.
    expect(nueva().proximaActualizacion).toBe('')
  })

  it('una nueva por jornada (el texto no la usa) no precarga nada', () => {
    expect(nueva('marzo de 2027', TEMPLATE_DAILY)).toMatchObject({
      proximaActualizacion: '',
      datos: { proxima_actualizacion: '' },
    })
  })

  it('al cambiar de plantilla en una nueva, el mes precargado sigue a la plantilla', () => {
    const company = 'marzo de 2027'
    const monthly = nueva(company)
    const daily = reduceEditor(monthly, {
      tipo: 'plantilla',
      plantilla: TEMPLATE_DAILY,
      companyNextUpdate: company,
    })
    expect(daily).toMatchObject({
      proximaActualizacion: '',
      datos: { proxima_actualizacion: '' },
    })
    expect(
      reduceEditor(daily, {
        tipo: 'plantilla',
        plantilla: TEMPLATE_MONTHLY,
        companyNextUpdate: company,
      }).proximaActualizacion,
    ).toBe('2027-03')
    // Un mes elegido a mano se conserva.
    const chosen = reduceEditor(monthly, {
      tipo: 'campo',
      campo: 'proximaActualizacion',
      value: '2027-05',
    })
    expect(
      reduceEditor(chosen, {
        tipo: 'plantilla',
        plantilla: TEMPLATE_DAILY,
        companyNextUpdate: company,
      }).proximaActualizacion,
    ).toBe('2027-05')
    // Sin el texto de la empresa, cambiar de plantilla no toca el mes (como antes).
    expect(
      reduceEditor(monthly, { tipo: 'plantilla', plantilla: TEMPLATE_DAILY })
        .proximaActualizacion,
    ).toBe('2027-03')
  })

  it('en una nueva, ocultar o volver a mostrar el bloque que la imprime vacía o precarga el mes, como la plantilla', () => {
    const company = 'marzo de 2027'
    const monthly = nueva(company)
    const block = monthly.bloques[0].clave
    const hide = (state: typeof monthly) =>
      reduceEditor(state, {
        tipo: 'bloque',
        clave: block,
        changes: { hidden: true },
        companyNextUpdate: company,
      })
    // Oculto, el PDF no imprime el mes: no se guarda uno que nadie eligió (no entra sin motivo en la cola de Inicio).
    const hidden = hide(monthly)
    expect(hidden).toMatchObject({
      proximaActualizacion: '',
      datos: { proxima_actualizacion: '' },
    })
    expect(
      payload({ ...hidden, cliente: CLIENTE, contactoId: CONTACTO }).p_datos
        .fecha_proxima_actualizacion,
    ).toBeNull()
    // Visible otra vez, vuelve el precargado; restaurar los textos de la plantilla, también.
    const shown = reduceEditor(hidden, {
      tipo: 'bloque',
      clave: block,
      changes: { hidden: false },
      companyNextUpdate: company,
    })
    expect(shown.proximaActualizacion).toBe('2027-03')
    expect(
      reduceEditor(hidden, {
        tipo: 'restaurarBloques',
        bloques: TEMPLATE_MONTHLY.bloques,
        companyNextUpdate: company,
      }).proximaActualizacion,
    ).toBe('2027-03')
    // Editar el texto sin tocar la variable no cambia el mes, aunque esté vacío.
    const emptied = reduceEditor(monthly, {
      tipo: 'campo',
      campo: 'proximaActualizacion',
      value: '',
    })
    expect(
      reduceEditor(emptied, {
        tipo: 'bloque',
        clave: block,
        changes: { contenido: 'Próxima: {{proxima_actualizacion}}' },
        companyNextUpdate: company,
      }).proximaActualizacion,
    ).toBe('')
    // Un mes elegido a mano se conserva; sin el texto de la empresa (plantillas) o en una guardada, no se toca.
    const chosen = reduceEditor(monthly, {
      tipo: 'campo',
      campo: 'proximaActualizacion',
      value: '2027-05',
    })
    expect(hide(chosen).proximaActualizacion).toBe('2027-05')
    expect(
      reduceEditor(monthly, {
        tipo: 'bloque',
        clave: block,
        changes: { hidden: true },
      }).proximaActualizacion,
    ).toBe('2027-03')
    expect(hide({ ...monthly, id: ID }).proximaActualizacion).toBe('2027-03')
  })

  it('«Basar en la última»: un mes copiado que ya no sirve se vacía y se precarga como en una nueva', () => {
    // La copia llega como una nueva con la fecha de hoy (17/12/2026) y el mes y el texto de la cotización anterior.
    const copy = (month: string) => ({
      ...nueva(),
      proximaActualizacion: month,
      datos: {
        ...nueva().datos,
        proxima_actualizacion: month ? 'texto de la anterior' : 'noviembre',
      },
    })
    // Vencido, vacío o a medio escribir: toma el de la empresa si sirve…
    for (const month of ['2026-11', '', '0002-11']) {
      expect(nextUpdateOfCopy(copy(month), 'marzo de 2027')).toMatchObject({
        proximaActualizacion: '2027-03',
        datos: { proxima_actualizacion: 'marzo de 2027' },
      })
      // …y si no, queda vacío, sin el texto de la anterior (falta para enviar).
      const empty = nextUpdateOfCopy(copy(month), 'noviembre de 2026')
      expect(empty).toMatchObject({
        proximaActualizacion: '',
        datos: { proxima_actualizacion: '' },
      })
      expect(pendingListEditor(empty, CATALOGOS).variables).toContain(
        'proxima_actualizacion',
      )
    }
    // Un mes que sigue vigente se conserva tal cual.
    const current = copy('2027-01')
    expect(nextUpdateOfCopy(current, 'marzo de 2027')).toBe(current)
    // Por jornada (el texto no la usa) o una guardada: no se toca.
    const daily = {
      ...nueva(undefined, TEMPLATE_DAILY),
      proximaActualizacion: '2026-01',
    }
    expect(nextUpdateOfCopy(daily, 'marzo de 2027')).toBe(daily)
    const saved = { ...copy('2026-11'), id: ID }
    expect(nextUpdateOfCopy(saved, 'marzo de 2027')).toBe(saved)
  })

  it('una guardada no se precarga', () => {
    const saved = { ...nueva('noviembre de 2026'), id: ID }
    expect(
      reduceEditor(saved, {
        tipo: 'plantilla',
        plantilla: TEMPLATE_MONTHLY,
        companyNextUpdate: 'marzo de 2027',
      }).proximaActualizacion,
    ).toBe('')
  })
})
