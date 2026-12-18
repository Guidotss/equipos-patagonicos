'use client'

import { Eye, EyeOff } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useId, useLayoutEffect, useRef, useState, useTransition } from 'react'
import { toast } from 'sonner'
import { dismissHomeItem, restoreHomeItem } from '@/app/(app)/actions'
import { InlineConfirmation } from '@/components/form/confirmation-inline'
import { Field } from '@/components/form/field'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  dismissConfirmationDetail,
  dismissedMessage,
  QUEUES_HOME,
  restoredMessage,
  type DismissibleQueue,
} from '@/lib/home/model'

/** La acción principal de cada fila («Omitir» o «Volver a mostrar»): adónde va el foco cuando otra fila desaparece. */
const ROW_ACTION = '[data-row-action]'

/**
 * Prepara el foco para cuando la fila salga de la lista: la misma acción de la fila siguiente (o de la anterior, si
 * era la última) y, si no queda ninguna, el título de la cola. Se calcula antes de llamar a la acción porque, cuando
 * vuelve, la fila ya puede no estar en la página.
 */
function focusAfterRemoval(from: HTMLElement | null, headingId: string) {
  const row = from?.closest('li')
  const list = row?.parentElement
  const position = row && list ? Array.from(list.children).indexOf(row) : -1
  const sibling = row?.nextElementSibling ?? row?.previousElementSibling
  const rowAction = (item: Element | undefined) =>
    item?.querySelector<HTMLElement>(ROW_ACTION) ??
    item?.querySelector<HTMLElement>('a[href]') ??
    null
  const focus = (target: HTMLElement | null) =>
    (target ?? document.getElementById(headingId))?.focus()
  return () => {
    const target = sibling?.isConnected ? rowAction(sibling) : null
    focus(target)
    // La cola llega actualizada con la respuesta y puede sacar también la fila que recibió el foco (otra persona la
    // resolvió mientras tanto). Si el foco se pierde con ella, pasa a la fila que quedó en ese lugar o al título.
    const section = document.getElementById(headingId)?.closest('section')
    if (!target || !list || !section) return
    const observer = new MutationObserver(() => {
      if (target.isConnected) return
      observer.disconnect()
      const active = document.activeElement
      if (active && active !== document.body) return
      const rows = list.isConnected
        ? Array.from(list.children).filter((item) => item !== row)
        : []
      focus(rowAction(rows[Math.min(position, rows.length - 1)]))
    })
    observer.observe(section, { childList: true, subtree: true })
    window.setTimeout(() => observer.disconnect(), 5000)
  }
}

async function undoDismissal(
  queue: DismissibleQueue,
  itemId: string,
  label: string,
) {
  try {
    const result = await restoreHomeItem({ queue, itemId })
    if (!result.ok) toast.error(result.message)
    else toast.success(restoredMessage(label, queue, result.datos.changed))
  } catch {
    toast.error('No se pudo volver a mostrar. Reintentá desde Omitidos.')
  }
}

/**
 * «Omitir» de un pendiente, con las demás acciones de la fila (`children`) a la derecha. Pide confirmación en el
 * lugar con un motivo opcional; al confirmar, el pendiente deja de verse para todo el personal.
 */
