import { ArrowRight, Eye, EyeOff } from 'lucide-react'
import { useEffect, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../../auth/AuthContext'

export function LoginPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { session, signIn, resetPassword } = useAuth()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    if (session) navigate('/dashboard', { replace: true })
  }, [navigate, session])

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setIsSubmitting(true)
    setError('')
    setMessage('')
    const result = await signIn(email, password)
    setIsSubmitting(false)
    if (result.error) {
      setError(result.error)
    } else {
      navigate('/dashboard', { replace: true })
    }
  }

  const handlePasswordReset = async () => {
    setError('')
    setMessage('')
    const result = await resetPassword(email)
    if (result.error) setError(result.error)
    else setMessage(t('auth.resetSent'))
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-100 px-4 py-12 dark:bg-slate-950">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-6 flex items-center justify-center rounded-full bg-slate-100 p-3 text-slate-900 dark:bg-slate-800 dark:text-slate-100">
          <img src="/icon.png" alt={t('app.name')} className="h-12 w-12 rounded-2xl object-cover shadow-sm ring-1 ring-slate-200 dark:ring-slate-700" />
        </div>

        <div className="mb-6 text-center">
          <p className="text-xs font-medium uppercase tracking-[0.2em] text-slate-500 dark:text-slate-400">
            {t('app.name')}
          </p>
          <h1 className="mt-3 text-2xl font-semibold text-slate-900 dark:text-white">{t('auth.welcome')}</h1>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">{t('auth.subtitle')}</p>
        </div>

        <form className="space-y-4" onSubmit={handleSubmit}>
          <div>
            <label htmlFor="email" className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-200">
              {t('auth.email')}
            </label>
            <input
              id="email"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2.5 text-sm outline-none ring-0 transition focus:border-slate-500 dark:border-slate-700 dark:bg-slate-950"
            />
          </div>

          <div>
            <label htmlFor="password" className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-200">
              {t('auth.password')}
            </label>
            <div className="relative">
              <input
                id="password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                minLength={8}
                required
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2.5 pr-10 text-sm outline-none ring-0 transition focus:border-slate-500 dark:border-slate-700 dark:bg-slate-950"
              />
              <button
                type="button"
                tabIndex={0}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                onClick={() => setShowPassword((current) => !current)}
                className="absolute inset-y-0 right-2 flex items-center justify-center text-slate-500 transition hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200"
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between text-sm text-slate-600 dark:text-slate-300">
            <button type="button" onClick={() => void handlePasswordReset()} className="font-medium text-slate-700 underline-offset-2 hover:underline dark:text-slate-200">{t('auth.forgot')}</button>
            <Link to="/create-account" className="font-medium text-slate-700 underline-offset-2 hover:underline dark:text-slate-200">{t('auth.createAccount')}</Link>
          </div>

          {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">{error}</p>}
          {message && <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300">{message}</p>}

          <button
            type="submit"
            className="brand-button flex w-full items-center justify-center gap-2 rounded-lg px-4 py-3 text-sm font-semibold transition"
          >
            {isSubmitting ? t('common.saving') : t('auth.continue')}
            <ArrowRight className="h-4 w-4" />
          </button>
        </form>
      </div>
    </div>
  )
}
