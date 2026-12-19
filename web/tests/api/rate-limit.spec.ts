import { expect, test } from "@playwright/test";
import { fakeFetch } from "./fake-fetch";
import { POST } from "@/app/api/stripe/checkout/route";
import { tooMany } from "@/lib/rate-limit";

// Stands in for Cloudflare, where the adapter looks for it: allows `limit` calls per key.
const holder = globalThis as Record<symbol, unknown>;
const cloudflare = Symbol.for("__cloudflare-context__");
function fakeCloudflare(limit: number) {
  const seen: Record<string, number> = {};
  const limiter = {
    limit: async ({ key }: { key: string }) => ({ success: (seen[key] = (seen[key] ?? 0) + 1) <= limit }),
  };
  holder[cloudflare] = { env: { CHECKOUT_LIMITER: limiter }, ctx: {}, cf: {} };
}
test.afterEach(() => void delete holder[cloudflare]);

const from = (ip: string) => new Headers({ "cf-connecting-ip": ip });

test("checkout turns away a visitor who keeps calling, before Stripe hears about it", async () => {
  process.env.STRIPE_SECRET_KEY = "sk_test_fake";
  process.env.STRIPE_PRICE_ID_MONTHLY = "price_fake";
  process.env.NEXT_PUBLIC_SITE_URL = "https://site.test";
  fakeCloudflare(1);
  const net = fakeFetch(() => ({ json: { id: "cs_1", url: "https://stripe.test/pay" } }));
  const call = () =>
    POST(new Request("http://test/api/stripe/checkout", { method: "POST", body: "{}", headers: from("1.1.1.1") }));
  expect((await call()).status).toBe(200);
  expect((await call().finally(net.restore)).status).toBe(429);
  expect(net.calls).toHaveLength(1);
});

test("one visitor's limit does not affect another", async () => {
  fakeCloudflare(1);
  expect(await tooMany("CHECKOUT_LIMITER", from("1.1.1.1"))).toBe(false);
  expect(await tooMany("CHECKOUT_LIMITER", from("1.1.1.1"))).toBe(true);
  expect(await tooMany("CHECKOUT_LIMITER", from("2.2.2.2"))).toBe(false);
});

test("nothing is limited where there is no Cloudflare", async () => {
  expect(await tooMany("CHECKOUT_LIMITER", from("1.1.1.1"))).toBe(false);
});
