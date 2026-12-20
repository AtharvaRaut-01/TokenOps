import { before, after, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import type { Server } from "node:http";
import mongoose from "mongoose";
import { createApp } from "./app.js";
import { createPricingCatalog, pricingCatalog } from "./catalog.js";
import { User } from "./models/user.js";
import { Project } from "./models/project.js";
import { UsageEvent } from "./models/usage-event.js";
import { issueSession } from "./services/auth.js";
import { ingestEvent } from "./services/events.js";
import { seedDemo } from "./services/demo.js";

const secret = randomUUID() + randomUUID();
const dbName = "tokenops_test_events_" + randomUUID().replaceAll("-", "");
const catalog = createPricingCatalog(
  pricingCatalog.map((model) => ({
    ...model,
    versions: [
      ...model.versions,
      {
        ...model.versions[0],
        version: "illustrative-v2-test",
        effectiveFrom: "2026-06-01T00:00:00.000Z",
        inputNanoPerToken: model.versions[0].inputNanoPerToken * 2,
        outputNanoPerToken: model.versions[0].outputNanoPerToken * 2,
      },
    ],
  })),
);
let server: Server | undefined;
let base: string,
  ownerId: string,
  otherId: string,
  projectId: string,
  otherProjectId: string;
let token: string, otherToken: string;
const event = {
  eventId: "request-1",
  feature: "retrieval-qa",
  modelId: "demo-standard",
  inputTokens: 8000,
  outputTokens: 500,
  occurredAt: "2026-01-10T12:00:00.000Z",
};
let recordId: string;

before(async () => {
  await mongoose.connect(
    process.env.TEST_MONGODB_URI ?? "mongodb://127.0.0.1:27017",
    { dbName, serverSelectionTimeoutMS: 5000 },
  );
  await Promise.all([User.init(), Project.init(), UsageEvent.init()]);
  const users = await User.create([
    { email: "events-a@example.test", passwordHash: "not-used-by-these-tests" },
    { email: "events-b@example.test", passwordHash: "not-used-by-these-tests" },
  ]);
  [ownerId, otherId] = users.map((user) => user.id);
  token = issueSession(users[0], secret).accessToken;
  otherToken = issueSession(users[1], secret).accessToken;
  const projects = await Project.create([
    { ownerId, name: "Events", nameKey: "events" },
    { ownerId: otherId, name: "Other events", nameKey: "other events" },
  ]);
  [projectId, otherProjectId] = projects.map((project) => project.id);
  server = createApp(secret, () => true, catalog).listen(0, "127.0.0.1");
  await new Promise<void>((resolve, reject) => {
    server!.once("listening", resolve);
    server!.once("error", reject);
  });
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  base = "http://127.0.0.1:" + address.port + "/api/v1";
});

after(async () => {
  if (server) {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server!.close(() => resolve()));
  }
  try {
    if (
      mongoose.connection.readyState === 1 &&
      mongoose.connection.name === dbName
    )
      await mongoose.connection.dropDatabase();
  } finally {
    await mongoose.disconnect();
  }
});

