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

### Outcome and next action

Review completed and both reported defects reproduced. Implementation fixes and post-fix regression results are pending. Add the actual fix commit and observed rerun results here when available. No security guarantee is claimed from a limited review.

## Planned remaining activities

2. Metering. Review the event index, rate snapshots and duplicate-key handling for simultaneous requests with one event ID. Send simultaneous identical requests and count stored rows. Retry with conflicting token counts.
3. Analytics. Review UTC day boundaries and the cutoff for high-input calls. Compare the five reference rows against hand calculations.

## Entry template

- Date, activity, tool/provider and reviewed revision
- Exact prompt or faithful summary
- Suggestion and files affected
- Changes accepted, revised or rejected and why
- Independent test, expected and actual result
- Outcome, limitations and fix commit
