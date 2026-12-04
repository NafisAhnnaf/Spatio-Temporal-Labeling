'use client';

import { useRef, useState, useCallback, useEffect, useMemo } from 'react';
import { Span } from '@/lib/types';
import { colorForSpan } from '@/lib/spanColors';

interface Props {
  spans: Span[];
  onUpdateSpan?: (spanId: number, tlStart: number, tlEnd: number, isPoint?: boolean) => void;
  readOnly?: boolean;
}

const TRACK_HEIGHT = 40;
const TRACK_GAP = 8;
const LABEL_WIDTH = 220;
const MIN_DURATION = 0.5;
const MIN_PIXEL_WIDTH = 6;
const TIMELINE_MIN = 0;
const TIMELINE_MAX = 100;
const SNAP_THRESHOLD_PX = 8;
const SNAP_EPSILON = 1e-6;
const FIXED_SNAP_TARGETS = [TIMELINE_MIN, 50, TIMELINE_MAX];

const isPointSpan = (span: Span) =>
  Boolean(span.is_point) || Math.abs(span.tl_end - span.tl_start) < SNAP_EPSILON;

const getSpanMetrics = (span: Span, trackWidthPx: number) => {
  const leftPx = (span.tl_start / (TIMELINE_MAX - TIMELINE_MIN)) * trackWidthPx;
  const rawWidthPx = ((span.tl_end - span.tl_start) / (TIMELINE_MAX - TIMELINE_MIN)) * trackWidthPx;
  const point = isPointSpan(span);
  const finalWidth = point ? 12 : Math.max(MIN_PIXEL_WIDTH, rawWidthPx);
  return { leftPx: point ? leftPx - finalWidth / 2 : leftPx, finalWidth, point };
};

const round1 = (v: number) => Math.round(v * 10) / 10;
const clamp = (v: number) => Math.max(TIMELINE_MIN, Math.min(TIMELINE_MAX, v));

const findSnap = (value: number, targets: number[], threshold: number): number | null => {
  let best: number | null = null;
  let bestDist = threshold;
  for (const t of targets) {
    const d = Math.abs(t - value);
    if (d <= bestDist) {
      best = t;
      bestDist = d;
    }
  }
  return best;
};

type DragMode = 'move' | 'resize-left' | 'resize-right';

