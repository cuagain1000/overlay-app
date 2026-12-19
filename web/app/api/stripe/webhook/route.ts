import Stripe from "stripe";
import { getStripe } from "@/lib/stripe";
import { adminDb } from "@/lib/admin-db";
import { ensureLicenseFromSession, periodEndIso } from "@/lib/licensing";

export const dynamic = "force-dynamic";

// Throws on failure so the event is retried instead of being lost.
async function updateLicence(
  subscriptionId: string,
  patch: Record<string, unknown>
) {
  const { error } = await adminDb()
    .from("licenses")
    .update(patch)
    .eq("stripe_subscription_id", subscriptionId);
  if (error) throw new Error(`licence update failed: ${error.message}`);
}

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

  // Idempotency: the primary key rejects replays. A duplicate (23505) is success;
  // any other error is a real failure, so Stripe must retry.
  const { error: dupErr } = await db
    .from("stripe_events")
    .insert({ id: event.id, type: event.type });
  if (dupErr?.code === "23505") {
    return new Response("ok (duplicate)", { status: 200 });
  }
  if (dupErr) {
    return new Response(`database error: ${dupErr.message}`, { status: 500 });
  }

  try {
    switch (event.type) {
      case "checkout.session.completed": {
        const s = event.data.object as Stripe.Checkout.Session;
        await ensureLicenseFromSession(s.id);
        break;
      }

      case "customer.subscription.created":
      case "customer.subscription.updated": {
        const sub = event.data.object as Stripe.Subscription;
        const patch: Record<string, unknown> = { status: sub.status };
        const end = periodEndIso(sub);
        if (end) patch.current_period_end = end;
        await updateLicence(sub.id, patch);
        break;
      }

      case "customer.subscription.deleted": {
        const sub = event.data.object as Stripe.Subscription;
        await updateLicence(sub.id, { status: "canceled" });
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
        if (subId) await updateLicence(subId, { status: "past_due" });
        break;
      }
    }
  } catch (err) {
    // Clear the marker so Stripe's retry can reprocess this event.
    await db.from("stripe_events").delete().eq("id", event.id);
    return new Response(`handler error: ${(err as Error).message}`, {
      status: 500,
    });
  }

  return new Response("ok", { status: 200 });
}
