import { z } from "zod";
const count = z.int().min(0).max(10_000_000);
const rate = z.int().nonnegative();
const usage = z
  .object({ inputTokens: count, outputTokens: count })
  .strict()
  .refine((v) => v.inputTokens + v.outputTokens > 0);
const prices = z
  .object({ inputNanoPerToken: rate, outputNanoPerToken: rate })
  .strict();

// The caller supplies a trusted rate snapshot separately from user input.
export function costNano(
  record: z.input<typeof usage>,
  snapshot: z.input<typeof prices>,
) {
  const { inputTokens, outputTokens } = usage.parse(record);
  const { inputNanoPerToken, outputNanoPerToken } = prices.parse(snapshot);
  const result =
    inputTokens * inputNanoPerToken + outputTokens * outputNanoPerToken;
  if (!Number.isSafeInteger(result))
    throw new RangeError("Cost exceeds safe precision");
  return result;
}
