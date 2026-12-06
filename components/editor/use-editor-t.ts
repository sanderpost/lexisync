'use client';

import { useTranslation } from 'react-i18next';
import { EDITOR_NS, type EditorT } from '@/lib/editor-v2/i18n';

/**
 * ED-28: `t` for the editor's UI copy (the i18next namespace `editor`),
 * following the app's language switcher. Keys and `{{variables}}` are checked
 * against the English copy at compile time.
 */
export function useEditorT(): EditorT {
  const { t } = useTranslation(EDITOR_NS);
  return t as unknown as EditorT;
}

/** The UI language (BCP 47), for locale-aware formatting such as dates. */
export function useEditorLocale(): string {
  const { i18n } = useTranslation(EDITOR_NS);
  return i18n?.language || 'en';
}
