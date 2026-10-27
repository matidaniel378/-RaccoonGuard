import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import '../../i18n'
import { DocumentsPage } from './DocumentsPage'

const mocks = vi.hoisted(() => ({
  from: vi.fn(),
  storageFrom: vi.fn(),
  docs: [] as Array<Record<string, unknown>>,
  uploads: vi.fn(),
  removes: vi.fn(),
  signedUrl: vi.fn(),
  filters: vi.fn(),
  organizations: [] as Array<{ id: string; name: string; permissions: string[] }>,
  insertError: null as Error | null,
  deleteError: null as Error | null,
}))

vi.mock('../../lib/supabase', () => ({
  supabase: {
    from: mocks.from,
    storage: { from: mocks.storageFrom },
  },
}))

vi.mock('../../auth/AuthContext', () => ({
  useAuth: () => ({
    session: { user: { id: 'user-1' } },
    organizations: mocks.organizations,
  }),
}))

function readQuery() {
  const result = Promise.resolve({ data: mocks.docs, error: null })
  const query = {
    select: () => query,
    eq: (column: string, value: string) => {
      mocks.filters(column, value)
      return query
    },
    order: () => query,
    then: result.then.bind(result),
  }
  return query
}

describe('DocumentsPage storage and metadata workflow', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.docs = []
    mocks.organizations = [{
      id: 'org-1',
      name: 'Garage',
      permissions: ['documents.view', 'documents.create', 'documents.update', 'documents.delete'],
    }]
    mocks.insertError = null
    mocks.deleteError = null
    mocks.uploads.mockResolvedValue({ error: null })
    mocks.removes.mockResolvedValue({ error: null })
    mocks.signedUrl.mockResolvedValue({ data: { signedUrl: 'https://signed.example/file' }, error: null })
    mocks.from.mockImplementation(() => ({
      select: () => readQuery(),
      insert: (record: Record<string, unknown>) => {
        const query = {
          select: () => query,
          single: async () => {
            if (mocks.insertError) return { data: null, error: mocks.insertError }
            mocks.docs.push({
              id: 'doc-1',
              ...record,
              created_at: new Date().toISOString(),
            })
            return { data: { id: 'doc-1' }, error: null }
          },
        }
        return query
      },
      update: (changes: Record<string, unknown>) => {
        let id = ''
        const query = {
          eq: (column: string, value: string) => {
            if (column === 'id') id = value
            return query
          },
          select: () => query,
          maybeSingle: async () => {
            const record = mocks.docs.find((doc) => doc.id === id)
            Object.assign(record ?? {}, changes)
            return { data: record ? { id } : null, error: null }
          },
        }
        return query
      },
      delete: () => {
        let id = ''
        const query = {
          eq: (column: string, value: string) => {
            if (column === 'id') id = value
            return query
          },
          select: () => query,
          maybeSingle: async () => {
            if (mocks.deleteError) return { data: null, error: mocks.deleteError }
            const found = mocks.docs.some((doc) => doc.id === id)
            if (found) mocks.docs = mocks.docs.filter((doc) => doc.id !== id)
            return { data: found ? { id } : null, error: null }
          },
        }
        return query
      },
    }))
    mocks.storageFrom.mockReturnValue({
      upload: mocks.uploads,
      remove: mocks.removes,
      createSignedUrl: mocks.signedUrl,
    })
  })

  it('loads documents from the organization that grants Documents access', async () => {
    mocks.organizations = [
      { id: 'org-1', name: 'First Garage', permissions: ['customers.view'] },
      { id: 'org-2', name: 'Second Garage', permissions: ['documents.view'] },
    ]

    render(<DocumentsPage />)

    await screen.findByText('No documents uploaded.')
    expect(mocks.filters).toHaveBeenCalledWith('organization_id', 'org-2')
  })

  it('uploads a supported file, reloads its metadata, and uses a signed URL for private preview', async () => {
    render(<DocumentsPage />)
    fireEvent.click(await screen.findByRole('button', { name: 'Add Document' }))
    fireEvent.change(screen.getByLabelText(/File/), {
      target: { files: [new File(['document bytes'], 'registration.pdf', { type: 'application/pdf' })] },
    })
    fireEvent.change(screen.getByLabelText('Document type'), { target: { value: 'Vehicle registration' } })
    fireEvent.change(screen.getByLabelText('Note'), { target: { value: 'Renewal copy' } })
    fireEvent.submit(screen.getByRole('button', { name: 'Upload document' }).closest('form')!)

    expect(await screen.findByText('registration.pdf')).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Document uploaded.')
    expect(mocks.uploads).toHaveBeenCalledWith(
      expect.stringMatching(/^org-1\//),
      expect.any(File),
      expect.objectContaining({ contentType: 'application/pdf', upsert: false }),
    )
    expect(mocks.docs[0]).toMatchObject({
      organization_id: 'org-1',
      created_by: 'user-1',
      document_type: 'Vehicle registration',
      note: 'Renewal copy',
      file_type: 'application/pdf',
    })

    fireEvent.click(screen.getByRole('button', { name: 'Preview' }))
    expect(await screen.findByTitle('registration.pdf')).toHaveAttribute('src', 'https://signed.example/file')
    expect(mocks.signedUrl).toHaveBeenCalledWith(mocks.docs[0].storage_path, 300)

    const openWindow = vi.spyOn(window, 'open').mockReturnValue(null)
    fireEvent.click(screen.getByRole('button', { name: 'Download' }))
    await waitFor(() => expect(openWindow).toHaveBeenCalledWith('https://signed.example/file', '_blank', 'noopener,noreferrer'))
    expect(mocks.signedUrl).toHaveBeenLastCalledWith(mocks.docs[0].storage_path, 300, { download: 'registration.pdf' })
    openWindow.mockRestore()
  })

  it('prints the document through a short-lived signed URL', async () => {
    mocks.docs.push({
      id: 'doc-1',
      organization_id: 'org-1',
      created_by: 'user-1',
      filename: 'registration.pdf',
      file_type: 'application/pdf',
      document_type: 'Vehicle registration',
      note: null,
      storage_path: 'org-1/registration.pdf',
      file_size: 50,
      created_at: new Date().toISOString(),
    })
    const printDocument = window.document.implementation.createHTMLDocument('Print')
    const popup = {
      document: printDocument,
      opener: window,
      focus: vi.fn(),
      print: vi.fn(),
    } as unknown as Window
    const openWindow = vi.spyOn(window, 'open').mockReturnValue(popup)
    render(<DocumentsPage />)
    await screen.findByText('registration.pdf')

    fireEvent.click(screen.getByRole('button', { name: 'Print' }))

    await waitFor(() => expect(mocks.signedUrl).toHaveBeenCalledWith('org-1/registration.pdf', 300))
    const frame = printDocument.querySelector('iframe')
    expect(frame?.getAttribute('src')).toBe('https://signed.example/file')
    ;(frame as HTMLIFrameElement).onload?.(new Event('load'))
    expect(popup.print).toHaveBeenCalledOnce()
    openWindow.mockRestore()
  })

  it('edits metadata and removes stored file plus its database row', async () => {
    mocks.docs.push({
      id: 'doc-1',
      organization_id: 'org-1',
      created_by: 'user-1',
      filename: 'registration.pdf',
      file_type: 'application/pdf',
      document_type: 'Vehicle registration',
      note: null,
      storage_path: 'org-1/registration.pdf',
      file_size: 50,
      created_at: new Date().toISOString(),
    })
    render(<DocumentsPage />)
    await screen.findByText('registration.pdf')

    fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
    fireEvent.change(screen.getByLabelText('File name'), { target: { value: 'registration-renamed.pdf' } })
    fireEvent.change(screen.getByLabelText('Document type'), { target: { value: 'Archived registration' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save details' }))
    await waitFor(() => expect(mocks.docs[0]).toMatchObject({
      filename: 'registration-renamed.pdf',
      document_type: 'Archived registration',
    }))
    expect(screen.getByRole('status')).toHaveTextContent('Document details updated.')

    vi.spyOn(window, 'confirm').mockReturnValue(true)
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(mocks.docs).toHaveLength(0))
    expect(mocks.removes).toHaveBeenCalledWith(['org-1/registration.pdf'])
    expect(screen.queryByText('registration-renamed.pdf')).not.toBeInTheDocument()
    vi.restoreAllMocks()
  })

  it('refuses to delete a file outside the active organization', async () => {
    mocks.docs.push({
      id: 'doc-1',
      organization_id: 'org-1',
      created_by: 'user-1',
      filename: 'registration.pdf',
      file_type: 'application/pdf',
      document_type: 'Vehicle registration',
      note: null,
      storage_path: 'org-2/registration.pdf',
      file_size: 50,
      created_at: new Date().toISOString(),
    })
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    render(<DocumentsPage />)
    await screen.findByText('registration.pdf')

    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('outside the active organization')
    expect(mocks.removes).not.toHaveBeenCalled()
    expect(mocks.docs).toHaveLength(1)
    vi.restoreAllMocks()
  })

  it('cleans up a private upload when metadata insertion fails and reports cleanup failures', async () => {
    mocks.insertError = new Error('metadata insert denied')
    mocks.removes.mockResolvedValue({ error: new Error('storage cleanup denied') })
    render(<DocumentsPage />)
    fireEvent.click(await screen.findByRole('button', { name: 'Add Document' }))
    fireEvent.change(screen.getByLabelText(/File/), {
      target: { files: [new File(['document bytes'], 'registration.pdf', { type: 'application/pdf' })] },
    })
    fireEvent.submit(screen.getByRole('button', { name: 'Upload document' }).closest('form')!)

    expect(await screen.findByRole('alert')).toHaveTextContent('metadata save failed')
    expect(screen.getByRole('alert')).toHaveTextContent('Uploaded file cleanup also failed')
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
    expect(mocks.removes).toHaveBeenCalledWith([expect.stringMatching(/^org-1\//)])
  })

  it('preserves metadata when storage deletion fails so cleanup can be retried', async () => {
    mocks.docs.push({
      id: 'doc-1',
      organization_id: 'org-1',
      created_by: 'user-1',
      filename: 'registration.pdf',
      file_type: 'application/pdf',
      document_type: 'Vehicle registration',
      note: null,
      storage_path: 'org-1/registration.pdf',
      file_size: 50,
      created_at: new Date().toISOString(),
    })
    mocks.removes.mockResolvedValue({ error: new Error('storage unavailable') })
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    render(<DocumentsPage />)
    await screen.findByText('registration.pdf')

    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Stored file was not deleted; document metadata remains.')
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
    expect(mocks.docs).toHaveLength(1)
    expect(mocks.removes).toHaveBeenCalledWith(['org-1/registration.pdf'])
    vi.restoreAllMocks()
  })

  it('keeps the row visible and retries metadata deletion after the file was removed', async () => {
    mocks.docs.push({
      id: 'doc-1',
      organization_id: 'org-1',
      created_by: 'user-1',
      filename: 'registration.pdf',
      file_type: 'application/pdf',
      document_type: 'Vehicle registration',
      note: null,
      storage_path: 'org-1/registration.pdf',
      file_size: 50,
      created_at: new Date().toISOString(),
    })
    mocks.deleteError = new Error('metadata delete denied')
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    render(<DocumentsPage />)
    await screen.findByText('registration.pdf')

    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Stored file was deleted, but document metadata remains.')
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
    expect(mocks.docs).toHaveLength(1)

    mocks.deleteError = null
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))

    await waitFor(() => expect(mocks.docs).toHaveLength(0))
    expect(mocks.removes).toHaveBeenCalledTimes(2)
    expect(screen.getByRole('status')).toHaveTextContent('Document and stored file deleted.')
    vi.restoreAllMocks()
  })
})
