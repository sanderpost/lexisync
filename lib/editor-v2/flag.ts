/**
 * Editor v2 feature flag. Default on; `NEXT_PUBLIC_EDITOR_V2=0` (or `false`,
 * `off`) keeps the legacy editor for one release.
 */
export function isEditorV2On(
  value: string | undefined = process.env.NEXT_PUBLIC_EDITOR_V2,
): boolean {
  const v = (value ?? '').trim().toLowerCase();
  return !(v === '0' || v === 'false' || v === 'off');
}
