import { afterEach, describe, expect, it } from 'vitest';
import { countRender, setRenderProbe, type RenderProbe } from './render-probe';

afterEach(() => setRenderProbe(null));

describe('render probe (ED-27)', () => {
  it('counts renders only while a probe is installed', () => {
    countRender('KeyBlock');
    const p: RenderProbe = {};
    setRenderProbe(p);
    countRender('KeyBlock');
    countRender('KeyBlock');
    countRender('LanguageRow');
    setRenderProbe(null);
    countRender('KeyBlock');
    expect(p).toEqual({ KeyBlock: 2, LanguageRow: 1 });
  });
});
