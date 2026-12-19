import { expect, test } from "@playwright/test";
import { fakeFetch } from "./fake-fetch";

const post = async (body: string) => {
  const { POST } = await import("@/app/api/stripe/checkout/route");
  return POST(new Request("http://test/api/stripe/checkout", { method: "POST", body }));
};

test("the route loads without a Stripe key, as it must during next build", async () => {
  delete process.env.STRIPE_SECRET_KEY;
  await expect(import("@/app/api/stripe/checkout/route")).resolves.toBeTruthy();
});

test.describe("with configuration", () => {
  test.beforeEach(() => {
    process.env.STRIPE_SECRET_KEY = "sk_test_fake";
    process.env.STRIPE_PRICE_ID_MONTHLY = "price_fake";
    process.env.NEXT_PUBLIC_SITE_URL = "https://site.test";
  });

  test("rejects an invalid email", async () => {
    expect((await post('{"email":"nope"}')).status).toBe(400);
  });

  test("reports missing configuration", async () => {
    delete process.env.STRIPE_PRICE_ID_MONTHLY;
    expect((await post("{}")).status).toBe(500);
  });

  test("returns the Stripe checkout address", async () => {
    const net = fakeFetch(() => ({ json: { id: "cs_1", url: "https://stripe.test/pay" } }));
    const res = await post('{"email":"a@example.com"}').finally(net.restore);
    expect(await res.json()).toEqual({ url: "https://stripe.test/pay" });
    expect(decodeURIComponent(net.calls[0].body)).toContain(
      "success_url=https://site.test/welcome?session_id={CHECKOUT_SESSION_ID}"
    );
  });
});
