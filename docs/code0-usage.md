# Code0 development journal

This journal records actual activities and independent checks. Planned activities below are not completed evidence.

## Activity 1 — Authentication and project ownership review

- Date: 20 December 2026
- Tool: Frigga Code0 VS Code extension, with Codex selected as the underlying provider (developer-confirmed).
- Reviewed revision: `5471b92539f8422f178ffdf7e5f8592ef4696b6b` (Phase 1).
- Objective: Review the existing login, registration, token validation, MongoDB indexes and owner-filtered project routes. Find actual vulnerabilities, race conditions and missing tests without editing files.

### Prompt summary

Review the repository structure and technologies; trace React, Express and MongoDB authentication flows; inspect JWT verification and expiry, bcrypt hashing, schemas, indexes and ownership checks; distinguish actual issues from optional improvements and provide severity, affected file, fix and test. Do not modify files.

### Code0 contribution

Code0 traced the authenticated project data path and identified two low-severity issues:

1. The browser compares server-derived `expiresAt` to its own wall clock, which can terminate a valid session early when the machine's clock is ahead (`client/src/main.tsx`).
2. The project name validator permits embedded control characters, including NUL and newline (`server/src/services/projects.ts`, shared schema for create/rename).

Code0 also suggested shared/account-based authentication throttling for multi-instance deployments, optimistic concurrency for simultaneous renames, and additional tests for issuer, audience, algorithm, malformed JSON, control characters and clock skew. It reported no confirmed Critical or High finding in the reviewed checkout.

### Independent verification

The code review was independently assessed against the same Phase 1 implementation using an isolated local MongoDB 7.0.24 instance, real HTTP requests and Chromium.

| Check | Observed result | Decision |
|---|---|---|
| Create project with embedded NUL | HTTP 201 | Confirmed validation gap. Reject control characters before trimming on both create and rename. |
| Create project with embedded newline | HTTP 201 | Confirmed validation gap. Add regression test. |
| Sign in with browser clock two hours ahead | Immediate session-expired message despite valid server session; a separately issued valid token received HTTP 200 on project listing | Confirmed client session timing defect. Use server-supplied relative TTL and authoritative 401 handling. |
| Existing server test suite | 24 passed, 0 failed in the independent Linux environment | Preserve tests and add new coverage for confirmed issues. |
| Multi-instance throttling | In-memory per-IP limiter is currently deployed locally as one process | Defer distributed/account-based limiter until network-facing deployment. Existing limitation remains documented. |
| Concurrent rename | Owner-filtered atomic update; documented last-write-wins behavior | No ownership bypass shown; defer optimistic concurrency unless concurrent editing becomes a product requirement. |

Code0's own attempted test runs on the developer's Windows machine stopped before executing tests because Node's `uv_os_get_passwd` call returned `ENOMEM`. That was an environment failure, not a confirmed failing test or evidence of a successful run. Independent test results above were obtained separately.

### Phase 1.1 changes and post-fix verification

Implemented on 20 December 2026 by Codex, following the developer-confirmed Code0 review above. Code0 was not rerun for this follow-up. The base revision is `54b8de9`; the fixes were committed separately as `890311e` (`fix: address verified Phase 1.1 session and validation findings`).

- `server/src/services/auth.ts` adds `expiresIn: 3600` to both registration and login sessions, keeping `expiresAt` and the existing one-hour JWT. `client/src/api.ts`, `client/src/main.tsx` and the new `client/src/session.ts` use that relative lifetime for a cancellable client timer. Backend verification and the existing HTTP 401 sign-in flow remain authoritative.
- `server/src/services/projects.ts` rejects Unicode Cc control characters before trimming in the shared create/rename validator. NUL, newline, tab, DEL and C1 are rejected even at the edges. Ordinary Unicode names, space trimming, ownership filters, uniqueness and length rules are preserved.
- `server/src/auth.test.ts`, `server/src/ownership.test.ts` and `client/src/session.test.ts` add regression coverage for issuer, audience, unsupported signing algorithm, missing expiration, malformed JSON, control characters, rejected-rename preservation, Unicode names, relative TTL and timer cleanup. The original tests remain. Root/client package scripts include the client cases in the standard test command.

