'use client';

import { Span } from '@/lib/types';
import { colorForSpan } from '@/lib/spanColors';

interface Segment {
  text: string;
  start: number;
  end: number;
  spans: Span[];
}

export function getSegments(text: string, spans: Span[]): Segment[] {
  if (spans.length === 0) return [{ text, start: 0, end: text.length, spans: [] }];

  const boundaries = new Set<number>([0, text.length]);
  for (const s of spans) {
    boundaries.add(Math.max(0, Math.min(text.length, s.char_start)));
    boundaries.add(Math.max(0, Math.min(text.length, s.char_end)));
  }
  const sorted = Array.from(boundaries).sort((a, b) => a - b);

  return sorted.slice(0, -1).map((start, idx) => {
    const end = sorted[idx + 1];
    const covering = spans.filter(s => s.char_start <= start && s.char_end >= end);
    return { text: text.slice(start, end), start, end, spans: covering };
  });
}

interface Props {
  stemText: string;
  spans: Span[];
  onDeleteSpan?: (spanId: number) => void;
  interactive?: boolean;
}

export default function LabeledText({
  stemText,
  spans,
  onDeleteSpan,
  interactive = false,
}: Props) {
  const segments = getSegments(stemText, spans);

  return (
    <div
      style={{
        padding: 16,
        border: '1px solid var(--border)',
        borderRadius: 8,
        lineHeight: 2,
        fontSize: 14,
        background: 'var(--surface-alt)',
      }}
    >
      {segments.map(seg => {
        if (seg.spans.length === 0) {
          return <span key={`${seg.start}-${seg.end}`}>{seg.text}</span>;
        }

        const primary = seg.spans[0];
        const colors = colorForSpan(primary);
        const segKey = `${seg.start}-${seg.end}`;

        return (
          <mark
            key={segKey}
            title={seg.spans
              .map(s => `${s.seq_label} (${s.label_type}): ${s.span_text}`)
              .join('\n')}
            style={{
              background: colors.bg,
              color: colors.text,
              borderBottom: `2px solid ${colors.border}`,
              borderRadius: 3,
              padding: '1px 2px',
              position: 'relative',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 4,
            }}
          >
            <span>{seg.text}</span>
            <span style={{ display: 'inline-flex', gap: 2, lineHeight: 1 }}>
              {seg.spans.map(s => (
                <span
                  key={s.id}
                  style={{
                    fontSize: 9,
                    fontWeight: 700,
                    padding: '1px 3px',
                    borderRadius: 3,
                    background: colors.border,
                    color: '#fff',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {s.seq_label}
                  {s.is_point ? '•' : ''}
                </span>
              ))}
            </span>
            {interactive && onDeleteSpan && (
              <span
                style={{ display: 'inline-flex', gap: 2, lineHeight: 1 }}
                onMouseDown={e => e.preventDefault()}
              >
                {seg.spans.map(s => (
                  <button
                    key={s.id}
                    onClick={() => onDeleteSpan(s.id)}
                    title={`Remove ${s.seq_label}`}
                    aria-label={`Remove ${s.seq_label}`}
                    style={{
                      border: 'none',
                      background: colors.border,
                      color: '#fff',
                      borderRadius: '50%',
                      width: 14,
                      height: 14,
                      cursor: 'pointer',
                      fontSize: 11,
                      lineHeight: 1,
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      padding: 0,
                      flexShrink: 0,
                    }}
                  >
                    ×
                  </button>
                ))}
              </span>
            )}
          </mark>
        );
      })}
    </div>
  );
}
