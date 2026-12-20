import { z } from "zod";
import { HttpError } from "./middleware/errors.js";

const versionSchema = z
  .object({
    version: z.string().min(1).max(80),
    effectiveFrom: z.iso.datetime(),
    inputNanoPerToken: z.int().nonnegative(),
    outputNanoPerToken: z.int().nonnegative(),
  })
  .strict();
const modelSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/),
    label: z.string().min(1),
    illustrative: z.literal(true),
    versions: z.array(versionSchema).min(1),
  })
  .strict();
export type PricingVersion = Readonly<z.infer<typeof versionSchema>>;
export type PricingModel = Readonly<
  Omit<z.infer<typeof modelSchema>, "versions"> & {
    versions: readonly PricingVersion[];
  }
>;
export type PricingCatalog = readonly PricingModel[];

// Published versions are append-only. Never edit an effective date or rate in place.
export function createPricingCatalog(input: unknown): PricingCatalog {
  const models = z.array(modelSchema).min(1).parse(input);
  if (new Set(models.map((model) => model.id)).size !== models.length)
    throw new Error("Duplicate catalog model ID.");
  return Object.freeze(
    models.map((model) => {
      const versions = model.versions.sort(
        (a, b) => Date.parse(a.effectiveFrom) - Date.parse(b.effectiveFrom),
      );
      if (
        new Set(versions.map((version) => version.version)).size !==
          versions.length ||
        new Set(versions.map((version) => Date.parse(version.effectiveFrom)))
          .size !== versions.length
      )
        throw new Error(
          "Pricing versions and effective timestamps must be unique per model.",
        );
      return Object.freeze({
        ...model,
        versions: Object.freeze(
          versions.map((version) => Object.freeze(version)),
        ),
      });
    }),
  );
}

export const pricingCatalog = createPricingCatalog([
  {
    id: "demo-standard",
    label: "Demo Standard (illustrative)",
    illustrative: true,
    versions: [
      {
        version: "illustrative-v1",
        effectiveFrom: "2026-01-01T00:00:00.000Z",
        inputNanoPerToken: 2500,
        outputNanoPerToken: 10000,
      },
    ],
  },
  {
    id: "demo-lite",
    label: "Demo Lite (illustrative)",
    illustrative: true,
    versions: [
      {
        version: "illustrative-v1",
        effectiveFrom: "2026-01-01T00:00:00.000Z",
        inputNanoPerToken: 500,
        outputNanoPerToken: 2000,
      },
    ],
  },
]);

export function resolvePricing(
  modelId: string,
  occurredAt: Date,
  catalog: PricingCatalog = pricingCatalog,
) {
  const model = catalog.find((model) => model.id === modelId);
  if (!model)
    throw new HttpError(
      400,
      "UNSUPPORTED_MODEL",
      "Select a supported illustrative model.",
    );
  const version = model.versions
    .filter(
      (version) => Date.parse(version.effectiveFrom) <= occurredAt.getTime(),
    )
    .at(-1);
  if (!version)
    throw new HttpError(
      400,
      "PRICING_UNAVAILABLE",
      "No pricing version applies to this occurrence timestamp.",
    );
  return Object.freeze({ ...version, illustrative: true as const });
}
