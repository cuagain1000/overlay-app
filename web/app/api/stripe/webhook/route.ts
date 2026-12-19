import Stripe from "stripe";
import { getStripe } from "@/lib/stripe";
import { adminDb } from "@/lib/admin-db";
import { ensureLicenseFromSession, syncSubscription } from "@/lib/licensing";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const sig = req.headers.get("stripe-signature");
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!sig || !secret) {
    return new Response("webhook not configured", { status: 400 });
  }

  // Must be the raw text, read before any parsing, or the signature fails.
  const body = await req.text();

  let event: Stripe.Event;
  try {
    event = await getStripe().webhooks.constructEventAsync(
      body,
      sig,
      secret,
      undefined,
      Stripe.createSubtleCryptoProvider()
    );
  } catch (err) {
    return new Response(`bad signature: ${(err as Error).message}`, {
      status: 400,
    });
  }

  const db = adminDb();

  const seen = await db.from("stripe_events").select("id").eq("id", event.id);
  if (seen.error) {
    return new Response(`database error: ${seen.error.message}`, { status: 500 });
  }
  if (seen.data.length > 0) {
    return new Response("ok (duplicate)", { status: 200 });
  }

  try {
    switch (event.type) {
      case "checkout.session.completed": {
        const s = event.data.object as Stripe.Checkout.Session;
        await ensureLicenseFromSession(s.id);
        break;
      }

      case "customer.subscription.created":
      case "customer.subscription.updated":
      case "customer.subscription.deleted": {
        const sub = event.data.object as Stripe.Subscription;
        await syncSubscription(sub.id);
        break;
      }

      case "invoice.payment_failed": {
        const inv = event.data.object as Stripe.Invoice;
        // Older API versions put the subscription directly on the invoice.
        const raw =
          inv.parent?.subscription_details?.subscription ??
          (inv as unknown as { subscription?: string | { id: string } })
            .subscription;
        const subId = typeof raw === "string" ? raw : raw?.id;
        if (subId) await syncSubscription(subId);
        break;
      }
    }
  } catch (err) {
    console.error(err);
    return new Response(`handler error: ${(err as Error).message}`, {
      status: 500,
    });
  }

  // Recorded last, so an event interrupted halfway is redone when Stripe retries.
  // Redoing finished work is harmless: it copies Stripe's current state again.
  const { error } = await db
    .from("stripe_events")
    .insert({ id: event.id, type: event.type });
  // 23505: the same event finished in parallel, so it is already recorded.
  if (error && error.code !== "23505") {
    return new Response(`database error: ${error.message}`, { status: 500 });
  }

  return new Response("ok", { status: 200 });
}
