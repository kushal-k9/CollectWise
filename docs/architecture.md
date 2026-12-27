# CollectWise architecture

This describes the system as built. Where the first plan changed during implementation, the text says what was done.

## What we are building

CollectWise calls customers about overdue invoices, talks to them by voice, and writes down what happened: a promise to pay, a dispute, a request for a human. Finance staff review the results and stay in charge of anything that changes money or a customer relationship.

The first version runs the conversation in the browser. A finance user picks a customer, presses the microphone, and plays the customer's side. The same pipeline is meant to sit behind a phone line later, so nothing in the agent code knows it is talking to a browser.

## System overview

```
 Browser (React)                    Backend (FastAPI)                      External
 ───────────────                    ─────────────────                      ────────
 REST  ───────────────────────────► api/  ─► services/ ─► repositories/ ─► PostgreSQL
                                                │
 WebSocket (audio up, events down) ► voice/session ─► agents/orchestrator
                                                │         │
                                                │         ├─► LLMProvider  ──► Groq (gpt-oss)
                                                │         └─► tools/ ─► services/
                                                ├─► STTProvider ─────────────► Groq (Whisper)
                                                └─► TTSProvider ─────────────► Kokoro (self-hosted)

 workers/ (ARQ) ◄── Redis ──► rate limits, idempotency locks, job queue
```

Six containers in Compose: `frontend` (nginx serving the Vite build), `api`, `worker`, `postgres`, `redis`, and `kokoro` for speech synthesis.

## Backend layering

Requests move in one direction: `api` → `services` → `repositories` → `models`. The rules that keep this honest:

- **`api/`** parses the request, resolves the current user and organization, calls one service, returns a schema. No queries, no business rules.
- **`services/`** holds the business rules: when an invoice counts as overdue, what recording a promise does to an invoice, who may record a payment. Services are the only code that commits transactions.
- **`repositories/`** holds every query. Each repository is constructed with an `organization_id` and adds it to every statement, so a service cannot forget to scope a query — there is no unscoped method to call.
- **`tools/`** is the agent's surface. A tool is a Pydantic argument model plus a function that calls a service. Tools never touch a repository or a session directly.
- **`agents/`** runs the LLM loop and owns conversation state. It knows about tools and providers, not about HTTP or audio.
- **`voice/`** owns the WebSocket session and the STT → agent → TTS turn. It knows about audio, not about invoices.
- **`workers/`** runs scheduled jobs: the nightly overdue sweep, follow-up reminders, retention cleanup.

```
backend/
├── app/
│   ├── main.py
│   ├── api/            deps.py, routers per resource, ws.py
│   ├── core/           config.py, security.py, logging.py, errors.py, rate_limit.py, db.py
│   ├── models/         one file per aggregate
│   ├── schemas/        request/response models
│   ├── repositories/
│   ├── services/
│   ├── agents/         orchestrator.py, state.py, prompts.py, policy.py
│   ├── tools/          registry.py, one module per tool group
│   ├── voice/          providers/ (base.py, groq_stt.py, groq_llm.py, kokoro_tts.py, mock.py), session.py
│   └── workers/        settings.py, jobs.py
├── migrations/
├── evals/              scenarios.jsonl, run.py
├── tests/
└── pyproject.toml
```

Two changes from the layout in the brief: provider implementations live under `voice/providers/` rather than scattered across `services/`, and `evals/` is separate from `tests/` because it calls the real LLM and costs money to run.

## Frontend structure

The brief's top-level folders are kept. Inside `pages/` and `components/`, code is grouped by feature so that the invoice table, its filters and its form sit together.

```
frontend/src/
├── components/   ui/ (shadcn), common/ (DataTable, PageHeader, StatusBadge, EmptyState, Money)
├── pages/        overview/, customers/, invoices/, voice-agent/, promises/, disputes/,
│                 handoffs/, calls/, analytics/, settings/, auth/
├── layouts/      AppLayout (sidebar + topbar), AuthLayout
├── hooks/        useAuth, useVoiceSession, useDebounce, usePagination
├── services/     api client, one module per resource, query keys
├── types/        API types
└── utils/        money, dates, csv
```

