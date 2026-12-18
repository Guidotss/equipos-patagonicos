'use client'

import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { updateFollowUp } from '@/app/(app)/cotizaciones/specials-actions'
import { Field } from '@/components/form/field'
import { Card } from '@/components/form/card'
import { useUnsavedChanges } from '@/components/app-shell/use-unsaved-changes'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { FOLLOW_UP_ANCHOR } from '@/lib/home/model'

/**
 * Notas internas y próxima actualización de tarifa de una cotización aprobada, rechazada, cargada o directa. La cola
 * «Actualización de tarifa» de Inicio llega con `#seguimiento-interno`: la tarjeta baja hasta el campo de la fecha y
 * lo enfoca. Con las notas o la fecha cambiadas sin guardar, salir pregunta antes (¿Salir sin guardar?).
 */
export function FollowUp({
  id,
  version,
  notas,
  fecha,
}: {
  id: string
  version: string
  notas: string
  fecha: string | null
}) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  // Controlados y comparados con lo guardado: con cambios, salir pregunta antes (¿Salir sin guardar?). La tarjeta se
  // vuelve a montar con la versión nueva después de guardar (key), y mientras tanto lo enviado pasa a ser lo guardado.
  const [saved, setSaved] = useState({ notes: notas, date: fecha ?? '' })
  const [notes, setNotes] = useState(saved.notes)
  const [date, setDate] = useState(saved.date)
  useUnsavedChanges(notes !== saved.notes || date !== saved.date, {
    what: 'los cambios del seguimiento',
  })
  const dateField = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (window.location.hash !== `#${FOLLOW_UP_ANCHOR}`) return
    const field = dateField.current
    if (!field) return
    field.scrollIntoView({ block: 'center' })
    field.focus({ preventScroll: true })
    // El hash ya cumplió: sin él, la tarjeta que se vuelve a montar después de guardar no vuelve a mover el foco.
    window.history.replaceState(
      window.history.state,
      '',
      `${window.location.pathname}${window.location.search}`,
    )
  }, [])

  return (
    // La barra de migas queda fija arriba: el margen evita que tape el título al bajar con el hash.
    <div id={FOLLOW_UP_ANCHOR} className="scroll-mt-20">
      <Card
        titulo="Seguimiento interno"
        descripcion="Las notas y la próxima actualización no modifican el PDF aprobado."
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault()
            if (busy) return
            const sent = { notes, date }
            setBusy(true)
            setMessage('')
            try {
              const r = await updateFollowUp(id, version, sent.notes, sent.date)
              if (!r.ok) setMessage(r.message)
              else {
                setSaved(sent)
                toast.success(r.message)
                router.refresh()
              }
            } catch {
              setMessage('No se pudo guardar. Probá nuevamente.')
            } finally {
              setBusy(false)
            }
          }}
          className="flex flex-col gap-4"
        >
          <Field id="seguimiento-notas" label="Notas internas">
            <Textarea
              id="seguimiento-notas"
              name="notas"
              maxLength={2000}
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              disabled={busy}
            />
          </Field>
          <Field id="seguimiento-fecha" label="Próxima actualización de tarifa">
            <Input
              ref={dateField}
              id="seguimiento-fecha"
              type="date"
              name="fecha"
              value={date}
              onChange={(event) => setDate(event.target.value)}
              disabled={busy}
              className="max-w-64"
            />
          </Field>
          {message ? (
            <p role="alert" className="text-sm text-destructive">
              {message}
            </p>
          ) : null}
          <Button
            type="submit"
            variant="outline"
            disabled={busy}
            className="self-start"
          >
            {busy ? 'Guardando…' : 'Guardar seguimiento'}
          </Button>
        </form>
      </Card>
    </div>
  )
}
