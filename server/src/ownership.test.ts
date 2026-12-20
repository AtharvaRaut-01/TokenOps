import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import type { Server } from "node:http";
import { randomUUID } from "node:crypto";
import jwt from "jsonwebtoken";
import { createApp } from "./app.js";
import { User } from "./models/user.js";
import { Project } from "./models/project.js";

const secret = randomUUID() + randomUUID();
const dbName = "tokenops_test_" + randomUUID().replaceAll("-", "");
let server: Server | undefined;
let base: string;
const password = "strong-test-password";
type Session = {
  user: { id: string; email: string };
  accessToken: string;
  expiresAt: string;
  expiresIn: number;
};
let a: Session, b: Session, projectId: string;

// Use an isolated, uniquely named test database. Never use application DB settings.
before(async () => {
  await mongoose.connect(
    process.env.TEST_MONGODB_URI ?? "mongodb://127.0.0.1:27017",
    {
      dbName,
      serverSelectionTimeoutMS: 5000,
    },
  );
  await Promise.all([User.init(), Project.init()]);
  server = createApp(secret).listen(0, "127.0.0.1");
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
    ) {
      await mongoose.connection.dropDatabase();
    }
  } finally {
    await mongoose.disconnect();
  }
});

async function request(
  path: string,
  method = "GET",
  body?: unknown,
  token?: string,
) {
  const response = await fetch(base + path, {
    method,
    headers: {
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      ...(token ? { Authorization: "Bearer " + token } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  return { status: response.status, body: await response.json() };
}

test("register normalizes email, hashes password, and returns one-hour session without password hash", async () => {
  const result = await request("/auth/register", "POST", {
    email: " A@Example.test ",
    password,
  });
  assert.equal(result.status, 201);
  a = result.body.data;
  assert.equal(a.user.email, "a@example.test");
  assert.equal(Object.hasOwn(a.user, "passwordHash"), false);
  assert.equal(typeof a.accessToken, "string");
  assert.equal(a.expiresIn, 3600);
  const decoded = jwt.verify(a.accessToken, secret) as jwt.JwtPayload;
  assert.equal(decoded.exp! - decoded.iat!, 3600);
  assert.equal(a.expiresAt, new Date(decoded.exp! * 1000).toISOString());
  const user = await User.findById(a.user.id).select("+passwordHash").orFail();
  assert.notEqual(user.passwordHash, password);
  assert.match(user.passwordHash, /^\$2[aby]\$/);
});

test("duplicate normalized registration is rejected", async () => {
  assert.equal(
    (
      await request("/auth/register", "POST", {
        email: "A@EXAMPLE.test",
        password,
      })
    ).status,
    409,
  );
});

test("concurrent duplicate registration creates one account", async () => {
  const outcomes = await Promise.all([
    request("/auth/register", "POST", { email: "race@example.test", password }),
    request("/auth/register", "POST", { email: "RACE@example.test", password }),
  ]);
  assert.deepEqual(outcomes.map((r) => r.status).sort(), [201, 409]);
  assert.equal(await User.countDocuments({ email: "race@example.test" }), 1);
});

test("reject malformed email, short password, oversized UTF-8 password, and unexpected fields", async () => {
  for (const body of [
    { email: "bad email", password },
    { email: "b@example.test", password: "short" },
    { email: "b@example.test", password: "🍕".repeat(19) },
    { email: "b@example.test", password, role: "admin" },
  ])
    assert.equal((await request("/auth/register", "POST", body)).status, 400);
});

test("login with correct credentials and register another user", async () => {
  const login = await request("/auth/login", "POST", {
    email: "A@EXAMPLE.test",
    password,
  });
  assert.equal(login.status, 200);
  assert.equal(login.body.data.user.id, a.user.id);
  assert.equal(login.body.data.expiresIn, 3600);
  const decoded = jwt.verify(
    login.body.data.accessToken,
    secret,
  ) as jwt.JwtPayload;
  assert.equal(decoded.exp! - decoded.iat!, login.body.data.expiresIn);
  assert.equal(
    login.body.data.expiresAt,
    new Date(decoded.exp! * 1000).toISOString(),
  );
  const result = await request("/auth/register", "POST", {
    email: "b@example.test",
    password,
  });
  assert.equal(result.status, 201);
  b = result.body.data;
});

test("wrong password and unknown email receive identical errors", async () => {
  const wrong = await request("/auth/login", "POST", {
    email: a.user.email,
    password: "definitely-wrong",
  });
  const unknown = await request("/auth/login", "POST", {
    email: "unknown@example.test",
    password: "definitely-wrong",
  });
  assert.equal(wrong.status, 401);
  assert.deepEqual(unknown, wrong);
});

test("missing, forged and expired tokens receive 401", async () => {
  const expired = jwt.sign({}, secret, {
    algorithm: "HS256",
    audience: "tokenops-api",
    issuer: "tokenops",
    subject: a.user.id,
    expiresIn: -1,
  });
  const forged = jwt.sign({}, "different-signing-key", {
    algorithm: "HS256",
    audience: "tokenops-api",
    issuer: "tokenops",
    subject: a.user.id,
    expiresIn: 3600,
  });
  for (const token of [undefined, "invalid", expired, forged])
    assert.equal(
      (await request("/projects", "GET", undefined, token)).status,
      401,
    );
});

const validClaims: jwt.SignOptions = {
  algorithm: "HS256",
  audience: "tokenops-api",
  issuer: "tokenops",
};
const invalidClaims: [string, jwt.SignOptions][] = [
  ["wrong issuer", { ...validClaims, issuer: "other", expiresIn: 3600 }],
  ["wrong audience", { ...validClaims, audience: "other", expiresIn: 3600 }],
  [
    "unsupported algorithm",
    { ...validClaims, algorithm: "HS384", expiresIn: 3600 },
  ],
  ["missing expiration", validClaims],
];
for (const [label, options] of invalidClaims) {
  test("project API rejects JWT with " + label, async () => {
    const token = jwt.sign({}, secret, { ...options, subject: a.user.id });
    const result = await request("/projects", "GET", undefined, token);
    assert.equal(result.status, 401);
    assert.equal(result.body.error.code, "UNAUTHORIZED");
  });
}

test("projects start empty and create trims name without exposing ownerId or nameKey", async () => {
  assert.deepEqual(
    (await request("/projects", "GET", undefined, a.accessToken)).body.data,
    [],
  );
  const result = await request(
    "/projects",
    "POST",
    { name: "  CompanyOS AI  " },
    a.accessToken,
  );
  assert.equal(result.status, 201);
  projectId = result.body.data.id;
  assert.equal(result.body.data.name, "CompanyOS AI");
  assert.equal(Object.hasOwn(result.body.data, "ownerId"), false);
  assert.equal(Object.hasOwn(result.body.data, "nameKey"), false);
  const stored = await Project.findById(projectId).orFail();
  assert.equal(stored.ownerId.toString(), a.user.id);
});

test("case-insensitive duplicate project per owner rejected; other account may use same name", async () => {
  assert.equal(
    (
      await request(
        "/projects",
        "POST",
        { name: "COMPANYOS AI" },
        a.accessToken,
      )
    ).status,
    409,
  );
  assert.equal(
    (
      await request(
        "/projects",
        "POST",
        { name: "CompanyOS AI" },
        b.accessToken,
      )
    ).status,
    201,
  );
});

test("parallel project writes cannot bypass the unique index", async () => {
  const results = await Promise.all([
    request("/projects", "POST", { name: "Race project" }, a.accessToken),
    request("/projects", "POST", { name: "race project" }, a.accessToken),
  ]);
  assert.deepEqual(results.map((r) => r.status).sort(), [201, 409]);
  assert.equal(
    await Project.countDocuments({
      ownerId: a.user.id,
      nameKey: "race project",
    }),
    1,
  );
});

test("B lists only B-owned projects", async () => {
  const result = await request("/projects", "GET", undefined, b.accessToken);
  assert.equal(result.status, 200);
  assert.equal(result.body.data.length, 1);
  assert.notEqual(result.body.data[0].id, projectId);
});

test("B cannot read or rename A's project", async () => {
  assert.equal(
    (await request("/projects/" + projectId, "GET", undefined, b.accessToken))
      .status,
    404,
  );
  assert.equal(
    (
      await request(
        "/projects/" + projectId,
        "PATCH",
        { name: "stolen" },
        b.accessToken,
      )
    ).status,
    404,
  );
  const project = await Project.findById(projectId).orFail();
  assert.equal(project.name, "CompanyOS AI");
});

test("A can rename and retrieve their project with stable ID", async () => {
  const renamed = await request(
    "/projects/" + projectId,
    "PATCH",
    { name: " CompanyOS RAG " },
    a.accessToken,
  );
  assert.equal(renamed.status, 200);
  assert.equal(renamed.body.data.id, projectId);
  const fetched = await request(
    "/projects/" + projectId,
    "GET",
    undefined,
    a.accessToken,
  );
  assert.equal(fetched.body.data.name, "CompanyOS RAG");
});

test("rename cannot collide with a different owned project", async () => {
  const original = await Project.findById(projectId).lean().orFail();
  assert.equal(
    (
      await request(
        "/projects/" + projectId,
        "PATCH",
        { name: "RACE PROJECT" },
        a.accessToken,
      )
    ).status,
    409,
  );
  assert.deepEqual(await Project.findById(projectId).lean().orFail(), original);
});

test("malformed ID, empty names and mass assignment rejected", async () => {
  assert.equal(
    (await request("/projects/invalid", "GET", undefined, a.accessToken))
      .status,
    400,
  );
  for (const body of [
    { name: " " },
    { name: "x".repeat(61) },
    { name: "untrusted", ownerId: b.user.id },
    { name: "untrusted", isDemo: true },
  ]) {
    assert.equal(
      (await request("/projects", "POST", body, a.accessToken)).status,
      400,
    );
  }
});

async function databaseSnapshot() {
  return Promise.all([
    User.find().select("+passwordHash").sort({ _id: 1 }).lean(),
    Project.find().sort({ _id: 1 }).lean(),
  ]);
}

test("malformed JSON receives 400 without changing MongoDB", async () => {
  const original = await databaseSnapshot();
  for (const [path, method] of [
    ["/auth/register", "POST"],
    ["/auth/login", "POST"],
    ["/projects", "POST"],
    ["/projects/" + projectId, "PATCH"],
  ]) {
    const response = await fetch(base + path, {
      method,
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + a.accessToken,
      },
      body: '{"name":',
    });
    assert.equal(response.status, 400);
    assert.equal((await response.json()).error.code, "INVALID_JSON");
    assert.deepEqual(await databaseSnapshot(), original);
  }
});

// Every Unicode Cc character: C0 (including NUL, newline and tab), DEL and C1.
const controlNames = Array.from({ length: 65 }, (_, i) =>
  String.fromCodePoint(i < 32 ? i : i + 95),
).flatMap((control) => [
  control + "Project",
  "Pro" + control + "ject",
  "Project" + control,
]);

test("create rejects control characters before trimming without changing MongoDB", async () => {
  const original = await databaseSnapshot();
  for (const name of controlNames) {
    const result = await request("/projects", "POST", { name }, a.accessToken);
    assert.equal(result.status, 400, JSON.stringify(name));
    assert.equal(result.body.error.code, "VALIDATION_ERROR");
    assert.equal(typeof result.body.error.fields.name, "string");
    assert.deepEqual(await databaseSnapshot(), original);
  }
});

test("rejected control-character rename preserves the complete original MongoDB record", async () => {
  const original = await databaseSnapshot();
  for (const name of controlNames) {
    const result = await request(
      "/projects/" + projectId,
      "PATCH",
      { name },
      a.accessToken,
    );
    assert.equal(result.status, 400, JSON.stringify(name));
    assert.equal(result.body.error.code, "VALIDATION_ERROR");
    assert.equal(typeof result.body.error.fields.name, "string");
    assert.deepEqual(await databaseSnapshot(), original);
  }
  const fetched = await request(
    "/projects/" + projectId,
    "GET",
    undefined,
    a.accessToken,
  );
  assert.equal(fetched.status, 200);
  assert.equal(fetched.body.data.name, "CompanyOS RAG");
});

test("create and rename preserve ordinary Unicode names while trimming spaces", async () => {
  const name =
    "\u00c9quipe \u6771\u4eac \u0939\u093f\u0928\u094d\u0926\u0940 \ud83d\ude80 e\u0301";
  const created = await request(
    "/projects",
    "POST",
    { name: "  " + name + "  " },
    a.accessToken,
  );
  assert.equal(created.status, 201);
  assert.equal(created.body.data.name, name);
  const renamedName = name + " 2";
  const renamed = await request(
    "/projects/" + created.body.data.id,
    "PATCH",
    { name: "  " + renamedName + "  " },
    a.accessToken,
  );
  assert.equal(renamed.status, 200);
  assert.equal(renamed.body.data.name, renamedName);
  const stored = await Project.findById(created.body.data.id).orFail();
  assert.equal(stored.name, renamedName);
  assert.equal(stored.nameKey, renamedName.toLowerCase());
});

test("authentication rate limit rejects excessive attempts", async () => {
  let throttled = false;
  for (let i = 0; i < 25; i++) {
    const result = await request("/auth/login", "POST", {
      email: "bad",
      password,
    });
    if (result.status === 429) {
      assert.equal(result.body.error.code, "RATE_LIMITED");
      throttled = true;
      break;
    }
    assert.equal(result.status, 400);
  }
  assert.ok(throttled);
});
