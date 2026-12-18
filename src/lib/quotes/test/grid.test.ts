import { describe, expect, it } from 'vitest'
import { amountInputText, amountInputValue } from '@/lib/format/amount-input'
import {
  focusDestination,
  errorsByKey,
  rowsGrid,
  readQuantity,
  nameSectionNew,
  normalizePrice,
  QUOTE_PRICE,
  totalGeneral,
  totalLine,
  neighborOnRemove,
  neighborAfterRemoval,
  orderWithRemoved,
  removedItemMessage,
  sectionItemKeys,
  sectionMates,
} from '.././grid'

const item = (key: string, section = '', quantity = '1', price = '') => ({
  clave: key,
  seccion: section,
  cantidad: quantity,
  precio: price,
})

describe('filasGrilla', () => {
  it('sin secciones son solo ítems', () => {
    expect(rowsGrid([item('a'), item('b')])).toEqual([
      { type: 'item', index: 0 },
      { type: 'item', index: 1 },
    ])
  })

  it('un encabezado por cada grupo consecutivo, con la clave y el índice de su primer ítem', () => {
    expect(
      rowsGrid([
        item('a', 'Precios Jornada'),
        item('b', 'Precios Jornada'),
        item('c', 'Precios Jornada Adicional'),
      ]),
    ).toEqual([
      {
        type: 'seccion',
        key: 'a',
        index: 0,
        section: 'Precios Jornada',
        number: 1,
      },
      { type: 'item', index: 0 },
      { type: 'item', index: 1 },
      {
        type: 'seccion',
        key: 'c',
        index: 2,
        section: 'Precios Jornada Adicional',
        number: 2,
      },
      { type: 'item', index: 2 },
    ])
  })

  it('un ítem sin sección entre dos grupos lleva su propio encabezado, como en el PDF', () => {
    expect(
      rowsGrid([item('a', 'X'), item('b'), item('c', 'X')]).filter(
        (row) => row.type === 'seccion',
      ),
    ).toEqual([
      { type: 'seccion', key: 'a', index: 0, section: 'X', number: 1 },
      { type: 'seccion', key: 'b', index: 1, section: '', number: 2 },
      { type: 'seccion', key: 'c', index: 2, section: 'X', number: 3 },
    ])
  })
})

describe('leerCantidad', () => {
  it('entiende la coma decimal y exige más de 0', () => {
    expect(readQuantity('1')).toBe(1)
    expect(readQuantity('2,5')).toBe(2.5)
    expect(readQuantity('0')).toBeNull()
    expect(readQuantity('')).toBeNull()
    expect(readQuantity('-1')).toBeNull()
    expect(readQuantity('dos')).toBeNull()
  })
})

describe('normalizarPrecio', () => {
  it('muestra con formato lo que se escribió o pegó, sin "$"', () => {
    expect(normalizePrice('39000000')).toBe('39.000.000,00')
    expect(normalizePrice('39.000.000')).toBe('39.000.000,00')
    expect(normalizePrice('39.000.000,00')).toBe('39.000.000,00')
    expect(normalizePrice('$ 1.950.000.-')).toBe('1.950.000,00')
    expect(normalizePrice('2.5')).toBe('2,50')
  })

  it('lo que no es un monto queda como está (lo marca la validación)', () => {
    expect(normalizePrice(' abc ')).toBe('abc')
    expect(normalizePrice('39000000\t5000')).toBe('39000000\t5000')
    expect(normalizePrice('  ')).toBe('')
  })
})

describe('QUOTE_PRICE: el precio unitario en AmountInput', () => {
  it('muestra lo cargado de la base y lo escrito como la celda al salir', () => {
    expect(amountInputText('39.000.000', QUOTE_PRICE)).toBe('39.000.000,00')
    expect(amountInputText('1.950.000,50', QUOTE_PRICE)).toBe('1.950.000,50')
    expect(amountInputText('', QUOTE_PRICE)).toBe('')
    expect(amountInputText('BONIFICADA', QUOTE_PRICE)).toBe('BONIFICADA')
  })

  it('el editor guarda el texto con formato, con la semántica de parsePrice', () => {
    expect(amountInputValue('1950000', '', QUOTE_PRICE)).toBe('1.950.000,00')
    expect(amountInputValue('$ 195.000', '', QUOTE_PRICE)).toBe('195.000,00')
    expect(amountInputValue('2.5', '', QUOTE_PRICE)).toBe('2,50')
    expect(amountInputValue('1.000', '', QUOTE_PRICE)).toBe('1.000,00')
    expect(amountInputValue('0', '', QUOTE_PRICE)).toBe('0,00')
  })

  it('lo que no es un precio pasa tal cual y lo igual conserva el texto cargado', () => {
    expect(amountInputValue('260,000', '', QUOTE_PRICE)).toBe('260,000')
    expect(amountInputValue('39000000\t5000', '', QUOTE_PRICE)).toBe(
      '39000000\t5000',
    )
    expect(amountInputValue('39000000', '39.000.000', QUOTE_PRICE)).toBe(
      '39.000.000',
    )
    expect(amountInputValue(' ', '39.000.000', QUOTE_PRICE)).toBe('')
  })

  it('lee los puntos fuera de lugar al editar un precio con formato', () => {
    expect(amountInputValue('39.00.000,00', '', QUOTE_PRICE)).toBe(
      '3.900.000,00',
    )
    expect(amountInputValue('1.9500.000,00', '', QUOTE_PRICE)).toBe(
      '19.500.000,00',
    )
    expect(amountInputValue('260,000', '', QUOTE_PRICE)).toBe('260,000')
    expect(amountInputValue('2.5', '', QUOTE_PRICE)).toBe('2,50')
  })

  it('coincide con normalizePrice para cualquier precio válido', () => {
    for (const text of ['39000000', '39.000.000', '$ 1.950.000.-', '2.5']) {
      expect(amountInputValue(text, '', QUOTE_PRICE)).toBe(normalizePrice(text))
    }
  })
})

