'use client'

import { useState } from 'react'
import { Input } from '@/components/ui/input'
import {
  amountInputText,
  amountInputValue,
  FINANCIAL_AMOUNT,
  type AmountFormat,
} from '@/lib/format/amount-input'
import { cn } from '@/lib/utils'

type AmountInputProps = Omit<
  React.ComponentProps<typeof Input>,
  'value' | 'defaultValue' | 'onChange' | 'type' | 'inputMode'
> & {
  /** El valor del formulario ("12705000.00", "1.950.000,00", ""): se muestra con formato mientras no se escribe. */
  value: string
  onValueChange: (value: string) => void
  /** Cómo se lee el texto y qué recibe el formulario. Por defecto, el decimal de la base. */
  format?: AmountFormat
  /** El «$» delante del importe; se oculta cuando el campo no muestra un importe (por ejemplo «BONIFICADA»). */
  showSymbol?: boolean
}

/** El «$» de un importe pegado («$ 12.705.000,00»): el campo ya lo muestra aparte. */
const PASTED_SYMBOL = /^\s*\$\s*/

/**
 * Campo de importe en pesos: «$ 12.705.000,00», con números tabulares. Mientras se escribe se ve el texto tal cual
 * (reformatear en cada tecla movería el cursor); al salir vuelve al formato completo. El «$» es decorativo: el nombre
 * accesible es el de la etiqueta. `className` (el campo) va después del relleno que deja lugar al «$»: un `px-*` o
 * `pl-*` ahí lo reemplaza.
 */
export function AmountInput({
  value,
  onValueChange,
  format = FINANCIAL_AMOUNT,
  showSymbol = true,
  className,
  onBlur,
  ...props
}: AmountInputProps) {
  // Se pasa a «escribiendo» con la primera tecla y no al enfocar: si el texto cambiara al entrar con Tab, React
  // reasignaría el valor, se perdería la selección del navegador y lo tipeado se agregaría en vez de reemplazarlo.
  // `origin` es el valor de antes de la primera tecla: cada tecla se compara con él y no con la anterior, así que
  // escribir de nuevo el mismo importe devuelve exactamente el valor de origen.
  const [draft, setDraft] = useState<{ text: string; origin: string } | null>(
    null,
  )
  return (
    <div className="relative min-w-0">
      <Input
        {...props}
        type="text"
        inputMode="decimal"
        autoComplete="off"
        value={draft?.text ?? amountInputText(value, format)}
        onChange={(event) => {
          const text = event.target.value.replace(PASTED_SYMBOL, '')
          const origin = draft?.origin ?? value
          setDraft({ text, origin })
          onValueChange(amountInputValue(text, origin, format))
        }}
        onBlur={(event) => {
          setDraft(null)
          onBlur?.(event)
        }}
        className={cn('peer tabular-nums', showSymbol && 'pl-6', className)}
      />
      {showSymbol ? (
        // data-slot: un contenedor que deja legibles sus campos deshabilitados (`[&_:disabled]:opacity-100!`) tiene
        // que hacer lo mismo con el «$», que se atenúa por su cuenta.
        <span
          aria-hidden
          data-slot="amount-symbol"
          className="pointer-events-none absolute inset-y-0 left-2.5 flex items-center text-base text-muted-foreground select-none peer-disabled:opacity-50 md:text-sm"
        >
          $
        </span>
      ) : null}
    </div>
  )
}