Server state lives in TanStack Query. There is no global store; auth state is a context and the voice session is a hook wrapping a small state machine.

### Visual direction

The interface should read as finance software a team designed on purpose, which mostly means restraint. One typeface (Inter) with tabular numerals wherever money appears. A neutral grey scale and a single dark-green accent used for primary actions only. Status colour is reserved for status: amber for overdue, red for disputed, green for paid. Tables are dense, right-align amounts, and are the main surface of every list page. Radii are small, borders are one pixel, shadows appear only on overlays. No gradients, no glow, no emoji, no decorative illustrations, no "AI sparkle" iconography. The voice page looks like a call screen in a CRM: customer and invoice context on the left, the transcript in the middle, call controls at the bottom.

## Authentication and tenancy

Passwords are hashed with Argon2id. Login returns a 15-minute access token (JWT, in memory on the client) and sets a 14-day refresh token in an `httpOnly`, `SameSite=Strict` cookie. Refresh tokens are stored hashed and rotated on use. Presenting a token that has already been rotated revokes every session for that user.

The JWT carries `sub`, `org`, and `role`. `get_current_user` loads the user on every request and rejects the token if the user is inactive or the organization no longer matches.

Roles and what they add:

| Role | Can do |
|---|---|
| Finance Agent | Read everything in the org; manage customers and invoices; run voice calls; work disputes and handoffs assigned to them |
| Finance Manager | Above, plus record payments, resolve disputes, assign work, import CSV, cancel invoices |
| Admin | Above, plus manage users, organization settings, retention, calling hours |

Isolation is enforced in three places, on purpose:

1. Repositories take `organization_id` in their constructor and filter every query.
2. Child tables carry `organization_id` and reference parents with composite foreign keys `(organization_id, parent_id)`, so the database itself refuses an invoice that points at another tenant's customer.
3. A test suite creates two organizations and asserts that every list, detail, update, delete and tool call from one returns nothing or 404 for the other's records.

Cross-tenant lookups return 404, not 403, so IDs cannot be probed.

## API contracts

All routes are under `/api/v1`. Money is serialized as a decimal string (`"1250.00"`), dates as `YYYY-MM-DD`, timestamps as ISO 8601 UTC. List endpoints take `page`, `page_size`, `sort`, and return `{ items, total, page, page_size }`. Errors use one shape:

```json
{ "error": { "code": "invoice_not_found", "message": "Invoice INV-1042 was not found.", "details": null } }
```

| Area | Endpoints |
|---|---|
| Auth | `POST /auth/register` (creates org + admin), `POST /auth/login`, `POST /auth/refresh`, `POST /auth/logout`, `GET /auth/me` |
| Organization | `GET /organization`, `PATCH /organization` (settings: timezone, calling hours, retention, consent defaults) |
| Users | `GET /users`, `POST /users`, `PATCH /users/{id}`, `DELETE /users/{id}` — admin only |
| Customers | `GET /customers?search=&has_overdue=&do_not_contact=`, `POST /customers`, `GET /customers/{id}`, `PATCH /customers/{id}`, `DELETE /customers/{id}`, `GET /customers/{id}/invoices`, `GET /customers/{id}/conversations` |
| Invoices | `GET /invoices?status=&customer_id=&overdue=&due_from=&due_to=&search=`, `POST /invoices`, `GET /invoices/{id}`, `PATCH /invoices/{id}`, `DELETE /invoices/{id}` (draft only), `POST /invoices/import` (CSV, `?dry_run=true`), `GET /invoices/import/template` |
| Payments | `GET /invoices/{id}/payments`, `POST /invoices/{id}/payments` — manager and admin only; the only path that reduces a balance |
| Promises | `GET /payment-promises?status=`, `PATCH /payment-promises/{id}` (mark kept, broken, cancelled) |
| Disputes | `GET /disputes?status=&assigned_to=`, `GET /disputes/{id}`, `PATCH /disputes/{id}` (assign, change status, resolution note) |
| Follow-ups | `GET /follow-ups?status=&due_from=&due_to=`, `POST /follow-ups`, `PATCH /follow-ups/{id}` |
| Handoffs | `GET /handoffs?status=`, `GET /handoffs/{id}`, `PATCH /handoffs/{id}` (claim, resolve), `GET /handoffs/open-count` |
| Conversations | `POST /conversations` (customer_id, optional invoice_id → conversation + WebSocket ticket), `GET /conversations`, `GET /conversations/{id}` (messages, tool executions, latencies), `POST /conversations/{id}/end` |
| Dashboard | `GET /dashboard/summary`, `GET /dashboard/aging`, `GET /dashboard/collections?months=6`, `GET /dashboard/activity` |
| Analytics | `GET /analytics/calls?from=&to=` |
| Audit | `GET /audit-logs` — admin only |
| Health | `GET /health`, `GET /health/ready` |

