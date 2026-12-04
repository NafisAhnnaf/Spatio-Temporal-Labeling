# Spatio-Temporal Labeling — Comprehensive Overhaul Plan

Status: **Approved for implementation**
Last updated: 2026-12-04
Scope: FastAPI backend, PostgreSQL/Neon schema, Next.js 16 frontend, Allen algebra engine, review workflow, security, tests, deployment.

---

## 1. Executive summary

The application already has a complete happy path: signup/login, stem import, batch booking, text labeling, timeline placement, Allen matrix generation, review decisions, and exports. The overhaul is not a rewrite; it is a **correctness, safety, and usability pass** that removes legacy ambiguity and makes the existing workflow trustworthy and pleasant.

The work is organized into five outcomes:

1. **Correct Allen algebra** — one canonical 13-relation encoding, real composition-based path consistency, deterministic handling of point events, and unit tests.
2. **Trustworthy state** — one status machine, one annotator identity, transaction-safe booking, matrix overrides that survive edits, and no anonymous mutation endpoints.
3. **Safe accounts** — no self-assigned admin/reviewer roles, password policy, login throttling, session hygiene, upload limits, and explicit CORS.
4. **A coherent interface** — shared design primitives, a real app shell, accessible modals, consistent loading/error/empty states, and a full-width annotation workspace that restores Time labels and first-class point events.
5. **Operational confidence** — a migration runner, schema constraints/indexes, health/readiness checks, unit + integration tests, and a repeatable build.

---

## 2. Current-state diagnosis

### 2.1 Architecture

```
Next.js 16 (app router, client components)
  └── lib/api.ts  ──fetch──▶  FastAPI main.py (single module, ~2,100 lines)
                                   ├── auth.py (bcrypt, cookie sessions, CSRF)
                                   ├── allen/relations.py (encoding + matrix)
                                   ├── allen/validate.py (inverse-only check)
                                   └── database.py (asyncpg pool)
                                            └── Neon PostgreSQL
```

### 2.2 Critical defects (must fix first)

| # | Severity | Issue | Location |
|---|----------|-------|----------|
| C1 | **Critical** | Anyone can sign up as `admin` or `reviewer` by posting `role`. | `backend/main.py:466` |
| C2 | **Critical** | Legacy `/sessions`, `/spans`, `/export` endpoints have no authentication or ownership checks. | `backend/main.py:127-451` |
| C3 | **High** | `equals: +7` duplicates `equal: 0`; `RELATION_NAMES` silently loses `equal`; inverse table has a second equality. | `backend/allen/relations.py:6-34` |
| C4 | **High** | `transitivity_check` only checks inverse consistency, not Allen composition. | `backend/allen/validate.py:9-40` |
| C5 | **High** | `compute_relation` falls back to `+3` (overlaps) for impossible input, hiding bad data. | `backend/allen/relations.py:74` |
| C6 | **High** | Submitting for review rebuilds the matrix from the timeline and **discards manual overrides**. | `backend/main.py:1732-1759` |
| C7 | **High** | GET matrix returns a stale saved snapshot whenever its size matches the current span count. | `backend/main.py:1586-1596` |
| C8 | **High** | Batch booking has a check-then-insert race; two concurrent requests can book the same stem. | `backend/main.py:1111-1147` |
| C9 | **High** | `POST /batch-stems/{id}/status` lets an owner set `done`, bypassing review. | `backend/main.py:1955-1973` |
| C10 | **High** | Self-review check compares the reviewer to the **batch owner**, not the actual annotator. | `backend/main.py:1837` |
| C11 | **Medium** | No password policy; email is case-sensitive; no login throttling. | `backend/main.py:459-508` |
| C12 | **Medium** | Uploaded files are read fully into memory with no size/type guard. | `backend/main.py:1009-1014` |
| C13 | **Medium** | No DB constraints for roles, statuses, label types, relation codes, timeline bounds, or char bounds. | `migrations/003`, `005` |
| C14 | **Medium** | `matrix_snapshots` is both cache and source of truth; no version/`updated_at` conflict handling. | `main.py`, `migrations/schema.sql` |
| C15 | **Medium** | No migration runner; schema is applied manually and migration order is tribal knowledge. | `backend/migrations/` |