describe('totalLinea', () => {
  it('cantidad por precio, redondeado a centavos', () => {
    expect(totalLine({ cantidad: '2', precio: '1.950.000,00' })).toBe(3_900_000)
    expect(totalLine({ cantidad: '1,5', precio: '100,10' })).toBe(150.15)
  })

  it('sin precio o con una cantidad inválida no hay total', () => {
    expect(totalLine({ cantidad: '1', precio: '' })).toBeNull()
    expect(totalLine({ cantidad: '0', precio: '10' })).toBeNull()
  })
})

describe('totalGeneral', () => {
  it('suma solo si todos los ítems tienen total, y cuenta los que no tienen precio', () => {
    expect(
      totalGeneral([
        item('a', '', '2', '1.950.000'),
        item('b', '', '1', '195.000'),
      ]),
    ).toEqual({
      total: 4_095_000,
      withoutPrice: 0,
    })
    expect(totalGeneral([item('a', '', '2', '1.950.000'), item('b')])).toEqual({
      total: null,
      withoutPrice: 1,
    })
    expect(totalGeneral([item('a', '', '0', '10')])).toEqual({
      total: null,
      withoutPrice: 0,
    })
    expect(totalGeneral([])).toEqual({ total: null, withoutPrice: 0 })
  })
})

describe('nombreSeccionNueva', () => {
  it('numera después de los grupos que hay, sin repetir un nombre', () => {
    expect(
      nameSectionNew([
        item('a', 'Precios Jornada'),
        item('b', 'Precios Jornada Adicional'),
      ]),
    ).toBe('Sección 3')
    expect(nameSectionNew([item('a', 'Sección 2')])).toBe('Sección 3')
    expect(nameSectionNew([item('a'), item('b')])).toBe('Sección 2')
    expect(nameSectionNew([])).toBe('Sección 1')
  })
})

describe('destinoFoco', () => {
  const items = [item('a', 'X'), item('b', 'X'), item('c', 'Y'), item('d', 'Y')]

  it('la fila siguiente (después de agregar con Enter o duplicar)', () => {
    expect(focusDestination({ type: 'siguiente', key: 'a' }, items)).toEqual({
      key: 'b',
      field: 'descripcion',
    })
    expect(focusDestination({ type: 'siguiente', key: 'd' }, items)).toBeNull()
    expect(focusDestination({ type: 'siguiente', key: 'z' }, items)).toBeNull()
  })

  it('una fila puntual, la última o el nombre de la última sección', () => {
    expect(focusDestination({ type: 'item', key: 'c' }, items)).toEqual({
      key: 'c',
      field: 'descripcion',
    })
    expect(focusDestination({ type: 'item', key: 'z' }, items)).toBeNull()
    expect(focusDestination({ type: 'ultimo' }, items)).toEqual({
      key: 'd',
      field: 'descripcion',
    })
    expect(focusDestination({ type: 'ultimo' }, [])).toBeNull()
    expect(focusDestination({ type: 'seccionUltima' }, items)).toEqual({
      key: 'c',
      field: 'seccion',
    })
  })
})

describe('vecinoAlQuitar', () => {
  it('el anterior; si era el primero, el siguiente; si era el único, ninguno', () => {
    const items = [item('a'), item('b'), item('c')]
    expect(neighborOnRemove(items, 'b')).toBe('a')
    expect(neighborOnRemove(items, 'a')).toBe('b')
    expect(neighborOnRemove([item('a')], 'a')).toBeNull()
    expect(neighborOnRemove(items, 'z')).toBeNull()
  })
})