CSV import validates every row and returns `{ imported, failed, errors: [{ row, field, message }] }`. With `dry_run=true` nothing is written. A real import is all-or-nothing by default so a half-imported file never has to be untangled.

### Voice WebSocket

`POST /conversations` returns a single-use ticket valid for 60 seconds. The browser opens `WS /api/v1/ws/voice/{conversation_id}?ticket=...`. A ticket is used because browsers cannot set an `Authorization` header on a WebSocket and a long-lived token should not sit in a URL.

Client → server:

| Message | Meaning |
|---|---|
| `{"type":"audio","turn_id":"...","mime_type":"audio/webm"}` then one binary frame | A spoken turn: the header, then the whole recording |
| `{"type":"text","turn_id":"...","text":"..."}` | A typed turn, for accessibility, testing, and when speech recognition is unavailable |
| `{"type":"stop"}` | End the conversation |

Server → client:

| Message | Meaning |
|---|---|
| `{"type":"state","value":"listening\|transcribing\|thinking\|speaking\|ended"}` | Drives the UI indicators |
| `{"type":"transcript","turn_id","text"}` | What Whisper heard |
| `{"type":"tool","name","status"}` | A tool ran (name and status only, never arguments or results) |
| `{"type":"agent_text","turn_id","text"}` | The reply, sent before audio is synthesised |
| `{"type":"audio","turn_id","mime_type"}` then one binary frame | Reply audio |
| `{"type":"audio_unavailable","turn_id","reason"}` | Synthesis failed or is not configured; the client speaks the text with the browser's voice and says so |
| `{"type":"metrics","turn_id","stt_ms","llm_ms","tool_ms","tts_ms","total_ms"}` | Latency for the turn |
| `{"type":"error","code","message","recoverable"}` | A failure the user should see |
| `{"type":"ended","outcome","summary"}` | Final state |

On connect the server sends the greeting as `agent_text` with turn id `greeting`, followed by its audio. `turn_id` is generated by the client. A turn resent after a dropped connection gets its stored answer back and is not processed twice. If the socket drops, the call stays active; `POST /conversations/{id}/ticket` issues a new ticket to reconnect, and a worker closes calls that have been idle for thirty minutes.

## Provider interfaces

Three small protocols in `voice/providers/base.py`. The orchestrator and voice session depend on these and nothing else.

```python
class STTProvider(Protocol):
    async def transcribe(self, audio: bytes, mime_type: str) -> Transcription: ...

class LLMProvider(Protocol):
    async def complete(self, messages: list[dict], tools: list[dict], *, force_tool: str | None = None) -> LLMResult: ...

class TTSProvider(Protocol):
    async def synthesize(self, text: str) -> SynthesizedAudio: ...
```