export function DismissItem({
  queue,
  itemId,
  label,
  headingId,
  children,
}: {
  queue: DismissibleQueue
  itemId: string
  /** Cómo se nombra el pendiente, por ejemplo «N° 112779» (ver `pendingLabel`). */
  label: string
  /** Título de la cola, que recibe el foco si no queda otra fila. */
  headingId: string
  children?: React.ReactNode
}) {
  const router = useRouter()
  const reasonId = `${useId()}-motivo`
  const titulo = QUEUES_HOME[queue].titulo
  const [confirming, setConfirming] = useState(false)
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const [pending, startTransition] = useTransition()
  const submitting = useRef(false)
  const container = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const restoreFocus = useRef(false)

  useLayoutEffect(() => {
    if (restoreFocus.current && !confirming && button.current) {
      button.current.focus()
      restoreFocus.current = false
    }
  }, [confirming])

  function cancel() {
    restoreFocus.current = true
    setConfirming(false)
    setError('')
  }

  function dismiss() {
    if (submitting.current) return
    submitting.current = true
    setError('')
    const moveFocus = focusAfterRemoval(container.current, headingId)
    startTransition(async () => {
      try {
        const result = await dismissHomeItem({ queue, itemId, reason })
        if (!result.ok) {
          setError(result.message)
          // Si otra persona ya lo resolvió (cargó la OC, lo facturó), la cola se pone al día sin recargar a mano.
          router.refresh()
          return
        }
        const message = dismissedMessage(label, queue, result.datos.changed)
        if (result.datos.changed)
          toast.success(message, {
            action: {
              label: 'Deshacer',
              onClick: () => void undoDismissal(queue, itemId, label),
            },
            duration: 10_000,
          })
        else toast.info(message)
        moveFocus()
        // Se cierra junto con la cola actualizada, sin mostrar la fila de nuevo mientras desaparece.
        startTransition(() => {
          setConfirming(false)
          setReason('')
        })
      } catch {
        setError('No se pudo omitir. Reintentá.')
      } finally {
        submitting.current = false
      }
    })
  }

  return (
    <div ref={container} className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        {!confirming ? (
          <Button
            ref={button}
            type="button"
            variant="ghost"
            size="sm"
            data-row-action
            // El nombre identifica la fila y la cola (un presupuesto puede estar en Falta OC y en Actualización) sin
            // repetir su número como texto en la página.
            aria-label={`Omitir ${label} de ${titulo}`}
            className="-ml-2.5 text-muted-foreground"
            onClick={() => setConfirming(true)}
          >
            <EyeOff data-icon="inline-start" aria-hidden />
            Omitir
          </Button>
        ) : null}
        {children ? (
          <div className="ml-auto flex flex-wrap justify-end gap-x-4 gap-y-2 text-sm font-medium">
            {children}
          </div>
        ) : null}
      </div>
      {confirming ? (
        <InlineConfirmation
          pregunta={`¿Omitir ${label} de ${titulo}?`}
          detail={dismissConfirmationDetail(queue)}
          textConfirm="Omitir"
          textPending="Omitiendo…"
          tone="neutro"
          pendiente={pending}
          onConfirm={dismiss}
          onCancelar={cancel}
          className="px-3"
        >
          <Field id={reasonId} label="Motivo (opcional)" className="basis-full">
            <Input
              id={reasonId}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              onKeyDown={(event) => {
                if (event.key !== 'Enter') return
                event.preventDefault()
                dismiss()
              }}
              maxLength={500}
              autoComplete="off"
              disabled={pending}
            />
          </Field>
        </InlineConfirmation>
      ) : null}
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  )
}

/** «Volver a mostrar» de un omitido: vuelve a su cola para todo el personal. */
export function RestoreItem({
  queue,
  itemId,
  label,
  headingId,
}: {
  queue: DismissibleQueue
  itemId: string
  label: string
  headingId: string
}) {
  const [error, setError] = useState('')
  const [pending, startTransition] = useTransition()
  const submitting = useRef(false)
  const button = useRef<HTMLButtonElement>(null)
  const refocus = useRef(false)

  // Deshabilitado mientras guarda, el botón pierde el foco: si falla, se lo devuelve.
  useLayoutEffect(() => {
    if (!pending && refocus.current) {
      refocus.current = false
      button.current?.focus()
    }
  }, [pending])

  function restore() {
    if (submitting.current) return
    submitting.current = true
    setError('')
    const moveFocus = focusAfterRemoval(button.current, headingId)
    startTransition(async () => {
      try {
        const result = await restoreHomeItem({ queue, itemId })
        if (!result.ok) {
          refocus.current = true
          setError(result.message)
          return
        }
        toast.success(restoredMessage(label, queue, result.datos.changed))
        moveFocus()
      } catch {
        refocus.current = true
        setError('No se pudo volver a mostrar. Reintentá.')
      } finally {
        submitting.current = false
      }
    })
  }

  return (
    <div className="flex shrink-0 flex-col items-start gap-1 sm:items-end">
      <Button
        ref={button}
        type="button"
        variant="outline"
        size="sm"
        data-row-action
        aria-label={`${pending ? 'Mostrando' : 'Volver a mostrar'} ${label}`}
        disabled={pending}
        onClick={restore}
      >
        <Eye data-icon="inline-start" aria-hidden />
        {pending ? 'Mostrando…' : 'Volver a mostrar'}
      </Button>
      {error ? (
        <p role="alert" className="max-w-xs text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  )
}
