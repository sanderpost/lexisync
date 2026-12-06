/**
 * ED-27: render counter for perf tests ("why did you render" light). A no-op
 * unless a test installs a probe, so production pays one null check per render.
 */
export type RenderProbe = Record<string, number>;

let probe: RenderProbe | null = null;

/** Install (or remove with null) the counter object renders are added to. */
export function setRenderProbe(next: RenderProbe | null): void {
  probe = next;
}

/** Count one render of `name` when a probe is installed. */
export function countRender(name: string): void {
  if (probe) probe[name] = (probe[name] ?? 0) + 1;
}
