// API helper — production calls use the same-origin Next.js proxy so auth
// cookies remain first-party even when the API is hosted on another domain.

import type {
  BatchSpanOut,
  CompletedStemsResponse,
  LabelType,
  ReviewDecisionRequest,
  SpanSource,
  StemStats,
  UserStemStatsResponse,
  WorkspaceData,
} from '@/lib/types';

const CONFIGURED_API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:8000';
const BASE = process.env.NODE_ENV === 'production' && /^https?:\/\//i.test(CONFIGURED_API_URL)
  ? '/backend'
  : CONFIGURED_API_URL;

let _csrfToken: string | null = null;

export function setCsrfToken(token: string) {
  _csrfToken = token;
}

/** Error carrying the HTTP status and the structured ``detail`` body. */
export class ApiError extends Error {
  status: number;
  detail: unknown;

  constructor(status: number, detail: unknown) {
    const message =
      typeof detail === 'string' ? detail : JSON.stringify(detail ?? 'Request failed');
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.detail = detail;
  }
}

async function parseError(res: Response): Promise<never> {
  const text = await res.text();
  let detail: unknown = text;
  try {
    const parsed = JSON.parse(text);
    detail = parsed.detail ?? text;
  } catch {
    // keep raw text
  }
  throw new ApiError(res.status, detail);
}

async function apiFetch(path: string, options?: RequestInit) {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options?.headers ? (options.headers as Record<string, string>) : {}),
  };

  if (_csrfToken) {
    headers['X-CSRF-Token'] = _csrfToken;
  }

  const res = await fetch(`${BASE}${path}`, {
    ...options,
    headers,
    credentials: 'include',
  });

  if (!res.ok) await parseError(res);
  if (res.status === 204) return null;
  return res.json();
}

// ====== Auth ======

export async function signup(data: { email: string; password: string; username: string }) {
  const res = await apiFetch('/auth/signup', {
    method: 'POST',
    body: JSON.stringify(data),
  });
  if (res.csrf_token) setCsrfToken(res.csrf_token);
  return res;
}

export async function login(data: { email: string; password: string }) {
  const res = await apiFetch('/auth/login', {
    method: 'POST',
    body: JSON.stringify(data),
  });
  if (res.csrf_token) setCsrfToken(res.csrf_token);
  return res;
}

export async function logout() {
  await apiFetch('/auth/logout', { method: 'POST' });
  _csrfToken = null;
}

export async function authMe() {
  const res = await apiFetch('/auth/me');
  if (res.csrf_token) setCsrfToken(res.csrf_token);
  return res;
}

// ====== Stems ======

export interface StemFilter {
  search?: string;
  status?: string;
  page?: number;
}

export const listStems = (filter: StemFilter = {}) => {
  const params = new URLSearchParams();
  if (filter.search) params.set('search', filter.search);
  if (filter.status) params.set('status', filter.status);
  if (filter.page) params.set('page', String(filter.page));
  const qs = params.toString();
  return apiFetch(`/stems${qs ? `?${qs}` : ''}`);
};

export const getStemStats = (): Promise<StemStats> => apiFetch('/stems/stats');

export const getUserStemStats = (): Promise<UserStemStatsResponse> =>
  apiFetch('/stems/user-stats');

export async function importStems(
  formData: FormData,
): Promise<{ created: number; skipped: number; metadata_updated: number; source_rows: number }> {
  const headers: Record<string, string> = {};
  if (_csrfToken) headers['X-CSRF-Token'] = _csrfToken;

  const res = await fetch(`${BASE}/stems/import`, {
    method: 'POST',
    body: formData,
    headers,
    credentials: 'include',
  });

  if (!res.ok) await parseError(res);
  return res.json();
}

// ====== Batches ======

export const createBatch = (data: { name: string; stem_ids: number[] }) =>
  apiFetch('/batches', { method: 'POST', body: JSON.stringify(data) });

export const listBatches = () => apiFetch('/batches');

export const getBatch = (id: number) => apiFetch(`/batches/${id}`);

export const rebookBatch = (id: number) =>
  apiFetch(`/batches/${id}/rebook`, { method: 'POST' });

