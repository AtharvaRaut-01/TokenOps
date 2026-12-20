# Phase 1 — Accounts and project isolation

## Architecture

React sends JSON through the Vite proxy to Express. Authentication middleware validates the Bearer token, verifies its signature, algorithm, issuer, audience and expiry, and sets the verified user ID. The project service uses this ID in every MongoDB query. The request never supplies the owner ID.

Passwords are hashed using bcrypt (bcryptjs, 12 rounds). Email normalization and database unique indexes prevent duplicate accounts. A compound unique index on ownerId and lowercased name keeps project names unique per account. The same project name can exist for different people. Public response objects omit internal keys and password hashes. Both registration and login are rate limited by IP using a single in-memory limiter for local use.

## API

All success responses use a data property. Errors use error.code, error.message and optional error.fields.

| Request | Body | Success |
|---|---|---|
| POST /api/v1/auth/register | email, password | 201 session |
| POST /api/v1/auth/login | email, password | 200 session |
| GET /api/v1/projects | none | 200 array of projects |
| POST /api/v1/projects | name | 201 project |
| GET /api/v1/projects/:id | none | 200 project |
| PATCH /api/v1/projects/:id | name | 200 renamed project |

A session returns user (id, email), accessToken, expiresAt and expiresIn (3600 seconds). The browser schedules its session timer from the relative expiresIn value, independently of its wall clock. JWT verification on the server and HTTP 401 handling remain authoritative. Projects return id, name, isDemo, createdAt and updatedAt. Project routes require Authorization: Bearer followed by the access token. Missing, invalid or expired sessions receive 401. A well-formed ID for another user's project receives 404. Duplicate emails or project names receive 409. Invalid payloads receive 400.

Project creation and renaming reject Unicode control characters (category Cc, including NUL, newline, tab, DEL and C1) in the raw name before trimming. Ordinary Unicode text is preserved; trimmed names must still contain 1–60 characters under the existing string-length rule.

## Limitations

- Browser session state lives in memory. Reload requires sign-in again. Sign-out clears client state. Tokens remain valid until expiration; server-side token revocation, email verification, account deletion and password recovery are out of scope.
- The in-memory limiter is intended for one application process and resets when that process restarts. A production multi-instance deployment would need shared rate limiting, HTTPS, explicit proxy configuration and proper secret management.
- The local Vite proxy provides same-origin access. A hosted split-origin deployment is deferred and would require an explicit origin policy.
- Usage ingestion is now implemented in [Phase 2](phase2.md); its UI, analytics and recommendation evidence remain for later phases. Code0 activities must be performed and recorded by the developer, not inferred from this implementation.

## Verification outcome

2026-12-20, local Linux development environment using Node 24 and an isolated MongoDB 7.0.24 instance.

- Clean dependency install, lint, strict TypeScript and both production builds passed.
- Pricing unit tests: 8 passed. Auth/project HTTP integration tests: 16 passed (24 total).
- Integration cases include concurrent duplicates, normalized credentials, absent/expired/forged JWTs, two-account data isolation, project rename conflicts, payload validation, and auth rate limiting.
- Chromium smoke check passed: register, create and rename project, reload and sign back in, verify persisted renamed project, sign out and register a second account with no projects, and check no horizontal overflow at 390 px.
- Environment setup script was run twice: initially generated a secret and then retained the existing configuration.
- GitHub Actions execution and the user's Windows verification remain separate from these local results.

To reproduce the browser check, start the application with MongoDB and follow those actions using two fresh test accounts.

### Phase 1.1 follow-up verification

2026-12-20, Windows with Node 24.19.0 and the existing local MongoDB at 127.0.0.1:27017. The original 24 automated cases are preserved; the suite now contains 39 cases (8 pricing, 5 authentication unit, 24 HTTP/MongoDB integration and 2 client timer).

- ESLint, both strict TypeScript checks and both production builds passed.
- `npm test` stopped before executing cases: the `tsx` loader encountered `uv_os_get_passwd` / `ENOMEM`. This standard runner did not pass. Sandbox restrictions were unchanged.
- Running TypeScript-emitted JavaScript directly with Node passed all 39 cases, with 0 failures. Integration tests used a uniquely named database and removed it afterward. The 390 control-character create/rename requests all received 400; full user/project snapshots stayed unchanged after every rejection, including name, nameKey and timestamps. Duplicate rename preservation, malformed JSON and ordinary Unicode also passed.
- Chrome smoke check passed against the production client and real API in a separate disposable database. A temporary page-only Date override put the browser two hours ahead without changing the server or operating-system clock. Login stayed active, the timer scheduled 3,600,000 ms, project listing returned 200 and creation returned 201. Substituting an expired test JWT on the next project action returned a real 401 and displayed the sign-in/session-expired screen. The database was removed afterward. The one-hour boundary was tested with automated mock timers, without waiting an hour in Chrome.
- Distributed/account-based rate limiting and optimistic rename concurrency remain deferred. Phase 2 has not begun. The fixes are ready for review; a successful standard `npm run check` remains an environment-dependent verification gate.

Exact emitted-JavaScript test commands and runner limitations are recorded in [Activity 1](code0-usage.md#phase-11-changes-and-post-fix-verification).

### Test runner correction

The standard test command now compiles each workspace's tests and their dependencies using `tsconfig.test.json`, then executes the discovered emitted `.test.js` files with Node's built-in test runner. `scripts/run-tests.mjs` uses Node filesystem/process APIs without shell expansion and clears only the selected workspace's ignored `.test-build` directory before compilation. Compilation errors and test failures propagate to npm. The development server's existing `tsx` command is unchanged.

On Windows Node 24.19.0, `npm run check` now passes: lint, client/server TypeScript checks, all 39 tests (2 client and 37 server), and both builds. All original tests and assertions remain. No sandbox settings were changed. Linux compatibility is supported by the portable runner and the existing Ubuntu CI workflow; a Linux run was not performed during this correction.

Phase 1.1 was committed as `890311e`, and the runner correction as `31d7c93`, before starting Phase 2. The [Phase 2 verification](phase2.md#verification-and-outcome) adds 30 cases for 69 passing tests, preserving these 39. Earlier verification notes above describe their historical checkpoints.
