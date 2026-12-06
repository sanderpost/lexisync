/** Same keys as `T`, any string values: `nl` must mirror `en` exactly. */
export type EditorCopyShape<T> = {
  [K in keyof T]: T[K] extends string ? string : EditorCopyShape<T[K]>;
};
