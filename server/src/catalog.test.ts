import { test } from "node:test";
import assert from "node:assert/strict";
import {
  createPricingCatalog,
  pricingCatalog,
  resolvePricing,
} from "./catalog.js";
import { costNano } from "./pricing.js";
import { demoEvents } from "./services/demo.js";

test("illustrative catalog is deeply immutable and uses integer nanodollar rates", () => {
  assert.ok(Object.isFrozen(pricingCatalog));
  for (const model of pricingCatalog) {
    assert.equal(model.illustrative, true);
    assert.ok(Object.isFrozen(model));
    assert.ok(Object.isFrozen(model.versions));
    assert.ok(Object.isFrozen(model.versions[0]));
  }
  const date = new Date("2026-01-10T00:00:00Z");
  assert.equal(resolvePricing("demo-standard", date).inputNanoPerToken, 2500);
  assert.equal(resolvePricing("demo-standard", date).outputNanoPerToken, 10000);
  assert.equal(resolvePricing("demo-lite", date).inputNanoPerToken, 500);
  assert.equal(resolvePricing("demo-lite", date).outputNanoPerToken, 2000);
});

test("pricing selects the version at the occurrence boundary and copies catalog input", () => {
  const versions = [
    {
      version: "v1",
      effectiveFrom: "2025-01-01T00:00:00.000Z",
      inputNanoPerToken: 100,
      outputNanoPerToken: 200,
    },
    {
      version: "v2",
      effectiveFrom: "2026-01-01T00:00:00.000Z",
      inputNanoPerToken: 300,
      outputNanoPerToken: 400,
    },
  ];
  const catalog = createPricingCatalog([
    { id: "test", label: "Illustrative test", illustrative: true, versions },
  ]);
  versions[0].inputNanoPerToken = 999;
  assert.equal(
    resolvePricing("test", new Date("2025-12-31T23:59:59.999Z"), catalog)
      .inputNanoPerToken,
    100,
  );
  assert.equal(
    resolvePricing("test", new Date("2026-01-01T00:00:00.000Z"), catalog)
      .version,
    "v2",
  );
});

test("pricing rejects unsupported models and occurrences before the first version", () => {
  assert.throws(() => resolvePricing("unknown", new Date()), {
    code: "UNSUPPORTED_MODEL",
  });
  assert.throws(
    () => resolvePricing("demo-lite", new Date("2025-12-31T23:59:59Z")),
    { code: "PRICING_UNAVAILABLE" },
  );
});

test("catalog rejects ambiguous versions and invalid rates", () => {
  const version = {
    version: "v1",
    effectiveFrom: "2026-01-01T00:00:00.000Z",
    inputNanoPerToken: 500,
    outputNanoPerToken: 2000,
  };
  const model = {
    id: "test",
    label: "Illustrative test",
    illustrative: true,
    versions: [version],
  };
  for (const models of [
    [model, model],
    [{ ...model, versions: [version, version] }],
    [{ ...model, versions: [version, { ...version, version: "v2" }] }],
    [{ ...model, versions: [{ ...version, inputNanoPerToken: -1 }] }],
    [{ ...model, versions: [{ ...version, outputNanoPerToken: 0.5 }] }],
  ])
    assert.throws(() => createPricingCatalog(models));
});

test("five synthetic fixture rows have exact token and nanodollar totals", () => {
  const costs = demoEvents.map((event) => {
    const rate = resolvePricing(event.modelId, new Date(event.occurredAt));
    return costNano(
      { inputTokens: event.inputTokens, outputTokens: event.outputTokens },
      {
        inputNanoPerToken: rate.inputNanoPerToken,
        outputNanoPerToken: rate.outputNanoPerToken,
      },
    );
  });
  assert.deepEqual(
    costs,
    [25_000_000, 20_000_000, 15_000_000, 2_000_000, 3_000_000],
  );
  assert.equal(
    costs.reduce((total, cost) => total + cost, 0),
    65_000_000,
  );
  assert.equal(
    demoEvents.reduce((total, event) => total + event.inputTokens, 0),
    22_000,
  );
  assert.equal(
    demoEvents.reduce((total, event) => total + event.outputTokens, 0),
    3_000,
  );
});
