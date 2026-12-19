import { expect, test } from "@playwright/test";
import Stripe from "stripe";
import { type Call, fakeFetch } from "./fake-fetch";
import { POST } from "@/app/api/stripe/webhook/route";

const SECRET = "whsec_fake";

test.beforeEach(() => {
  process.env.STRIPE_SECRET_KEY = "sk_test_fake";
  process.env.STRIPE_WEBHOOK_SECRET = SECRET;
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://db.test";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "fake";
});

async function send(type: string, object: unknown, signature?: string) {
  const body = JSON.stringify({ id: "evt_1", object: "event", type, data: { object } });
  const header =
    signature ??
    (await new Stripe("sk_test_fake").webhooks.generateTestHeaderStringAsync({
      payload: body,
      secret: SECRET,
    }));
  return POST(
    new Request("http://test/api/stripe/webhook", {
      method: "POST",
      body,
      headers: { "stripe-signature": header },
    })
  );
}

const isEventInsert = (c: Call) => c.method === "POST" && c.url.includes("/stripe_events");
const isLicencePatch = (c: Call) => c.method === "PATCH" && c.url.includes("/licenses");
const session = {
  id: "cs_1",
  status: "complete",
  customer: "cus_1",
  customer_details: { email: "a@example.com" },
  metadata: { plan: "monthly" },
  subscription: {
    id: "sub_1",
    status: "active",
    items: { data: [{ current_period_end: 1800000000 }] },
  },
};

test("rejects a bad signature without touching the database", async () => {
  const net = fakeFetch(() => undefined);
  const res = await send("checkout.session.completed", {}, "t=1,v1=bad").finally(net.restore);
  expect(res.status).toBe(400);
  expect(net.calls).toHaveLength(0);
});

test("a completed checkout saves the licence", async () => {
  const net = fakeFetch((c) =>
    c.url.includes("/checkout/sessions/cs_1")
      ? { json: session }
      : c.url.includes("/licenses")
        ? { json: { id: "1", key: "k" } }
        : { status: 201 }
  );
  const res = await send("checkout.session.completed", { id: "cs_1" }).finally(net.restore);
  expect(res.status).toBe(200);
  const upsert = net.calls.find((c) => c.url.includes("/licenses"))!;
  expect(upsert.url).toContain("on_conflict=stripe_customer_id");
  expect(JSON.parse(upsert.body)).toMatchObject({
    stripe_customer_id: "cus_1",
    stripe_subscription_id: "sub_1",
    email: "a@example.com",
    status: "active",
    current_period_end: new Date(1800000000 * 1000).toISOString(),
  });
});

test("a replayed event is acknowledged and changes nothing", async () => {
  const net = fakeFetch((c) =>
    isEventInsert(c) ? { status: 409, json: { code: "23505", message: "duplicate key" } } : undefined
  );
  const res = await send("customer.subscription.deleted", { id: "sub_1" }).finally(net.restore);
  expect(res.status).toBe(200);
  expect(net.calls).toHaveLength(1);
});

test("a database failure is not mistaken for a replay", async () => {
  const net = fakeFetch((c) =>
    isEventInsert(c)
      ? { status: 403, json: { code: "42501", message: "permission denied for table stripe_events" } }
      : undefined
  );
  const res = await send("customer.subscription.deleted", { id: "sub_1" }).finally(net.restore);
  expect(res.status).toBe(500);
});

test("cancelling marks the licence canceled", async () => {
  const net = fakeFetch(() => ({ status: 204 }));
  const res = await send("customer.subscription.deleted", { id: "sub_1" }).finally(net.restore);
  expect(res.status).toBe(200);
  const patch = net.calls.find(isLicencePatch)!;
  expect(patch.url).toContain("stripe_subscription_id=eq.sub_1");
  expect(JSON.parse(patch.body)).toEqual({ status: "canceled" });
});

test("a failed licence update asks Stripe to retry and clears the marker", async () => {
  const net = fakeFetch((c) =>
    isLicencePatch(c) ? { status: 500, json: { code: "XX000", message: "boom" } } : { status: 204 }
  );
  const res = await send("customer.subscription.deleted", { id: "sub_1" }).finally(net.restore);
  expect(res.status).toBe(500);
  expect(net.calls.some((c) => c.method === "DELETE" && c.url.includes("id=eq.evt_1"))).toBe(true);
});

test("a failed payment marks the licence past due, in Stripe's current invoice shape", async () => {
  const net = fakeFetch(() => ({ status: 204 }));
  await send("invoice.payment_failed", {
    id: "in_1",
    parent: { type: "subscription_details", subscription_details: { subscription: "sub_1" } },
  }).finally(net.restore);
  expect(JSON.parse(net.calls.find(isLicencePatch)?.body ?? "null")).toEqual({ status: "past_due" });
});
