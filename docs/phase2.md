# Phase 2 — Versioned usage metering

Phase 2 adds authenticated usage ingestion, immutable pricing snapshots, retry-safe storage, filtered history, one-way voiding and a repeatable synthetic fixture. The React interface remains at Phase 1.1; no Phase 3 event form or history UI has been implemented.

## Prerequisite commits and test runner

- `890311e`: Phase 1.1 clock-skew correction, raw project-name validation and regressions.
- `31d7c93`: standard test runner correction, committed before Phase 2 development.

`npm test` compiles test entry points and dependencies into each workspace's ignored `.test-build` directory, then runs every discovered emitted `.test.js` file with Node's built-in test runner. Stale output is cleared first, and compiler/assertion failures propagate. The runner uses Node filesystem/process APIs with explicit file arguments, without shell globbing or `tsx`. Phase 2 also compiles the seed CLI into the server test output so the real CLI can be integration-tested. The original 39 cases and their assertions are preserved.

## Pricing catalog

These are **illustrative USD rates**, not live provider prices or a billing integration. `server/src/catalog.ts` publishes a deeply frozen, copied catalog. Published versions are append-only: add a new effective version instead of editing an existing rate or timestamp.

| Model | Version | Effective from (inclusive, UTC) | Input / million | Output / million | Input nanodollars / token | Output nanodollars / token |
|---|---|---|---:|---:|---:|---:|
| demo-standard | illustrative-v1 | 2026-01-01T00:00:00.000Z | $2.50 | $10.00 | 2,500 | 10,000 |
| demo-lite | illustrative-v1 | 2026-01-01T00:00:00.000Z | $0.50 | $2.00 | 500 | 2,000 |

New events select the latest version whose effective timestamp is at or before `occurredAt`. Events before the earliest available version receive 400 `PRICING_UNAVAILABLE`; unknown models receive 400 `UNSUPPORTED_MODEL`. The production catalog currently has one version per model. Tests supply a separate two-version illustrative catalog to verify historical selection and the exact effective boundary, without adding invented prices to the production catalog.

Each event stores the selected version, effective timestamp, illustrative marker and both integer rates, plus its calculated integer `costNano`. The calculation remains the existing pure `costNano` service. No list, read or retry operation recalculates persisted costs. Tests also replace the supplied catalog and verify an existing retry still returns its original price and document.

## Storage and ownership

`UsageEvent` contains projectId, eventId, feature, modelId, inputTokens, outputTokens, occurredAt, pricing, costNano, createdAt and nullable voidedAt. `isSynthetic` labels seeded records; clients cannot set it. Business fields, pricing and creation timestamps are immutable through the Mongoose model. Only voiding is exposed as an update operation.

- Unique index: `{ projectId: 1, eventId: 1 }`.
- Project/date/order index: `{ projectId: 1, occurredAt: -1, _id: -1 }`.
- The API waits for usage, project and user indexes during startup before reporting readiness.
- Every project-event operation first calls the existing owner-filtered `requireOwnedProject`, then filters records by that project ID. An account cannot list, create, read or void events in another account's project. Record IDs from a different project also receive 404.

The project model gains an internal immutable `demoKey` and a partial unique `{ ownerId: 1, demoKey: 1 }` index. Normal projects have no demoKey. This gives each account one stable seed project even after a display-name rename and makes simultaneous seeds safe. The internal key is omitted from project responses and cannot be supplied through project create/rename requests.

## API

All five endpoints require the existing Bearer JWT. Responses and errors use the existing `data` and `error` envelopes. `:id` is the project ID; `:recordId` is the stored MongoDB event record ID, distinct from the caller's `eventId`.

| Endpoint | Result |
|---|---|
| GET /api/v1/models | 200, `data` array of illustrative models and their published versions/rates. |
| POST /api/v1/projects/:id/events | 201 new event; 200 identical retry; 409 conflicting retry. |
| GET /api/v1/projects/:id/events | 200, `data: { items, page, limit, total, totalPages }`. |
| GET /api/v1/projects/:id/events/:recordId | 200 stored event, including pricing and void state. |
| PATCH /api/v1/projects/:id/events/:recordId/void | 200 stored event with the first void timestamp; empty body or `{}`. |

Example ingestion body:

~~~json
{
  "eventId": "request-2026-001",
  "feature": "retrieval-qa",
  "modelId": "demo-standard",
  "inputTokens": 8000,
  "outputTokens": 500,
  "occurredAt": "2026-01-10T12:00:00.000Z"
}
~~~

That event costs 25,000,000 nanodollars ($0.025). The event response includes `id`, `projectId`, all submitted usage fields, `pricing`, `costNano`, `createdAt`, `voidedAt` and `isSynthetic`.

