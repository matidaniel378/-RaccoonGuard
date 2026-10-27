import { ArrowRight, Eye, EyeOff } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { useAuth } from '../../auth/AuthContext'

function getSignupError(message: string, t: (key: string) => string) {
  const normalized = message.toLowerCase()
  if (normalized.includes('already registered') || normalized.includes('already exists')) return t('auth.accountExists')
  if (normalized.includes('password')) return t('auth.passwordRequirements')
  return message
}

export function CreateAccountPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { signUp } = useAuth()
  const [fullName, setFullName] = useState('')
  const [requestedJobTitle, setRequestedJobTitle] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [showConfirmPassword, setShowConfirmPassword] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [emailConfirmationRequired, setEmailConfirmationRequired] = useState(false)

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setError('')
    setEmailConfirmationRequired(false)

    if (password !== confirmPassword) {
      setError(t('auth.passwordsDoNotMatch'))
      return
    }

    setIsSubmitting(true)
    try {
      const result = await signUp(email.trim(), password, fullName.trim(), requestedJobTitle.trim())
      if (result.error) {
        setError(getSignupError(result.error, t))
      } else if (result.needsEmailConfirmation) {
        setEmailConfirmationRequired(true)
      } else {
        navigate(`/access-pending?email=${encodeURIComponent(email.trim())}`, { replace: true })
      }
    } catch (signupError) {
      setError(signupError instanceof Error ? getSignupError(signupError.message, t) : t('auth.signupFailed'))
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-100 px-4 py-10 dark:bg-slate-950">
      <section className="w-full max-w-lg border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:p-8">
        <div className="flex items-center gap-3">
          <div className="flex h-12 w-12 items-center justify-center overflow-hidden rounded-xl bg-slate-100 text-slate-800 shadow-sm ring-1 ring-slate-200 dark:bg-slate-800 dark:text-slate-100 dark:ring-slate-700">
            <img src="/icon.png" alt={t('app.name')} className="h-full w-full object-cover" />
          </div>
          <div>
            <p className="text-xs font-medium uppercase tracking-[0.16em] text-slate-500 dark:text-slate-400">{t('app.name')}</p>
            <h1 className="mt-1 text-2xl font-semibold text-slate-900 dark:text-white">{t('auth.createAccount')}</h1>
          </div>
        </div>

        <p className="mt-5 text-sm text-slate-600 dark:text-slate-300">{t('auth.signupIntro')}</p>

        {emailConfirmationRequired ? (
          <div className="mt-5 space-y-4" role="status">
            <div className="border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">
              <p className="font-semibold">{t('auth.accountCreated')}</p>
              <p className="mt-2">{t('auth.confirmEmail')}</p>
              <p className="mt-2">{t('auth.pendingAfterVerification')}</p>
            </div>
            <Link to={`/access-pending?email=${encodeURIComponent(email.trim())}`} className="inline-flex items-center gap-2 text-sm font-medium text-slate-800 underline underline-offset-4 dark:text-slate-100">
              {t('auth.viewRequestStatus')} <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        ) : (
          <form className="mt-6 space-y-4" onSubmit={(event) => void handleSubmit(event)}>
            <div>
              <label htmlFor="signup-full-name" className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-200">{t('auth.fullName')}</label>
              <input id="signup-full-name" name="name" autoComplete="name" required maxLength={160} value={fullName} onChange={(event) => setFullName(event.target.value)} className="w-full border border-slate-300 bg-slate-50 px-3 py-2.5 text-sm text-slate-900 outline-none focus:border-slate-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white" />
            </div>
            <div>
              <label htmlFor="signup-email" className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-200">{t('auth.email')}</label>
              <input id="signup-email" name="email" type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} className="w-full border border-slate-300 bg-slate-50 px-3 py-2.5 text-sm text-slate-900 outline-none focus:border-slate-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white" />
            </div>
            <div>
              <label htmlFor="signup-job-title" className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-200">{t('auth.requestedJobTitle')}</label>
              <input id="signup-job-title" name="requested-job-title" maxLength={120} value={requestedJobTitle} onChange={(event) => setRequestedJobTitle(event.target.value)} className="w-full border border-slate-300 bg-slate-50 px-3 py-2.5 text-sm text-slate-900 outline-none focus:border-slate-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white" />
            </div>
            <div>
              <label htmlFor="signup-password" className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-200">{t('auth.password')}</label>
              <div className="relative">
                <input id="signup-password" name="new-password" type={showPassword ? 'text' : 'password'} autoComplete="new-password" minLength={8} required value={password} onChange={(event) => setPassword(event.target.value)} className="w-full border border-slate-300 bg-slate-50 px-3 py-2.5 pr-10 text-sm text-slate-900 outline-none focus:border-slate-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white" />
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
            <div>
              <label htmlFor="signup-confirm-password" className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-200">{t('auth.confirmPassword')}</label>
              <div className="relative">
                <input id="signup-confirm-password" name="confirm-password" type={showConfirmPassword ? 'text' : 'password'} autoComplete="new-password" minLength={8} required value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} className="w-full border border-slate-300 bg-slate-50 px-3 py-2.5 pr-10 text-sm text-slate-900 outline-none focus:border-slate-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white" />
                <button
                  type="button"
                  tabIndex={0}
                  aria-label={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                  onClick={() => setShowConfirmPassword((current) => !current)}
                  className="absolute inset-y-0 right-2 flex items-center justify-center text-slate-500 transition hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200"
                >
                  {showConfirmPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>
            {error && <p role="alert" className="border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">{error}</p>}
            <button type="submit" disabled={isSubmitting} className="brand-button inline-flex w-full items-center justify-center gap-2 rounded-lg px-4 py-3 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-60">
              {isSubmitting ? t('common.saving') : t('auth.submitAccessRequest')}
              <ArrowRight className="h-4 w-4" />
            </button>
            <p className="text-center text-sm text-slate-600 dark:text-slate-300">{t('auth.haveAccount')} <Link to="/login" className="font-medium text-slate-900 underline underline-offset-4 dark:text-white">{t('auth.signInInstead')}</Link></p>
          </form>
        )}
      </section>
    </main>
  )
}
