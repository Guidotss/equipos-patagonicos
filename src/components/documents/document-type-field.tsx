'use client'

import Link from 'next/link'
import { useCallback, useId, useLayoutEffect, useRef, useState } from 'react'
import {
  Banknote,
  Check,
  ClipboardCheck,
  ReceiptText,
  Truck,
  type LucideIcon,
} from 'lucide-react'
import { InlineConfirmation } from '@/components/form/confirmation-inline'
import { Field } from '@/components/form/field'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { DOCUMENT_TYPES, type DocumentType } from '@/lib/documents/schemas'
import type { Document, DocumentContext } from '@/lib/documents/screens'
import { cn } from '@/lib/utils'

import type { DocumentFormValues } from './document-form-model'
import {
  documentTypeBlockedTitle,
  documentTypeChangeBlock,
  type BlockPart,
  documentTypeChangeQuestion,
  documentTypeChangeSummary,
  documentTypeNoun,
  isDocumentType,
  typeChangeNeedsReason,
} from './document-type-change'
import { useDocumentHeadingSync } from './document-type-heading'
import type { DocumentFinanceState } from './use-document-finance'

export const DOCUMENT_TYPE_ICONS: Record<DocumentType, LucideIcon> = {
  orden_compra: ClipboardCheck,
  remito: Truck,
  factura: ReceiptText,
  orden_pago: Banknote,
}

const DOCUMENT_TYPE_VALUES = Object.keys(DOCUMENT_TYPES) as DocumentType[]

/**
 * La ficha elegida no depende de un gris apenas distinto: borde, fondo y texto azules, y una tilde (DOC-5). El fondo es
 * opaco (azul mezclado con el fondo) para que no se ensucie sobre el ámbar de la confirmación.
 */
const SELECTED_CHIP =
  'data-[state=on]:border-primary data-[state=on]:bg-[color-mix(in_oklab,var(--color-primary)_10%,var(--color-background))] data-[state=on]:text-primary data-[state=on]:hover:bg-[color-mix(in_oklab,var(--color-primary)_16%,var(--color-background))] data-[state=on]:hover:text-primary'

/** Fichas de tipo: en un alta eligen el tipo con un clic; en la confirmación de «Cambiar tipo», el tipo nuevo. */
export function DocumentTypeChips({
  id,
  value,
  onValueChange,
  types = DOCUMENT_TYPE_VALUES,
  disabled,
  label,
  compact = false,
  className,
  ...aria
}: {
  id?: string
  value: string
  onValueChange: (type: DocumentType) => void
  types?: DocumentType[]
  disabled?: boolean
  label: string
  /** Una línea por ficha (ícono y nombre), para la confirmación. */
  compact?: boolean
  className?: string
  /** Los pone `Field` (ayuda o error del campo). */
  'aria-describedby'?: string
  'aria-invalid'?: boolean
}) {
  return (
    <ToggleGroup
      id={id}
      type="single"
      value={value}
      onValueChange={(next) => {
        if (isDocumentType(next)) onValueChange(next)
      }}
      variant="outline"
      className={cn('grid w-full gap-2', className)}
      disabled={disabled}
      aria-label={label}
      {...aria}
    >
      {types.map((type) => {
        const Icon = DOCUMENT_TYPE_ICONS[type]
        return (
          <ToggleGroupItem
            key={type}
            value={type}
            className={cn(
              'relative',
              compact
                ? // En el celular, 44 px como «Cancelar» y «Pasar a …» del mismo bloque (Button).
                  'h-10 justify-start gap-2 bg-background px-3 text-sm max-md:h-11'
                : 'h-17 flex-col gap-1 text-xs',
              SELECTED_CHIP,
            )}
          >
            <Icon aria-hidden className={compact ? 'size-4' : 'size-5'} />
            {DOCUMENT_TYPES[type]}
            {compact ? (
              <Check
                aria-hidden
                className="ml-auto hidden size-4 group-data-[state=on]/toggle:block"
              />
            ) : (
              <span
                aria-hidden
                className="absolute top-1.5 right-1.5 hidden size-4 place-items-center rounded-full bg-primary text-primary-foreground group-data-[state=on]/toggle:grid"
              >
                <Check className="size-3" strokeWidth={3} />
              </span>
            )}
          </ToggleGroupItem>
        )
      })}
    </ToggleGroup>
  )
}

