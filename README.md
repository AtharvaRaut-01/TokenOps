# TokenOps

Track estimated AI API spend by project and feature, then inspect the requests behind an optimization estimate.

**Phases 1–2** provide registration, one-hour JWT sessions, password hashing, rate-limited authentication, private projects and authenticated usage metering with illustrative versioned pricing. Users can register, sign in, create, list, select and rename projects in the browser. Usage ingestion, filtered/paginated history and voiding are available through the API; their UI, dashboards and recommendations are planned. See the [roadmap](docs/ROADMAP.md), [account API notes](docs/phase1.md), [metering API and verification](docs/phase2.md) and [Code0 journal](docs/code0-usage.md).

## Run locally

Prerequisites: Node.js 24, npm and MongoDB 7.0 (or compatible). Start a development database with Docker Desktop running:

~~~sh
docker run -d --name tokenops-mongo -p 127.0.0.1:27017:27017 -v tokenops-data:/data/db mongo:7.0
~~~

If the container already exists, use `docker start tokenops-mongo`. This loopback-only, unauthenticated database is for local development. Do not expose it publicly.

From the repository root:

~~~sh
npm ci
npm run setup:env
npm run check
npm run dev
~~~

The setup script creates or updates the ignored server/.env file with a cryptographically random JWT secret, preserves valid existing secrets and does not print the secret. The default MongoDB URI is mongodb://127.0.0.1:27017/tokenops. Edit server/.env if using another database. Never commit credentials.

Open http://localhost:5173. Register an account and create a project. Vite proxies /api to Express on 127.0.0.1:4000. GET /api/v1/health returns 200 once the database and indexes are ready, or 503 when unavailable. Restart the API after changing environment settings.

## Verification

MongoDB must be running before running `npm run check`. The command runs ESLint, strict TypeScript checks, pricing and authentication unit tests, client session timer tests, HTTP/MongoDB integration tests and both builds. `npm test` compiles the necessary TypeScript into ignored workspace `.test-build` directories, then runs the emitted JavaScript with Node's built-in test runner on Windows or Linux. Stale test outputs are cleared before compilation, and compilation or assertion failures fail the command. Tests create and clean up a uniquely named test database, never the application database. Override the test server with TEST_MONGODB_URI if needed. The CI workflow supplies its own MongoDB service. The [Phase 1.1 journal](docs/code0-usage.md#test-runner-correction) records the resolved Windows loader blocker.

The pricing service multiplies each token count by its integer nanodollar rate. At illustrative rates of $2.50 and $10 per million, 8,000 input tokens and 500 output tokens cost 25,000,000 nanodollars ($0.025). Demo Lite uses illustrative rates of $0.50 input and $2 output per million. Rates are selected by occurrence time and saved with each event; retries preserve the original cost. No paid provider account is required.

## Synthetic demo usage

After registering a local account, run `npm run seed:demo -- --email your-registered-email@example.test`. The command reads `server/.env`, creates a dedicated synthetic demo project and inserts five stable events without deleting existing data. An intact fixture totals 5 requests, 22,000 input tokens, 3,000 output tokens and 65,000,000 nanodollars ($0.065). Running it twice adds no duplicate charges. See [seed behavior and API examples](docs/phase2.md#repeatable-synthetic-seed). Restart the API after updating the server so the new routes and indexes are loaded.

The latest local Windows `npm run check` passes all 69 tests, lint, TypeScript checks and both builds. The original 39 cases remain. Linux CI is configured but was not executed during this local verification.
