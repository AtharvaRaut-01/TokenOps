# TokenOps delivery roadmap

Use the gates below in order. The original product brief is the longer-term scope. This compressed release plan supersedes its 26-hour schedule. Times are effort ceilings from kickoff. Protect the final 75 minutes even if earlier work slips.

| Phase | Budget | Build | Evidence before moving on |
|---|---:|---|---|
| 0 · Foundation | 30 min | Strict TypeScript workspaces, Express readiness, MongoDB config, React shell, CI, cost fixture | Clean install, checks, health probe, price 8,000 in + 500 out at $0.025 |
| 1 · Ownership | 75 min | Register/login, bcrypt, short-lived JWT, project creation and list, owner filter | User B cannot read or write user A's project. Invalid token gets 401. |
| 2 · Metering | 90 min | Event schema, validation, unique project/event key, price snapshots, ingestion and deterministic seed | Concurrent retry charges once, changed retry gets 409. Five demo events total $0.065. |
| 3 · Working UI | 90 min | Sign in, project picker, log form, history and API errors | Create an event in browser, sign in again and find the persisted row. Test empty state and rejected inputs. |
| 4 · Insights | 75 min | MongoDB aggregation by feature and day, filtered overview and evidence table | Three retrieval-qa calls at or above 4,000 inputs model $0.009 savings at 20% input reduction. Show assumptions and unchanged outputs. |
| 5 · Verification | 60 min | Test date boundaries, cross-account access, retries and mobile flow. Complete voiding, project rename and pagination if time allows. | Record actual passes, failures and deferred PRD items. Fix any double counting or data leaks before release. |
| 6 · Submission | 75 min | Fresh clone, seed, README, screenshots or short video, Code0 log, public-link check | Reproduce from documented commands and submit URL through original channel. Confirm submission. |

Total 8 h 15 min. If behind, prioritize a working data path, ownership and evidence. Keep the feature table if the chart slips. Defer deployment, alternative models, budgets, CSV and provider connections. Never advertise a deferred feature as complete.

## Current checkpoint

Phase 1.1 is committed as `890311e`; its cross-platform compile-then-test runner correction is committed separately as `31d7c93`. Phase 2 metering is implemented with the [API contract, exact fixture, concurrency evidence and verification results](phase2.md). The standard `npm run check` passes 69 tests and all lint/type/build steps on Windows. The original 39 tests remain.

As explicitly requested, event pagination and idempotent voiding were brought forward from optional Phase 5 scope. Distributed rate limiting and optimistic project-rename concurrency remain deferred. No Phase 3 UI or analytics work has begun. No new Code0 activity was performed for this development; the planned metering review remains pending rather than being recorded as completed evidence.

## Working agreement

- Start with an observable acceptance test. Keep pricing pure, route handlers thin and ownership checks server-side. Validate all public inputs.
- Commit each working milestone with its tests. Run npm run check before each push. Use fictional demo data and avoid raw prompts or provider keys.
- Use Code0 in VS Code during phases 1, 2 and 4. Capture the prompt, change, independent check and commit immediately. Add an optional fourth review for tests.
- For the walkthrough, open the seeded overview, drill into a feature, explain one calculation, add a record and demonstrate a retry. Show a real test and one Code0 decision.