/**
 * Tipo de un documento ya guardado (DOC-4): se muestra como dato y no cambia con un clic. «Cambiar tipo» abre una
 * confirmación en el lugar con lo que se quita, o explica de entrada por qué no se puede (los mismos vínculos que
 * frena la base). Confirmado, el formulario pasa al tipo nuevo y «Volver a …» lo deshace hasta guardar.
 */
export function SavedDocumentType({
  document,
  values,
  changeField,
  context,
  finance,
  deliveryNotes,
  selectedBudgetIds,
  error,
}: {
  document: Document
  values: DocumentFormValues
  changeField: (field: keyof DocumentFormValues, value: string) => void
  context: DocumentContext
  finance: Pick<
    DocumentFinanceState,
    'persistedSnapshot' | 'reason' | 'setReason'
  >
  deliveryNotes: string[]
  selectedBudgetIds: string[]
  error?: string
}) {
  useDocumentHeadingSync(values.tipo, values.tipo_comprobante)
  const savedType = document.tipo as DocumentType
  const type = isDocumentType(values.tipo) ? values.tipo : savedType
  const changed = type !== savedType
  const needsReason = typeChangeNeedsReason(savedType)
  const [step, setStep] = useState<'idle' | 'confirming' | 'blocked'>('idle')
  const [blockReason, setBlockReason] = useState<BlockPart[]>([])
  const [target, setTarget] = useState<DocumentType | null>(null)
  const [reason, setReason] = useState('')
  const reasonBeforeChange = useRef('')
  const action = useRef<HTMLButtonElement>(null)
  const summary = useRef<HTMLDivElement>(null)
  const pendingFocus = useRef<'action' | 'summary' | null>(null)
  const reasonId = useId()

  // Al cerrar la confirmación o deshacer, el foco vuelve a la acción; al confirmar, al tipo nuevo.
  useLayoutEffect(() => {
    if (step !== 'idle' || !pendingFocus.current) return
    ;(pendingFocus.current === 'summary' ? summary : action).current?.focus()
    pendingFocus.current = null
  }, [step, changed])

  function open() {
    const block = documentTypeChangeBlock(
      document,
      context,
      finance.persistedSnapshot,
    )
    if (block) {
      setBlockReason(block)
      setStep('blocked')
      return
    }
    setTarget(null)
    setReason(finance.reason)
    setStep('confirming')
  }
  function close() {
    pendingFocus.current = 'action'
    setStep('idle')
  }
  const canConfirm = Boolean(target) && (!needsReason || reason.trim() !== '')
  function confirm() {
    if (!target || !canConfirm) return
    reasonBeforeChange.current = finance.reason
    if (needsReason) finance.setReason(reason)
    changeField('tipo', target)
    pendingFocus.current = 'summary'
    setStep('idle')
  }
  function undo() {
    changeField('tipo', savedType)
    if (needsReason) finance.setReason(reasonBeforeChange.current)
    pendingFocus.current = 'action'
  }

  const Icon = DOCUMENT_TYPE_ICONS[type]
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-lg border border-primary/30 bg-primary/5 px-4 py-3">
        <div
          ref={summary}
          tabIndex={-1}
          className="flex min-w-0 flex-1 basis-56 items-center gap-3 outline-none"
        >
          <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
            <Icon aria-hidden className="size-5" />
          </span>
          <div className="min-w-0">
            <p className="font-semibold" data-testid="tipo-documento-guardado">
              {DOCUMENT_TYPES[type]}
            </p>
            {changed ? (
              <p className="text-sm text-muted-foreground">
                Guardado como {documentTypeNoun(savedType)}. El cambio se aplica
                al guardar.
              </p>
            ) : null}
          </div>
        </div>
        {step === 'idle' ? (
          <Button
            ref={action}
            type="button"
            variant="outline"
            className="ml-auto"
            onClick={changed ? undo : open}
          >
            {changed
              ? `Volver a ${documentTypeNoun(savedType)}`
              : 'Cambiar tipo'}
          </Button>
        ) : null}
      </div>
      {error ? <p className="text-sm text-destructive">{error}</p> : null}
      {step === 'confirming' ? (
        <InlineConfirmation
          pregunta={documentTypeChangeQuestion(savedType)}
          detail={documentTypeChangeSummary({
            from: savedType,
            to: target,
            markedDeliveryNotes: deliveryNotes.length > 0,
            hasBudgets: selectedBudgetIds.length > 0,
          })}
          textConfirm={
            target ? `Pasar a ${documentTypeNoun(target)}` : 'Pasar a otro tipo'
          }
          confirmDeshabilitado={!canConfirm}
          onConfirm={confirm}
          onCancelar={close}
        >
          <div className="w-full space-y-3">
            <DocumentTypeChips
              value={target ?? ''}
              onValueChange={setTarget}
              types={DOCUMENT_TYPE_VALUES.filter((item) => item !== savedType)}
              label="Tipo nuevo"
              compact
              className="sm:grid-cols-3"
            />
            {needsReason ? (
              <Field
                id={reasonId}
                label="Motivo del cambio"
                help="Queda en el historial de la factura."
              >
                <Input
                  id={reasonId}
                  value={reason}
                  maxLength={2000}
                  // Sin required: está dentro del form del documento y frenaría «Guardar cambios» con la
                  // confirmación abierta. «Pasar a …» queda deshabilitado mientras falte (canConfirm).
                  aria-required
                  className="bg-background"
                  onChange={(event) => setReason(event.target.value)}
                  onKeyDown={(event) => {
                    // Enter no envía el formulario del documento: confirma el cambio.
                    if (event.key !== 'Enter') return
                    event.preventDefault()
                    confirm()
                  }}
                />
              </Field>
            ) : null}
          </div>
        </InlineConfirmation>
      ) : null}
      {step === 'blocked' ? (
        <TypeChangeBlocked
          title={documentTypeBlockedTitle(savedType)}
          detail={blockReason}
          onClose={close}
        />
      ) : null}
    </div>
  )
}

