import { describe, expect, it } from 'vitest'
import { errorMessage } from './errorMessage'

describe('errorMessage', () => {
  it('uses the message from structured Supabase errors', () => {
    expect(errorMessage({ message: 'permission denied', code: '42501' })).toBe('permission denied (42501)')
  })

  it('includes available error details without coercing objects to a string', () => {
    expect(errorMessage({
      message: 'Could not find function',
      details: 'Function is absent from the schema cache',
      hint: 'Reload the schema cache',
    })).toBe('Could not find function — Function is absent from the schema cache — Reload the schema cache')
  })

  it('handles normal errors, strings, and malformed values', () => {
    expect(errorMessage(new Error('request failed'))).toBe('request failed')
    expect(errorMessage('request failed')).toBe('request failed')
    expect(errorMessage({})).toBe('An unexpected error occurred.')
  })
})