Validation rules:

- Token counts must be integers in 0–10,000,000, with a positive combined total. Strings, fractional/negative/oversized counts and missing counts are rejected.
- Event IDs are 1–128 ASCII letters/digits/dot/underscore/colon/hyphen and start with a letter or digit. They are case-sensitive and scoped to a project.
- Features reject Unicode Cc controls before trimming; the trimmed name must contain 1–80 characters under JavaScript's string-length rule. Ordinary Unicode is retained.
- `occurredAt` must be an ISO timestamp with a timezone (`Z` or offset) and at most three fractional digits. It is normalized to a UTC millisecond instant. Future timestamps are rejected against the server clock.
- The payload is strict: costs, rate snapshots, owner/project IDs, synthetic/void metadata and other unexpected fields are rejected. Malformed JSON retains the centralized 400 `INVALID_JSON` response.

List query parameters:

| Parameter | Meaning |
|---|---|
| page | Positive integer, default 1, maximum 1,000,000. |
| limit | Positive integer, default 25, maximum 100. |
| feature | Exact match after the same feature normalization. |
| modelId | Exact model ID match. An unmatched filter returns an empty list. |
| from | Inclusive occurrence timestamp (`>=`). |
| to | Exclusive occurrence timestamp (`<`); must be after `from` when both are supplied. |
| status | `active` (default), `voided` or `all`. |

Rows sort by occurredAt descending, then record ID descending. Unknown/repeated query parameters, malformed dates, invalid bounds and non-integer pagination receive 400. URL-encode timezone plus signs in query strings. For example, `?feature=retrieval-qa&modelId=demo-standard&from=2026-01-10T00:00:00Z&to=2026-01-11T00:00:00Z&page=1&limit=25` selects one UTC day.

## Idempotency, concurrency and voiding

Retry equality compares normalized feature, model ID, both token counts and the occurrence instant for the same project/event key. Equivalent timezone representations and surrounding feature spaces are identical. A changed business field produces 409 `EVENT_CONFLICT`, preserving the original record and cost.

The service checks for an existing record before resolving pricing. Simultaneous creates race on MongoDB's unique index; a duplicate-key loser reads the winner and applies the same equality check. There is one stored cost per unique event, without a separate mutable charge counter.

Voiding atomically sets voidedAt only where it is still null. Repeated or simultaneous voids return the first stored timestamp. Retrying ingestion for a voided event returns that same voided record and never reactivates it. List results exclude voided records by default; detail reads retain them for audit. Event data and historical costs remain available.

## Repeatable synthetic seed

Register an account through the existing application first. From the repository root:

~~~sh
npm run seed:demo -- --email demo@example.test
~~~

Use the email of your registered local account. The command builds the server, reads `server/.env` when present, respects environment overrides, connects to `MONGODB_URI` and seeds that owner's dedicated **Synthetic demo usage** project. It does not create credentials, delete user data or replace a project with a colliding display name. Optional `--database <name>` selects a database explicitly; integration tests use this to target their isolated database. The CLI prints JSON containing the project, `synthetic: true`, createdEvents and actual active fixture totals.

The five fixed rows occur on 2026-01-10 from 12:00 through 12:04 UTC:

| Stable event ID | Feature | Model | Input | Output | Cost (nanodollars) |
|---|---|---|---:|---:|---:|
| synthetic-v1-retrieval-qa-1 | retrieval-qa | demo-standard | 8,000 | 500 | 25,000,000 |
| synthetic-v1-retrieval-qa-2 | retrieval-qa | demo-standard | 6,000 | 500 | 20,000,000 |
| synthetic-v1-retrieval-qa-3 | retrieval-qa | demo-standard | 4,000 | 500 | 15,000,000 |
| synthetic-v1-chat-1 | chat | demo-lite | 2,000 | 500 | 2,000,000 |
| synthetic-v1-chat-2 | chat | demo-lite | 2,000 | 1,000 | 3,000,000 |
| **Total: 5 requests** | | | **22,000** | **3,000** | **65,000,000 ($0.065)** |

On an intact fixture, the first run reports five created events and the second reports zero, with identical totals. Renaming the demo project does not create another seed project. Simultaneous seeds still create one project and five events. A voided fixture row stays voided on later seeds, and reported active totals decrease accordingly. Existing non-demo projects and events are unchanged. A conflicting user project name or reserved event ID causes an error rather than overwriting data.

## Verification and outcome

Observed on 20 December 2026, Windows Node 24.19.0, using real local MongoDB at 127.0.0.1:27017. Each HTTP integration file creates a unique test database, awaits real indexes, serves HTTP over loopback and drops only its own database during teardown. No external provider or mock database is used.

