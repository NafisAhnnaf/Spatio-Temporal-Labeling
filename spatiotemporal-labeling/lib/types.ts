// TypeScript types for the Spatiotemporal Annotator.

export interface User {
  id: number;
  email: string;
  username: string;
  role: 'annotator' | 'reviewer' | 'admin';
  created_at: string;
}

export type LabelType = 'Event' | 'Time';
export type SpanSource = 'manual' | 'import';

export interface Span {
  id: number;
  session_id?: number;
  batch_stem_id?: number;
  label_type: LabelType;
  seq_label: string;
  span_text: string;
  char_start: number;
  char_end: number;
  tl_start: number;
  tl_end: number;
  source: SpanSource;
  is_point?: boolean;
  created_at: string;
}

export interface SpanOrder {
  id: number;
  seq_label: string;
}

export type ViolationType = 'inverse' | 'transitivity' | 'invalid';

export interface Violation {
  type?: ViolationType;
  i: number;
  j: number;
  k?: number;
  label_i: string;
  label_j: string;
  label_k?: string;
  value: number;
  inverse_actual?: number;
  inverse_expected?: number | null;
  expected?: number[];
  message: string;
}

export interface MatrixData {
  matrix: number[][];
  span_order: SpanOrder[];
  violations: Violation[];
}

export const ALLEN_RELATIONS: Record<number, { name: string; symbol: string }> = {
  0:  { name: 'equal',         symbol: '='  },
  1:  { name: 'precedes',      symbol: '<'  },
  2:  { name: 'meets',         symbol: 'm'  },
  3:  { name: 'overlaps',      symbol: 'o'  },
  4:  { name: 'starts',        symbol: 's'  },
  5:  { name: 'during',        symbol: 'd'  },
  6:  { name: 'finishes',      symbol: 'f'  },
  [-1]: { name: 'preceded-by',   symbol: '>'  },
  [-2]: { name: 'met-by',        symbol: 'mi' },
  [-3]: { name: 'overlapped-by', symbol: 'oi' },
  [-4]: { name: 'started-by',    symbol: 'si' },
  [-5]: { name: 'contains',      symbol: 'di' },
  [-6]: { name: 'finished-by',   symbol: 'fi' },
};

export const ALLEN_CODES = [0, 1, 2, 3, 4, 5, 6, -1, -2, -3, -4, -5, -6];

// ====== Auth types ======

export interface AuthMeResponse {
  user: User;
  csrf_token: string;
}

// ====== Stems types ======

export type StemState =
  | 'available'
  | 'booked'
  | 'pending-review'
  | 're-evaluate'
  | 'completed'
  | 'blacklisted';

export interface StemOut {
  id: number;
  text: string;
  word_count: number;
  literature_category?: string | null;
  author_composer?: string | null;
  written_year?: string | null;
  source_reference?: string | null;
  state: StemState;
  booked_by: { id: number; username: string } | null;
  locked_until: string | null;
  completed_by: { id: number; username: string } | null;
  completed_at: string | null;
  completed_batch_stem_id?: number | null;
  completed_batch_id?: number | null;
  is_blacklisted?: boolean;
  blacklist_reason?: string | null;
  blacklisted_by?: { id: number; username: string } | null;
  blacklisted_at?: string | null;
  latest_review?: {
    decision: string;
    comment: string | null;
    reviewer_username: string;
    created_at: string;
  } | null;
}

export interface StemsListResponse {
  items: StemOut[];
  total: number;
  page: number;
  page_size: number;
}

export interface StemStats {
  total_stems: number;
  completed_stems: number;
  under_review_stems: number;
  remaining_stems: number;
}

export interface UserStemStatItem {
  user_id: number;
  username: string;
  email: string;
  role: string;
  done: number;
  under_review: number;
  in_lock: number;
  total: number;
}

export interface UserStemStatsResponse {
  my_stats: UserStemStatItem;
  users: UserStemStatItem[];
}

