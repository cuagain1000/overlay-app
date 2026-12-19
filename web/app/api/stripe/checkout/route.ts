import { NextResponse } from "next/server";
import { z } from "zod";
import { tooMany } from "@/lib/rate-limit";
import { getStripe } from "@/lib/stripe";

export const dynamic = "force-dynamic";

const Body = z.object({ email: z.string().email().optional() });

export async function POST(req: Request) {
  if (await tooMany("CHECKOUT_LIMITER", req.headers)) {
    return NextResponse.json({ error: "Too many tries. Please wait a minute." }, { status: 429 });
  }

  const parsed = Body.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json({ error: "invalid body" }, { status: 400 });
  }

  const site = process.env.NEXT_PUBLIC_SITE_URL;
  const price = process.env.STRIPE_PRICE_ID_MONTHLY;
  if (!site || !price) {
    return NextResponse.json(
      { error: "checkout not configured" },
      { status: 500 }
    );
  }

  try {
    const session = await getStripe().checkout.sessions.create({
      mode: "subscription",
      customer_email: parsed.data.email,
      line_items: [{ price, quantity: 1 }],
      success_url: `${site}/welcome?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${site}/pricing`,
      allow_promotion_codes: true,
      metadata: { plan: "monthly" },
      subscription_data: { metadata: { plan: "monthly" } },
    });
    return NextResponse.json({ url: session.url });
  } catch (err) {
    console.error(err);
    return NextResponse.json(
      { error: "Checkout isn't available right now. Please try again." },
      { status: 502 }
    );
  }
}
