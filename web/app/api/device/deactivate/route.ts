import { z } from "zod";
import { adminDb } from "@/lib/admin-db";
import { deviceRoute, refuse } from "@/lib/device/route";
import { hashToken } from "@/lib/device/tokens";

export const dynamic = "force-dynamic";

const Body = z.object({ refreshToken: z.string().max(100) });

// Frees this computer's place. Works on a canceled licence too, so it skips the licence check.
export const POST = deviceRoute(Body, async ({ refreshToken }) => {
  const db = adminDb();
  const token = await db
    .from("device_tokens")
    .select("device_id")
    .eq("token_hash", hashToken(refreshToken))
    .eq("kind", "refresh")
    .maybeSingle();
  if (token.error) throw new Error(`token lookup failed: ${token.error.message}`);
  if (!token.data) return refuse(401, "This computer was already removed.");

  // A blocked computer keeps its row, or removing it would lift the block.
  const { error } = await db.from("devices").delete().eq("id", token.data.device_id).is("revoked_at", null);
  if (error) throw new Error(`removing the device failed: ${error.message}`);
  return Response.json({ removed: true });
});
