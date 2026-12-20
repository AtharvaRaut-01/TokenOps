import { test } from "node:test";
import assert from "node:assert/strict";
import { costNano } from "./pricing.js";
const rate = { inputNanoPerToken: 2500, outputNanoPerToken: 10000 };
const price = (inputTokens: number, outputTokens: number) =>
  costNano({ inputTokens, outputTokens }, rate);
test("reference A costs $0.025", () =>
  assert.equal(price(8000, 500), 25000000));
test("one token retains sub-cent precision", () =>
  assert.equal(price(1, 0), 2500));
test("output-only call", () => assert.equal(price(0, 1), 10000));
for (const n of [-1, 0.5, 10000001, 0])
  test("reject invalid input " + n + " with zero output", () =>
    assert.throws(() => price(n, 0)),
  );
test("reject unsafe totals", () =>
  assert.throws(
    () =>
      costNano(
        { inputTokens: 2, outputTokens: 0 },
        { ...rate, inputNanoPerToken: Number.MAX_SAFE_INTEGER },
      ),
    RangeError,
  ));