`Transcription` carries text and, where the provider gives them, confidence signals. `LLMResult` carries either text or a list of tool calls, plus token usage. `SynthesizedAudio` carries bytes and a MIME type. Each provider raises a typed error (`ProviderTimeout`, `ProviderUnavailable`, `ProviderRateLimited`, `ProviderRejected`) so the caller can decide whether to retry, wait, degrade, or escalate.

Selected by environment variable: `STT_PROVIDER`, `LLM_PROVIDER`, `TTS_PROVIDER`, each `auto`, `mock`, or the real provider's name. `auto` uses the real provider when its key or URL is set and the mock otherwise. The mocks are labelled in the UI and do not fabricate output: the mock model says nothing is configured, and the mock speech stages report themselves unavailable. Streaming variants (`stream_complete`, `stream_synthesize`) are left off the protocol until something uses them; the turn pipeline is written as discrete stages so they can be added without restructuring.

### Provider facts checked against Groq's documentation (27 Dec 2026)

| Need | Decision | Notes |
|---|---|---|
| LLM | `openai/gpt-oss-120b`, configurable via `GROQ_LLM_MODEL` | Production model, 131k context, tool calling supported. `openai/gpt-oss-20b` is the cheaper alternative. **Parallel tool calls are not supported** on either, so the loop executes one call per round. |
| STT | `whisper-large-v3`, configurable | Production. Accepts `webm` among others; 25 MB upload limit on the free tier. `whisper-large-v3-turbo` is the faster option. |
| TTS | Kokoro-82M, self-hosted | **Groq does not host Kokoro.** Its only TTS models are Orpheus (`canopylabs/orpheus-v1-english`), listed as preview. Kokoro runs as its own container behind `TTSProvider`. |

We call Groq through its official Python SDK rather than hand-written URLs.

## Background jobs

ARQ rather than Celery: the backend is async end to end, ARQ shares the same event loop model and Redis, and it has cron built in. Jobs:

- `sweep_overdue` — hourly, working out "today" per organization timezone; moves `sent` and `partially_paid` invoices past their due date to `overdue`.
- `check_promises` — hourly; a promise whose date has passed without full payment becomes `broken` and gets a follow-up.
- `surface_due_follow_ups` — hourly; marks follow-ups as due so they appear in the dashboard queue.
- `close_stale_conversations` — every ten minutes; ends calls whose browser went away without ending them.
- `apply_retention` — daily; replaces transcript text and tool payloads older than the organization's retention setting, keeping the call record itself for reporting.

Jobs are idempotent: each one selects rows by state and is safe to run twice.

## Reliability

- Every provider call has a timeout (STT 20 s, LLM 30 s, TTS 20 s) and at most two retries with backoff, on timeouts and 5xx only.
- STT returning empty or low-confidence text makes the agent ask the customer to repeat. Three in a row triggers a handoff.
- TTS failure does not fail the turn. The text reply is sent and the UI shows that audio is unavailable.
- LLM failure after retries ends the turn with a spoken-and-written apology and opens a handoff, so the customer is never left without a next step.
- Logs are JSON (structlog) with `request_id`, `organization_id`, `conversation_id`, and `turn_id`. Transcript text and customer details are not logged.
- Rate limits in Redis: login and register per IP, voice turns per conversation, CSV import per IP.
- When Groq rate-limits the main model the LLM provider tries the configured fallback model, and if both are limited waits for the sooner one, up to `LLM_RATE_LIMIT_WAIT_SECONDS`.

## Testing and evaluation

`pytest` against a real PostgreSQL (the Compose service), because composite foreign keys, constraints and `NUMERIC` behaviour are part of what is being tested. Provider calls use the mock providers with scripted responses. The list in the brief maps to test modules one to one; organization isolation gets its own parametrised suite.

Evaluation is separate. `evals/scenarios.jsonl` holds scripted customer conversations with expected outcomes (which invoice, which date, which dispute category, whether a handoff was due). `evals/run.py` plays each one as text against the real LLM and a seeded database and writes a report. The report exists only if the run happened; no numbers are written into documentation by hand.

