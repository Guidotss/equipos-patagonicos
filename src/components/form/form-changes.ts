/**
 * Detector genérico de cambios de un <form>: compara los valores de sus controles con los de una foto anterior.
 * Sirve para los formularios que no llevan la cuenta de sus cambios (los de FormAction y los que usan ActionsForm).
 */

/** Lo que importa de un control para comparar: se arma desde el DOM (readFormControls) o a mano en las pruebas. */
export type FormControl = {
  tag: 'input' | 'select' | 'textarea'
  /** El type del input ('text', 'checkbox', 'file'…); '' en select y textarea. */
  type: string
  name: string
  id: string
  value: string
  checked?: boolean
  /** Las opciones elegidas de un select. */
  selected?: string[]
  /** Los nombres de los archivos elegidos en un input file. */
  files?: string[]
  /** Marcado con data-ignore-changes (p. ej. un filtro o "Mostrar contraseña"): no cuenta como cambio. */
  ignored?: boolean
}

const WITHOUT_VALUE = new Set(['button', 'submit', 'reset', 'image'])

/**
 * Los valores por clave: el name del control (o su id). Los que repiten name se distinguen por su orden
 * (nombre#1, nombre#2), los checkbox por su value y los radio guardan el elegido del grupo. Lo vacío no se guarda:
 * un campo vacío que aparece o desaparece (una sección que se despliega) no es un cambio.
 */
export function formValues(controls: FormControl[]): Map<string, string> {
  const values = new Map<string, string>()
  const repeated = new Map<string, number>()
  for (const control of controls) {
    if (control.ignored || WITHOUT_VALUE.has(control.type)) continue
    const base = control.name || control.id
    if (!base) continue
    let key = base
    let value: string
    if (control.type === 'radio') {
      if (!control.checked) continue
      value = control.value
    } else if (control.type === 'checkbox') {
      key = `${base}=${control.value}`
      value = control.checked ? 'marcado' : ''
    } else {
      const count = (repeated.get(base) ?? 0) + 1
      repeated.set(base, count)
      if (count > 1) key = `${base}#${count}`
      value =
        control.tag === 'select'
          ? (control.selected ?? [control.value]).join('\n')
          : control.type === 'file'
            ? (control.files ?? []).join('\n')
            : control.value
    }
    if (value !== '') values.set(key, value)
  }
  return values
}

export function formChanged(
  before: Map<string, string>,
  after: Map<string, string>,
): boolean {
  if (before.size !== after.size) return true
  for (const [key, value] of before) if (after.get(key) !== value) return true
  return false
}

/** Los controles de un form del DOM, incluidos los deshabilitados (el fieldset se deshabilita mientras guarda). */
export function readFormControls(form: HTMLFormElement): FormControl[] {
  const controls: FormControl[] = []
  for (const element of Array.from(form.elements)) {
    const ignored = element.closest('[data-ignore-changes]') !== null
    if (element instanceof HTMLInputElement)
      controls.push({
        tag: 'input',
        type: element.type,
        name: element.name,
        id: element.id,
        value: element.value,
        checked: element.checked,
        files:
          element.type === 'file'
            ? Array.from(element.files ?? []).map((file) => file.name)
            : undefined,
        ignored,
      })
    else if (element instanceof HTMLSelectElement)
      controls.push({
        tag: 'select',
        type: '',
        name: element.name,
        id: element.id,
        value: element.value,
        selected: Array.from(element.selectedOptions).map(
          (option) => option.value,
        ),
        ignored,
      })
    else if (element instanceof HTMLTextAreaElement)
      controls.push({
        tag: 'textarea',
        type: '',
        name: element.name,
        id: element.id,
        value: element.value,
        ignored,
      })
  }
  return controls
}
