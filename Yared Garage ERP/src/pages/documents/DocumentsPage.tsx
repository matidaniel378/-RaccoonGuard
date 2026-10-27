import { useCallback, useEffect, useState, type ChangeEvent, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { useAuth } from '../../auth/AuthContext'
import { canAccessRoute } from '../../auth/routePermissions'
import { errorMessage } from '../../lib/errorMessage'
import { supabase } from '../../lib/supabase'

type DocumentRecord = {
  id: string
  filename: string
  file_type: string
  document_type: string
  note: string | null
  created_at: string
  file_size: number
  storage_path: string
}

type DocumentForm = {
  document_type: string
  note: string
  file: File | null
}

const allowedFileTypes: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
}

function fileContentType(file: File) {
  const extension = `.${file.name.split('.').pop()?.toLowerCase() ?? ''}`
  const expectedType = allowedFileTypes[extension]
  if (!expectedType || (file.type && file.type !== expectedType)) return null
  return expectedType
}

export function DocumentsPage() {
  const { t } = useTranslation()
  const { organizations, session } = useAuth()
  const organization = organizations.find((candidate) => canAccessRoute(candidate.permissions, '/documents'))
  const permissions = organization?.permissions ?? []
  const canCreate = permissions.includes('documents.create') || permissions.includes('documents.manage')
  const canUpdate = permissions.includes('documents.update') || permissions.includes('documents.manage')
  const canDelete = permissions.includes('documents.delete') || permissions.includes('documents.manage')
  const [documents, setDocuments] = useState<DocumentRecord[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [showCreate, setShowCreate] = useState(false)
  const [form, setForm] = useState<DocumentForm>({ document_type: '', note: '', file: null })
  const [editing, setEditing] = useState<DocumentRecord | null>(null)
  const [editForm, setEditForm] = useState({ filename: '', document_type: '', note: '' })
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const [preview, setPreview] = useState<{ document: DocumentRecord; url: string } | null>(null)

  const loadDocuments = useCallback(async () => {
    if (!supabase || !organization) {
      setDocuments([])
      setLoading(false)
      return
    }
    setLoading(true)
    const { data, error: fetchError } = await supabase
      .from('garage_documents')
      .select('id, filename, file_type, document_type, note, created_at, file_size, storage_path')
      .eq('organization_id', organization.id)
      .order('created_at', { ascending: false })
    setLoading(false)
    if (fetchError) throw fetchError
    setDocuments((data ?? []) as DocumentRecord[])
  }, [organization])

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadDocuments().catch((loadError: unknown) => setError(errorMessage(loadError)))
    }, 0)
    return () => window.clearTimeout(timer)
  }, [loadDocuments])

  const handleFile = (event: ChangeEvent<HTMLInputElement>) => {
    setForm((current) => ({ ...current, file: event.target.files?.[0] ?? null }))
  }

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!supabase || !organization || !session?.user.id) return
    const file = form.file
    if (!file) {
      setError('Select a PDF, JPG, JPEG, PNG, or WEBP file.')
      return
    }
    const contentType = fileContentType(file)
    if (!contentType) {
      setError('Unsupported file type. Use PDF, JPG, JPEG, PNG, or WEBP.')
      return
    }
    if (file.size > 10 * 1024 * 1024) {
      setError('The file must be 10 MB or smaller.')
      return
    }

    setSaving(true)
    setError('')
    setNotice('')
    const path = `${organization.id}/${crypto.randomUUID()}-${file.name.replace(/[^a-zA-Z0-9._-]/g, '_')}`
    try {
      const { error: uploadError } = await supabase.storage
        .from('garage-documents')
        .upload(path, file, { upsert: false, contentType })
      if (uploadError) throw uploadError

      const { data: insertedDocument, error: insertError } = await supabase.from('garage_documents').insert({
        organization_id: organization.id,
        created_by: session.user.id,
        filename: file.name,
        file_type: contentType,
        document_type: form.document_type.trim() || 'general',
        note: form.note.trim() || null,
        storage_path: path,
        file_size: file.size,
      }).select('id').single()
      if (insertError) {
        const { error: cleanupError } = await supabase.storage.from('garage-documents').remove([path])
        if (cleanupError) {
          throw new Error(`Document metadata save failed: ${insertError.message}. Uploaded file cleanup also failed: ${cleanupError.message}.`)
        }
        throw insertError
      }
      if (!insertedDocument?.id) throw new Error('Document metadata was not returned after upload.')

      setShowCreate(false)
      setForm({ document_type: '', note: '', file: null })
      try {
        await loadDocuments()
        setNotice('Document uploaded.')
      } catch (refreshError) {
        setError(`Document was uploaded, but the list could not be refreshed: ${errorMessage(refreshError)}`)
      }
    } catch (saveError) {
      setError(errorMessage(saveError))
    } finally {
      setSaving(false)
    }
  }

  const startEdit = (document: DocumentRecord) => {
    setEditing(document)
    setEditForm({ filename: document.filename, document_type: document.document_type, note: document.note ?? '' })
    setError('')
    setNotice('')
  }

  const saveMetadata = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!supabase || !organization || !editing || !canUpdate) return
    const filename = editForm.filename.trim()
    const hasInvalidFilenameCharacter = [...filename].some((character) => {
      const code = character.charCodeAt(0)
      return character === '/' || character === '\\' || code < 32 || code === 127
    })
    if (!filename || filename.length > 255 || hasInvalidFilenameCharacter) {
      setError(t('documents.invalidFilename'))
      return
    }
    if (!editForm.document_type.trim()) {
      setError('Document type is required.')
      return
    }
    setSaving(true)
    setError('')
    setNotice('')
    try {
      const { data: updatedDocument, error: updateError } = await supabase.from('garage_documents').update({
        filename,
        document_type: editForm.document_type.trim(),
        note: editForm.note.trim() || null,
      }).eq('organization_id', organization.id).eq('id', editing.id).select('id').maybeSingle()
      if (updateError) throw updateError
      if (!updatedDocument?.id) throw new Error('Document details were not updated.')
      const updatedRecord = {
        ...editing,
        filename,
        document_type: editForm.document_type.trim(),
        note: editForm.note.trim() || null,
      }
      setDocuments((current) => current.map((document) => document.id === editing.id ? updatedRecord : document))
      setPreview((current) => current?.document.id === editing.id
        ? { ...current, document: updatedRecord }
        : current)
      setEditing(null)
      try {
        await loadDocuments()
      } catch (refreshError) {
        setError(t('documents.metadataUpdatedRefreshFailed', { message: errorMessage(refreshError) }))
        return
      }
      setNotice(t('documents.detailsUpdated'))
    } catch (updateError) {
      setError(errorMessage(updateError))
    } finally {
      setSaving(false)
    }
  }

  const openPreview = async (document: DocumentRecord) => {
    if (!supabase) return
    setError('')
    const { data, error: urlError } = await supabase.storage
      .from('garage-documents')
      .createSignedUrl(document.storage_path, 300)
    if (urlError) {
      setError(urlError.message)
      return
    }
    setPreview({ document, url: data.signedUrl })
  }

  const download = async (document: DocumentRecord) => {
    if (!supabase) return
    setError('')
    const { data, error: urlError } = await supabase.storage
      .from('garage-documents')
      .createSignedUrl(document.storage_path, 300, { download: document.filename })
    if (urlError) {
      setError(urlError.message)
      return
    }
    window.open(data.signedUrl, '_blank', 'noopener,noreferrer')
  }

  const printDocument = async (document: DocumentRecord) => {
    if (!supabase) return
    setError('')
    const printWindow = window.open('about:blank', '_blank')
    if (!printWindow) {
      setError('Allow pop-ups to print this document.')
      return
    }
    printWindow.opener = null
    try {
      const { data, error: urlError } = await supabase.storage
        .from('garage-documents')
        .createSignedUrl(document.storage_path, 300)
      if (urlError) throw urlError

      const frame = printWindow.document.createElement('iframe')
      frame.title = document.filename
      frame.src = data.signedUrl
      frame.style.width = '100%'
      frame.style.height = '100%'
      frame.style.border = '0'
      frame.onload = () => {
        printWindow.focus()
        printWindow.print()
      }
      printWindow.document.body.replaceChildren(frame)
    } catch (printError) {
      printWindow.close()
      setError(errorMessage(printError))
    }
  }

  const deleteDocument = async (document: DocumentRecord) => {
    if (!supabase || !organization || !canDelete || !window.confirm('Delete this document and its stored file?')) return
    const [pathOrganizationId, ...pathSegments] = document.storage_path.split('/')
    if (pathOrganizationId !== organization.id || pathSegments.length !== 1 || !pathSegments[0] || pathSegments[0] === '.' || pathSegments[0] === '..') {
      setError(t('documents.fileOutsideOrganization'))
      return
    }
    setDeletingId(document.id)
    setError('')
    setNotice('')
    try {
      const { error: storageError } = await supabase.storage.from('garage-documents').remove([document.storage_path])
      if (storageError) {
        setError(t('documents.storedFileDeleteFailed', { message: storageError.message }))
        return
      }

      const { data: deletedDocument, error: metadataError } = await supabase.from('garage_documents')
        .delete()
        .eq('organization_id', organization.id)
        .eq('id', document.id)
        .select('id')
        .maybeSingle()
      if (metadataError) {
        setError(t('documents.metadataDeleteFailed', { message: metadataError.message }))
        return
      }
      if (!deletedDocument?.id) {
        setError(t('documents.metadataNotRemoved'))
        await loadDocuments().catch((loadError: unknown) => setError((current) => `${current} ${t('documents.listRefreshFailed', { message: errorMessage(loadError) })}`))
        return
      }

      setDocuments((current) => current.filter((entry) => entry.id !== document.id))
      if (preview?.document.id === document.id) setPreview(null)
      await loadDocuments()
      setNotice(t('documents.deleted'))
    } catch (loadError) {
      setError(t('documents.deleteRefreshFailed', { message: errorMessage(loadError) }))
    } finally {
      setDeletingId(null)
    }
  }

  return (
    <section className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3 border-b border-slate-200 pb-4 dark:border-slate-800">
        <div>
          <p className="text-xs uppercase tracking-[0.16em] text-slate-500">Documents</p>
          <h1 className="text-2xl font-semibold text-slate-900 dark:text-white">Document registry</h1>
        </div>
        {canCreate && (
          <button type="button" onClick={() => { setShowCreate((current) => !current); setError(''); setNotice('') }} className="brand-button rounded-lg px-3 py-2 text-sm font-semibold">
            {showCreate ? 'Close' : 'Add Document'}
          </button>
        )}
      </header>

      {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {notice && <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700">{notice}</p>}

      {showCreate && canCreate && (
        <form onSubmit={(event) => void save(event)} className="grid gap-4 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 md:grid-cols-2">
          <h2 className="text-lg font-semibold md:col-span-2">Add Document</h2>
          <label className="grid gap-1 text-sm">
            Document type
            <input value={form.document_type} onChange={(event) => setForm({ ...form, document_type: event.target.value })} className="rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950" />
          </label>
          <label className="grid gap-1 text-sm">
            File (PDF, JPG, JPEG, PNG, WEBP; max 10 MB)
            <input required type="file" accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp" onChange={handleFile} className="rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950" />
          </label>
          <label className="grid gap-1 text-sm md:col-span-2">
            Note
            <input value={form.note} onChange={(event) => setForm({ ...form, note: event.target.value })} className="rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950" />
          </label>
          <div className="flex gap-2 md:col-span-2">
            <button type="submit" disabled={saving} className="rounded-lg bg-slate-900 px-3 py-2 text-sm font-semibold text-white disabled:opacity-60 dark:bg-slate-100 dark:text-slate-900">
              {saving ? 'Uploading...' : 'Upload document'}
            </button>
            <button type="button" onClick={() => setShowCreate(false)} className="rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700">Cancel</button>
          </div>
        </form>
      )}

      {editing && canUpdate && (
        <form onSubmit={(event) => void saveMetadata(event)} className="grid gap-4 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 md:grid-cols-2">
          <h2 className="text-lg font-semibold md:col-span-2">Edit document details: {editing.filename}</h2>
          <label className="grid gap-1 text-sm">
            {t('forms.fileName')}
            <input required maxLength={255} value={editForm.filename} onChange={(event) => setEditForm({ ...editForm, filename: event.target.value })} className="rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950" />
          </label>
          <label className="grid gap-1 text-sm">
            Document type
            <input required value={editForm.document_type} onChange={(event) => setEditForm({ ...editForm, document_type: event.target.value })} className="rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950" />
          </label>
          <label className="grid gap-1 text-sm">
            Note
            <input value={editForm.note} onChange={(event) => setEditForm({ ...editForm, note: event.target.value })} className="rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950" />
          </label>
          <div className="flex gap-2 md:col-span-2">
            <button type="submit" disabled={saving} className="rounded-lg bg-slate-900 px-3 py-2 text-sm font-semibold text-white disabled:opacity-60 dark:bg-slate-100 dark:text-slate-900">Save details</button>
            <button type="button" onClick={() => setEditing(null)} className="rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700">Cancel</button>
          </div>
        </form>
      )}

      {loading ? <p className="text-sm text-slate-500">Loading...</p> : documents.length === 0 ? (
        <p className="rounded-xl border border-dashed border-slate-300 p-4 text-sm text-slate-600 dark:border-slate-700 dark:text-slate-300">No documents uploaded.</p>
      ) : (
        <div className="grid gap-4 lg:grid-cols-[1.25fr_0.75fr]">
          <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
            <table className="min-w-full text-left text-sm">
              <thead className="bg-slate-50 dark:bg-slate-900">
                <tr><th className="p-3">Name</th><th className="p-3">Type</th><th className="p-3">Uploaded</th><th className="p-3">Actions</th></tr>
              </thead>
              <tbody>
                {documents.map((document) => (
                  <tr key={document.id} className="border-t border-slate-200 dark:border-slate-800">
                    <td className="p-3">{document.filename}</td>
                    <td className="p-3">{document.document_type}</td>
                    <td className="p-3">{new Date(document.created_at).toLocaleDateString()}</td>
                    <td className="flex flex-wrap gap-2 p-3">
                      <button type="button" onClick={() => void openPreview(document)} className="rounded border border-slate-300 px-2 py-1 dark:border-slate-700">Preview</button>
                      <button type="button" onClick={() => void download(document)} className="rounded border border-slate-300 px-2 py-1 dark:border-slate-700">Download</button>
                      <button type="button" onClick={() => void printDocument(document)} className="rounded border border-slate-300 px-2 py-1 dark:border-slate-700">{t('documents.print')}</button>
                      {canUpdate && <button type="button" onClick={() => startEdit(document)} className="rounded border border-slate-300 px-2 py-1 dark:border-slate-700">Edit</button>}
                      {canDelete && <button type="button" disabled={deletingId !== null} onClick={() => void deleteDocument(document)} className="rounded border border-red-300 px-2 py-1 text-red-700 disabled:opacity-50 dark:border-red-700">{deletingId === document.id ? t('documents.deleting') : 'Delete'}</button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {preview && (
            <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <div className="mb-3 flex items-center justify-between gap-2">
                <h2 className="text-lg font-semibold">Document preview</h2>
                <button type="button" onClick={() => setPreview(null)} className="rounded border border-slate-300 px-2 py-1 dark:border-slate-700">Close</button>
              </div>
              <p className="mb-2 text-sm text-slate-600">{preview.document.filename}</p>
              {preview.document.file_type.startsWith('image/') ? (
                <img src={preview.url} alt={preview.document.filename} className="max-h-80 w-full rounded object-contain" />
              ) : (
                <iframe title={preview.document.filename} src={preview.url} className="h-80 w-full rounded border border-slate-300" />
              )}
            </div>
          )}
        </div>
      )}
    </section>
  )
}
