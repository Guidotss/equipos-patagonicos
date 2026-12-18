'use client'

import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type Dispatch,
  type SetStateAction,
} from 'react'
import { BarCrumbs, type Crumb } from '@/components/app-shell/header'
import { HeaderForm } from '@/components/form/structure-form'

import {
  documentHeadingNumber,
  documentHeadingTitle,
} from './document-type-change'

type Heading = { type: string; invoiceType: string | null }

const DocumentHeadingContext = createContext<{
  heading: Heading
  setHeading: Dispatch<SetStateAction<Heading>>
} | null>(null)

/**
 * El H1 y la última miga de /documentos/[id] siguen al tipo del formulario: si se cambia el tipo antes de guardar,
 * el encabezado ya no dice «Factura» de un documento que se está pasando a remito (DOC-4).
 */
export function DocumentHeadingProvider({
  type,
  invoiceType,
  children,
}: Heading & { children: React.ReactNode }) {
  const [heading, setHeading] = useState<Heading>({ type, invoiceType })
  const value = useMemo(() => ({ heading, setHeading }), [heading])
  return (
    <DocumentHeadingContext.Provider value={value}>
      {children}
    </DocumentHeadingContext.Provider>
  )
}

function useHeading(fallback: Heading) {
  return useContext(DocumentHeadingContext)?.heading ?? fallback
}

export function DocumentHeadingTitle({
  type,
  invoiceType,
  number,
}: Heading & { number: string }) {
  const heading = useHeading({ type, invoiceType })
  return <HeaderForm titulo={documentHeadingTitle({ ...heading, number })} />
}

export function DocumentHeadingCrumbs({
  crumbs,
  type,
  invoiceType,
  number,
}: Heading & { crumbs: Crumb[]; number: string }) {
  const heading = useHeading({ type, invoiceType })
  return (
    <BarCrumbs
      crumbs={[
        ...crumbs,
        { texto: documentHeadingNumber({ ...heading, number }) },
      ]}
    />
  )
}

/** Lo llama el formulario con el tipo y el comprobante que se están editando; fuera de la página del documento no hace nada. */
export function useDocumentHeadingSync(type: string, invoiceType: string) {
  const setHeading = useContext(DocumentHeadingContext)?.setHeading
  useEffect(() => {
    if (!setHeading || !type) return
    const next = {
      type,
      invoiceType: type === 'factura' ? invoiceType || null : null,
    }
    setHeading((previous) =>
      previous.type === next.type && previous.invoiceType === next.invoiceType
        ? previous
        : next,
    )
  }, [setHeading, type, invoiceType])
}
