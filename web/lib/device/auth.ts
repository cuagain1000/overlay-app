import { adminDb } from "@/lib/admin-db";
import { hashToken, type Kind, looksLike } from "./tokens";

// past_due is left out on purpose: the card bounced, so answers stop until it is paid.
const ALLOWED = ["active", "trialing"];

// Time allowed past the paid period, so a late Stripe message cannot lock out a payer.
const GRACE_MS = 3 * 24 * 60 * 60 * 1000;

export type Refusal = { code: 401 | 403; message: string };

// The app then tries its refresh token, and if that fails too, asks for the licence key.
export const NOT_ACTIVATED: Refusal = { code: 401, message: "Please enter your licence key to activate this computer." };

export const BLOCKED: Refusal = { code: 403, message: "This computer has been blocked on this licence." };

type Licence = { id: string; status: string; current_period_end: string | null };

function refusal(licence: Licence): Refusal | null {
  if (!ALLOWED.includes(licence.status)) {
    return { code: 403, message: `subscription is ${licence.status}` };
  }
  if (licence.current_period_end && Date.parse(licence.current_period_end) + GRACE_MS < Date.now()) {
    return { code: 403, message: "subscription period has ended" };
  }
  return null;
}

// These throw when the database is down, so an outage is never reported as a bad key.

export async function findLicence(key: string): Promise<Licence | Refusal> {
  const { data, error } = await adminDb()
    .from("licenses")
    .select("id,status,current_period_end")
    .eq("key", key)
    .maybeSingle<Licence>();
  if (error) throw new Error(`licence lookup failed: ${error.message}`);
  if (!data) return { code: 403, message: "unknown licence key" };
  return refusal(data) ?? data;
}

export type Device = { id: string; licenseId: string; seats: number; used: number };

type TokenRow = {
  expires_at: string;
  devices: {
    id: string;
    revoked_at: string | null;
    licenses: Licence & { seats: number; devices: { revoked_at: string | null }[] };
  };
};

// The computer a token belongs to. 401 means the token is no use any more; 403 means the
// token is fine but the computer or the licence is not.
export async function findDevice(token: string, kind: Kind): Promise<Device | Refusal> {
  if (!looksLike(kind, token)) return NOT_ACTIVATED;

  const { data, error } = await adminDb()
    .from("device_tokens")
    .select(
      "expires_at,devices!inner(id,revoked_at,licenses!inner(id,status,seats,current_period_end,devices(revoked_at)))"
    )
    .eq("token_hash", hashToken(token))
    .eq("kind", kind)
    .maybeSingle<TokenRow>();
  if (error) throw new Error(`token lookup failed: ${error.message}`);
  if (!data || Date.parse(data.expires_at) < Date.now()) return NOT_ACTIVATED;

  const { id, revoked_at, licenses: licence } = data.devices;
  if (revoked_at) return BLOCKED;
  return (
    refusal(licence) ?? {
      id,
      licenseId: licence.id,
      seats: licence.seats,
      used: licence.devices.filter((d) => !d.revoked_at).length,
    }
  );
}
