# TokenOps

Track estimated AI API spend by project and feature, then inspect the requests behind an optimization estimate.

**Phase 0** includes a React setup screen, Express readiness endpoint, MongoDB connection, pricing function and tests. Accounts, ingestion, analytics and recommendations are planned. See the [roadmap](docs/ROADMAP.md) and [Code0 journal](docs/code0-usage.md).

## Run locally

Install Node.js 24 with npm and start MongoDB on 127.0.0.1:27017. For another database copy server/.env.example to server/.env and set MONGODB_URI. Never commit credentials.

~~~sh
npm ci
npm run check
npm run dev
~~~

Open http://localhost:5173 and select **Check again** after the database starts. Vite proxies /api to Express on 127.0.0.1:4000. GET /api/v1/health returns 200 when connected and 503 when disconnected. Restart the API after changing environment settings.

## Verification

Run npm test for pricing tests. npm run check runs ESLint, strict TypeScript checks, Node's test runner and both builds. The build produces client/dist and server/dist. Use the development commands above for local review.

The pricing service multiplies each token count by its integer nanodollar rate. At illustrative rates of $2.50 and $10 per million, 8,000 input tokens and 500 output tokens cost 25,000,000 nanodollars ($0.025). The service rejects invalid counts and unsafe totals. No paid provider account is required.
