// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { SectionIndicator } from '@/components/section-indicator';

describe('SectionIndicator', () => {
  it('parses and renders bars', () => {
    render(<SectionIndicator keyId="common.z.a" sortSegments />);
    const bars = screen.getAllByTestId('section-bar');
    expect(bars).toHaveLength(3);
    expect(bars[1].getAttribute('data-segment')).toBe('a');
  });
  it('collapses >6', () => {
    render(<SectionIndicator keyId="a.b.c.d.e.f.g" />);
    expect(screen.queryByTestId('section-ellipsis')).not.toBeNull();
  });
  it('aria-hidden default', () => {
    const { container } = render(<SectionIndicator keyId="x.y" />);
    expect(
      container.querySelector('[data-testid="section-indicator"]')?.getAttribute('aria-hidden'),
    ).toBe('true');
  });
});