export const releaseBatch = (id: number) =>
  apiFetch(`/batches/${id}/release`, { method: 'POST' });

export const exportBatchCsv = (id: number) => `${BASE}/batches/${id}/export/csv`;
export const exportBatchJson = (id: number) => `${BASE}/batches/${id}/export/json`;
export const exportBatchStemJson = (batchStemId: number) =>
  `${BASE}/batch-stems/${batchStemId}/export/json`;

// ====== Batch-stem annotations ======

export const getBatchStem = (id: number) => apiFetch(`/batch-stems/${id}`);

/** Single round trip: stem, spans, matrix, and review history. */
export const getBatchStemWorkspace = (id: number): Promise<WorkspaceData> =>
  apiFetch(`/batch-stems/${id}/workspace`);

export const updateBatchStemText = (batchStemId: number, stemText: string) =>
  apiFetch(`/batch-stems/${batchStemId}/stem`, {
    method: 'PATCH',
    body: JSON.stringify({ stem_text: stemText }),
  });

export interface CreateSpanInput {
  label_type: LabelType;
  span_text: string;
  char_start: number;
  char_end: number;
  tl_start?: number;
  tl_end?: number;
  source?: SpanSource;
  is_point?: boolean;
}

export const createBatchSpan = (batchStemId: number, data: CreateSpanInput) =>
  apiFetch(`/batch-stems/${batchStemId}/spans`, {
    method: 'POST',
    body: JSON.stringify(data),
  });

export const listBatchSpans = (batchStemId: number): Promise<BatchSpanOut[]> =>
  apiFetch(`/batch-stems/${batchStemId}/spans`);

export interface UpdateSpanInput {
  tl_start?: number;
  tl_end?: number;
  is_point?: boolean;
}

export const updateBatchSpan = (
  batchStemId: number,
  spanId: number,
  data: UpdateSpanInput,
) =>
  apiFetch(`/batch-stems/${batchStemId}/spans/${spanId}`, {
    method: 'PATCH',
    body: JSON.stringify(data),
  });

export const deleteBatchSpan = (batchStemId: number, spanId: number) =>
  apiFetch(`/batch-stems/${batchStemId}/spans/${spanId}`, { method: 'DELETE' });

export const getBatchMatrix = (batchStemId: number) =>
  apiFetch(`/batch-stems/${batchStemId}/matrix`);

export const saveBatchMatrix = (batchStemId: number) =>
  apiFetch(`/batch-stems/${batchStemId}/matrix/save`, { method: 'POST' });

export const overrideBatchMatrix = (
  batchStemId: number,
  i: number,
  j: number,
  relation_code: number,
) =>
  apiFetch(`/batch-stems/${batchStemId}/matrix/override`, {
    method: 'PATCH',
    body: JSON.stringify({ i, j, relation_code }),
  });

export const submitBatchStemForReview = (batchStemId: number) =>
  apiFetch(`/batch-stems/${batchStemId}/submit-for-review`, { method: 'POST' });

// ====== Review API ======

export const listPendingReviews = () => apiFetch('/reviews/pending');

export const reviewBatchStem = (
  batchStemId: number,
  data: ReviewDecisionRequest,
) =>
  apiFetch(`/batch-stems/${batchStemId}/review`, {
    method: 'POST',
    body: JSON.stringify(data),
  });

export const getStemReviews = (batchStemId: number) =>
  apiFetch(`/batch-stems/${batchStemId}/reviews`);

export const updateUserRole = (userId: number, role: string) =>
  apiFetch(`/admin/users/${userId}/role`, {
    method: 'PATCH',
    body: JSON.stringify({ role }),
  });

// ====== Completed stems ======

export const listCompletedStems = (params?: {
  search?: string;
  page?: number;
  page_size?: number;
}): Promise<CompletedStemsResponse> => {
  const qs = new URLSearchParams();
  if (params?.search) qs.set('search', params.search);
  if (params?.page) qs.set('page', String(params.page));
  if (params?.page_size) qs.set('page_size', String(params.page_size));
  const query = qs.toString();
  return apiFetch(`/completed-stems${query ? `?${query}` : ''}`);
};
