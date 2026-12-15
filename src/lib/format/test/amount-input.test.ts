import { describe, expect, it } from 'vitest'
import {
  amountInputText,
  amountInputValue,
  FINANCIAL_AMOUNT,
} from '.././amount-input'

describe('amountInputText: el importe fuera de foco', () => {
  it('muestra el decimal de la base con miles y dos decimales, sin «$»', () => {
    expect(amountInputText('12705000.00')).toBe('12.705.000,00')
    expect(amountInputText('12705000')).toBe('12.705.000,00')
    expect(amountInputText('100.5')).toBe('100,50')
    expect(amountInputText('0.00')).toBe('0,00')
    expect(amountInputText('999999999999.99')).toBe('999.999.999.999,99')
  })

  it('normaliza lo escrito al estilo argentino o pegado con «$»', () => {
    expect(amountInputText('12.705.000,00')).toBe('12.705.000,00')
    expect(amountInputText('12.705.000')).toBe('12.705.000,00')
    expect(amountInputText('1.000,5')).toBe('1.000,50')
    expect(amountInputText('$ 12.705.000,00')).toBe('12.705.000,00')
    expect(amountInputText(' 1000 ')).toBe('1.000,00')
  })

  it('deja tal cual lo que no es un importe', () => {
    expect(amountInputText('')).toBe('')
    expect(amountInputText('abc')).toBe('abc')
    expect(amountInputText('1.000,')).toBe('1.000,')
    expect(amountInputText('-100')).toBe('-100')
    expect(amountInputText('1,234')).toBe('1,234')
    expect(amountInputText('1000000000000')).toBe('1000000000000')
  })
})

describe('amountInputValue: lo que recibe el formulario', () => {
  it('emite el decimal de la base para lo escrito o pegado en cualquier formato', () => {
    expect(amountInputValue('12705000.00', '')).toBe('12705000.00')
    expect(amountInputValue('12.705.000,00', '')).toBe('12705000.00')
    expect(amountInputValue('$ 12.705.000,00', '')).toBe('12705000.00')
    expect(amountInputValue('12705000', '')).toBe('12705000.00')
    expect(amountInputValue('1.000', '')).toBe('1000.00')
    expect(amountInputValue('2.5', '')).toBe('2.50')
    expect(amountInputValue('1,5', '')).toBe('1.50')
  })

  it('pasa tal cual el texto que no es un importe, para que lo marque la validación', () => {
    expect(amountInputValue('abc', '100.00')).toBe('abc')
    expect(amountInputValue('1.000,', '100.00')).toBe('1.000,')
    expect(amountInputValue('-5', '')).toBe('-5')
    expect(amountInputValue('1000000000000', '')).toBe('1000000000000')
  })

  it('vacío sigue vacío', () => {
    expect(amountInputValue('', '100.00')).toBe('')
    expect(amountInputValue('   ', '100.00')).toBe('')
  })

  it('conserva el valor de origen si lo escrito vale lo mismo', () => {
    // El formulario de documentos arranca con "1.210.000,00" y el decimal de la base trae "100.00".
    expect(amountInputValue('1210000', '1.210.000,00')).toBe('1.210.000,00')
    expect(amountInputValue('100,00', '100.00')).toBe('100.00')
    expect(amountInputValue('100', '100')).toBe('100')
    expect(amountInputValue('101', '100.00')).toBe('101.00')
  })

  it('tipear letra por letra el mismo importe vuelve exactamente al valor de origen', () => {
    // Cada tecla se compara con el valor de antes de empezar a escribir, no con el que dejó la tecla anterior.
    for (const [origin, typed] of [
      ['1.210.000,00', '1210000'],
      ['100,00', '100,00'],
      ['100.00', '100'],
    ]) {
      const steps = [...typed].map((_, index) =>
        amountInputValue(typed.slice(0, index + 1), origin),
      )
      expect(steps.at(-1)).toBe(origin)
    }
    expect(amountInputValue('1', '1.210.000,00')).toBe('1.00')
    expect(amountInputValue('100,', '100,00')).toBe('100,')
  })

  it('lee los puntos fuera de lugar que deja borrar o agregar una cifra en el medio', () => {
    // Borrar el «1» de «210» en «15.210.000,00» o agregar una cifra: los puntos solo pueden ser de miles.
    expect(amountInputValue('15.20.000,00', '')).toBe('1520000.00')
    expect(amountInputValue('1.2105.000,00', '')).toBe('12105000.00')
    expect(amountInputValue('$ 15.20.000,00', '')).toBe('1520000.00')
    expect(amountInputValue('1.21.000', '')).toBe('121000.00')
    expect(amountInputValue('15.20.000,00', '1520000.00')).toBe('1520000.00')
    // Un solo punto sin coma sigue como siempre, y lo que no cierra con los puntos fuera tampoco se inventa.
    expect(amountInputValue('2.5', '')).toBe('2.50')
    expect(amountInputValue('1.21000', '')).toBe('1.21000')
    expect(amountInputValue('1,210.50', '')).toBe('1,210.50')
    expect(amountInputValue('1.000,', '')).toBe('1.000,')
  })

  it('lo emitido se vuelve a mostrar igual que lo escrito', () => {
    for (const text of ['12.705.000,00', '12705000', '$ 1.000,5', '0,01']) {
      const value = amountInputValue(text, '')
      expect(amountInputText(value)).toBe(FINANCIAL_AMOUNT.display(text))
    }
  })
})
