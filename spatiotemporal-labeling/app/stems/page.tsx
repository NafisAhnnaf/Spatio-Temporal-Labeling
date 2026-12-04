'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ApiError, listStems, createBatch, importStems, getStemStats } from '@/lib/api';
import { StemOut, StemsListResponse, StemStats } from '@/lib/types';
import { useAuth } from '@/lib/AuthContext';
import WorkspaceShell from '@/components/WorkspaceShell';

type StatusFilter = 'all' | 'available' | 'in-review' | 'completed' | 'mine' | 're-evaluate' | 'booked' | 'blacklisted';

interface StatusTab {
  value: StatusFilter;
  label: string;
  dotColor?: string;
  activeBg?: string;
  activeColor?: string;
  borderColor?: string;
  badge?: (stats: StemStats | null, total: number) => number | undefined;
}

const STATUS_TABS: StatusTab[] = [
  {
    value: 'all',
    label: 'All',
    badge: (stats, total) => stats ? stats.total_stems : total,
    dotColor: '#6b7280',
    activeBg: '#374151',
    activeColor: '#fff',
    borderColor: '#374151',
  },
  {
    value: 'available',
    label: 'Available',
    badge: (stats) => stats ? stats.remaining_stems : undefined,
    dotColor: '#16a34a',
    activeBg: '#16a34a',
    activeColor: '#fff',
    borderColor: '#16a34a',
  },
  {
    value: 'in-review',
    label: 'In Review',
    badge: (stats) => stats ? stats.under_review_stems : undefined,
    dotColor: '#8b5cf6',
    activeBg: '#8b5cf6',
    activeColor: '#fff',
    borderColor: '#8b5cf6',
  },
  {
    value: 'completed',
    label: 'Completed',
    badge: (stats) => stats ? stats.completed_stems : undefined,
    dotColor: '#059669',
    activeBg: '#059669',
    activeColor: '#fff',
    borderColor: '#059669',
  },
  {
    value: 're-evaluate',
    label: 'Needs Fix',
    dotColor: '#f59e0b',
    activeBg: '#d97706',
    activeColor: '#fff',
    borderColor: '#d97706',
  },
  {
    value: 'booked',
    label: 'Locked',
    dotColor: '#f59e0b',
    activeBg: '#b45309',
    activeColor: '#fff',
    borderColor: '#b45309',
  },
  {
    value: 'mine',
    label: 'Booked by me',
    dotColor: '#2563eb',
    activeBg: '#2563eb',
    activeColor: '#fff',
    borderColor: '#2563eb',
  },
  {
    value: 'blacklisted',
    label: 'Blacklisted',
    dotColor: '#ef4444',
    activeBg: '#dc2626',
    activeColor: '#fff',
    borderColor: '#dc2626',
  },
];

function formatWhen(ts: string | null): string {
  if (!ts) return '';
  const d = new Date(ts);
  const now = new Date();
  const diffMs = d.getTime() - now.getTime();
  const diffMin = Math.round(diffMs / 60000);
  if (diffMin <= 0) return 'now';
  if (diffMin < 60) return `in ${diffMin}m`;
  const h = Math.floor(diffMin / 60);
  const m = diffMin % 60;
  return `in ${h}h ${m}m`;
}