export default function Timeline({ spans, onUpdateSpan, readOnly = false }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [trackWidthPx, setTrackWidthPx] = useState<number>(760);
  const [dragging, setDragging] = useState<{
    spanId: number;
    mode: DragMode;
    startX: number;
    origStart: number;
    origEnd: number;
  } | null>(null);
  const draggingRef = useRef(false);
  const [hoveredSpanId, setHoveredSpanId] = useState<number | null>(null);
  const [localSpans, setLocalSpans] = useState<Span[]>(spans);
  const [snapGuides, setSnapGuides] = useState<number[]>([]);

  useEffect(() => {
    if (!draggingRef.current) setLocalSpans(spans);
  }, [spans]);

  const pxPerUnit = useMemo(
    () => trackWidthPx / (TIMELINE_MAX - TIMELINE_MIN),
    [trackWidthPx],
  );

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const measure = () => {
      const w = el.clientWidth - LABEL_WIDTH;
      setTrackWidthPx(w > 0 ? w : 760);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const beginDrag = useCallback(
    (e: React.PointerEvent, spanId: number, mode: DragMode) => {
      if (readOnly) return;
      e.preventDefault();
      const span = localSpans.find(s => s.id === spanId);
      if (!span) return;
      draggingRef.current = true;
      setDragging({
        spanId,
        mode,
        startX: e.clientX,
        origStart: span.tl_start,
        origEnd: span.tl_end,
      });
    },
    [localSpans, readOnly],
  );

  useEffect(() => {
    if (!dragging) return;
    const onMove = (e: PointerEvent) => {
      const dx = e.clientX - dragging.startX;
      const dUnits = dx / pxPerUnit;
      const current = localSpans.find(s => s.id === dragging.spanId);
      if (!current) return;

      const point = isPointSpan(current);
      const snapEnabled = !e.altKey && !point;
      const threshold = SNAP_THRESHOLD_PX / pxPerUnit;
      const targets = snapEnabled
        ? [
            ...FIXED_SNAP_TARGETS,
            ...localSpans
              .filter(s => s.id !== dragging.spanId)
              .flatMap(s => [s.tl_start, s.tl_end]),
          ]
        : [];

      let start = current.tl_start;
      let end = current.tl_end;

      if (dragging.mode === 'move') {
        const len = dragging.origEnd - dragging.origStart;
        start = clamp(dragging.origStart + dUnits);
        end = clamp(start + len);
        start = end - len;
        if (snapEnabled) {
          const snapStart = findSnap(start, targets, threshold);
          const snapEnd = findSnap(end, targets, threshold);
          const shiftStart = snapStart === null ? null : snapStart - start;
          const shiftEnd = snapEnd === null ? null : snapEnd - end;
          let shift = 0;
          if (
            shiftStart !== null &&
            (shiftEnd === null || Math.abs(shiftStart) <= Math.abs(shiftEnd))
          ) {
            shift = shiftStart;
          } else if (shiftEnd !== null) {
            shift = shiftEnd;
          }
          start = clamp(start + shift);
          end = clamp(start + len);
          start = end - len;
        }
      } else if (dragging.mode === 'resize-left') {
        const maxStart = dragging.origEnd - MIN_DURATION;
        start = clamp(Math.min(maxStart, dragging.origStart + dUnits));
        if (snapEnabled) {
          const snap = findSnap(start, targets.filter(t => t <= maxStart), threshold);
          if (snap !== null) start = snap;
        }
      } else {
        const minEnd = dragging.origStart + MIN_DURATION;
        end = clamp(Math.max(minEnd, dragging.origEnd + dUnits));
        if (snapEnabled) {
          const snap = findSnap(end, targets.filter(t => t >= minEnd), threshold);
          if (snap !== null) end = snap;
        }
      }

      start = round1(start);
      end = round1(end);
      if (end < start) end = start;

      setSnapGuides(
        snapEnabled
          ? [start, end].filter(v => targets.some(t => Math.abs(t - v) < SNAP_EPSILON))
          : [],
      );
      setLocalSpans(prev =>
        prev.map(s =>
          s.id === dragging.spanId ? { ...s, tl_start: start, tl_end: end } : s,
        ),
      );
    };

    const onUp = () => {
      const updated = localSpans.find(s => s.id === dragging.spanId);
      if (updated) {
        onUpdateSpan?.(
          updated.id,
          updated.tl_start,
          updated.tl_end,
          isPointSpan(updated),
        );
      }
      draggingRef.current = false;
      setSnapGuides([]);
      setDragging(null);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [dragging, localSpans, onUpdateSpan, pxPerUnit]);

  const commitSpan = (span: Span, start: number, end: number) => {
    const point = isPointSpan(span);
    let nextStart = clamp(start);
    let nextEnd = point ? nextStart : clamp(end);
    if (nextEnd < nextStart) nextEnd = Math.min(TIMELINE_MAX, nextStart + MIN_DURATION);
    nextStart = round1(nextStart);
    nextEnd = round1(nextEnd);
    if (nextEnd < nextStart) nextStart = nextEnd;
    setLocalSpans(prev =>
      prev.map(s =>
        s.id === span.id ? { ...s, tl_start: nextStart, tl_end: nextEnd } : s,
      ),
    );
    onUpdateSpan?.(span.id, nextStart, nextEnd, point);
  };

  const handleManualChange = (
    span: Span,
    field: 'tl_start' | 'tl_end',
    raw: string,
  ) => {
    const val = parseFloat(raw);
    if (Number.isNaN(val)) return;
    const point = isPointSpan(span);
    if (point) {
      commitSpan(span, val, val);
    } else if (field === 'tl_start') {
      commitSpan(span, val, span.tl_end);
    } else {
      commitSpan(span, span.tl_start, val);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent, span: Span) => {
    if (readOnly) return;
    const step = e.shiftKey ? 10 : e.altKey ? 0.1 : 1;
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    const delta = e.key === 'ArrowLeft' ? -step : step;
    const point = isPointSpan(span);
    if (point) {
      const value = round1(clamp(span.tl_start + delta));
      commitSpan(span, value, value);
      return;
    }
    if (e.metaKey || e.ctrlKey) {
      // Resize with Ctrl/Cmd + arrows.
      commitSpan(span, span.tl_start, span.tl_end + delta);
    } else {
      const len = span.tl_end - span.tl_start;
      const start = round1(clamp(span.tl_start + delta));
      commitSpan(span, start, start + len);
    }
  };

  if (localSpans.length === 0) {
    return (
      <div
        style={{
          padding: 24,
          textAlign: 'center',
          color: 'var(--text-disabled)',
          fontSize: 14,
        }}
      >
        No events labeled yet. Label events in Step 1 to populate the timeline.
      </div>
    );
  }

  const totalHeight = localSpans.length * (TRACK_HEIGHT + TRACK_GAP) + 8;
  const ticks = Array.from({ length: 11 }, (_, i) => i * 10);

  return (
    <div>
      <div ref={containerRef} style={{ overflowX: 'auto' }}>
        <div style={{ display: 'flex', marginLeft: LABEL_WIDTH, marginBottom: 2 }}>
          {ticks.map(t => (
            <div
              key={t}
              style={{
                flex: t === 100 ? 0 : 1,
                minWidth: trackWidthPx / 10,
                fontSize: 10,
                color: 'var(--text-disabled)',
                borderLeft: '1px solid var(--border)',
                paddingLeft: 2,
              }}
            >
              {t}
            </div>
          ))}
        </div>

        <div style={{ position: 'relative', height: totalHeight }}>
          <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none', zIndex: 0 }}>
            {ticks.map(t => (
              <div
                key={`grid-${t}`}
                style={{
                  position: 'absolute',
                  left: LABEL_WIDTH + (t / (TIMELINE_MAX - TIMELINE_MIN)) * trackWidthPx,
                  top: 0,
                  bottom: 0,
                  width: 1,
                  background: [0, 50, 100].includes(t)
                    ? 'rgba(255,255,255,0.15)'
                    : 'rgba(255,255,255,0.06)',
                }}
              />
            ))}
          </div>

          {localSpans.map((span, idx) => {
            const colors = colorForSpan(span);
            const top = idx * (TRACK_HEIGHT + TRACK_GAP);
            const { leftPx, finalWidth, point } = getSpanMetrics(span, trackWidthPx);
            const active = dragging?.spanId === span.id || hoveredSpanId === span.id;

            return (
              <div
                key={span.id}
                style={{
                  position: 'absolute',
                  top,
                  left: 0,
                  right: 0,
                  height: TRACK_HEIGHT,
                }}
              >
                <div
                  style={{
                    position: 'absolute',
                    left: 0,
                    top: 0,
                    bottom: 0,
                    width: LABEL_WIDTH,
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                    padding: '0 8px',
                    overflow: 'hidden',
                  }}
                >
                  <span style={{ fontWeight: 700, color: colors.bg, flexShrink: 0 }}>
                    {span.seq_label}
                  </span>
                  {point && (
                    <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>point</span>
                  )}
                  <span
                    style={{
                      color: 'var(--text-muted)',
                      fontWeight: 400,
                      fontSize: 11,
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {span.span_text}
                  </span>
                </div>

                <div
                  style={{
                    position: 'absolute',
                    left: LABEL_WIDTH,
                    right: 0,
                    top: 0,
                    bottom: 0,
                  }}
                >
                  <div
                    style={{
                      position: 'absolute',
                      inset: 0,
                      background: 'var(--surface-alt)',
                      border: '1px solid var(--border)',
                      borderRadius: 4,
                    }}
                  />

                  <div
                    role="slider"
                    tabIndex={readOnly ? -1 : 0}
                    aria-label={`${span.seq_label} ${point ? 'point at' : 'from'} ${span.tl_start}${point ? '' : ` to ${span.tl_end}`}`}
                    aria-valuemin={TIMELINE_MIN}
                    aria-valuemax={TIMELINE_MAX}
                    aria-valuenow={span.tl_start}
                    onPointerDown={e => beginDrag(e, span.id, 'move')}
                    onKeyDown={e => handleKeyDown(e, span)}
                    onMouseEnter={() => setHoveredSpanId(span.id)}
                    onMouseLeave={() => setHoveredSpanId(null)}
                    title={`${span.seq_label}: ${span.span_text} [${span.tl_start}–${span.tl_end}]`}
                    style={{
                      position: 'absolute',
                      left: leftPx,
                      width: finalWidth,
                      height: TRACK_HEIGHT,
                      background: colors.bg,
                      borderRadius: point ? 2 : 4,
                      cursor: readOnly ? 'default' : 'grab',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 4,
                      fontSize: 10,
                      color: colors.text,
                      fontWeight: 600,
                      userSelect: 'none',
                      touchAction: 'none',
                      boxShadow: active ? '0 2px 8px rgba(0,0,0,0.2)' : 'none',
                      transition: dragging ? 'none' : 'box-shadow 0.1s',
                      overflow: 'hidden',
                      whiteSpace: 'nowrap',
                      padding: point ? 0 : '0 10px',
                      zIndex: 1,
                      transform: point ? 'rotate(45deg)' : undefined,
                      outline: active ? `2px solid ${colors.border}` : 'none',
                      outlineOffset: 2,
                    }}
                  >
                    {!point && (
                      <span style={{ pointerEvents: 'none', flexShrink: 0 }}>
                        {span.seq_label}
                      </span>
                    )}
                    {!readOnly && !point && (
                      <>
                        <div
                          onPointerDown={e => {
                            e.stopPropagation();
                            beginDrag(e, span.id, 'resize-left');
                          }}
                          style={{
                            position: 'absolute',
                            left: 0,
                            top: 0,
                            width: 8,
                            height: '100%',
                            cursor: 'ew-resize',
                            background: 'rgba(255,255,255,0.3)',
                            borderRadius: '4px 0 0 4px',
                          }}
                        />
                        <div
                          onPointerDown={e => {
                            e.stopPropagation();
                            beginDrag(e, span.id, 'resize-right');
                          }}
                          style={{
                            position: 'absolute',
                            right: 0,
                            top: 0,
                            width: 8,
                            height: '100%',
                            cursor: 'ew-resize',
                            background: 'rgba(255,255,255,0.3)',
                            borderRadius: '0 4px 4px 0',
                          }}
                        />
                      </>
                    )}
                  </div>
                </div>
              </div>
            );
          })}

          <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none', zIndex: 2 }}>
            {dragging &&
              snapGuides.map(v => {
                const rows = localSpans
                  .map((s, i) =>
                    Math.abs(s.tl_start - v) < SNAP_EPSILON ||
                    Math.abs(s.tl_end - v) < SNAP_EPSILON
                      ? i
                      : -1,
                  )
                  .filter(i => i >= 0);
                if (rows.length === 0) return null;
                const minRow = Math.min(...rows);
                const maxRow = Math.max(...rows);
                const top =
                  rows.length > 1 ? minRow * (TRACK_HEIGHT + TRACK_GAP) - 4 : 0;
                const bottom =
                  rows.length > 1
                    ? maxRow * (TRACK_HEIGHT + TRACK_GAP) + TRACK_HEIGHT + 4
                    : totalHeight;
                return (
                  <div
                    key={`snap-${v}`}
                    style={{
                      position: 'absolute',
                      left: LABEL_WIDTH + v * pxPerUnit - 0.5,
                      top,
                      height: bottom - top,
                      width: 1,
                      background: '#ec4899',
                      boxShadow: '0 0 4px rgba(236,72,153,0.6)',
                    }}
                  />
                );
              })}
            {(() => {
              const activeId = dragging?.spanId ?? hoveredSpanId;
              if (activeId === null) return null;
              const activeSpan = localSpans.find(s => s.id === activeId);
              if (!activeSpan) return null;
              const { leftPx, finalWidth } = getSpanMetrics(activeSpan, trackWidthPx);
              return [
                { x: leftPx, val: activeSpan.tl_start },
                { x: leftPx + finalWidth, val: activeSpan.tl_end },
              ].map((item, i) => (
                <div
                  key={i}
                  style={{
                    position: 'absolute',
                    left: LABEL_WIDTH + item.x,
                    top: 0,
                    bottom: 0,
                    width: 2,
                    background: '#f59e0b',
                    boxShadow: '0 0 8px rgba(245,158,11,0.35)',
                  }}
                >
                  <div
                    style={{
                      position: 'absolute',
                      left: 6,
                      top: -18,
                      fontSize: 11,
                      fontWeight: 600,
                      color: '#f59e0b',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {Math.round(item.val * 10) / 10}
                  </div>
                </div>
              ));
            })()}
          </div>
        </div>
      </div>

      {!readOnly && (
        <div style={{ marginTop: 16 }}>
          <div
            style={{
              fontSize: 12,
              fontWeight: 600,
              color: 'var(--text-muted)',
              marginBottom: 6,
            }}
          >
            MANUAL POSITION INPUTS
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {localSpans.map(span => {
              const point = isPointSpan(span);
              return (
                <div
                  key={span.id}
                  style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}
                >
                  <span
                    style={{
                      width: 168,
                      fontWeight: 700,
                      color: colorForSpan(span).bg,
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {span.seq_label} {span.span_text}
                  </span>
                  <label style={{ color: 'var(--text-muted)' }}>
                    {point ? 'Point:' : 'Start:'}
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    step={0.1}
                    value={span.tl_start}
                    onChange={e => handleManualChange(span, 'tl_start', e.target.value)}
                    onBlur={() => commitSpan(span, span.tl_start, span.tl_end)}
                    aria-label={`${span.seq_label} start`}
                    style={{
                      width: 70,
                      padding: '2px 6px',
                      border: '1px solid var(--border-input)',
                      borderRadius: 4,
                      fontSize: 13,
                    }}
                  />
                  {!point && (
                    <>
                      <label style={{ color: 'var(--text-muted)' }}>End:</label>
                      <input
                        type="number"
                        min={0}
                        max={100}
                        step={0.1}
                        value={span.tl_end}
                        onChange={e => handleManualChange(span, 'tl_end', e.target.value)}
                        onBlur={() => commitSpan(span, span.tl_start, span.tl_end)}
                        aria-label={`${span.seq_label} end`}
                        style={{
                          width: 70,
                          padding: '2px 6px',
                          border: '1px solid var(--border-input)',
                          borderRadius: 4,
                          fontSize: 13,
                        }}
                      />
                    </>
                  )}
                </div>
              );
            })}
          </div>
          <p style={{ fontSize: 11, color: 'var(--text-disabled)', marginTop: 8 }}>
            Drag to move. Drag the edges to resize. Arrow keys nudge by 1 unit,
            Shift+Arrow by 10, Alt+Arrow by 0.1. Hold Alt while dragging to
            disable snapping.
          </p>
        </div>
      )}
    </div>
  );
}
