import type { en } from './en';

type DeepString<T> = { [K in keyof T]: T[K] extends string ? string : DeepString<T[K]> };

/** Same shape as the English source, with plain strings. */
export type AuthCopy = DeepString<typeof en>;
