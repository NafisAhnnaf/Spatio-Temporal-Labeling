'use client';

import { useState, useCallback } from 'react';
import { LabelType, Span } from '@/lib/types';
import { getSegments } from './LabeledText';
import { colorForSpan, colorForType } from '@/lib/spanColors';

interface Props {
  stemText: string;
  spans: Span[];
  onAddSpan: (
    labelType: LabelType,
    spanText: string,
    charStart: number,
    charEnd: number,
    isPoint: boolean,
  ) => void;
  onDeleteSpan: (spanId: number) => void;
}

function getStemCharOffset(container: HTMLElement, node: Node, offset: number): number {
  const targetElement =
    node.nodeType === Node.ELEMENT_NODE ? (node as HTMLElement) : node.parentElement;
  const segEl = targetElement?.closest('[data-segment-start]');
  if (segEl) {
    const segStart = parseInt(segEl.getAttribute('data-segment-start') || '0', 10);
    const stemSpan = segEl.querySelector('[data-stem-text]') || segEl;
    let charOffsetInSeg = 0;
    const walker = document.createTreeWalker(stemSpan, NodeFilter.SHOW_TEXT);
    let curr = walker.nextNode();
    while (curr) {
      if (curr === node) return segStart + charOffsetInSeg + offset;
      charOffsetInSeg += curr.nodeValue?.length || 0;
      curr = walker.nextNode();
    }
    return segStart + charOffsetInSeg;
  }

  let totalChars = 0;
  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT, {
    acceptNode(n) {
      if (
        n.parentElement?.closest('button') ||
        n.parentElement?.closest('.hover-actions-dropdown')
      ) {
        return NodeFilter.FILTER_REJECT;
      }
      return NodeFilter.FILTER_ACCEPT;
    },
  });
  let curr = walker.nextNode();
  while (curr) {
    if (curr === node) return totalChars + offset;
    totalChars += curr.nodeValue?.length || 0;
    curr = walker.nextNode();
  }
  return totalChars;
}

