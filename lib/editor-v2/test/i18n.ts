import i18next from 'i18next';
import { EDITOR_NS, editorResources, type EditorT } from '../i18n';

const cache = new Map<string, EditorT>();

/** A standalone `t` for the editor namespace in `lng` (pure-logic tests); stable per language. */
export function makeT(lng: 'en' | 'nl' = 'nl'): EditorT {
  const hit = cache.get(lng);
  if (hit) return hit;
  const inst = i18next.createInstance();
  void inst.init({
    lng,
    fallbackLng: 'en',
    ns: [EDITOR_NS],
    defaultNS: EDITOR_NS,
    resources: editorResources,
    interpolation: { escapeValue: false },
    initAsync: false,
  });
  const t = inst.getFixedT(lng, EDITOR_NS) as unknown as EditorT;
  cache.set(lng, t);
  return t;
}

/**
 * Factory for `vi.mock('react-i18next', …)` in component tests that mock the
 * dashboard namespace: the `editor` namespace resolves against the real copy in
 * the current language, everything else behaves as `t(key, { defaultValue })`.
 */
export function reactI18nextMock(getLng: () => string = () => 'nl') {
  return {
    useTranslation: (ns?: string | string[]) => {
      const raw = getLng();
      const lng = raw.toLowerCase().startsWith('nl') ? 'nl' : 'en';
      const t =
        ns === EDITOR_NS
          ? makeT(lng)
          : (key: string, o?: { defaultValue?: string }) => o?.defaultValue ?? key;
      return { t, i18n: { language: raw } };
    },
  };
}
