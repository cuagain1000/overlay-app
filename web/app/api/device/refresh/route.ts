import { z } from "zod";
import { findDevice, NOT_ACTIVATED } from "@/lib/device/auth";
import { deviceRoute, refuse } from "@/lib/device/route";
import { issueTokens } from "@/lib/device/tokens";

export const dynamic = "force-dynamic";

const Body = z.object({ refreshToken: z.string().max(100) });

export const POST = deviceRoute(Body, async ({ refreshToken }) => {
  const device = await findDevice(refreshToken, "refresh");
  if ("code" in device) return refuse(device.code, device.message);

  const tokens = await issueTokens(device.id, refreshToken);
  if (!tokens) return refuse(NOT_ACTIVATED.code, NOT_ACTIVATED.message);
  return Response.json({ ...tokens, used: device.used, seats: device.seats });
});
