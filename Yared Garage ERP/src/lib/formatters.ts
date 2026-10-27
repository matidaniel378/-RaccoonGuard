export type CalendarPreference = 'gregory' | 'ethiopian'

export const formatCurrency = (value: number | string, currency = 'ETB', locale = 'en-ET') => {
  const numericValue = Number(value ?? 0)

  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number.isFinite(numericValue) ? numericValue : 0)
}

export const formatDateValue = (
  input?: string,
  language: 'en' | 'am' = 'en',
  calendar: CalendarPreference = 'gregory',
  includeSecondary = false,
) => {
  if (!input) return '-'

  const date = new Date(input)
  if (Number.isNaN(date.getTime())) return input

  const locale = language === 'am' ? 'am-ET' : 'en-ET'
  const primaryCalendar = calendar === 'ethiopian' ? 'ethiopic' : 'gregory'
  const secondaryCalendar = calendar === 'ethiopian' ? 'gregory' : 'ethiopic'

  const primaryDate = new Intl.DateTimeFormat(locale, {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    calendar: primaryCalendar,
  }).format(date)

  if (!includeSecondary) return primaryDate

  const secondaryDate = new Intl.DateTimeFormat(locale, {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    calendar: secondaryCalendar,
  }).format(date)

  return `${primaryDate} · ${secondaryDate}`
}

export const formatDualDateValue = (input?: string, language: 'en' | 'am' = 'en', calendar: CalendarPreference = 'gregory') =>
  formatDateValue(input, language, calendar, true)

export const formatDate = (input: string, locale = 'en-ET') =>
  new Intl.DateTimeFormat(locale, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  }).format(new Date(input))
