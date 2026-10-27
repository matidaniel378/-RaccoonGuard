import { createSlice, type PayloadAction } from '@reduxjs/toolkit'
import type { CalendarPreference, LanguageCode, ThemeMode } from '../types'

interface UiState {
  language: LanguageCode
  theme: ThemeMode
  calendar: CalendarPreference
}

const getStoredLanguage = (): LanguageCode => {
  if (typeof window === 'undefined') return 'en'

  const saved = window.localStorage.getItem('garage-language')
  return saved === 'am' ? 'am' : 'en'
}

const getStoredTheme = (): ThemeMode => {
  if (typeof window === 'undefined') return 'light'

  const saved = window.localStorage.getItem('garage-theme')
  return saved === 'dark' ? 'dark' : 'light'
}

const getStoredCalendar = (): CalendarPreference => {
  if (typeof window === 'undefined') return 'gregory'

  const saved = window.localStorage.getItem('garage-calendar')
  return saved === 'ethiopian' ? 'ethiopian' : 'gregory'
}

const initialState: UiState = {
  language: getStoredLanguage(),
  theme: getStoredTheme(),
  calendar: getStoredCalendar(),
}

const uiSlice = createSlice({
  name: 'ui',
  initialState,
  reducers: {
    setLanguage: (state, action: PayloadAction<LanguageCode>) => {
      state.language = action.payload
      if (typeof window !== 'undefined') {
        window.localStorage.setItem('garage-language', action.payload)
      }
    },
    setTheme: (state, action: PayloadAction<ThemeMode>) => {
      state.theme = action.payload
      if (typeof window !== 'undefined') {
        window.localStorage.setItem('garage-theme', action.payload)
      }
    },
    setCalendar: (state, action: PayloadAction<CalendarPreference>) => {
      state.calendar = action.payload
      if (typeof window !== 'undefined') {
        window.localStorage.setItem('garage-calendar', action.payload)
      }
    },
  },
})

export const { setLanguage, setTheme, setCalendar } = uiSlice.actions
export default uiSlice.reducer
