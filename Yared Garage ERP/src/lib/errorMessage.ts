export function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message.trim()) return error.message
  if (typeof error === 'string' && error.trim()) return error

  if (typeof error === 'object' && error !== null) {
    const value = error as Record<string, unknown>
    const message = typeof value.message === 'string' ? value.message.trim() : ''
    const details = typeof value.details === 'string' ? value.details.trim() : ''
    const hint = typeof value.hint === 'string' ? value.hint.trim() : ''
    const code = typeof value.code === 'string' ? value.code.trim() : ''
    const description = [message, details, hint].filter(Boolean).join(' — ')
    if (description) return code ? `${description} (${code})` : description
  }

  return 'An unexpected error occurred.'
}