`npm run check` passes lint, both strict TypeScript checks, all tests and both production builds. Test composition:

| Suite | Passed |
|---|---:|
| Existing pricing | 8 |
| Existing authentication unit | 5 |
| Existing auth/project HTTP/MongoDB | 24 |
| Existing client session timer | 2 |
| New catalog/pricing fixture unit | 5 |
| New metering/seed HTTP/MongoDB and CLI integration | 25 |
| **Total** | **69 (0 failures, 0 skipped)** |

Concurrency evidence from the integration run:

- Twelve identical simultaneous POSTs: one 201, eleven 200s, one shared record ID, one stored row and 25,000,000 nanodollars total.
- Two conflicting simultaneous POSTs: one 201, one 409 and one stored winner with its original cost.
- Six simultaneous void operations: six 200s and one unchanged first void timestamp; sequential void and ingestion retry preserved it.
- Two simultaneous seeds for one owner: one demo project, five created events total and five stored rows.
- The compiled seed CLI also runs twice in the isolated database: five new rows, then zero, with exact fixture totals and no duplicate charge.

Coverage also includes every endpoint's authentication, cross-account isolation, malformed JSON, count/model/time/payload rejection without writes, date version boundaries, persistence after catalog replacement, Unicode normalization, database indexes, deterministic pagination/filtering, name-collision preservation and repeated seeding after voiding.

## Limitations and roadmap decisions

- Linux execution was not performed locally. The runner uses portable Node APIs and the existing Ubuntu CI workflow runs the same `npm run check`; no CI execution is claimed here.
- The development server command still uses `tsx` and may retain its loader startup error in this restricted Windows environment. The standard test command and seed CLI use emitted JavaScript; after building, `npm run start -w server` also runs the emitted API without that loader.
- The catalog is compiled configuration; publishing an appended version requires a deployment/restart. Only the two illustrative models are supplied, with no pre-2026 prices or provider integration.
- Pagination uses offsets and separate row/count queries. Ordering is deterministic for an unchanged dataset; concurrent writes can shift pages/counts. Snapshot pagination is deferred.
- Each event write is atomic. The five-row seed is resumable through idempotent inserts, not a transaction spanning the entire fixture. An interrupted seed can be rerun; a conflicting row is preserved and reported.
- Distributed/account-based auth throttling and optimistic project-rename concurrency remain deferred. The existing in-memory limiter and owner-filtered last-write-wins project rename are unchanged.
- Event pagination and voiding were brought forward from the roadmap's optional Phase 5 work as explicitly requested. Phase 3 UI work and later analytics are not implemented.
- Development and verification were performed with Codex. No new Code0 development/review activity occurred; the planned Code0 metering review remains pending.

Phase 2 is ready for review with the standard verification gate passing. Changes are committed separately from the two prerequisite milestones; no deployment or push is implied.

## Changed files

Phase 2 changes:

- `server/src/catalog.ts`, `server/src/catalog.test.ts`: immutable version catalog, occurrence resolution and unit fixtures.
- `server/src/models/usage-event.ts`: immutable event fields, pricing snapshot and MongoDB indexes.
- `server/src/services/events.ts`, `server/src/routes/events.ts`: validation, owner checks, idempotency, pagination, filtering and voiding.
- `server/src/services/demo.ts`, `server/src/seed.ts`: stable synthetic fixture and non-destructive seed CLI.
- `server/src/events.test.ts`: real HTTP/MongoDB, concurrency and seed/CLI regression cases.
- `server/src/app.ts`, `server/src/index.ts`: authenticated route integration and usage-index readiness.
- `server/src/models/project.ts`: stable internal demo key and partial unique seed-project index.
- `server/tsconfig.test.json`, `package.json`: compile CLI for tests and expose the seed command.
- `README.md`, `docs/ROADMAP.md`, `docs/phase1.md`, `docs/code0-usage.md`, `docs/phase2.md`: operating instructions, acceptance evidence and actual activity status.

Prerequisite commit file groups:

- Phase 1.1: `server/src/services/auth.ts`, `server/src/services/projects.ts`, `server/src/auth.test.ts`, `server/src/ownership.test.ts`, `client/src/api.ts`, `client/src/main.tsx`, `client/src/session.ts`, `client/src/session.test.ts`, root/client `package.json`, `README.md`, `docs/phase1.md`, `docs/code0-usage.md`.
- Runner correction: `.gitignore`, `scripts/run-tests.mjs`, client/server `tsconfig.test.json`, client/server `package.json`, `README.md`, `docs/phase1.md`, `docs/code0-usage.md`.
