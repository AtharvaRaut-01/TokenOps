import { test } from "node:test";
import assert from "node:assert/strict";
import { scheduleSessionExpiration } from "./session.js";

test("session lasts one hour when the client wall clock is two hours ahead", (t) => {
  const serverNow = Date.parse("2026-12-20T12:00:00Z");
  t.mock.timers.enable({
    apis: ["Date", "setTimeout"],
    now: serverNow + 2 * 60 * 60 * 1000,
  });
  let expired = false;
  const cancel = scheduleSessionExpiration({ expiresIn: 3600 }, () => {
    expired = true;
  });
  assert.equal(expired, false);
  t.mock.timers.tick(3_599_999);
  assert.equal(expired, false);
  t.mock.timers.tick(1);
  assert.equal(expired, true);
  cancel();
});

test("sign-out or session replacement cancels the previous expiration", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let calls = 0;
  const cancel = scheduleSessionExpiration({ expiresIn: 3600 }, () => calls++);
  cancel();
  t.mock.timers.tick(3_600_000);
  assert.equal(calls, 0);
});