Frontend: Vitest and Testing Library for the voice state machine, the money and date utilities, and form validation.

## Implementation checklist

**Phase 2 — Foundation**
- [x] Backend project, settings, logging, error handling, health endpoints
- [x] Compose: postgres, redis, api, worker
- [x] SQLAlchemy base, all models, first Alembic migration
- [x] Auth: register, login, refresh, logout, roles
- [x] Tenant-scoped repository base and isolation tests
- [x] Frontend project, Tailwind, shadcn, router, query client, auth pages
- [x] App layout: sidebar, topbar, empty Overview

**Phase 3 — Business workflows**
- [x] Customers: CRUD, search, pagination, detail page
- [x] Invoices: CRUD, status rules, overdue sweep, detail page
- [x] CSV import with dry run and row errors
- [x] Payments (human-recorded), promises, disputes, follow-ups: API and pages
- [x] Dashboard queries and charts

**Phase 4 — AI agent**
- [x] Provider protocols, Groq LLM and STT, Kokoro TTS, mocks
- [x] Tool registry, ten tools, policy gate, audit and idempotency
- [x] Orchestrator and conversation state
- [x] WebSocket session and turn pipeline with latency capture
- [x] Voice page

**Phase 5 — Reliability**
- [x] Handoff queue and notifications
- [x] Analytics endpoint and page
- [x] Failure-path tests for each provider
- [x] Evaluation scenarios and runner
- [x] Calling hours, consent, opt-out, retention job

**Phase 6 — Deployment**
- [x] Production Dockerfiles, nginx, Compose profiles
- [x] `.env.example`, README, deployment notes
- [x] Demo seed script

## Risks

| Risk | Why it matters | Plan |
|---|---|---|
| Kokoro is not on Groq | The brief assumed one provider for all three stages | Self-host in a container. Adds roughly 2 GB to the stack and CPU synthesis takes on the order of a second or more per sentence. Orpheus on Groq is a drop-in alternative behind the same interface if latency matters more than the specific voice. |
| Turn latency | STT + one or more LLM rounds + TTS, in sequence, can reach several seconds | Show the text reply as soon as the LLM finishes; cap tool rounds; keep replies short by prompt; measure every stage from day one. Streaming is the real fix and is deliberately a later phase. |
| The model misuses tools | It may skip verification, invent an invoice number, or record a promise the customer did not confirm | Guardrails are enforced in code, not in the prompt. See `ai-agent-design.md`. |
| Browser audio format | `MediaRecorder` produces WebM/Opus in Chrome and Firefox but MP4/AAC in Safari; Groq lists `webm` and `mp4` but does not document codecs | Detect the supported MIME type on the client, send it with the audio, and test both early in Phase 4. Fallback is encoding WAV in the browser. |
| Provider rate limits | Found during the first evaluation run: Groq's free tier allows 8,000 tokens per minute on `gpt-oss-120b`, and a single agent turn can use most of that | Fallback model, bounded waiting, a short prompt, and a cache-friendly message order (fixed prompt first, changing state last). On a free key a quick conversation still pauses; a paid tier is the fix. |
| Tenant leakage | The worst failure this product can have | Three layers described above, plus the isolation suite running in CI. |
| Python 3.14 on the dev machine | Some dependencies may lag behind the newest interpreter | The backend image pins Python 3.12 and development runs through Compose. PostgreSQL and Redis are not installed locally either, so Compose is the supported path. |
| Compliance | Debt-collection calls are regulated differently by jurisdiction (calling hours, disclosure, recording consent) | The product provides the controls: AI disclosure on every call, per-customer consent and do-not-contact, configurable calling hours, retention. It does not claim compliance with any specific regime; that needs legal review before real phone calls go out through Twilio. |
| Preview and evolving provider models | Model IDs get retired; Groq retired several in 2025–26 | Model IDs are configuration, never constants in code. A startup check lists available models and logs a warning if the configured one is missing. |
