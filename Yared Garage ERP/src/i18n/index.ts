import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'
import { am } from './am'
import { en } from './en'

const savedLanguage = typeof window !== 'undefined' ? window.localStorage.getItem('garage-language') ?? 'en' : 'en'

void i18n.use(initReactI18next).init({
  resources: {
    en: { translation: en },
    am: { translation: am },
  },
  lng: savedLanguage,
  fallbackLng: 'en',
  interpolation: {
    escapeValue: false,
  },
})

export default i18n
