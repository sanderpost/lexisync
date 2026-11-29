// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { EditorToolbar } from './editor-toolbar';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string, o?: any) => o?.defaultValue ?? k }),
}));

describe('EditorToolbar', () => {
  it('renders controls and toggles density', () => {
    const onDensityChange = vi.fn();
    render(
      <EditorToolbar
        density="comfortable"
        onDensityChange={onDensityChange}
        search=""
        onSearchChange={vi.fn()}
        namespaces={['common', 'auth']}
        namespace="common"
        onNamespaceChange={vi.fn()}
      />,
    );
    expect(screen.getByTestId('editor-toolbar')).toBeTruthy();
    expect(screen.getByTestId('editor-search')).toBeTruthy();
    const toggle = screen.getByTestId('density-toggle');
    expect(toggle.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(toggle);
    expect(onDensityChange).toHaveBeenCalledWith('compact');
  });

  it('compact density shows pressed', () => {
    render(
      <EditorToolbar
        density="compact"
        onDensityChange={vi.fn()}
        search="foo"
        onSearchChange={vi.fn()}
        namespaces={['common']}
        namespace="common"
        onNamespaceChange={vi.fn()}
      />,
    );
    expect(screen.getByTestId('density-toggle').getAttribute('aria-pressed')).toBe('true');
    expect((screen.getByTestId('editor-search') as HTMLInputElement).value).toBe('foo');
  });
});
