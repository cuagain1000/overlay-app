import { z } from "zod";
import { adminDb } from "@/lib/admin-db";
import { BLOCKED, findLicence } from "@/lib/device/auth";
import { deviceRoute, refuse } from "@/lib/device/route";
import { issueTokens } from "@/lib/device/tokens";

export const dynamic = "force-dynamic";

const Body = z.object({
  licenceKey: z.string().trim().toLowerCase().regex(/^[0-9a-f]{24}$/, "That doesn't look like a licence key."),
  // SHA-256 of the computer's own id, so the id itself is never sent.
  fingerprint: z.string().regex(/^[0-9a-f]{64}$/),
  platform: z.enum(["macos", "windows"]),
  appVersion: z.string().max(32),
});

export const POST = deviceRoute(Body, async (body) => {
  const licence = await findLicence(body.licenceKey);
  if ("code" in licence) return refuse(licence.code, licence.message);

  const { data, error } = await adminDb().rpc("activate_device", {
    p_license: licence.id,
    p_fingerprint: body.fingerprint,
    p_platform: body.platform,
    p_app_version: body.appVersion,
  });
  if (error) throw new Error(`activation failed: ${error.message}`);
  const { outcome, device_id, used, seats } = data;

  if (outcome === "revoked") return refuse(BLOCKED.code, BLOCKED.message);
  if (outcome === "full") {
    return refuse(403, `This licence is already on ${seats} computers. Open the app on one of them and remove it first.`);
  }
  return Response.json({ ...(await issueTokens(device_id)), used, seats });
});
