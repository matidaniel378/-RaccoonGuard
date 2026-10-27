import { useTranslation } from 'react-i18next'
import { useAuth } from '../../auth/AuthContext'
import { useAppDispatch, useAppSelector } from '../../store/store'
import { setCalendar, setLanguage, setTheme } from '../../store/uiSlice'

export function SettingsPage() {
  const { t, i18n } = useTranslation()
  const organization = useAuth().organizations[0]
  const dispatch = useAppDispatch()
  const language = useAppSelector((state) => state.ui.language)
  const theme = useAppSelector((state) => state.ui.theme)
  const calendar = useAppSelector((state) => state.ui.calendar)

  const handleLanguageChange = (nextLanguage: 'en' | 'am') => {
    dispatch(setLanguage(nextLanguage))
    void i18n.changeLanguage(nextLanguage)
  }

  const handleThemeChange = (nextTheme: 'light' | 'dark') => {
    dispatch(setTheme(nextTheme))
  }

  const handleCalendarChange = (nextCalendar: 'gregory' | 'ethiopian') => {
    dispatch(setCalendar(nextCalendar))
  }

  return (
    <div className="space-y-6">
      <header>
        <p className="text-sm font-medium uppercase tracking-[0.18em] text-slate-500 dark:text-slate-400">
          {t('nav.settings')}
        </p>
        <h2 className="mt-1 text-3xl font-semibold text-slate-900 dark:text-white">{t('settings.title')}</h2>
      </header>

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <h3 className="text-lg font-semibold text-slate-900 dark:text-white">{t('settings.organizationProfile')}</h3>
          <div className="mt-4 space-y-3">
            <p className="text-sm font-medium text-slate-900 dark:text-white">{organization?.name}</p>
            <p className="text-sm text-slate-600 dark:text-slate-300">{t('settings.organizationProfileUnavailable')}</p>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <h3 className="text-lg font-semibold text-slate-900 dark:text-white">{t('settings.applicationDefaults')}</h3>
          <div className="mt-4 space-y-4">
            <div>
              <label className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-200">{t('common.language')}</label>
              <select value={language} onChange={(event) => handleLanguageChange(event.target.value as 'en' | 'am')} className="w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-950">
                <option value="en">English</option>
                <option value="am">አማርኛ</option>
              </select>
            </div>
            <div>
              <label className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-200">{t('common.theme')}</label>
              <select value={theme} onChange={(event) => handleThemeChange(event.target.value as 'light' | 'dark')} className="w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-950">
                <option value="light">{t('settings.light')}</option>
                <option value="dark">{t('settings.dark')}</option>
              </select>
            </div>
            <div>
              <label className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-200">{t('settings.calendarPreference')}</label>
              <select value={calendar} onChange={(event) => handleCalendarChange(event.target.value as 'gregory' | 'ethiopian')} className="w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-950">
                <option value="gregory">{t('settings.gregorian')}</option>
                <option value="ethiopian">{t('settings.ethiopian')}</option>
              </select>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
