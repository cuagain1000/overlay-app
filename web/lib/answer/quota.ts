import { adminDb } from "@/lib/admin-db";

export const DAILY_CAP = 500;

// Counts one answer against today. Returns how many are left, or -1 if none were.
export async function consumeQuota(licenseId: string): Promise<number> {
  const { data, error } = await adminDb().rpc("consume_quota", {
    p_license: licenseId,
    p_cap: DAILY_CAP,
  });
  if (error) throw new Error(`quota check failed: ${error.message}`);
  return data === -1 ? -1 : DAILY_CAP - data;
}

export type AnswerRow = {
  license_id: string;
  device_id: string;
  model: string;
  mode: string;
  status: "ok" | "cut" | "error" | "stopped";
  error: string | null;
  latency_ms: number;
  first_token_ms: number | null;
  input_tokens: number;
  output_tokens: number;
  cost_usd: number;
  image_bytes: number | null;
};

// Only logs on failure: the customer already has their answer.
export async function recordAnswer(row: AnswerRow): Promise<void> {
  const db = adminDb();
  const results = await Promise.all([
    db.from("answers").insert(row),
    db.rpc("add_usage", {
      p_license: row.license_id,
      p_in: row.input_tokens,
      p_out: row.output_tokens,
      p_cost: row.cost_usd,
    }),
  ]);
  for (const { error } of results) {
    if (error) console.error("answer not recorded:", error.message);
  }
}
