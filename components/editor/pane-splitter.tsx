'use client';

import { useRef, type KeyboardEvent, type PointerEvent } from 'react';
import { clampWidth, resizeByKey, type WidthLimits } from '@/lib/editor-v2/layout';

/**
 * Vertical pane splitter (ED-1). Focusable (Tab), role=separator with
 * aria-valuenow/min/max, resizes with ArrowLeft/ArrowRight (16px) and
 * Home/End, and by pointer drag. `invert` is for the splitter on the left
 * edge of a right-hand pane: dragging left makes that pane wider.
 */
export function PaneSplitter({
  label,
  value,
  limits,
  onChange,
  invert = false,
  controls,
  testId,
}: {
  label: string;
  value: number;
  limits: WidthLimits;
  onChange: (next: number) => void;
  invert?: boolean;
  controls?: string;
  testId?: string;
}) {
  const drag = useRef<{ x: number; start: number } | null>(null);

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    const next = resizeByKey(value, e.key, limits, { invert });
    if (next === null) return;
    e.preventDefault();
    onChange(next);
  }

  function onPointerDown(e: PointerEvent<HTMLDivElement>) {
    drag.current = { x: e.clientX, start: value };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  }

  function onPointerMove(e: PointerEvent<HTMLDivElement>) {
    if (!drag.current) return;
    const dx = e.clientX - drag.current.x;
    const next = drag.current.start + (invert ? -dx : dx);
    onChange(clampWidth(next, limits));
  }

  function onPointerUp(e: PointerEvent<HTMLDivElement>) {
    drag.current = null;
    e.currentTarget.releasePointerCapture?.(e.pointerId);
  }

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuenow={value}
      aria-valuemin={limits.min}
      aria-valuemax={limits.max}
      aria-controls={controls}
      tabIndex={0}
      data-testid={testId}
      onKeyDown={onKeyDown}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      className="group relative w-1 shrink-0 cursor-col-resize bg-lx-line/60 outline-none hover:bg-lx-accent/40 focus-visible:bg-lx-accent"
    >
      <span className="absolute inset-y-0 -left-1 -right-1" aria-hidden />
    </div>
  );
}