export interface CompletedStemItem {
  batch_stem_id: number;
  batch_id: number;
  batch_name: string;
  stem_id: number;
  stem_text: string;
  word_count: number;
  status: string;
  completed_by?: { id: number; username: string } | null;
  completed_at?: string | null;
  reviewer?: { id: number; username: string } | null;
  reviewed_at?: string | null;
  event_count: number;
  time_count: number;
  latest_review?: {
    decision: string;
    comment: string | null;
    reviewer_username: string;
    created_at: string;
  } | null;
}

export interface CompletedStemsResponse {
  items: CompletedStemItem[];
  total: number;
  page: number;
  page_size: number;
}

// ====== Batch types ======

export type BatchStatus = 'active' | 'released' | 'expired';

export type BatchStemStatus =
  | 'not_started'
  | 'in_progress'
  | 'pending-review'
  | 'done'
  | 're-evaluate'
  | 'blacklisted'
  | 'released';

export interface BatchOut {
  id: number;
  name: string;
  owner_id: number;
  owner_username: string;
  created_at: string;
  locked_at: string;
  expires_at: string;
  rebook_count: number;
  status: BatchStatus;
  remaining_seconds: number;
  progress: {
    done: number;
    total: number;
    pending_review?: number;
    re_evaluate?: number;
  };
}

export interface BatchStemOut {
  id: number;
  stem_id: number;
  stem_text: string;
  word_count: number;
  status: BatchStemStatus;
  completed_by: { id: number; username: string } | null;
  completed_at: string | null;
  reviewer?: { id: number; username: string } | null;
  reviewed_at?: string | null;
  latest_review?: {
    decision: string;
    comment: string | null;
    reviewer_username: string;
    created_at: string;
  } | null;
  updated_at: string | null;
}

export interface BatchDetailOut extends BatchOut {
  stems: BatchStemOut[];
}

// ====== Batch-stem annotation types ======

export interface BatchSpanOut {
  id: number;
  batch_stem_id: number;
  session_id?: number;
  label_type: LabelType;
  seq_label: string;
  span_text: string;
  char_start: number;
  char_end: number;
  tl_start: number;
  tl_end: number;
  source: SpanSource;
  is_point: boolean;
  created_at: string;
}

export interface BatchStemDetail {
  id: number;
  batch_id: number;
  batch_name?: string;
  stem_id: number;
  stem_text: string;
  word_count: number;
  status: BatchStemStatus;
  owner_id?: number;
  owner_username?: string;
  annotator_id?: number | null;
  annotator_username?: string | null;
  submitted_at?: string | null;
  completed_by: number | null;
  completed_at: string | null;
  reviewer_id?: number | null;
  reviewer_username?: string | null;
  reviewer?: { id: number; username: string } | null;
  reviewed_at?: string | null;
  latest_review?: {
    decision: string;
    comment: string | null;
    reviewer_username: string;
    created_at: string;
  } | null;
  is_blacklisted?: boolean;
  blacklist_reason?: string | null;
  updated_at: string | null;
  spans: BatchSpanOut[];
  expires_at: string;
}

export interface WorkspaceData extends BatchStemDetail {
  matrix: MatrixData;
  reviews: StemReview[];
}

// ====== Review types ======

export type ReviewDecision =
  | 'accept'
  | 're-evaluate'
  | 'blacklist'
  | 'release_to_pool';

export interface StemReview {
  id: number;
  batch_stem_id: number;
  stem_id: number;
  reviewer_id: number;
  reviewer_username: string;
  decision: ReviewDecision;
  comment: string | null;
  created_at: string;
}

export interface PendingReviewItem {
  batch_stem_id: number;
  batch_id: number;
  batch_name: string;
  stem_id: number;
  stem_text: string;
  word_count: number;
  annotator_id: number;
  annotator_username: string;
  status: BatchStemStatus;
  submitted_at: string | null;
  updated_at: string | null;
  event_count: number;
  latest_comment: string | null;
}

export interface ReviewDecisionRequest {
  decision: ReviewDecision;
  comment?: string;
}
