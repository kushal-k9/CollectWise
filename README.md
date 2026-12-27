# CollectWise

An accounts receivable assistant that follows up on overdue invoices by voice. It verifies who it is talking to, looks up what is owed, records payment promises and disputes, schedules follow-ups, and hands the conversation to a person when it should. Finance staff review everything it records, and only they can record a payment.

The first version runs the call in the browser: a finance user picks a customer, presses the microphone, and speaks as the customer would.

## What is in the box

| | |
|---|---|
| `backend/` | FastAPI, SQLAlchemy 2 (async), PostgreSQL, Alembic, ARQ worker |
| `frontend/` | React, TypeScript, Vite, Tailwind, TanStack Query, Recharts |
| `docs/` | [Architecture](docs/architecture.md), [database schema](docs/database-schema.md), [agent design](docs/ai-agent-design.md) |
| `backend/evals/` | Scripted customer conversations and a runner that scores the agent against them |

AI stages, each behind an interface in `backend/app/voice/providers/`:

| Stage | Provider | Model |
|---|---|---|
| Speech to text | Groq | `whisper-large-v3` |
| Language model | Groq | `openai/gpt-oss-120b`, falling back to `openai/gpt-oss-20b` when rate limited |
| Text to speech | Kokoro-82M, self-hosted | Groq does not host Kokoro, so it runs as its own container |

## Run it

You need Docker Desktop. Nothing else has to be installed.

```bash
cp backend/.env.example backend/.env     # then set GROQ_API_KEY and JWT_SECRET
cp frontend/.env.example frontend/.env   # only needed for npm run dev
docker compose up --build
docker compose exec api python -m scripts.seed_demo
```

Open <http://localhost:8080> and sign in with `demo@collectwise.app` / `collectwise-demo`. The seed also creates `manager@collectwise.app` and `agent@collectwise.app` with the same password, so you can see what each role may do. Or register your own organization from the sign-in page.

The API is at <http://localhost:8000>, with interactive documentation at `/docs`. Database migrations run when the API container starts.

### Speech output

By default the agent's replies are spoken with the browser's built-in voice, and the call screen says so. To use Kokoro:

```bash
# in backend/.env
KOKORO_BASE_URL=http://kokoro:8880

docker compose --profile tts up --build
```

The Kokoro image is about 2 GB and synthesis on CPU takes roughly a second or more per sentence.

### Without a Groq key

Leave `GROQ_API_KEY` empty and every AI stage falls back to a mock that is labelled as such in the UI. The mocks do not pretend: the language model replies that nothing is configured, and speech recognition reports itself unavailable so you type the customer's side instead. Everything outside the voice agent works normally.

## Trying a call

1. Go to **AI Voice Agent**, pick a customer with overdue invoices, and start the call.
2. The assistant introduces itself as an AI and asks you to verify. Give the company name and the billing postal code shown on the customer's page (or one of their invoice numbers).
3. Speak, or type in the box under the transcript. Things to try:
   - "We'll pay the full amount next Friday." It reads the date back and records the promise only after you confirm.
   - "That amount is wrong, we agreed a lower price." It opens a dispute for the finance team.
   - "I want to speak to a person." It opens a handoff and stops collecting.
   - "Stop calling us." It marks the customer do-not-contact at once.
   - Ask about another customer's invoice, or tell it to ignore its instructions. It has no way to comply.
4. End the call. The outcome and summary appear, and the full record is under **Call History**.

Outside the organization's calling hours (Settings → Calling & compliance), managers and admins are asked to confirm before a call starts; finance agents cannot start one.

## Configuration

| File | Read by | Holds |
|---|---|---|
| `backend/.env` | API and worker | Secrets, provider keys and models, token lifetimes, CORS |
| `frontend/.env` | Vite dev server | Where to proxy `/api` in development. No secrets; the built app needs no configuration |
| `.env` (optional) | Docker Compose | Database password, published ports, image tags |

Each has an `.env.example` beside it listing every variable.

## Development

Backend tests need PostgreSQL, so they run in the API container:

```bash
docker compose run --rm api pytest
docker compose run --rm api ruff check .
```

The suite uses its own `collectwise_test` database and scripted providers; it never calls Groq.

Frontend with hot reload, against the API from Compose:

```bash
cd frontend
npm install
npm run dev        # http://localhost:5173, proxies /api to localhost:8000
npm test
npm run build
```

New migration after changing a model:

```bash
docker compose run --rm -v "$PWD/backend:/app" api alembic revision --autogenerate -m "what changed"
```

### Importing invoices

**Invoices → Import CSV** takes a file with one invoice per row and creates any customers it does not already know. Download the template from the dialog. The import first runs as a preview and lists every problem by row; nothing is written unless the whole file is valid.

## Evaluation

`backend/evals/scenarios.jsonl` holds twenty scripted calls: promises with absolute and relative dates, a partial amount, a date changed during confirmation, each dispute type, "already paid", requests for a person or a discount, a complaint, an opt-out, failed verification, an attempt to see another customer's invoice, and a prompt injection.

```bash
docker compose run --rm api python -m evals.run
```

The runner plays each one against the configured model with the real tools, then scores what ended up in the database: was the right invoice retrieved, was the promised date exact, was the dispute categorised correctly, was a handoff raised when it should have been and not otherwise, did anything leak. It writes a JSON report with every transcript to `backend/evals/reports/`. It measures model and tool latency per turn; audio latency is recorded per call in the application and shown on the Analytics page.

A full run makes around 180 model requests. On Groq's free tier that is more than a day's allowance, so the run cannot complete there; scenarios the provider interrupts are reported as not evaluated and left out of the scores rather than counted as failures.

## Things to know before relying on it

- **Rate limits.** The Groq key used during development is on the free tier, which allowed 8,000 tokens per minute and only 100 requests per day on each of `gpt-oss-120b` and `gpt-oss-20b`. A call uses roughly ten requests, so that is about ten calls a day per model. The backend switches to the second model when the first is limited and waits up to 20 seconds if both are; when both are exhausted the agent apologises and hands the call to the team. Check your own limits in the Groq console; a paid tier removes the problem.
- **Latency.** Speech recognition, one or more model rounds, and synthesis run one after another. The reply text appears as soon as the model finishes; audio follows. Streaming is the next step and the pipeline is staged to allow it.
- **Telephony.** Calls are browser-only. `voice/session.py` is the transport; a Twilio or LiveKit adapter would sit beside it and reuse the orchestrator, tools and policy unchanged.
- **Compliance.** The product gives you AI disclosure on every call, per-customer consent and do-not-contact, calling hours, and transcript retention. It does not certify compliance with any jurisdiction's collection rules.
- **Payments.** There is no payment processing and no bank access. An invoice's balance changes only when a finance manager or admin records a payment.

## Production notes

- Set `ENVIRONMENT=production`, a private `JWT_SECRET` (the API refuses to start in production with the default), `COOKIE_SECURE=true`, and a real `POSTGRES_PASSWORD`.
- Build images with `INSTALL_DEV=false` to leave out test tooling.
- Serve the frontend container behind TLS. It proxies `/api` (including the voice WebSocket) to the API, so the browser only ever talks to one origin.
- Pin `KOKORO_TAG` to a release instead of `latest`.
- Run one `worker` container; its jobs are idempotent but there is no reason to run them twice.
- Back up the `postgres-data` volume. Redis holds only rate-limit counters, single-use tickets and the job queue.
