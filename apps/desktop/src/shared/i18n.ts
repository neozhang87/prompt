import i18next from 'i18next'
import { initReactI18next, useTranslation } from 'react-i18next'

import en from './en'

const preference = 'studio.uiLanguage'

function initialLanguage() {
  try {
    return localStorage.getItem(preference) === 'en' ? 'en' : 'zh'
  } catch {
    return 'zh'
  }
}

const studio = i18next.createInstance()

studio.on('languageChanged', language => {
  document.documentElement.lang = language === 'zh' ? 'zh-CN' : 'en'

  try {
    localStorage.setItem(preference, language)
  } catch {
    /* Storage may be disabled. */
  }
})

void studio.use(initReactI18next).init({
  lng: initialLanguage(),
  fallbackLng: 'zh',
  supportedLngs: ['zh', 'en'],
  resources: { zh: { translation: Object.fromEntries(Object.keys(en).map(key => [key, key])) }, en: { translation: en } },
  keySeparator: false,
  nsSeparator: false,
  interpolation: { escapeValue: false },
})

export function useText() {
  return useTranslation().t
}
