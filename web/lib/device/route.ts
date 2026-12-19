import type { z } from "zod";
import { tooMany } from "@/lib/rate-limit";

export const refuse = (status: number, error: string) => Response.json({ error }, { status });

// What the three device routes share: the visitor limit, checking the body, and a plain
// message when something breaks.
export const deviceRoute =
  <T>(schema: z.ZodType<T>, handle: (body: T) => Promise<Response>) =>
  async (req: Request) => {
    try {
      if (await tooMany("DEVICE_LIMITER", req.headers)) {
        return refuse(429, "Too many tries. Please wait a minute.");
      }
      const body = schema.safeParse(await req.json().catch(() => null));
      if (!body.success) return refuse(400, body.error.issues[0].message);
      return await handle(body.data);
    } catch (err) {
      console.error(err);
      return refuse(503, "This isn't available right now. Please try again.");
    }
  };
