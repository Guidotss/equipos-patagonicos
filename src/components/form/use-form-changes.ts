'use client'

import { useEffect, useRef, type RefObject } from 'react'
import { unsavedChanges } from '@/components/app-shell/unsaved-changes'
import type { StatusForm } from '@/lib/forms'
import { formChanged, formValues, readFormControls } from './form-changes'

/**
 * Anota en el registro de cambios sin guardar el <form> que contiene a `anchor` mientras sus valores difieran de la
 * foto de referencia. La foto se toma al montar y se vuelve a tomar cuando el usuario empieza a interactuar con el
 * formulario limpio (absorbe lo que la página cargó sola) y después de cada guardado exitoso de FormAction (`result`).
 *
 * Mira input y change (tipeo, selects, archivos) y, un instante después, cada clic o tecla: los controles que cambian
 * por estado de React (una opción elegida en un popover, una fila agregada) se ven recién después del render.
 */
export function useFormChanges(
  anchor: RefObject<HTMLElement | null>,
  {
    enabled = true,
    what,
    result,
  }: { enabled?: boolean; what?: string; result?: StatusForm | null } = {},
) {
  const tracker = useRef<{ saved: () => void; check: () => void } | null>(null)
  const lost = useRef(what)

  useEffect(() => {
    lost.current = what
    if (tracker.current) tracker.current.check()
  }, [what])

  useEffect(() => {
    const form = anchor.current?.closest('form')
    if (!enabled || !form) return
    const key = Symbol('cambios sin guardar del formulario')
    const read = () => formValues(readFormControls(form))
    let baseline = read()
    let dirty = false
    let timer: ReturnType<typeof setTimeout> | undefined

    function check() {
      const next = formChanged(baseline, read())
      if (next) unsavedChanges.set(key, lost.current)
      else if (dirty) unsavedChanges.remove(key)
      dirty = next
    }
    function checkLater() {
      clearTimeout(timer)
      timer = setTimeout(check, 0)
    }
    function checkNowAndLater() {
      check()
      checkLater()
    }
    function rebaseIfClean() {
      if (!dirty) baseline = read()
    }

    tracker.current = {
      saved() {
        baseline = read()
        check()
      },
      check,
    }
    const listeners: [string, () => void][] = [
      ['focusin', rebaseIfClean],
      ['pointerdown', rebaseIfClean],
      ['keydown', rebaseIfClean],
      ['input', checkNowAndLater],
      ['change', checkNowAndLater],
      ['reset', checkLater],
      ['click', checkLater],
      ['keyup', checkLater],
    ]
    // En el documento y en captura: también cuentan los popovers (van en un portal, fuera del form) y nadie los frena.
    for (const [type, listener] of listeners)
      document.addEventListener(type, listener, true)
    return () => {
      for (const [type, listener] of listeners)
        document.removeEventListener(type, listener, true)
      clearTimeout(timer)
      tracker.current = null
      unsavedChanges.remove(key)
    }
  }, [anchor, enabled])

  // Después de cada respuesta de FormAction: si guardó, lo que hay pasa a ser la referencia; si no, se compara de
  // nuevo (React resetea el form y vuelve a mostrar lo enviado, que sigue sin guardar).
  useEffect(() => {
    if (!result) return
    if (result.ok) tracker.current?.saved()
    else tracker.current?.check()
  }, [result])
}
