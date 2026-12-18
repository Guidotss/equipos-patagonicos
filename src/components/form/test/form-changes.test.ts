import { describe, expect, it } from 'vitest'
import { formChanged, formValues, type FormControl } from '../form-changes'

const text = (
  name: string,
  value: string,
  extra: Partial<FormControl> = {},
): FormControl => ({
  tag: 'input',
  type: 'text',
  name,
  id: '',
  value,
  ...extra,
})

function changed(before: FormControl[], after: FormControl[]) {
  return formChanged(formValues(before), formValues(after))
}

describe('formValues y formChanged', () => {
  it('lo mismo no es un cambio; otro valor en un campo sí', () => {
    const before = [text('razon_social', 'Grúas Ñandú S.A.'), text('cuit', '')]
    expect(changed(before, before)).toBe(false)
    expect(
      changed(before, [
        text('razon_social', 'Grúas Ñandú S.A.'),
        text('cuit', '30-71234567-8'),
      ]),
    ).toBe(true)
  })

  it('un campo vacío que aparece o desaparece no es un cambio, uno con valor sí', () => {
    const before = [text('nombre', 'Yanina')]
    expect(changed(before, [...before, text('telefono', '')])).toBe(false)
    expect(changed(before, [...before, text('telefono', '299 555')])).toBe(true)
    expect(changed([...before, text('telefono', '299 555')], before)).toBe(true)
  })

  it('los que repiten name se comparan por orden', () => {
    const before = [text('item', 'Grúa'), text('item', 'Pick up')]
    expect(
      changed(before, [text('item', 'Pick up'), text('item', 'Grúa')]),
    ).toBe(true)
  })

  it('sin name usa el id; sin ninguno de los dos no cuenta', () => {
    const before = [text('', 'Mensual', { id: 'plantilla-nombre' })]
    expect(
      changed(before, [text('', 'Mensual 2', { id: 'plantilla-nombre' })]),
    ).toBe(true)
    expect(changed([text('', 'a')], [text('', 'b')])).toBe(false)
  })

  it('checkbox por su value, radio por el elegido del grupo', () => {
    const checkbox = (value: string, checked: boolean): FormControl => ({
      tag: 'input',
      type: 'checkbox',
      name: 'remitos',
      id: '',
      value,
      checked,
    })
    const radio = (value: string, checked: boolean): FormControl => ({
      tag: 'input',
      type: 'radio',
      name: 'tipo',
      id: '',
      value,
      checked,
    })
    const before = [
      checkbox('R-1', true),
      checkbox('R-2', false),
      radio('factura', true),
      radio('remito', false),
    ]
    expect(changed(before, before)).toBe(false)
    expect(
      changed(before, [
        checkbox('R-1', true),
        checkbox('R-2', true),
        radio('factura', true),
        radio('remito', false),
      ]),
    ).toBe(true)
    expect(
      changed(before, [
        checkbox('R-1', true),
        checkbox('R-2', false),
        radio('factura', false),
        radio('remito', true),
      ]),
    ).toBe(true)
  })

  it('select por sus opciones elegidas y file por los nombres de los archivos', () => {
    const select = (selected: string[]): FormControl => ({
      tag: 'select',
      type: '',
      name: 'equipo',
      id: '',
      value: selected[0] ?? '',
      selected,
    })
    const file = (files: string[]): FormControl => ({
      tag: 'input',
      type: 'file',
      name: 'archivos',
      id: '',
      value: files[0] ?? '',
      files,
    })
    expect(changed([select(['a'])], [select(['b'])])).toBe(true)
    expect(changed([file([])], [file(['remito.pdf'])])).toBe(true)
    expect(changed([file(['remito.pdf'])], [file(['remito.pdf'])])).toBe(false)
  })

  it('no cuentan los botones ni lo marcado con data-ignore-changes', () => {
    const before = [
      text('nombre', 'Thomi'),
      { ...text('enviar', 'Guardar'), type: 'submit' },
      text('mostrar', '', { ignored: true }),
    ]
    expect(
      changed(before, [
        text('nombre', 'Thomi'),
        { ...text('enviar', 'Guardando…'), type: 'submit' },
        text('mostrar', 'sí', { ignored: true }),
      ]),
    ).toBe(false)
  })
})