export default function TextLabeler({
  stemText,
  spans,
  onAddSpan,
  onDeleteSpan,
}: Props) {
  const [pendingType, setPendingType] = useState<LabelType>('Event');
  const [pointMode, setPointMode] = useState(false);
  const [hoveredSegment, setHoveredSegment] = useState<string | null>(null);

  const handleMouseUp = useCallback(() => {
    const selection = window.getSelection();
    if (!selection || selection.isCollapsed) return;

    const range = selection.getRangeAt(0);
    const container = document.getElementById('text-labeler-content');
    if (!container || !container.contains(range.commonAncestorContainer)) return;

    const rawStart = getStemCharOffset(container, range.startContainer, range.startOffset);
    const rawEnd = getStemCharOffset(container, range.endContainer, range.endOffset);
    const start = Math.min(rawStart, rawEnd);
    const end = Math.max(rawStart, rawEnd);

    const rawSlice = stemText.slice(start, end);
    const selectedText = range.toString().trim();
    if (!selectedText) return;

    const leadingWhitespace = rawSlice.length - rawSlice.trimStart().length;
    let charStart = start + leadingWhitespace;
    let charEnd = charStart + selectedText.length;

    if (stemText.slice(charStart, charEnd) !== selectedText) {
      const searchWindowStart = Math.max(0, charStart - 30);
      const searchWindow = stemText.slice(searchWindowStart, charEnd + 30);
      const foundRel = searchWindow.indexOf(selectedText);
      if (foundRel !== -1) {
        charStart = searchWindowStart + foundRel;
        charEnd = charStart + selectedText.length;
      }
    }

    const spanText = stemText.slice(charStart, charEnd);
    if (!spanText.trim()) return;

    selection.removeAllRanges();
    onAddSpan(pendingType, spanText, charStart, charEnd, pointMode);
  }, [pendingType, pointMode, onAddSpan, stemText]);

  const segments = getSegments(stemText, spans);

  return (
    <div>
      {/* Label type picker */}
      <div
        style={{
          display: 'flex',
          gap: 8,
          marginBottom: 12,
          alignItems: 'center',
          flexWrap: 'wrap',
        }}
      >
        <span style={{ fontSize: 13, color: 'var(--text-muted)' }}>Label as:</span>
        {(['Event', 'Time'] as const).map(type => {
          const colors = colorForType(type);
          return (
            <button
              key={type}
              onClick={() => setPendingType(type)}
              aria-pressed={pendingType === type}
              style={{
                padding: '4px 14px',
                borderRadius: 6,
                border: `2px solid ${pendingType === type ? colors.border : 'var(--border-input)'}`,
                background: pendingType === type ? colors.bg : 'var(--surface)',
                color: pendingType === type ? colors.text : 'var(--text-primary)',
                fontWeight: pendingType === type ? 600 : 400,
                cursor: 'pointer',
                fontSize: 13,
              }}
            >
              {type}
            </button>
          );
        })}
        <label
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
            fontSize: 13,
            color: 'var(--text-muted)',
            marginLeft: 4,
          }}
        >
          <input
            type="checkbox"
            checked={pointMode}
            onChange={e => setPointMode(e.target.checked)}
          />
          Point (single instant)
        </label>
        <span style={{ fontSize: 12, color: 'var(--text-disabled)', marginLeft: 4 }}>
          — select text below to label
        </span>
      </div>

      {/* Text display */}
      <div
        id="text-labeler-content"
        onMouseUp={handleMouseUp}
        style={{
          padding: 16,
          border: '1px solid var(--border)',
          borderRadius: 8,
          lineHeight: 2,
          fontSize: 15,
          cursor: 'text',
          userSelect: 'text',
          background: 'var(--surface-alt)',
        }}
      >
        {segments.map(seg => {
          if (seg.spans.length === 0) {
            return (
              <span
                key={`${seg.start}-${seg.end}`}
                data-segment-start={seg.start}
                data-segment-end={seg.end}
                data-stem-text="true"
              >
                {seg.text}
              </span>
            );
          }

          const primary = seg.spans[0];
          const colors = colorForSpan(primary);
          const segKey = `${seg.start}-${seg.end}`;
          const isHovered = hoveredSegment === segKey;

          return (
            <mark
              key={segKey}
              data-segment-start={seg.start}
              data-segment-end={seg.end}
              onMouseEnter={() => setHoveredSegment(segKey)}
              onMouseLeave={() => setHoveredSegment(null)}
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
                cursor: 'default',
              }}
            >
              <span data-stem-text="true">{seg.text}</span>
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
                  </span>
                ))}
              </span>
              {isHovered && (
                <span
                  className="hover-actions-dropdown"
                  style={{
                    display: 'inline-flex',
                    gap: 2,
                    marginLeft: 2,
                    lineHeight: 1,
                  }}
                  onMouseDown={e => e.preventDefault()}
                >
                  {seg.spans.map(s => (
                    <button
                      key={s.id}
                      onClick={e => {
                        e.stopPropagation();
                        onDeleteSpan(s.id);
                      }}
                      onMouseDown={e => e.preventDefault()}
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

      {/* Span list */}
      {spans.length > 0 && (
        <div style={{ marginTop: 12 }}>
          <div
            style={{
              fontSize: 12,
              fontWeight: 600,
              color: 'var(--text-muted)',
              marginBottom: 6,
            }}
          >
            LABELED SPANS
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {spans.map(s => {
              const colors = colorForSpan(s);
              return (
                <div
                  key={s.id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                    padding: '3px 8px',
                    borderRadius: 20,
                    background: colors.bg,
                    border: `1px solid ${colors.border}`,
                    fontSize: 13,
                  }}
                >
                  <span style={{ fontWeight: 700, color: colors.text }}>
                    {s.seq_label}
                  </span>
                  {s.is_point && (
                    <span
                      style={{
                        fontSize: 10,
                        fontWeight: 600,
                        color: colors.text,
                        opacity: 0.8,
                      }}
                    >
                      point
                    </span>
                  )}
                  <span
                    style={{
                      color: 'var(--text-primary)',
                      maxWidth: 160,
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    &ldquo;{s.span_text}&rdquo;
                  </span>
                  <button
                    onClick={() => onDeleteSpan(s.id)}
                    aria-label={`Remove ${s.seq_label}`}
                    style={{
                      border: 'none',
                      background: 'none',
                      cursor: 'pointer',
                      color: 'var(--text-disabled)',
                      padding: 0,
                      lineHeight: 1,
                      fontSize: 14,
                    }}
                    title="Remove span"
                  >
                    ×
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
