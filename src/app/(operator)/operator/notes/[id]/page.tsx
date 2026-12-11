import { notFound } from 'next/navigation'
import { requireCraneOperator } from '@/lib/auth'
import { isUuid } from '@/lib/validation'
import { createClient } from '@/lib/supabase/server'
import { getCraneDeliveryNote } from '@/lib/crane-operators/queries'
import { NoteDetail } from '@/components/crane-operators/note-detail'
import { NoteStatus } from '@/components/crane-operators/note-status'
import { HeaderForm } from '@/components/form/structure-form'
import { BarCrumbs } from '@/components/app-shell/header'

export default async function OperatorNotePage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const user = await requireCraneOperator()
  const { id } = await params
  if (!isUuid(id)) notFound()
  const note = await getCraneDeliveryNote(await createClient(), id)
  if (!note || note.operatorId !== user.id) notFound()
  return (
    <>
      <BarCrumbs
        root={{ texto: 'Mis remitos', href: '/operator' }}
        crumbs={[
          {
            texto: note.number ? `Remito ${note.number}` : 'Remito sin número',
          },
        ]}
        variant="inline"
      />
      <HeaderForm
        titulo={note.number ? `Remito ${note.number}` : 'Remito sin número'}
        estado={<NoteStatus status={note.status} />}
      />
      <NoteDetail note={note} />
    </>
  )
}
