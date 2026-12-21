import React from 'react';

const COLORS = ['bg-slate-400', 'bg-sky-400', 'bg-indigo-400', 'bg-violet-400', 'bg-slate-400'];

export function SectionIndicator({
  keyId,
  sortSegments = false,
  variant = 'inline',
  onSegmentClick,
}: {
  keyId: string;
  sortSegments?: boolean;
  variant?: 'inline' | 'inspector';
  onSegmentClick?: (segment: string, depth: number) => void;
}) {
  const segments = React.useMemo(() => {
    const parts = keyId.split('.').filter(Boolean);
    if (parts.length <= 1) return parts;
    const [ns, ...rest] = parts;
    const sorted = sortSegments ? [...rest].sort() : rest;
    return [ns, ...sorted];
  }, [keyId, sortSegments]);

  const display =
    segments.length > 6 ? [segments[0], '…', segments[segments.length - 1]] : segments;

  const barHeight = variant === 'inspector' ? 'h-2' : 'h-1.5';

  return (
    <span
      data-testid="section-indicator"
      aria-hidden={onSegmentClick ? undefined : 'true'}
      className="inline-flex items-center gap-1"
    >
      {display.map((seg, i) => {
        if (seg === '…') {
          return (
            <span
              key="ellipsis"
              data-testid="section-ellipsis"
              className="text-xs text-slate-600 dark:text-slate-300"
            >
              …
            </span>
          );
        }
        const depth = Math.min(i, COLORS.length - 1);
        const label = i === 0 ? 'Namespace' : 'Subnamespace';
        const bar = (
          <span
            data-testid="section-bar"
            data-segment={seg}
            data-depth={depth}
            title={`${label}: ${seg}`}
            className={`${barHeight} min-w-[12px] max-w-[48px] rounded ${COLORS[depth]}`}
            style={{ width: 12 + Math.min(seg.length, 6) * 4 }}
          />
        );
        if (onSegmentClick) {
          return (
            <button
              key={`${seg}-${i}`}
              type="button"
              aria-label={`Filter by ${seg}`}
              onClick={() => onSegmentClick(seg, depth)}
            >
              {bar}
            </button>
          );
        }
        return <React.Fragment key={`${seg}-${i}`}>{bar}</React.Fragment>;
      })}
    </span>
  );
}
