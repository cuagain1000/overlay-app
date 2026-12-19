import type Stripe from "stripe";
import { getStripe } from "./stripe";
import { adminDb } from "./admin-db";

export type LicenseRow = {
  id: string;
  key: string;
  email: string | null;
  plan: string;
  status: string;
  seats: number;
  current_period_end: string | null;
};

// Stripe moved current_period_end off the subscription object onto the items
// in recent API versions. Read both so this works either way.
export function periodEndIso(sub: Stripe.Subscription): string | null {
  const raw =
    (sub as unknown as { current_period_end?: number }).current_period_end ??
    (sub.items?.data?.[0] as unknown as { current_period_end?: number })
      ?.current_period_end;
  return typeof raw === "number" ? new Date(raw * 1000).toISOString() : null;
}

// Idempotent: safe to call from the webhook and again from the welcome page.
// Upserts on stripe_customer_id, so the licence key is generated once and
// preserved on every later call.
export async function ensureLicenseFromSession(
  sessionId: string
): Promise<LicenseRow | null> {
  const session = await getStripe().checkout.sessions.retrieve(sessionId, {
    expand: ["subscription"],
  });

  if (session.status !== "complete" || !session.customer) return null;

  const customerId =
    typeof session.customer === "string" ? session.customer : session.customer.id;
  const sub = session.subscription as Stripe.Subscription | null;
  const db = adminDb();

  const { data, error } = await db
    .from("licenses")
    .upsert(
      {
        stripe_customer_id: customerId,
        stripe_subscription_id: sub?.id ?? null,
        email:
          session.customer_details?.email ?? session.customer_email ?? null,
        plan: (session.metadata?.plan as string) ?? "monthly",
        status: sub?.status ?? "active",
        seats: 2,
        current_period_end: sub ? periodEndIso(sub) : null,
      },
      { onConflict: "stripe_customer_id" }
    )
    .select()
    .single();

  if (error) throw new Error(`licence upsert failed: ${error.message}`);
  return data as LicenseRow;
}

// Stripe can deliver events late or out of order, so this copies the subscription's
// current state instead of trusting the snapshot inside the event.
// Throws on failure so the event is retried instead of being lost.
export async function syncSubscription(subscriptionId: string): Promise<void> {
  const sub = await getStripe().subscriptions.retrieve(subscriptionId);
  const { error } = await adminDb()
    .from("licenses")
    .update({ status: sub.status, current_period_end: periodEndIso(sub) })
    .eq("stripe_subscription_id", sub.id);
  if (error) throw new Error(`licence update failed: ${error.message}`);
}
