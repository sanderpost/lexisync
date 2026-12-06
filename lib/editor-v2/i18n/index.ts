/**
 * Editor v2 i18n (ED-28). The editor's UI copy is the i18next namespace
 * `editor`, bundled in the app (English is the source, Dutch must match key
 * for key). The app's I18nInit registers these resources on its i18next
 * instance, so the editor follows the same language switcher as the rest of
 * the app. Components read it with `useEditorT()`; pure logic takes a `t`.
 */
import { en } from './en';
import { nl } from './nl';

export const EDITOR_NS = 'editor';

/** `resources` for i18next: `{ en: { editor }, nl: { editor } }`. */
export const editorResources = {
  en: { [EDITOR_NS]: en },
  nl: { [EDITOR_NS]: nl },
};

type Plural = 'zero' | 'one' | 'two' | 'few' | 'many' | 'other';
type Flat<T, P extends string = ''> = {
  [K in keyof T & string]: T[K] extends string ? [`${P}${K}`, T[K]] : Flat<T[K], `${P}${K}.`>;
}[keyof T & string];
type Entries = Flat<typeof en>;
type BaseKey<K extends string> = K extends `${infer B}_${Plural}` ? B : K;

/** Every key a caller can pass to `t` (plural keys without their suffix). */
export type CopyKey = BaseKey<Entries[0]>;

type ValueOf<K extends string> =
  Extract<Entries, [K, string]>[1] | Extract<Entries, [`${K}_other`, string]>[1];
type Vars<S extends string> = S extends `${string}{{${infer V}}}${infer R}` ? V | Vars<R> : never;

/** The `{{variables}}` of a key (`count` for plurals), typed from the English text. */
type VarsOf<K extends string> =
  Vars<ValueOf<K>> | (`${K}_other` extends Entries[0] ? 'count' : never);
export type CopyParams<K extends string> = [VarsOf<K>] extends [never]
  ? undefined
  : { [V in VarsOf<K>]: V extends 'count' ? number : string | number };

/** `t` bound to the `editor` namespace, checked against the English key set. */
export type EditorT = <K extends CopyKey>(
  key: K,
  ...args: CopyParams<K> extends undefined ? [] : [params: CopyParams<K>]
) => string;