Observed in this checkout on Windows, Node 24.19.0, using the already-running local MongoDB at 127.0.0.1:27017:

| Check | Actual result |
|---|---|
| `npm run lint` | Passed. |
| `npm run typecheck` | Client and server passed. |
| `npm run build` | Vite client and TypeScript server builds passed. |
| `npm test` | Blocked before any case executed by `tsx` startup: `uv_os_get_passwd` returned `ENOMEM`. Node reported four failed test-file launches across the workspaces; these are environment failures, not assertion results. |
| Emitted server unit tests | 13 passed, 0 failed: 8 existing pricing + 5 new authentication. |
| Emitted HTTP/MongoDB integration tests | 24 passed, 0 failed: 16 existing + 8 new. A unique test database was dropped by teardown. |
| Emitted client timer tests | 2 passed, 0 failed: a wall clock two hours ahead still expires at 3600 elapsed seconds, and cleanup cancels expiration. |
| Invalid project requests and persistence | All 65 Unicode Cc characters tested at the start, middle and end of a name, on create and rename: 390 HTTP 400 responses. Full user/project MongoDB snapshots remained identical after each request. Rejected duplicate rename also preserved the entire original document, including timestamps; ordinary Unicode creation/renaming passed. Malformed JSON on register, login, create and rename returned 400 without database changes. |
| Chrome clock-skew smoke | Passed with the production client and real API in a separate disposable database. A temporary page-only Date override set the browser two hours ahead; server and OS clocks were unchanged. Sign-in stayed active, the relative timer scheduled 3,600,000 ms, listing returned 200, and creating a project returned 201. Replacing the next project request's token with an expired test JWT produced a real server 401 and the session-expired sign-in screen. The test database was removed afterward. The full hour was advanced in the automated timer test, not waited out in Chrome. |

The browser automation host was unavailable; Chrome was checked through native UI automation. Docker CLI inspection was denied by sandbox permissions, but the existing MongoDB was reachable and the integration cases ran successfully. No permission escalation, sandbox changes, loader patches or skipped assertions were used to obtain the automated passes. The page-only Date override and expired test token were confined to a temporary browser harness in ignored build output and were not added to the application. The harness was removed after verification.

To reproduce the observed alternative test execution after `npm run build`, run these commands from the repository root (the client compilation emits only into ignored build output):

~~~powershell
node --test server/dist/auth.test.js server/dist/pricing.test.js
node --test server/dist/ownership.test.js
node node_modules/typescript/bin/tsc client/src/session.test.ts --outDir client/dist/session-tests --target ES2022 --module ESNext --moduleResolution Bundler --strict --skipLibCheck --types node
node --test client/dist/session-tests/session.test.js
~~~

### Outcome and readiness

Both confirmed defects are fixed. All 39 automated cases passed through the emitted-JavaScript route, and the Chrome clock-skew/401 smoke passed. The standard `npm test` command remains blocked by the Windows `tsx` environment error; it is not recorded as passing, and a green standard `npm run check` is still outstanding. Ready for Phase 1.1 code review with that runner limitation recorded. No security guarantee is claimed from this limited review.

Distributed/account-based rate limiting and optimistic concurrency are explicitly deferred. Renames retain atomic owner-filtered, last-write-wins behavior. Phase 2 has not begun.

### Test runner correction

Subsequent Codex maintenance replaced the standard test scripts with TypeScript compilation followed by Node's built-in JavaScript test runner. This was not a Code0 activity. Per-workspace `tsconfig.test.json` files compile test entry points and dependencies into ignored `.test-build` directories. The shared `scripts/run-tests.mjs` safely clears stale output, discovers emitted tests recursively and propagates compiler/test failures. It uses portable Node APIs without shell globbing, runtime loader patches, assertion changes or sandbox changes.