### 2.3 UX defects

- No global navigation; each page re-implements its own back link and auth redirect.
- Almost all styling is inline; buttons, banners, modals, and cards are duplicated dozens of times.
- `TextLabeler` only offers **Event** labels; **Time** labeling disappeared even though the schema/export still support it (`TextLabeler.tsx:118`).
- `LabeledText` renders only the first span when spans overlap (`LabeledText.tsx:55`).
- `Timeline` syncs props to state during render (`Timeline.tsx:58-61`) and supports mouse only (no pointer/touch/keyboard).
- No unsaved-change guard, no autosave indicator, no pre-submit validation checklist.
- Matrix is only generated after a manual “Save & Recompute”; step 3 often shows an empty panel.
- Review/blacklist/release flows use `alert`/`confirm` and duplicated modal markup.
- Login/signup are visually inconsistent with the rest of the app and lack inline validation.
- No dark-mode review of hard-coded colors (`#fff`, `#2563eb`, `#fef3c7`, etc.).

### 2.4 What is already good

- Clear domain model: stems → batches → batch_stems → spans/relations/matrix.
- Cookie sessions with HttpOnly + CSRF double-submit; role dependencies.
- Batches have a real lifecycle (lock, rebook, release, expiry).
- Review decisions and history are persisted.
- The recent full-width timeline is the right direction; it needs polish, not replacement.
- Next.js proxy keeps auth cookies first-party in production.

---

## 3. Target architecture

```
backend/
  main.py                 # app factory, middleware, router registration only
  config.py               # env-backed settings (single source of truth)
  auth.py                 # passwords, sessions, CSRF, roles, throttling
  database.py             # pool + transaction helpers
  migrations/             # SQL files, applied by migrate.py
  migrate.py              # tracked migration runner
  models.py               # Pydantic request/response contracts + validators
  allen/
    relations.py          # canonical encoding, compute_relation, build_matrix
    composition.py        # generated composition table + path consistency
    validate.py           # path consistency + human-readable violations
  routers/
    auth.py
    stems.py
    batches.py
    annotations.py        # spans, matrix, workspace aggregate
    reviews.py
    exports.py
  services/
    annotations.py        # span resequencing, matrix refresh, override merge
    batches.py            # booking locks, expiry, rebook/release rules
    reviews.py            # decision transitions + audit
  tests/
    test_allen.py
    test_models.py
    test_services.py
    test_api_integration.py   # opt-in, needs DATABASE_URL + live app

spatiotemporal-labeling/
  app/
    (auth)/login, signup
    (app)/dashboard, stems, batches/[id], annotate/..., reviews, completed, admin
  components/
    ui/                   # Button, Card, Modal, Banner, Tabs, Field, Badge, Spinner, EmptyState
    AppChrome.tsx         # nav + user menu + role-aware links
    annotate/             # Workspace, StepNav, ValidationPanel, MatrixPanel
  lib/
    api.ts                # typed client, ApiError, timeout, CSRF retry
    types.ts              # generated/shared contracts
    useRequireAuth.ts
    toast.tsx
```

> The router/service split is a **destination**, not a prerequisite. It is done incrementally: extract one router at a time behind the existing paths so the frontend never breaks.

---

## 4. Guiding principles

1. **One source of truth.** Timeline spans are the source of truth for relations; overrides are explicit rows; snapshots are derived cache.
2. **Fail loudly in development, gracefully in production.** Invalid intervals/relations raise; API returns 4xx with actionable messages.
3. **No silent data loss.** Editing text, changing a span, or resubmitting must never discard annotations without an explicit, confirmed action.
4. **Secure by default.** Anonymous users cannot mutate; new accounts are annotators; production requires explicit origins.
5. **Accessible by default.** Every interactive control is a real button/label; modals trap focus and close on Escape.
6. **Small, verifiable slices.** Every phase ends with typecheck, lint, backend tests, and a manual smoke path.

---

## 5. Workstreams

### WS-1 — Allen algebra correctness (P0)

**Files:** `backend/allen/relations.py`, `backend/allen/composition.py`, `backend/allen/validate.py`, `backend/tests/test_allen.py`

