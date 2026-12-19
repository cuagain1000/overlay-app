import { createHash, randomBytes } from "node:crypto";
import { adminDb } from "@/lib/admin-db";

// The app sends its access token with every question, and swaps its refresh token for a
// new pair. Both are random, so whether one still works is decided by the database.
const KINDS = {
  access: { prefix: "dv1", days: 1 },
  refresh: { prefix: "rf1", days: 30 },
};
export type Kind = keyof typeof KINDS;

export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

export const looksLike = (kind: Kind, token: string) =>
  new RegExp(`^${KINDS[kind].prefix}_[0-9a-f]{64}$`).test(token);

const newToken = (kind: Kind) => ({
  token: `${KINDS[kind].prefix}_${randomBytes(32).toString("hex")}`,
  expires: new Date(Date.now() + KINDS[kind].days * 864e5).toISOString(),
});

// Gives a device a new pair and ends its old one. When refreshing, pass the refresh token
// being `spent`: returns null if it was already used.
export async function issueTokens(deviceId: string, spent?: string) {
  const access = newToken("access");
  const refresh = newToken("refresh");
  const { data, error } = await adminDb().rpc("issue_tokens", {
    p_device: deviceId,
    p_access: hashToken(access.token),
    p_access_expires: access.expires,
    p_refresh: hashToken(refresh.token),
    p_refresh_expires: refresh.expires,
    p_spent: spent ? hashToken(spent) : null,
  });
  if (error) throw new Error(`issuing tokens failed: ${error.message}`);
  return data ? { accessToken: access.token, accessExpiresAt: access.expires, refreshToken: refresh.token } : null;
}