function statusBadge(s: StemOut) {
  if (s.state === 'blacklisted' || s.is_blacklisted) {
    return (
      <span
        title={s.blacklist_reason ? `Reason: ${s.blacklist_reason}` : 'Marked unannotable'}
        style={{
          padding: '2px 8px',
          borderRadius: 20,
          fontSize: 11,
          fontWeight: 600,
          background: '#fee2e2',
          color: '#b91c1c',
          cursor: s.blacklist_reason ? 'help' : 'default',
        }}
      >
        blacklisted {s.blacklist_reason ? 'ⓘ' : ''}
      </span>
    );
  }
  if (s.state === 'pending-review') {
    return (
      <span style={{
        padding: '2px 8px',
        borderRadius: 20,
        fontSize: 11,
        fontWeight: 600,
        background: 'rgba(139, 92, 246, 0.15)',
        color: '#8b5cf6',
      }}>
        pending review {s.booked_by ? `· ${s.booked_by.username}` : ''}
      </span>
    );
  }
  if (s.state === 're-evaluate') {
    const feedbackTip = s.latest_review?.comment || '';
    return (
      <span
        title={feedbackTip ? `Reviewer feedback: ${feedbackTip}` : 'Needs re-evaluation'}
        style={{
          padding: '2px 8px',
          borderRadius: 20,
          fontSize: 11,
          fontWeight: 600,
          background: '#fef3c7',
          color: '#b45309',
          cursor: feedbackTip ? 'help' : 'default',
        }}
      >
        needs fix {feedbackTip ? 'ⓘ' : ''}
      </span>
    );
  }
  if (s.state === 'available') {
    return (
      <span style={{
        padding: '2px 8px',
        borderRadius: 20,
        fontSize: 11,
        fontWeight: 600,
        background: 'var(--success-bg)',
        color: 'var(--success)',
      }}>available</span>
    );
  }
  if (s.state === 'booked' && s.booked_by) {
    return (
      <span style={{
        padding: '2px 8px',
        borderRadius: 20,
        fontSize: 11,
        fontWeight: 600,
        background: 'var(--warning-bg)',
        color: 'var(--warning-text)',
      }}>
        Locked by {s.booked_by.username} · free {formatWhen(s.locked_until ?? null)}
      </span>
    );
  }
  if (s.state === 'completed' && s.completed_by) {
    return (
      <span style={{
        padding: '2px 8px',
        borderRadius: 20,
        fontSize: 11,
        fontWeight: 600,
        background: 'var(--success-bg)',
        color: 'var(--success)',
      }}>
        Done by {s.completed_by.username} · {s.completed_at ? new Date(s.completed_at).toLocaleDateString() : ''}
      </span>
    );
  }
  return <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>{s.state}</span>;
}

function parseTextarea(text: string): string[] {
  if (!text.trim()) return [];
  return text.split(/\n\s*\n/).map(t => t.trim()).filter(t => t.length > 0);
}

