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

const isEventLookup = (c: Call) => c.method === "GET" && c.url.includes("/stripe_events");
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

// An event Stripe sent earlier, while the subscription's real state is now `status`.
const world = (status: string, licenceReply?: { status: number; json?: unknown }) => (c: Call) => {
  if (c.url.includes("/subscriptions/sub_1")) return { json: { ...session.subscription, status } };
  if (isEventLookup(c)) return { json: [] };
  if (isLicencePatch(c)) return licenceReply ?? { status: 204 };
  return { status: 201 };
};
const savedStatus = (calls: Call[]) => JSON.parse(calls.find(isLicencePatch)?.body ?? "{}").status;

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
        : isEventLookup(c)
          ? { json: [] }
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
  const net = fakeFetch((c) => (isEventLookup(c) ? { json: [{ id: "evt_1" }] } : undefined));
  const res = await send("customer.subscription.deleted", { id: "sub_1" }).finally(net.restore);
  expect(res.status).toBe(200);
  expect(net.calls).toHaveLength(1);
});

test("a database failure is not mistaken for a replay", async () => {
  const net = fakeFetch((c) =>
    c.url.includes("/stripe_events")
      ? { status: 403, json: { code: "42501", message: "permission denied for table stripe_events" } }
      : undefined
  );
  const res = await send("customer.subscription.deleted", { id: "sub_1" }).finally(net.restore);
  expect(res.status).toBe(500);
});

test("an event is recorded only after its work is done, so a crash cannot lose it", async () => {
  const net = fakeFetch(world("canceled"));
  const res = await send("customer.subscription.deleted", { id: "sub_1" }).finally(net.restore);
  expect(res.status).toBe(200);
  expect(net.calls.findIndex(isLicencePatch)).toBeGreaterThan(-1);
  expect(net.calls.findIndex(isEventInsert)).toBeGreaterThan(net.calls.findIndex(isLicencePatch));
});

test("a failed licence update asks Stripe to retry and is not recorded", async () => {
  const net = fakeFetch(world("canceled", { status: 500, json: { code: "XX000", message: "boom" } }));
  const res = await send("customer.subscription.deleted", { id: "sub_1" }).finally(net.restore);
  expect(res.status).toBe(500);
  expect(net.calls.some(isEventInsert)).toBe(false);
});

test("cancelling marks the licence canceled", async () => {
  const net = fakeFetch(world("canceled"));
  await send("customer.subscription.deleted", { id: "sub_1" }).finally(net.restore);
  expect(net.calls.find(isLicencePatch)!.url).toContain("stripe_subscription_id=eq.sub_1");
  expect(savedStatus(net.calls)).toBe("canceled");
});

test("a late update cannot turn a canceled licence back on", async () => {
  const net = fakeFetch(world("canceled"));
  await send("customer.subscription.updated", { id: "sub_1", status: "active" }).finally(net.restore);
  expect(savedStatus(net.calls)).toBe("canceled");
});

// Stripe's current invoice shape: the subscription sits under `parent`.
const failedInvoice = {
  id: "in_1",
  parent: { type: "subscription_details", subscription_details: { subscription: "sub_1" } },
};

test("a failed payment marks the licence past due", async () => {
  const net = fakeFetch(world("past_due"));
  await send("invoice.payment_failed", failedInvoice).finally(net.restore);
  expect(savedStatus(net.calls)).toBe("past_due");
});

test("a late failed payment leaves a canceled licence canceled", async () => {
  const net = fakeFetch(world("canceled"));
  await send("invoice.payment_failed", failedInvoice).finally(net.restore);
  expect(savedStatus(net.calls)).toBe("canceled");
});