Tasks:
- Remove `equals: +7`. Canonical map: `0 equal`, `±1 precedes/preceded-by`, `±2 meets/met-by`, `±3 overlaps/overlapped-by`, `±4 starts/started-by`, `±5 during/contains`, `±6 finishes/finished-by`.
- Build `RELATION_NAMES` from the canonical map; add `VALID_CODES`.
- Rewrite `compute_relation` with explicit, exhaustive branches; raise `ValueError` for non-finite or inverted intervals; keep zero-length (point) support.
- Use a small tolerance (`1e-6`) and document it.
- Generate the 13×13 composition table at import time by enumerating integer intervals (exact for our encoding), exposed as `compose(a, b) -> frozenset[int]`.
- Replace `transitivity_check` with path consistency:
  - inverse consistency for every `(i, j)`;
  - `matrix[i][j] ∈ compose(matrix[i][k], matrix[k][j])` for every `i, j, k`.
- Return structured violations: `i`, `j`, `k`, `actual`, `expected_set`, labels, message.
- Add unit tests: all 13 relations, inverses, composition identities, path consistency, point events, invalid input.

Acceptance:
- No code `7` anywhere.
- `compose(equal, r) == {r}` and `compose(r, equal) == {r}`.
- A timeline-derived matrix has zero violations.
- An override that breaks transitivity is reported.

---

### WS-2 — Account and API security (P0)

**Files:** `backend/main.py`, `backend/auth.py`, `backend/models.py`, `backend/config.py`

Tasks:
- Signup always creates `annotator`. Non-annotator roles are assigned only by an existing admin or a documented `ADMIN_EMAILS` bootstrap list.
- Normalize emails to lowercase; enforce email shape, username length, password ≥ 8 characters.
- Add login throttling: per `(ip, email)` sliding window (5 failures / 15 min) with a clear 429 message.
- Delete expired sessions when creating a new one; add an expiry index.
- Require authentication on every legacy `/sessions`, `/spans`, `/sessions/*/matrix`, `/export/*` route. Mutations require admin until the legacy API is removed.
- Cap upload size (e.g. 5 MB) and reject unsupported/oversized files before decoding.
- CORS: explicit methods/headers; in production require `CORS_ORIGINS` and never fall back to `*`.
- Add `GET /health/ready` that checks `SELECT 1`; keep `/health` as a cheap liveness probe.
- Add a small in-memory request body limit middleware for JSON? (FastAPI/Starlette does not enforce by default; document proxy limits.)

Acceptance:
- `POST /auth/signup` with `role: "admin"` creates an annotator.
- 6 failed logins return 429.
- Unauthenticated legacy mutations return 401/403.
- Oversized upload returns 413/400.

---

### WS-3 — Schema integrity and migrations (P0)

**Files:** `backend/migrations/007_integrity.sql`, `backend/migrate.py`, `backend/models.py`

Migration 007:
- `schema_migrations` is managed by the runner, not the SQL file.
- Add CHECK constraints:
  - `users.role IN ('annotator','reviewer','admin')`
  - `batches.status IN ('active','released','expired')`
  - `batch_stems.status IN ('not_started','in_progress','pending-review','done','re-evaluate','blacklisted','released')`
  - `spans.label_type IN ('Event','Time')`
  - `spans.source IN ('manual','import')`
  - `spans.tl_start BETWEEN 0 AND 100`, `spans.tl_end BETWEEN 0 AND 100`, `tl_end >= tl_start`
  - `spans.char_start >= 0`, `spans.char_end > char_start`
  - `relations.relation_code BETWEEN -6 AND 6`
  - `batches.expires_at > locked_at`
  - `stems.word_count >= 0`
- Add `batch_stems.annotator_id INT REFERENCES users(id)` and `submitted_at TIMESTAMPTZ`.
- Add `spans.is_point BOOLEAN NOT NULL DEFAULT FALSE` (first-class point events).
- Add `spans.updated_at TIMESTAMPTZ DEFAULT now()`.
- Add trigger `set_updated_at()` for `spans`, `batch_stems`, `batches`, `stems`.
- Add indexes: `auth_sessions(expires_at)`, `stem_reviews(created_at)`, `batch_stems(annotator_id)`, `spans(batch_stem_id, label_type)`.
- Backfill `annotator_id = COALESCE(completed_by, batches.owner_id)` where a batch stem has annotations.
- Do **not** add a unique index on `stems.text`; use a normalized hash index if dedupe is needed later.

