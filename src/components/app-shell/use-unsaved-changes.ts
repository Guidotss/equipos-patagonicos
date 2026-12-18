'use client'

import { useEffect, useState, useSyncExternalStore } from 'react'
import { unsavedChanges, type LeaveRequest } from './unsaved-changes'

/**
 * Anota el formulario en el registro de cambios sin guardar mientras `dirty` es verdadero, y lo saca al quedar limpio
 * o al desmontarse. Con alguno anotado, los links y la búsqueda global piden confirmar la salida y cerrar o recargar
 * la pestaña pide confirmación al navegador. `what` completa «Si salís ahora, perdés …» («los cambios del cliente»).
 */
export function useUnsavedChanges(
  dirty: boolean,
  { what }: { what?: string } = {},
) {
  const [key] = useState(() => Symbol('cambios sin guardar'))
  useEffect(() => {
    if (!dirty) return
    return () => unsavedChanges.remove(key)
  }, [dirty, key])
  // Aparte: cambiar el detalle (otro medio de pago cargado) actualiza la fuente sin sacarla del registro.
  useEffect(() => {
    if (dirty) unsavedChanges.set(key, what)
  }, [dirty, what, key])
}

/** El pedido de salida pendiente de confirmar (null si no hay ninguno). */
export function useLeaveRequest(): LeaveRequest | null {
  return useSyncExternalStore(
    unsavedChanges.subscribe,
    unsavedChanges.getLeaveRequest,
    () => null,
  )
}
