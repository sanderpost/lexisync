/**
 * Vitest setup: the global i18next instance every `useTranslation()` falls back
 * to, with the bundled `editor` namespace. Tests run in Dutch (the language the
 * existing assertions are written in); EN and language switching are covered by
 * dedicated tests that call `i18next.changeLanguage`.
 */
import i18next from 'i18next';
import { initReactI18next } from 'react-i18next';
import { EDITOR_NS, editorResources } from '../i18n';

void i18next.use(initReactI18next).init({
  lng: 'nl',
  fallbackLng: 'en',
  ns: [EDITOR_NS],
  defaultNS: EDITOR_NS,
  resources: editorResources,
  interpolation: { escapeValue: false },
  react: { useSuspense: false },
  initAsync: false,
});