Migration runner:
- `python migrate.py` connects with `DATABASE_URL`, creates `schema_migrations(filename, applied_at)`, applies pending files in lexical order, each in its own transaction, and records success.
- `--dry-run` lists pending files.
- Existing migrations are marked applied only if their objects already exist; the runner detects `schema_migrations` absence and starts from `001` unless `--baseline` is passed. Document the baseline command in README.

Acceptance:
- Fresh DB: `python migrate.py` creates the full schema.
- Existing DB: `python migrate.py --baseline` records historical files and applies `007`.
- Invalid status/label/relation inserts are rejected by PostgreSQL.

---

### WS-4 — State machine and matrix correctness (P0/P1)

**Files:** `backend/main.py`, new `backend/services/annotations.py`, `backend/services/batches.py`

Tasks:
- Introduce explicit transition helpers:
  - `not_started → in_progress` on first span;
  - `in_progress | re-evaluate → pending-review` on submit;
  - `pending-review → done | re-evaluate | blacklisted | released` on review;
  - everything else → 409 with the current state.
- Remove `POST /batch-stems/{id}/mark-done` or make it admin-only; it must not bypass review.
- Track `annotator_id` on first span/submit; use it for self-review checks and `completed_by` on accept.
- Booking: validate stem IDs exist, dedupe, sort, and take `pg_advisory_xact_lock` per stem before the conflict query.
- Matrix:
  - `matrix_from_spans(spans, overrides)` = base matrix + overrides (both directions).
  - GET always derives from current spans + overrides; never trusts a stale snapshot by length.
  - Save/submit write a derived snapshot and upsert relation rows **without overwriting `is_override = TRUE`**.
  - Span create/update/delete refreshes the snapshot (or deletes it) and preserves overrides.
  - Override validates the code, updates both directions, and returns fresh violations.
- Add `GET /batch-stems/{id}/workspace` returning `{stem, spans, matrix, reviews}` in one round trip.
- Add optimistic concurrency: include `updated_at` in workspace/mutations; reject stale updates with 409 (phase 2 if time).

Acceptance:
- Moving a span after saving changes the matrix.
- A manual override survives span movement and submit.
- A second reviewer cannot review their own annotation.
- Concurrent bookings of one stem produce exactly one success.

---

### WS-5 — Frontend foundation (P1)

**Files:** `spatiotemporal-labeling/components/ui/*`, `components/AppChrome.tsx`, `lib/api.ts`, `lib/useRequireAuth.ts`, `app/layout.tsx`

Tasks:
- Add UI primitives with CSS-variable tokens: `Button`, `Card`, `Modal`, `Banner`, `Badge`, `Field`, `Spinner`, `EmptyState`, `Tabs`.
- Add `AppChrome`: product name, links (Dashboard, Stems, Reviews for reviewers, Completed), user menu, logout; hidden on `/login` and `/signup`.
- Add `useRequireAuth(roles?)`: single redirect/loading implementation; use it in every protected page.
- Harden `apiFetch`:
  - `ApiError` with `status`, `detail`, `code`;
  - 15s timeout via `AbortController`;
  - `cache: 'no-store'`;
  - on 401, clear user and redirect via the auth context;
  - on 403 with a CSRF message, re-fetch `/auth/me` and retry once;
  - never throw raw HTML parse errors.
- Add a toast provider for success/error feedback; replace ad-hoc banners where appropriate.
- Remove unused legacy session API functions and types.
- Respect `prefers-reduced-motion`; ensure focus rings; never rely on color alone.

Acceptance:
- Every page has the same header and auth behavior.
- No page defines its own redirect effect.
- Keyboard-only user can open/close modals and navigate the app.

---

### WS-6 — Annotation workspace overhaul (P1)

**Files:** `app/annotate/[batch_id]/[stem_id]/page.tsx`, `components/TextLabeler.tsx`, `Timeline.tsx`, `LabeledText.tsx`, `AllenMatrix.tsx`, new `components/annotate/*`