describe('«Deshacer» al eliminar un ítem', () => {
  it('recuerda las filas borradas detrás de la que tenían arriba', () => {
    expect(orderWithRemoved([], ['a', 'b', 'c'])).toEqual(['a', 'b', 'c'])
    // Se borró b y ahora c: b sigue detrás de a, aunque ya no esté.
    expect(orderWithRemoved(['a', 'b', 'c', 'd'], ['a', 'c', 'd'])).toEqual([
      'a',
      'b',
      'c',
      'd',
    ])
    // Varias seguidas, la primera de todas y filas movidas después del borrado.
    expect(orderWithRemoved(['x', 'a', 'b', 'c'], ['a'])).toEqual([
      'x',
      'a',
      'b',
      'c',
    ])
    expect(orderWithRemoved(['a', 'b', 'c'], ['c', 'a'])).toEqual([
      'c',
      'a',
      'b',
    ])
  })

  it('las vecinas de su racha, aunque otra sección se llame igual', () => {
    const items = [
      item('a', 'Grúa'),
      item('b', 'Grúa'),
      item('c', 'Traslado'),
      item('d', 'Grúa'),
    ]
    expect(sectionMates(items, 'a')).toEqual(['b'])
    expect(sectionMates(items, 'd')).toEqual([])
    expect(sectionMates(items, 'z')).toEqual([])
  })

  it('el aviso nombra la descripción, no el número', () => {
    expect(removedItemMessage('  Hora adicional\n lunes a viernes ')).toBe(
      'Se eliminó «Hora adicional lunes a viernes»',
    )
    expect(removedItemMessage('')).toBe('Se eliminó un ítem sin descripción')
    const long = removedItemMessage(
      'Alquiler jornada de Grúa Telescópica de 70 TN (lunes a sábado) con operador',
    )
    expect(long).toBe(
      'Se eliminó «Alquiler jornada de Grúa Telescópica de 70 TN…»',
    )
  })
})

describe('erroresPorClave', () => {
  it('pasa las rutas por posición a la clave del ítem enviado en esa posición', () => {
    const errors = {
      cliente: 'Elegí el cliente',
      'items.0.precio': 'Precio inválido',
      'items.2.descripcion': 'Falta la descripción',
      'items.2.cantidad': 'La cantidad tiene que ser mayor a 0',
      'items.1.seccion': 'Máximo 100 caracteres',
    }
    expect(errorsByKey(errors, ['a', 'b', 'c'])).toEqual({
      a: { precio: 'Precio inválido' },
      b: { seccion: 'Máximo 100 caracteres' },
      c: {
        descripcion: 'Falta la descripción',
        cantidad: 'La cantidad tiene que ser mayor a 0',
      },
    })
  })

  it('ignora las rutas que no son de una celda y las posiciones que no existen', () => {
    expect(
      errorsByKey(
        { 'items.3.precio': 'x', 'bloques.0.titulo': 'y', 'items.0.otro': 'z' },
        ['a'],
      ),
    ).toEqual({})
    expect(errorsByKey({}, ['a'])).toEqual({})
  })
})

describe('borrado de secciones', () => {
  const items = [item('a', 'X'), item('b', 'X'), item('c', 'Y'), item('d', 'X')]

  it('obtiene solo las claves de la racha pedida', () => {
    expect(sectionItemKeys(items, 'a')).toEqual(['a', 'b'])
    expect(sectionItemKeys(items, 'd')).toEqual(['d'])
    expect(sectionItemKeys(items, 'missing')).toEqual([])
  })

  it('enfoca un vecino que sobrevive aunque las claves hayan cambiado de posición', () => {
    expect(neighborAfterRemoval(items, ['a', 'b'])).toBe('c')
    expect(neighborAfterRemoval(items, ['c', 'd'])).toBe('b')
    expect(
      neighborAfterRemoval(
        [items[0], items[2], items[1], items[3]],
        ['a', 'b'],
      ),
    ).toBe('c')
    expect(
      neighborAfterRemoval(
        items,
        items.map((row) => row.clave),
      ),
    ).toBeNull()
    expect(neighborAfterRemoval(items, ['missing'])).toBeNull()
  })
})

it('una bonificada ignora el precio escrito, pero conserva la validación de cantidad', () => {
  expect(
    totalLine({ cantidad: '2', precio: '99.000', isComplimentary: true }),
  ).toBe(0)
  expect(
    totalGeneral([
      { cantidad: '2', precio: '100' },
      { cantidad: '2', precio: '', isComplimentary: true },
    ]),
  ).toEqual({ total: 200, withoutPrice: 0 })
  expect(
    totalLine({ cantidad: 'inválida', precio: '', isComplimentary: true }),
  ).toBeNull()
})