async function request(
  path: string,
  method = "GET",
  body?: unknown,
  auth: string | null = token,
) {
  const response = await fetch(base + path, {
    method,
    headers: {
      ...(auth ? { Authorization: "Bearer " + auth } : {}),
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  return { status: response.status, body: await response.json() };
}
const eventsPath = () => "/projects/" + projectId + "/events";
const snapshot = () => UsageEvent.find().sort({ _id: 1 }).lean();

test("all five metering endpoints require authentication", async () => {
  for (const [path, method, body] of [
    ["/models", "GET", undefined],
    [eventsPath(), "POST", event],
    [eventsPath(), "GET", undefined],
    [eventsPath() + "/0123456789abcdef01234567", "GET", undefined],
    [eventsPath() + "/0123456789abcdef01234567/void", "PATCH", {}],
  ] as const)
    assert.equal((await request(path, method, body, null)).status, 401);
});

test("model catalog exposes authenticated, explicitly illustrative versioned prices", async () => {
  const result = await request("/models");
  assert.equal(result.status, 200);
  assert.equal(result.body.data.length, 2);
  assert.equal(result.body.data[0].illustrative, true);
  assert.equal(result.body.data[0].versions[0].inputNanoPerToken, 2500);
  assert.equal(result.body.data[0].versions[0].outputNanoPerToken, 10000);
});

test("MongoDB has the unique event key and project occurrence-date indexes", async () => {
  const indexes = await UsageEvent.collection.listIndexes().toArray();
  assert.deepEqual(
    indexes.find((index) => index.unique && index.key.eventId === 1)?.key,
    { projectId: 1, eventId: 1 },
  );
  assert.ok(
    indexes.some(
      (index) =>
        index.key.projectId === 1 &&
        index.key.occurredAt === -1 &&
        index.key._id === -1,
    ),
  );
});

test("valid ingestion returns 201 with a persisted immutable pricing snapshot and exact cost", async () => {
  const result = await request(eventsPath(), "POST", event);
  assert.equal(result.status, 201);
  recordId = result.body.data.id;
  assert.equal(result.body.data.projectId, projectId);
  assert.equal(result.body.data.costNano, 25_000_000);
  assert.equal(result.body.data.pricing.version, "illustrative-v1");
  assert.equal(result.body.data.pricing.illustrative, true);
  assert.equal(result.body.data.isSynthetic, false);
  const stored = await UsageEvent.findById(recordId).orFail();
  assert.equal(stored.costNano, 25_000_000);
  assert.equal(stored.pricing.inputNanoPerToken, 2500);
  assert.equal(stored.pricing.outputNanoPerToken, 10000);
  const fetched = await request(eventsPath() + "/" + recordId);
  assert.equal(fetched.status, 200);
  assert.deepEqual(fetched.body.data, result.body.data);
});

test("invalid counts reject negatives, fractions, strings, overflow, zero totals and missing values without writes", async () => {
  const original = await snapshot();
  for (const counts of [
    { inputTokens: -1 },
    { inputTokens: 0.5 },
    { inputTokens: "8000" },
    { inputTokens: 10_000_001 },
    { inputTokens: Number.MAX_SAFE_INTEGER },
    { outputTokens: -1 },
    { outputTokens: 0.5 },
    { outputTokens: "500" },
    { outputTokens: 10_000_001 },
    { inputTokens: 0, outputTokens: 0 },
    { inputTokens: null },
    { outputTokens: undefined },
  ])
    assert.equal(
      (
        await request(eventsPath(), "POST", {
          ...event,
          ...counts,
          eventId: "invalid-count",
        })
      ).status,
      400,
    );
  assert.deepEqual(await snapshot(), original);
});

test("unknown models, future/invalid timestamps, unexpected fields and supplied prices are rejected without writes", async () => {
  const original = await snapshot();
  for (const changes of [
    { modelId: "unknown" },
    { occurredAt: new Date(Date.now() + 60_000).toISOString() },
    { occurredAt: "not-a-date" },
    { occurredAt: "2026-01-10" },
    { occurredAt: "2026-01-10T12:00:00.0001Z" },
    { occurredAt: "2025-12-31T12:00:00Z" },
    { costNano: 1 },
    { pricing: {} },
    { ownerId: otherId },
    { projectId: otherProjectId },
    { isSynthetic: true },
    { voidedAt: null },
    { feature: "bad\nname" },
    { feature: "\tname" },
    { eventId: "bad\u0000id" },
  ])
    assert.equal(
      (
        await request(eventsPath(), "POST", {
          ...event,
          eventId: "invalid-payload",
          ...changes,
        })
      ).status,
      400,
    );
  assert.deepEqual(await snapshot(), original);
});

test("cross-account list, create, read and void cannot access another project", async () => {
  const original = await snapshot();
  for (const [path, method, body] of [
    [eventsPath(), "GET", undefined],
    [eventsPath(), "POST", event],
    [eventsPath() + "/" + recordId, "GET", undefined],
    [eventsPath() + "/" + recordId + "/void", "PATCH", {}],
  ] as const)
    assert.equal((await request(path, method, body, otherToken)).status, 404);
  assert.deepEqual(await snapshot(), original);
});

test("identical sequential retry returns 200 with the original record and no additional charge", async () => {
  const original = await snapshot();
  const result = await request(eventsPath(), "POST", {
    ...event,
    occurredAt: "2026-01-10T17:30:00+05:30",
  });
  assert.equal(result.status, 200);
  assert.equal(result.body.data.id, recordId);
  assert.deepEqual(await snapshot(), original);
});

test("feature normalization preserves Unicode and identical retries", async () => {
  const unicode = "\u00c9quipe \u6771\u4eac \ud83d\ude80";
  const input = {
    ...event,
    eventId: "unicode-feature",
    feature: "  " + unicode + "  ",
  };
  const first = await request(eventsPath(), "POST", input);
  const retry = await request(eventsPath(), "POST", {
    ...input,
    feature: unicode,
  });
  assert.equal(first.status, 201);
  assert.equal(retry.status, 200);
  assert.equal(first.body.data.feature, unicode);
  assert.equal(retry.body.data.id, first.body.data.id);
});

test("concurrent identical retries create exactly one row and one charge", async (t) => {
  const body = { ...event, eventId: "concurrent-identical" };
  const results = await Promise.all(
    Array.from({ length: 12 }, () => request(eventsPath(), "POST", body)),
  );
  assert.equal(results.filter((result) => result.status === 201).length, 1);
  assert.equal(results.filter((result) => result.status === 200).length, 11);
  assert.equal(new Set(results.map((result) => result.body.data.id)).size, 1);
  const records = await UsageEvent.find({ projectId, eventId: body.eventId });
  assert.equal(records.length, 1);
  assert.equal(
    records.reduce((total, record) => total + record.costNano, 0),
    25_000_000,
  );
  t.diagnostic(
    "12 concurrent identical POSTs: 1 HTTP 201, 11 HTTP 200, 1 stored row, 25,000,000 nanodollars",
  );
});

test("conflicting retries reject every changed business field while preserving the record", async () => {
  const original = await snapshot();
  for (const change of [
    { feature: "chat" },
    { modelId: "demo-lite" },
    { inputTokens: 8001 },
    { outputTokens: 501 },
    { occurredAt: "2026-01-10T12:00:01Z" },
  ]) {
    const result = await request(eventsPath(), "POST", { ...event, ...change });
    assert.equal(result.status, 409);
    assert.equal(result.body.error.code, "EVENT_CONFLICT");
  }
  assert.deepEqual(await snapshot(), original);
});

test("concurrent conflicting requests preserve one winner and reject the other", async (t) => {
  const results = await Promise.all([
    request(eventsPath(), "POST", {
      ...event,
      eventId: "concurrent-conflict",
      inputTokens: 1000,
    }),
    request(eventsPath(), "POST", {
      ...event,
      eventId: "concurrent-conflict",
      inputTokens: 2000,
    }),
  ]);
  assert.deepEqual(results.map((result) => result.status).sort(), [201, 409]);
  const records = await UsageEvent.find({
    projectId,
    eventId: "concurrent-conflict",
  });
  assert.equal(records.length, 1);
  const winner = results.find((result) => result.status === 201)!;
  assert.equal(records[0].costNano, winner.body.data.costNano);
  t.diagnostic(
    "2 concurrent conflicting POSTs: 1 HTTP 201, 1 HTTP 409, 1 stored winner",
  );
});

test("the same event ID is independent across owned projects", async () => {
  const result = await request(
    "/projects/" + otherProjectId + "/events",
    "POST",
    event,
    otherToken,
  );
  assert.equal(result.status, 201);
  assert.notEqual(result.body.data.id, recordId);
});

test("event occurrence selects historical pricing on either side of a version boundary", async () => {
  const before = await request(eventsPath(), "POST", {
    ...event,
    eventId: "before-rate-change",
    occurredAt: "2026-05-31T23:59:59.999Z",
  });
  const after = await request(eventsPath(), "POST", {
    ...event,
    eventId: "after-rate-change",
    occurredAt: "2026-06-01T00:00:00.000Z",
  });
  assert.equal(before.status, 201);
  assert.equal(after.status, 201);
  assert.equal(before.body.data.pricing.version, "illustrative-v1");
  assert.equal(before.body.data.costNano, 25_000_000);
  assert.equal(after.body.data.pricing.version, "illustrative-v2-test");
  assert.equal(after.body.data.costNano, 50_000_000);
});

test("catalog replacement cannot reprice an existing identical retry", async () => {
  const original = await UsageEvent.findById(recordId).lean().orFail();
  const changed = createPricingCatalog(
    pricingCatalog.map((model) => ({
      ...model,
      versions: model.versions.map((version) => ({
        ...version,
        inputNanoPerToken: 9999,
        outputNanoPerToken: 9999,
      })),
    })),
  );
  const result = await ingestEvent(ownerId, projectId, event, changed);
  assert.equal(result.created, false);
  assert.equal(result.record.costNano, 25_000_000);
  assert.deepEqual(
    await UsageEvent.findById(recordId).lean().orFail(),
    original,
  );
  await UsageEvent.updateOne(
    { _id: recordId },
    { $set: { costNano: 1, inputTokens: 1, "pricing.version": "tampered" } },
  );
  assert.deepEqual(
    await UsageEvent.findById(recordId).lean().orFail(),
    original,
  );
});

test("list pagination has deterministic ordering, no overlap and bounded metadata", async () => {
  const first = await request(eventsPath() + "?page=1&limit=2");
  const second = await request(eventsPath() + "?page=2&limit=2");
  assert.equal(first.status, 200);
  assert.equal(second.status, 200);
  assert.equal(first.body.data.items.length, 2);
  assert.equal(first.body.data.page, 1);
  assert.equal(first.body.data.limit, 2);
  assert.equal(
    first.body.data.total,
    await UsageEvent.countDocuments({ projectId, voidedAt: null }),
  );
  assert.equal(
    new Set(
      [...first.body.data.items, ...second.body.data.items].map(
        (row) => row.id,
      ),
    ).size,
    4,
  );
  assert.equal(first.body.data.items[0].eventId, "after-rate-change");
  assert.deepEqual(
    (await request(eventsPath() + "?page=999&limit=2")).body.data.items,
    [],
  );
});

test("feature, model and half-open date filters select only matching project records", async () => {
  const result = await request(
    eventsPath() +
      "?feature=retrieval-qa&modelId=demo-standard&from=2026-05-31T23%3A59%3A59.999Z&to=2026-06-01T00%3A00%3A00.000Z",
  );
  assert.equal(result.status, 200);
  assert.equal(result.body.data.total, 1);
  assert.equal(result.body.data.items[0].eventId, "before-rate-change");
  assert.equal(
    (await request(eventsPath() + "?feature=missing")).body.data.total,
    0,
  );
});

test("invalid filters, malformed IDs and missing/wrong-project records are rejected", async () => {
  for (const query of [
    "page=0",
    "page=1.5",
    "limit=101",
    "limit=-1",
    "page=1&page=2",
    "from=bad",
    "status=bad",
    "extra=1",
    "from=2026-06-01T00:00:00Z&to=2026-01-01T00:00:00Z",
  ])
    assert.equal((await request(eventsPath() + "?" + query)).status, 400);
  assert.equal((await request("/projects/invalid/events")).status, 400);
  assert.equal((await request(eventsPath() + "/invalid")).status, 400);
  assert.equal(
    (await request(eventsPath() + "/0123456789abcdef01234567")).status,
    404,
  );
  assert.equal(
    (
      await request(
        "/projects/" + otherProjectId + "/events/" + recordId,
        "GET",
        undefined,
        otherToken,
      )
    ).status,
    404,
  );
  assert.equal(
    (
      await request(
        eventsPath() + "/0123456789abcdef01234567/void",
        "PATCH",
        {},
      )
    ).status,
    404,
  );
  assert.equal(
    (
      await request(
        "/projects/" + otherProjectId + "/events/" + recordId + "/void",
        "PATCH",
        {},
        otherToken,
      )
    ).status,
    404,
  );
});

test("malformed ingestion and void JSON return structured 400 errors without writes", async () => {
  const original = await snapshot();
  for (const [path, method] of [
    [eventsPath(), "POST"],
    [eventsPath() + "/" + recordId + "/void", "PATCH"],
  ]) {
    const response = await fetch(base + path, {
      method,
      headers: {
        Authorization: "Bearer " + token,
        "Content-Type": "application/json",
      },
      body: '{"eventId":',
    });
    assert.equal(response.status, 400);
    assert.equal((await response.json()).error.code, "INVALID_JSON");
  }
  assert.deepEqual(await snapshot(), original);
});

test("repeated and concurrent void operations retain the first timestamp and never reactivate retries", async () => {
  const path = eventsPath() + "/" + recordId + "/void";
  const invalid = await request(path, "PATCH", { voidedAt: null });
  assert.equal(invalid.status, 400);
  const results = await Promise.all(
    Array.from({ length: 6 }, () => request(path, "PATCH", {})),
  );
  for (const result of results) assert.equal(result.status, 200);
  const timestamps = results.map((result) => result.body.data.voidedAt);
  assert.equal(new Set(timestamps).size, 1);
  assert.ok(timestamps[0]);
  assert.equal(
    (await request(path, "PATCH")).body.data.voidedAt,
    timestamps[0],
  );
  const retry = await request(eventsPath(), "POST", event);
  assert.equal(retry.status, 200);
  assert.equal(retry.body.data.voidedAt, timestamps[0]);
  const active = await request(eventsPath());
  assert.ok(
    active.body.data.items.every((row: { id: string }) => row.id !== recordId),
  );
  const voided = await request(eventsPath() + "?status=voided");
  assert.equal(voided.body.data.total, 1);
  assert.equal(voided.body.data.items[0].id, recordId);
  assert.equal(
    (await request(eventsPath() + "?status=all")).body.data.total,
    active.body.data.total + 1,
  );
});

test("demo seeding twice preserves user data and produces the exact five-row fixture", async () => {
  const originalProject = await Project.findById(projectId).lean().orFail();
  const originalEvents = await snapshot();
  const first = await seedDemo(ownerId);
  assert.equal(first.createdEvents, 5);
  assert.equal(first.synthetic, true);
  assert.deepEqual(first.totals, {
    requests: 5,
    inputTokens: 22_000,
    outputTokens: 3_000,
    costNano: 65_000_000,
  });
  await Project.updateOne(
    { _id: first.project.id },
    {
      $set: {
        name: "Renamed synthetic demo",
        nameKey: "renamed synthetic demo",
      },
    },
  );
  const second = await seedDemo(ownerId);
  assert.equal(second.createdEvents, 0);
  assert.equal(second.project.id, first.project.id);
  assert.deepEqual(second.totals, first.totals);
  assert.equal(
    await UsageEvent.countDocuments({ projectId: first.project.id }),
    5,
  );
  assert.equal(
    await UsageEvent.countDocuments({
      projectId: first.project.id,
      isSynthetic: true,
    }),
    5,
  );
  assert.deepEqual(
    await Project.findById(projectId).lean().orFail(),
    originalProject,
  );
  assert.deepEqual(
    await UsageEvent.find({
      projectId: { $ne: new mongoose.Types.ObjectId(first.project.id) },
    })
      .sort({ _id: 1 })
      .lean(),
    originalEvents,
  );
});

test("seeding never reactivates voided fixture events", async () => {
  const seeded = await seedDemo(ownerId);
  const row = await UsageEvent.findOne({
    projectId: seeded.project.id,
  }).orFail();
  const voidedAt = new Date();
  await UsageEvent.updateOne({ _id: row.id }, { $set: { voidedAt } });
  const again = await seedDemo(ownerId);
  assert.equal(again.createdEvents, 0);
  assert.equal(again.totals.requests, 4);
  assert.equal(
    (await UsageEvent.findById(row.id).orFail()).voidedAt!.getTime(),
    voidedAt.getTime(),
  );
});

test("concurrent demo seeding creates one project and five events per owner", async () => {
  const results = await Promise.all([seedDemo(otherId), seedDemo(otherId)]);
  assert.equal(results[0].project.id, results[1].project.id);
  assert.equal(
    results.reduce((total, result) => total + result.createdEvents, 0),
    5,
  );
  assert.equal(
    await Project.countDocuments({ ownerId: otherId, demoKey: "usage-v1" }),
    1,
  );
  assert.equal(
    await UsageEvent.countDocuments({ projectId: results[0].project.id }),
    5,
  );
});

test("seed CLI runs twice against the isolated database without duplicate charges", async () => {
  const user = await User.create({
    email: "cli-seed@example.test",
    passwordHash: "unused",
  });
  for (let i = 0; i < 2; i++) {
    const result = spawnSync(
      process.execPath,
      [
        fileURLToPath(new URL("./seed.js", import.meta.url)),
        "--email",
        "cli-seed@example.test",
        "--database",
        dbName,
      ],
      {
        env: {
          ...process.env,
          MONGODB_URI:
            process.env.TEST_MONGODB_URI ?? "mongodb://127.0.0.1:27017",
        },
        encoding: "utf8",
        timeout: 10000,
      },
    );
    assert.equal(result.status, 0, result.stderr);
    const report = JSON.parse(result.stdout);
    assert.equal(report.createdEvents, i === 0 ? 5 : 0);
    assert.deepEqual(report.totals, {
      requests: 5,
      inputTokens: 22_000,
      outputTokens: 3_000,
      costNano: 65_000_000,
    });
  }
  const project = await Project.findOne({
    ownerId: user.id,
    demoKey: "usage-v1",
  }).orFail();
  assert.equal(await UsageEvent.countDocuments({ projectId: project.id }), 5);
});

test("a user project with the demo name is preserved and seed fails without writes", async () => {
  const user = await User.create({
    email: "seed-conflict@example.test",
    passwordHash: "unused",
  });
  const project = await Project.create({
    ownerId: user.id,
    name: "Synthetic demo usage",
    nameKey: "synthetic demo usage",
  });
  const original = await Project.findById(project.id).lean().orFail();
  const events = await snapshot();
  await assert.rejects(() => seedDemo(user.id), {
    code: "DEMO_PROJECT_CONFLICT",
  });
  assert.deepEqual(
    await Project.findById(project.id).lean().orFail(),
    original,
  );
  assert.deepEqual(await snapshot(), events);
  assert.equal(await Project.countDocuments({ ownerId: user.id }), 1);
});