Tasks:
- Load the workspace through the aggregate endpoint; show a single skeleton/error state.
- Restore **Event + Time** labeling; Time spans are listed separately and can anchor events.
- Add **point vs span**:
  - Text step: “Point” / “Span” toggle for Event; point sets `is_point` and `tl_start == tl_end`.
  - Timeline: points render as diamonds with a minimum hit area; spans keep resize handles.
  - Matrix: point relations use the same canonical engine (equal/precedes/meets semantics).
- Timeline:
  - Replace render-time prop sync with a `useEffect` or keyed state.
  - Pointer events (mouse/touch/pen) + keyboard nudging (arrows, shift = 1 unit).
  - Keep the full-width 0–100 track; add a minimum track width and horizontal scroll on narrow screens.
  - Show live start/end values, snap guides, and a “reset” action.
- Autosave:
  - Debounce timeline changes (300–500 ms) with a saving/saved indicator.
  - Optimistic update + rollback + toast on failure.
  - Warn on navigation with unsaved changes (`beforeunload` + route guard).
- Pre-submit validation panel:
  - at least one Event;
  - every Event has a valid interval (end > start unless point);
  - no duplicate/overlapping character ranges that make labels ambiguous;
  - matrix computed and violations acknowledged.
- Step 3 auto-loads the matrix; “Recompute” is explicit and explains that overrides are preserved.
- `AllenMatrix`: keyboard-accessible cells, legend, filter “only violations”, export/copy.
- `LabeledText`: render all overlapping spans (stacked badges), not just the first.
- Read-only mode: clear banner, no dead controls, export link.

Acceptance:
- Label Event and Time; move/resize; matrix updates; submit blocked with a clear reason if invalid.
- Refreshing mid-annotation loses no saved work.
- Works at 1280 px and 768 px without horizontal page overflow.

---

### WS-7 — Dashboard, stems, reviews, completed (P1/P2)

Tasks:
- Dashboard: summary cards, active batch cards with countdown/progress, recent activity, quick actions; no duplicated fetch logic.
- Stems: filter bar (state, search, mine), multi-select with count, sticky bulk action bar, pagination, empty state; confirm booking conflicts with a readable list.
- Batch detail: per-stem status chips, progress, lock countdown, “continue” CTA, export menu.
- Reviews: queue filters (pending/re-evaluate), sort, keyboard next/previous, inline latest comment, reviewer workload.
- Completed: read-only workspace viewer with matrix + export, search/pagination.
- Admin: user list, role changes, audit hints (phase 2).
- Standardize status labels/colors in one module (`lib/status.ts`).

Acceptance:
- Every list has loading, error, empty, and pagination states.
- No raw `alert`/`confirm` in primary flows (use Modal/Toast).

---

### WS-8 — Testing, CI, and deployment (P1/P2)

Tasks:
- Backend unit tests (no DB): Allen, validators, status transitions.
- Backend integration tests (opt-in): signup role, auth, booking race, matrix override persistence, review transitions, exports.
- Frontend: `tsc --noEmit`, `eslint`, `next build` in CI; add Playwright smoke tests for login → batch → annotate → submit → review.
- Add a `Makefile` or `scripts/check.sh` that runs all checks.
- Render: health check path `/health`, `CORS_ORIGINS`, `ENV=production`, `ADMIN_EMAILS`.
- Vercel: `NEXT_PUBLIC_API_URL=/backend`, `BACKEND_URL`.
- README: fresh setup, migration runner, roles/bootstrap admin, troubleshooting.

Acceptance:
- `scripts/check.sh` passes locally.
- CI blocks on type/lint/test failures.
- A new contributor can run the app from a clean clone using the README.

---

## 6. Phased delivery

### Phase 0 — Safety net (this session)
- [ ] Write this plan.
- [ ] Allen rewrite + composition + unit tests.
- [ ] Signup role fix + password/email validation + login throttle.
- [ ] Migration 007 + runner.
- [ ] Matrix derivation/override preservation + status machine + advisory locks.
- [ ] Auth guard on legacy routes.
- [ ] Verify backend imports, unit tests, frontend typecheck/lint.

### Phase 1 — Trustworthy workspace (next)
- [ ] Workspace aggregate endpoint + frontend adoption.
- [ ] UI primitives + AppChrome + useRequireAuth + toast.
- [ ] Text/Time + point support.
- [ ] Timeline pointer/keyboard/autosave.
- [ ] Validation panel + matrix auto-load.
- [ ] Replace alert/confirm in annotate/review flows.

