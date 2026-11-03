// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import React from 'react';
import { EditorInspector } from './editor-inspector';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string, o?: any) => o?.defaultValue ?? k }),
}));

describe('EditorInspector', () => {
  it('empty state', () => {
    render(<EditorInspector />);
    expect(screen.getByTestId('editor-inspector')).toBeTruthy();
    expect(screen.getByTestId('inspector-empty')).toBeTruthy();
  });

  it('selected state', () => {
    render(
      <EditorInspector selected={{ id: 'id-1', identifier: 'hello.world', namespace: 'common' }} />,
    );
    expect(screen.getByText('hello.world')).toBeTruthy();
    expect(screen.getByText('id-1')).toBeTruthy();
  });
});
