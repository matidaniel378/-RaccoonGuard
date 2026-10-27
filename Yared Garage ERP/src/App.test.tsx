import { render, screen } from '@testing-library/react'
import App from './App'
import i18n from './i18n'

describe('Yared Garage ERP authentication shell', () => {
  it('shows sign-in by default instead of granting a local authenticated session', async () => {
    render(<App />)

    expect(await screen.findByRole('heading', { name: /welcome back/i })).toBeInTheDocument()
    expect(screen.getByLabelText(/email/i)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /continue to dashboard/i })).toBeInTheDocument()
  })

  it('exposes localized business tax date labels', () => {
    expect(i18n.t('business.fields.fromDate')).toBe('From date')
    expect(i18n.t('business.fields.toDate')).toBe('To date')
  })
})