### Phase 2 — Product polish
- [ ] Dashboard/stems/reviews/completed redesign.
- [ ] Admin console.
- [ ] Optimistic concurrency + audit log.
- [ ] Accessibility audit + dark mode pass.
- [ ] Playwright smoke suite.

### Phase 3 — Scale and cleanup
- [ ] Split `main.py` into routers/services.
- [ ] Remove legacy `annotation_sessions` API and tables (after export).
- [ ] Background job for expired batches/sessions.
- [ ] Observability (structured logs, request IDs, Sentry optional).
- [ ] Rate limits at the proxy and DB connection budget.

---

## 7. Data migration strategy

1. **Back up** the Neon branch (Neon branching or `pg_dump`).
2. Run `python migrate.py --dry-run`.
3. Run `python migrate.py` (or `--baseline` once on an existing DB).
4. Verify constraints with `python migrate.py --verify` (counts, orphan checks, invalid rows).
5. Deploy backend first (backward-compatible reads), then frontend.
6. Keep `matrix_snapshots` and `relations` for one release; exports continue to work.
7. Only after a clean week, remove legacy session endpoints/tables in a dedicated migration.

Rollback:
- Each migration is transactional.
- Destructive changes (none in 007) require a forward-fix migration, not a down migration.

---

## 8. Test matrix

| Layer | What | Tool | When |
|-------|------|------|------|
| Allen | 13 relations, inverses, composition, path consistency, points, invalid input | `unittest`/pytest | every commit |
| Models | role/label/status/interval validation | `unittest`/pytest | every commit |
| Services | transitions, override merge, resequencing | pytest + test DB | CI |
| API | auth, CSRF, booking race, review flow, exports | httpx + test DB | CI/nightly |
| Frontend | typecheck, lint, build | `tsc`, `eslint`, `next build` | every commit |
| E2E | login → annotate → submit → review | Playwright | nightly |

Manual smoke path after each phase:
1. Sign up (verify annotator role).
2. Import 3 stems.
3. Create a batch; verify countdown and conflict handling.
4. Label Event + Time; mark one point.
5. Move/resize; verify matrix updates and overrides persist.
6. Submit; reviewer accepts; completed viewer shows read-only data.
7. Export CSV/JSON.
8. Expire/rebook/release paths.

---

## 9. Risks and mitigations

| Risk | Impact | Mitigation |
|------|--------|------------|
| Large `main.py` refactor breaks endpoints | High | Incremental extraction; keep paths; integration tests before moving. |
| Constraint migration fails on dirty data | High | Pre-flight queries + `NOT VALID` constraints, validate after cleanup. |
| Allen composition table disagrees with compute | High | Generate both from the same interval model; property tests. |
| Overrides conflict with moved spans | Medium | Explicit override rows + violations surfaced; allow “clear overrides”. |
| Legacy clients call removed endpoints | Medium | 410 + deprecation window; auth guard first, removal later. |
| Next.js 16 API drift | Medium | Read `node_modules/next/dist/docs/` before changing routing/data APIs. |
| Neon free-tier connection limits | Medium | Pool max 10; short transactions; no long-lived connections in tests. |

---

## 10. Definition of done

- [ ] All P0 defects closed and covered by tests.
- [ ] No anonymous mutation endpoint.
- [ ] No duplicate Allen code; composition-based validation.
- [ ] Matrix never stale; overrides never silently lost.
- [ ] Status transitions enforced server-side.
- [ ] Migration runner documented and used.
- [ ] Annotator can label Event + Time + points, move them on a full-width timeline, and see a live matrix.
- [ ] Reviewer can accept/re-evaluate/blacklist/release with accessible dialogs.
- [ ] `tsc`, `eslint`, `next build`, backend tests pass.
- [ ] README updated; clean-clone setup verified.

---

## 11. Implementation log

| Date | Phase | Change | Verification |
|------|-------|--------|--------------|
| 2026-12-04 | 0 | Plan written | — |
| 2026-12-04 | 0 | Full-width timeline (pre-plan) | `tsc`, `eslint` |
| | | | |