/** Mismo lugar y tono que la confirmación, pero sin nada que confirmar: explica qué resolver antes. */
function TypeChangeBlocked({
  title,
  detail,
  onClose,
}: {
  title: string
  detail: BlockPart[]
  onClose: () => void
}) {
  const id = useId()
  const focus = useCallback(
    (button: HTMLButtonElement | null) => button?.focus(),
    [],
  )
  return (
    <div
      role="group"
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-detail`}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return
        event.stopPropagation()
        onClose()
      }}
      className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm"
    >
      <div className="min-w-0 flex-1 basis-64 space-y-0.5">
        <p id={`${id}-title`} className="font-medium">
          {title}
        </p>
        <p id={`${id}-detail`} className="text-muted-foreground">
          {detail.map((part, index) =>
            typeof part === 'string' ? (
              part
            ) : part.href ? (
              // El documento donde hay que corregir, sin cortar el número en el guion.
              <Link
                key={index}
                href={part.href}
                className="font-medium whitespace-nowrap text-primary underline underline-offset-2"
              >
                {part.number}
              </Link>
            ) : (
              <span key={index} className="whitespace-nowrap">
                {part.number}
              </span>
            ),
          )}
        </p>
      </div>
      <Button
        ref={focus}
        type="button"
        variant="outline"
        className="ml-auto"
        onClick={onClose}
      >
        Entendido
      </Button>
    </div>
  )
}
