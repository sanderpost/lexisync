export type { LexiSyncConfig, LexiSyncContextValue, LexiSyncStatus } from './types';
export { createLexiSyncI18n, resolveConfig } from './createI18n';
export { LexiSyncProvider, useLexiSync, useT, LexiSyncContext } from './provider';
export type { LexiSyncProviderProps } from './provider';
// Re-export react-i18next's provider + hook so consumers get a single bundled
// copy. Importing react-i18next directly from the app causes the bundler to
// pull in two copies (one from this package, one from the root), which makes
// useTranslation() throw NO_I18NEXT_INSTANCE for some components and not others.
export { I18nextProvider, useTranslation } from 'react-i18next';
// Re-export i18next itself for the same reason — app code that builds the
// i18next instance and passes it to <I18nextProvider> must import from the
// same path so types align and only one i18next module is bundled.
export { default as i18next, type i18n as I18n } from 'i18next';