export default function StemsPage() {
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();
  const [items, setItems] = useState<StemOut[]>([]);
  const [stats, setStats] = useState<StemStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [status, setStatus] = useState<StatusFilter>('all');
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [batchName, setBatchName] = useState('');
  const [booking, setBooking] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [conflicts, setConflicts] = useState<Set<number>>(new Set());
  const [refreshKey, setRefreshKey] = useState(0);
  const [showImport, setShowImport] = useState(false);
  const [importText, setImportText] = useState('');
  const [importFiles, setImportFiles] = useState<File[]>([]);
  const [importing, setImporting] = useState(false);

  const pageSize = 20;

  useEffect(() => {
    if (!authLoading && !user) {
      router.replace('/login');
    }
  }, [user, authLoading, router]);

  // Debounce the search box so typing does not issue a request per keystroke.
  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(searchInput);
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    getStemStats().then(s => {
      if (!cancelled) setStats(s);
    }).catch(() => null);
    return () => { cancelled = true; };
  }, [user, refreshKey]);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    (async () => {
      setLoading(true);
      setError('');
      try {
        const apiStatus = status === 'in-review' ? 'pending-review' : status;
        const data: StemsListResponse = await listStems({ search, status: apiStatus, page });
        if (!cancelled) {
          setItems(data.items);
          setTotal(data.total);
          setPage(data.page);
          setSelected(prev => {
            // Keep selections across pages and filters; only drop stems that are no longer available.
            const next = new Set(prev);
            data.items.forEach(it => {
              const canSelect = it.state === 'available' || (it.state === 're-evaluate' && !it.locked_until && !it.is_blacklisted);
              if (!canSelect) next.delete(it.id);
            });
            return next;
          });
        }
      } catch (e: unknown) {
        if (!cancelled) setError(e instanceof Error ? e.message : 'Failed to load stems.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [user, search, status, page, refreshKey]);

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  const availableOnPage = items.filter(s => s.state === 'available' || (s.state === 're-evaluate' && !s.locked_until && !s.is_blacklisted));
  const allAvailableSelected = availableOnPage.length > 0 && availableOnPage.every(s => selected.has(s.id));
  const someAvailableSelected = availableOnPage.some(s => selected.has(s.id));

  const toggleSelectAllPage = () => {
    if (allAvailableSelected) {
      setSelected(prev => {
        const next = new Set(prev);
        availableOnPage.forEach(s => next.delete(s.id));
        return next;
      });
    } else {
      setSelected(prev => {
        const next = new Set(prev);
        availableOnPage.forEach(s => next.add(s.id));
        return next;
      });
    }
  };

  const toggleSelect = (id: number, available: boolean) => {
    if (!available) return;
    setSelected(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const handleBook = async () => {
    if (selected.size === 0) return;
    if (!batchName.trim()) { setError('Please name your batch.'); return; }
    setBooking(true);
    setError('');
    setNotice('');
    try {
      await createBatch({ name: batchName.trim(), stem_ids: Array.from(selected) });
      setSelected(new Set());
      setBatchName('');
      router.push('/dashboard');
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Booking failed.';
      setError(msg);
      if (e instanceof ApiError && e.detail && typeof e.detail === 'object') {
        const conflictIds = (e.detail as { conflict_stem_ids?: unknown }).conflict_stem_ids;
        if (Array.isArray(conflictIds)) {
          setConflicts(new Set(conflictIds.filter((id): id is number => typeof id === 'number')));
        }
      }
      setTimeout(() => {
        setConflicts(new Set());
        setRefreshKey(k => k + 1);
      }, 2000);
    } finally {
      setBooking(false);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setImportFiles(Array.from(e.target.files ?? []));
  };

  const textareaTexts = parseTextarea(importText);
  const hasImportInput = textareaTexts.length > 0 || importFiles.length > 0;

  const handleImport = async () => {
    if (!hasImportInput) return;
    setImporting(true);
    setError('');
    setNotice('');
    try {
      const formData = new FormData();
      if (textareaTexts.length > 0) {
        formData.append('texts', JSON.stringify(textareaTexts));
      }
      importFiles.forEach(file => formData.append('files', file));
      const result = await importStems(formData);
      setShowImport(false);
      setImportText('');
      setImportFiles([]);
      setRefreshKey(k => k + 1);
      setNotice(`Imported: ${result.created} created, ${result.skipped} already present, ${result.metadata_updated} metadata rows enriched, ${result.source_rows} source rows recorded`);
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Import failed.';
      setError(msg);
    } finally {
      setImporting(false);
    }
  };

  if (authLoading) {
    return <div style={{ minHeight: '100vh', background: 'var(--background-page)' }} />;
  }

  return (
    <WorkspaceShell title="All Stems">
    <main className="workspace-page-content">
      <div className="stems-page-toolbar">
        <p style={{ fontSize: 13, color: 'var(--text-muted)', margin: 0 }}>
          {total} stems · select available stems to book them into a batch
        </p>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <button
            onClick={() => setShowImport(true)}
            style={{
              padding: '8px 16px',
              background: '#2563eb',
              color: '#fff',
              border: 'none',
              borderRadius: 6,
              cursor: 'pointer',
              fontWeight: 600,
              fontSize: 13,
            }}
          >
            + Import Stems
          </button>
        </div>
      </div>

      {notice && (
        <div style={{
          background: 'var(--success-bg)',
          border: '1px solid var(--success-border)',
          borderRadius: 6,
          padding: '8px 12px',
          marginBottom: 16,
          fontSize: 13,
          color: 'var(--success)',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
        }}>
          <span>{notice}</span>
          <button onClick={() => setNotice('')} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-disabled)', fontSize: 16 }}>×</button>
        </div>
      )}

      {error && (
        <div style={{
          background: 'var(--error-bg)',
          border: '1px solid var(--error-border)',
          borderRadius: 6,
          padding: '8px 12px',
          marginBottom: 16,
          fontSize: 13,
          color: 'var(--error)',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
        }}>
          <span>{error}</span>
          <button onClick={() => setError('')} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-disabled)', fontSize: 16 }}>×</button>
        </div>
      )}

      <div className="stems-browser-layout">
        <div className="stems-results-column">
      {/* Batch Building Action Bar */}
      <div style={{
        background: 'var(--surface)',
        border: '1px solid var(--border)',
        borderRadius: 10,
        padding: '14px 16px',
        marginBottom: 16,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 12,
        flexWrap: 'wrap',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', flex: '1 1 320px' }}>
          <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)' }}>Batch Name:</span>
          <input
            type="text"
            value={batchName}
            onChange={e => setBatchName(e.target.value)}
            placeholder="Enter batch name (e.g. Set A - News)"
            style={{
              flex: '1 1 220px',
              padding: '7px 12px',
              border: '1px solid var(--border-input)',
              borderRadius: 6,
              fontSize: 13,
              boxSizing: 'border-box',
            }}
          />
          <button
            onClick={handleBook}
            disabled={booking || selected.size === 0}
            style={{
              padding: '7px 18px',
              background: booking || selected.size === 0 ? 'var(--text-disabled)' : '#2563eb',
              color: '#fff',
              border: 'none',
              borderRadius: 6,
              cursor: booking || selected.size === 0 ? 'not-allowed' : 'pointer',
              fontWeight: 600,
              fontSize: 13,
              whiteSpace: 'nowrap',
            }}
          >
            {booking ? 'Booking…' : `Book ${selected.size} stem${selected.size !== 1 ? 's' : ''}`}
          </button>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 12, color: 'var(--text-muted)' }}>
          <span><strong>{selected.size}</strong> stem{selected.size !== 1 ? 's' : ''} selected</span>
          {selected.size > 0 && (
            <button
              type="button"
              onClick={() => setSelected(new Set())}
              style={{
                background: 'none',
                border: 'none',
                color: '#dc2626',
                cursor: 'pointer',
                fontSize: 12,
                padding: 0,
                textDecoration: 'underline',
              }}
            >
              Clear all
            </button>
          )}
        </div>
      </div>

          <div className="stems-search-card">
            <h2 style={{ margin: 0, color: 'var(--text-primary)', fontSize: 15, whiteSpace: 'nowrap' }}>Stems</h2>
            <div style={{ flex: 1, minWidth: 180, position: 'relative' }}>
              <input
                type="text"
                value={searchInput}
                onChange={e => setSearchInput(e.target.value)}
                placeholder="Search stems…"
                aria-label="Search stems"
                style={{
                  width: '100%',
                  padding: '8px 34px 8px 32px',
                  border: '1px solid var(--border-input)',
                  borderRadius: 6,
                  fontSize: 13,
                  boxSizing: 'border-box',
                  background: 'var(--surface)',
                  color: 'var(--text-primary)',
                }}
              />
              <span aria-hidden="true" style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)', fontSize: 13 }}>
                ⌕
              </span>
              {searchInput && (
                <button
                  type="button"
                  onClick={() => { setSearchInput(''); setSearch(''); setPage(1); }}
                  aria-label="Clear search"
                  style={{ position: 'absolute', right: 7, top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', fontSize: 16 }}
                >×</button>
              )}
            </div>
          </div>
      <div className="stems-table-wrap" style={{
        background: 'var(--surface)',
        border: '1px solid var(--border)',
        borderRadius: 10,
        overflowX: 'auto',
      }}>
         <table style={{ width: '100%', minWidth: 620, borderCollapse: 'collapse', fontSize: 13 }}>
           <thead>
             <tr style={{ background: 'var(--surface-alt)' }}>
               <th style={{ ...th, width: 80 }}>
                 <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                   <input
                     type="checkbox"
                     disabled={availableOnPage.length === 0}
                     checked={allAvailableSelected}
                     ref={el => {
                       if (el) el.indeterminate = someAvailableSelected && !allAvailableSelected;
                     }}
                     onChange={toggleSelectAllPage}
                     title={availableOnPage.length === 0 ? 'No available stems on this page' : allAvailableSelected ? 'Deselect all visible stems' : 'Select all available stems on this page'}
                     style={{ cursor: availableOnPage.length === 0 ? 'not-allowed' : 'pointer' }}
                   />
                   <span>Select</span>
                 </div>
               </th>
               <th style={th}>ID</th>
               <th style={{ ...th, flex: 1 }}>Preview</th>
               <th style={th}>Len</th>
               <th style={th}>Status</th>
               <th style={th}>Action</th>
             </tr>
           </thead>
           <tbody>
             {loading ? (
               <tr><td colSpan={6} style={{ padding: 24, textAlign: 'center', color: 'var(--text-muted)' }}>Loading…</td></tr>
             ) : items.length === 0 ? (
               <tr><td colSpan={6} style={{ padding: 24, textAlign: 'center', color: 'var(--text-muted)' }}>No stems found.</td></tr>
             ) : (
               items.map(s => {
                 const isAvailable = s.state === 'available' || (s.state === 're-evaluate' && !s.locked_until && !s.is_blacklisted);
                 const isConflict = conflicts.has(s.id);
                 return (
                   <tr
                     key={s.id}
                     style={{
                       borderBottom: '1px solid var(--border)',
                       background: isConflict ? 'var(--error-bg)' : undefined,
                     }}
                   >
                     <td style={{ ...td, padding: '6px 10px' }}>
                       <input
                         type="checkbox"
                         checked={selected.has(s.id)}
                         disabled={!isAvailable}
                         title={
                           s.state === 'pending-review'
                             ? 'In review — cannot book'
                             : s.state === 'completed'
                             ? 'Completed — cannot book'
                             : !isAvailable
                             ? `Stem is ${s.state}`
                             : 'Select stem for batch'
                         }
                         onChange={() => toggleSelect(s.id, isAvailable)}
                         style={{ cursor: isAvailable ? 'pointer' : 'not-allowed' }}
                       />
                     </td>
                     <td style={td}>{s.id}</td>
                    <td style={{ ...td, maxWidth: 400, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {s.text.slice(0, 120)}{s.text.length > 120 ? '…' : ''}
                      {(s.literature_category || s.author_composer || s.written_year) && (
                        <div style={{ marginTop: 3, color: 'var(--text-muted)', fontSize: 11 }}>
                          {[s.literature_category, s.author_composer, s.written_year].filter(Boolean).join(' · ')}
                        </div>
                      )}
                    </td>
                    <td style={td}>{s.word_count}</td>
                    <td style={td}>{statusBadge(s)}</td>
                    <td style={td}>
                      {s.state === 'completed' && s.completed_batch_stem_id ? (
                        <button
                          onClick={() => router.push(`/completed/${s.completed_batch_stem_id}`)}
                          style={{
                            padding: '3px 10px',
                            background: '#16a34a',
                            color: '#fff',
                            border: 'none',
                            borderRadius: 4,
                            fontSize: 12,
                            fontWeight: 600,
                            cursor: 'pointer',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 4,
                          }}
                        >
                          👁️ View
                        </button>
                      ) : null}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {totalPages > 1 && (
        <div style={{ display: 'flex', gap: 8, justifyContent: 'center', marginTop: 16 }}>
          <button
            onClick={() => setPage(p => Math.max(1, p - 1))}
            disabled={page <= 1}
            style={btnStyle('var(--surface)', 'var(--text-primary)')}
          >
            ← Prev
          </button>
          <span style={{ fontSize: 13, color: 'var(--text-muted)', alignSelf: 'center' }}>Page {page} of {totalPages}</span>
          <button
            onClick={() => setPage(p => Math.min(totalPages, p + 1))}
            disabled={page >= totalPages}
            style={btnStyle('var(--surface)', 'var(--text-primary)')}
          >
            Next →
          </button>
        </div>
      )}

        </div>
        <aside className="stems-filter-panel" aria-label="Stem filters">
          <h2>Filters</h2>
          <p>Choose which stems to show.</p>
          <div className="stems-filter-options">
            {STATUS_TABS.map(tab => {
              const isSelected = status === tab.value;
              const count = tab.badge?.(stats, total);
              return (
                <button
                  key={tab.value}
                  type="button"
                  className={`stems-filter-option${isSelected ? ' stems-filter-option--active' : ''}`}
                  onClick={() => { setStatus(tab.value); setPage(1); }}
                  aria-pressed={isSelected}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                    {tab.dotColor && <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: '50%', background: tab.dotColor }} />}
                    {tab.label}
                  </span>
                  {typeof count === 'number' && <span className="stems-filter-count">{count}</span>}
                </button>
              );
            })}
          </div>
          <div style={{ marginTop: 14, padding: 10, borderRadius: 8, background: 'var(--surface-alt)', color: 'var(--text-muted)', fontSize: 11, lineHeight: 1.5 }}>
            {status === 'available'
              ? 'Available stems can be selected and booked into a batch.'
              : status === 'in-review'
              ? 'Submitted stems are waiting for reviewer evaluation.'
              : status === 'completed'
              ? 'Approved stems are read-only and available to inspect.'
              : 'Select available stems to add them to a batch.'}
          </div>
        </aside>
      </div>

      {showImport && (
        <div style={{
          position: 'fixed',
          inset: 0,
          background: 'rgba(0,0,0,0.5)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 1000,
        }}>
          <div style={{
            background: 'var(--surface)',
            border: '1px solid var(--border)',
            borderRadius: 10,
            padding: 24,
            width: '100%',
            maxWidth: 560,
            maxHeight: '90vh',
            overflow: 'auto',
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
              <h2 style={{ fontSize: 16, fontWeight: 700, margin: 0 }}>Add stems</h2>
              <button
                onClick={() => setShowImport(false)}
                style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: 18, color: 'var(--text-muted)' }}
              >×</button>
            </div>

            <textarea
              value={importText}
              onChange={e => setImportText(e.target.value)}
              placeholder="Paste passages here — separate each passage with a blank line."
              style={{
                width: '100%',
                minHeight: 140,
                padding: 10,
                border: '1px solid var(--border-input)',
                borderRadius: 6,
                fontSize: 13,
                fontFamily: 'system-ui, sans-serif',
                boxSizing: 'border-box',
                resize: 'vertical',
                marginBottom: 12,
              }}
            />

            <div style={{ marginBottom: 16 }}>
              <label style={{
                display: 'inline-block',
                padding: '8px 16px',
                background: 'var(--surface-alt)',
                border: '1px solid var(--border)',
                borderRadius: 6,
                cursor: 'pointer',
                fontSize: 13,
                fontWeight: 500,
              }}>
                {importFiles.length ? `Choose files (${importFiles.length} selected)` : 'Choose files (.txt / .csv / .json)'}
                <input
                  type="file"
                  accept=".txt,.csv,.json"
                  multiple
                  onChange={handleFileChange}
                  style={{ display: 'none' }}
                />
              </label>
              {importFiles.length > 0 && (
                <button
                  onClick={() => setImportFiles([])}
                  style={{
                    marginLeft: 8,
                    background: 'none',
                    border: 'none',
                    cursor: 'pointer',
                    color: 'var(--text-muted)',
                    fontSize: 12,
                    textDecoration: 'underline',
                  }}
                >
                  Clear
                </button>
              )}
              {importFiles.length > 0 && (
                <div style={{ marginTop: 8, color: 'var(--text-muted)', fontSize: 12 }}>
                  {importFiles.map(file => file.name).join(', ')}
                </div>
              )}
            </div>

            <div style={{
              background: 'var(--surface-alt)',
              border: '1px solid var(--border)',
              borderRadius: 6,
              padding: 12,
              marginBottom: 16,
              fontSize: 13,
            }}>
              <strong>{textareaTexts.length} pasted stem{textareaTexts.length !== 1 ? 's' : ''}{importFiles.length ? ` · ${importFiles.length} file${importFiles.length !== 1 ? 's' : ''} ready` : ''}</strong>
              {textareaTexts.length > 0 && (
                <div style={{ marginTop: 8, color: 'var(--text-muted)' }}>
                  {textareaTexts.slice(0, 3).map((t, i) => (
                    <div key={i} style={{ marginBottom: 4, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {i + 1}. {t.slice(0, 80)}{t.length > 80 ? '…' : ''}
                    </div>
                  ))}
                  {textareaTexts.length > 3 && (
                    <div style={{ color: 'var(--text-muted)' }}>…and {textareaTexts.length - 3} more</div>
                  )}
                </div>
              )}
            </div>

            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <button
                onClick={() => setShowImport(false)}
                disabled={importing}
                style={btnStyle('var(--surface)', 'var(--text-primary)')}
              >
                Cancel
              </button>
              <button
                onClick={handleImport}
                disabled={importing || !hasImportInput}
                style={{
                  padding: '8px 20px',
                  background: importing || !hasImportInput ? 'var(--text-disabled)' : '#2563eb',
                  color: '#fff',
                  border: 'none',
                  borderRadius: 6,
                  cursor: importing || !hasImportInput ? 'not-allowed' : 'pointer',
                  fontWeight: 600,
                  fontSize: 13,
                }}
              >
                {importing ? 'Importing…' : 'Import stems'}
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
    </WorkspaceShell>
  );
}

const th: React.CSSProperties = {
  padding: '10px',
  textAlign: 'left',
  fontWeight: 600,
  color: 'var(--text-muted)',
  borderBottom: '1px solid var(--border)',
  fontSize: 12,
};

const td: React.CSSProperties = {
  padding: '10px',
  color: 'var(--text-primary)',
  verticalAlign: 'middle',
};

const btnStyle = (bg: string, color: string): React.CSSProperties => ({
  padding: '6px 14px',
  background: bg,
  color,
  border: 'none',
  borderRadius: 6,
  cursor: 'pointer',
  fontWeight: 500,
  fontSize: 13,
});