Observed Windows Node 24.19.0 result: `npm run check` exited 0. All 39 cases passed (2 client, 37 server), followed by both production builds; lint and TypeScript checks also passed. MongoDB integration tests used their isolated database and teardown. The historical blocked `tsx` attempts above remain accurate for those attempts; the current standard runner no longer uses `tsx`. Linux execution was not observed here; the existing Ubuntu CI command uses the same portable runner. The original `tsx` development command is unchanged. Phase 1.1 and this correction are separate commits, preceding Phase 2.

## Phase 2 implementation checkpoint

Phase 2 metering was subsequently implemented and verified using Codex, following the separate Phase 1.1 (`890311e`) and runner (`31d7c93`) commits. This was not a Code0 activity. The standard Windows `npm run check` now passes 69 tests (all original 39 plus 30 metering/catalog/seed cases), lint, both TypeScript checks and both builds. Twelve concurrent identical event requests produced one 201, eleven 200s and one stored charge; two conflicting requests produced one 201 and one 409. The five synthetic seed events total exactly 65,000,000 nanodollars ($0.065); repeated and concurrent seeding did not duplicate charges. Full evidence and limitations are in [Phase 2](phase2.md#verification-and-outcome). No Phase 3 work was performed. The metering review was still pending at the time of this implementation checkpoint.

## Activity 2 — Metering, idempotency and concurrency review

- Date: 20 December 2026
- Tool: Code0 extension review using Codex as its provider; developer supplied the review transcript.
- Reviewed revision: `2653446b51c7f4af335a8bd6f3dbc9c0a3ba7415` (Phase 2).

### Prompt summary

Perform a read-only review of the versioned catalog, usage-event persistence, idempotent ingestion, ownership, input validation, atomic voiding, query/index behavior, seed CLI, and integration tests. Identify concrete defects separately from production enhancements, and assess readiness for frontend integration.

### Code0 contribution

Code0 traced the core pricing, retry, owner-filtered record access, date-filtering and concurrent seed/void paths. It reported readiness for frontend integration, with one low-severity issue: a nonempty void request sent as `text/plain` is not parsed by Express's JSON middleware, then reaches the void service as undefined and is treated as an empty body. The report identified this from code tracing, not an executed HTTP reproduction.

Other suggestions were cursor pagination or snapshot consistency for changing datasets, measured filter-index performance, a narrower description of Mongoose/API snapshot immutability, and explicit same-timestamp ID-order tests. Code0 reported lint and no-emit TypeScript checks passing. It did not run the full tests because the review was read-only and the test runner regenerates ignored build output.

### Independent review and decisions

- The published Phase 2 source was inspected independently: `server/src/app.ts` uses `express.json`, `server/src/routes/events.ts` forwards the parsed body to the void service, and `server/src/services/events.ts` converts undefined to an empty object before its strict empty-body validation. This supports Code0's finding. No HTTP reproduction or independent test rerun was performed during this review.
- Accept the void-body validation fix. Reproduce it against a disposable owned event, reject a nonempty unsupported-media-type request with 400/415, verify the stored void timestamp remains null, and keep empty-body/JSON-object voiding idempotent. Add a regression check before proceeding to UI.
- Defer cursor pagination and additional indexes until measured need. Offset pagination's concurrent-write limitation is documented. Describe the snapshot guarantee precisely as application/Mongoose-level immutability; no database-level write protection is claimed.
- The separate Phase 2 implementation report recorded 69 passing tests, including concurrency results, before this review. That is distinct from the Code0 read-only review. Remote CI execution was not observed.

### Outcome

Review completed and the reported validation path independently confirmed from source. The fix, regression test and post-fix verification are pending; record actual results and the fix commit here. No high-severity issue was confirmed in the review, and limited review is not a security guarantee.

## Planned remaining activity

3. Analytics. Review UTC day boundaries and the cutoff for high-input calls. Compare the five reference rows against hand calculations.


## Entry template

- Date, activity, tool/provider and reviewed revision
- Exact prompt or faithful summary
- Suggestion and files affected
- Changes accepted, revised or rejected and why
- Independent test, expected and actual result
- Outcome, limitations and fix commit
