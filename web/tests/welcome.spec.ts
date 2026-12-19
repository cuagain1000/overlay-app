import { expect, test } from "@playwright/test";
import { fakeFetch } from "./api/fake-fetch";
import Welcome from "@/app/welcome/page";

// The words a visitor would see.
const text = (node: unknown): string =>
  Array.isArray(node)
    ? node.map(text).join(" ")
    : node && typeof node === "object" && "props" in node
      ? text((node.props as { children?: unknown }).children)
      : String(node ?? "");

const render = async (session_id: string) =>
  text(await Welcome({ searchParams: Promise.resolve({ session_id }) }));

test.beforeEach(() => {
  process.env.STRIPE_SECRET_KEY = "sk_test_fake";
});

test("a made-up session is refused without asking Stripe", async () => {
  const net = fakeFetch(() => undefined);
  const page = await render("anything").finally(net.restore);
  expect(net.calls).toHaveLength(0);
  expect(page).toContain("Missing checkout session");
});

test("a Stripe error is not shown to the visitor", async () => {
  const net = fakeFetch(() => ({ status: 404, json: { error: { message: "No such checkout.session" } } }));
  const page = await render("cs_test_abc123").finally(net.restore);
  expect(page).toContain("Setting up your licence");
  expect(page).not.toContain("No such checkout.session");
});
