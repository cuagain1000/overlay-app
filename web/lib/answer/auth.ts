import { adminDb } from "@/lib/admin-db";

// past_due is left out on purpose: the card bounced, so answers stop until it is paid.
const ALLOWED = ["active", "trialing"];

// Time allowed past the paid period, so a late Stripe message cannot lock out a payer.
const GRACE_MS = 3 * 24 * 60 * 60 * 1000;

type Auth = { licenseId: string } | { code: 401 | 403; message: string };

// Day 5 adds a device-token branch here; the licence key stays for testing.
// Throws when the database is down, so an outage is never reported as a bad key.
export async function authenticateRequest(req: Request): Promise<Auth> {
  const raw =
    req.headers.get("x-licence-key") ??
    req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ??
    "";
  const key = raw.trim().toLowerCase();
  if (!/^[0-9a-f]{24}$/.test(key)) {
    return { code: 401, message: "missing or malformed licence key" };
  }

  const { data, error } = await adminDb()
    .from("licenses")
    .select("id,status,current_period_end")
    .eq("key", key)
    .maybeSingle();
  if (error) throw new Error(`licence lookup failed: ${error.message}`);

  if (!data) return { code: 403, message: "unknown licence key" };
  if (!ALLOWED.includes(data.status)) {
    return { code: 403, message: `subscription is ${data.status}` };
  }
  if (data.current_period_end && Date.parse(data.current_period_end) + GRACE_MS < Date.now()) {
    return { code: 403, message: "subscription period has ended" };
  }
  return { licenseId: data.id };
}
