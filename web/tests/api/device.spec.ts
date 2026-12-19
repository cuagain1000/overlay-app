import { createHash } from "node:crypto";
import { expect, test } from "@playwright/test";
import { type Call, fakeFetch } from "./fake-fetch";
import { POST as activate } from "@/app/api/device/activate/route";
import { POST as deactivate } from "@/app/api/device/deactivate/route";
import { POST as refresh } from "@/app/api/device/refresh/route";

test.beforeEach(() => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://db.test";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "fake";
});

const REFRESH = `rf1_${"a".repeat(64)}`;
const computer = { licenceKey: "0123456789abcdef01234567", fingerprint: "f".repeat(64), platform: "macos", appVersion: "0.1.0" };
const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");
const send = (route: (req: Request) => Promise<Response>, body: unknown) =>
  route(new Request("http://test", { method: "POST", body: JSON.stringify(body) }));

const licence = { id: "lic_1", status: "active", seats: 2, current_period_end: null, devices: [{ revoked_at: null }] };
const device = { id: "dev_1", revoked_at: null as string | null, licenses: licence };
const soon = () => new Date(Date.now() + 6e4).toISOString();
const token = (of: object = device, expires_at = soon()) => ({ expires_at, devices: of });

type World = { found?: object | null; outcome?: string; stored?: object | null; issued?: boolean };
const world = ({ found = licence, outcome = "new", stored = token(), issued = true }: World = {}) =>
  (c: Call) => {
    if (c.url.includes("/rpc/activate_device")) return { json: { outcome, device_id: "dev_1", used: 1, seats: 2 } };
    if (c.url.includes("/rpc/issue_tokens")) return { json: issued };
    if (c.url.includes("/device_tokens")) return { json: stored ? [stored] : [] };
    if (c.url.includes("/licenses")) return { json: found ? [found] : [] };
  };
const issuing = (calls: Call[]) => calls.filter((c) => c.url.includes("/rpc/issue_tokens")).map((c) => JSON.parse(c.body));

for (const [name, route, body] of [
  ["activating with a malformed key", activate, { ...computer, licenceKey: "nope" }],
  ["activating without a fingerprint", activate, { ...computer, fingerprint: undefined }],
  ["refreshing without a token", refresh, {}],
  ["deactivating without a token", deactivate, {}],
] as const) {
  test(`${name} is refused without touching the database`, async () => {
    const net = fakeFetch(world());
    const res = await send(route, body).finally(net.restore);
    expect(res.status).toBe(400);
    expect(net.calls).toHaveLength(0);
  });
}

for (const [name, found] of [["an unknown key", null], ["a canceled licence", { ...licence, status: "canceled" }]] as const) {
  test(`${name} cannot activate a computer`, async () => {
    const net = fakeFetch(world({ found }));
    const res = await send(activate, computer).finally(net.restore);
    expect(res.status).toBe(403);
    expect(net.calls.some((c) => c.url.includes("/rpc/"))).toBe(false);
  });
}

test("a new computer gets its tokens and the database only sees their hashes", async () => {
  const net = fakeFetch(world());
  const res = await send(activate, { ...computer, licenceKey: ` ${computer.licenceKey.toUpperCase()}\n` }).finally(net.restore);
  const body = await res.json();
  expect(res.status).toBe(200);
  expect(body).toMatchObject({ used: 1, seats: 2 });
  expect(body.accessToken).toMatch(/^dv1_[0-9a-f]{64}$/);
  expect(body.refreshToken).toMatch(/^rf1_[0-9a-f]{64}$/);
  expect(issuing(net.calls)).toEqual([
    expect.objectContaining({ p_device: "dev_1", p_access: sha256(body.accessToken), p_refresh: sha256(body.refreshToken), p_spent: null }),
  ]);
  const sent = net.calls.map((c) => c.url + c.body).join();
  expect(sent).not.toContain(body.accessToken.slice(4));
  expect(sent).not.toContain(body.refreshToken.slice(4));
});

for (const [outcome, says] of [["full", "already on 2 computers"], ["revoked", "blocked"]]) {
  test(`a computer that is ${outcome} gets a reason and no tokens`, async () => {
    const net = fakeFetch(world({ outcome }));
    const res = await send(activate, computer).finally(net.restore);
    expect(res.status).toBe(403);
    expect((await res.json()).error).toContain(says);
    expect(issuing(net.calls)).toHaveLength(0);
  });
}

test("a refresh token is swapped for a new pair", async () => {
  const net = fakeFetch(world());
  const res = await send(refresh, { refreshToken: REFRESH }).finally(net.restore);
  const body = await res.json();
  expect(res.status).toBe(200);
  expect(body).toMatchObject({ used: 1, seats: 2 });
  expect(body.refreshToken).not.toBe(REFRESH);
  expect(issuing(net.calls)[0]).toMatchObject({ p_device: "dev_1", p_spent: sha256(REFRESH) });
});

for (const [name, status, w] of [
  ["that is unknown", 401, { stored: null }],
  ["that has expired", 401, { stored: token(device, "2026-01-01T00:00:00Z") }],
  ["that was used a moment ago", 401, { issued: false }],
  ["of a blocked computer", 403, { stored: token({ ...device, revoked_at: soon() }) }],
  ["of a canceled licence", 403, { stored: token({ ...device, licenses: { ...licence, status: "canceled" } }) }],
] as const) {
  test(`a refresh token ${name} gives nothing`, async () => {
    const net = fakeFetch(world(w));
    const res = await send(refresh, { refreshToken: REFRESH }).finally(net.restore);
    expect(res.status).toBe(status);
    expect(await res.text()).not.toContain("dv1_");
  });
}

test("removing a computer frees its place, unless it was blocked", async () => {
  const net = fakeFetch((c) => (c.method === "DELETE" ? { status: 204 } : { json: [{ device_id: "dev_1" }] }));
  const res = await send(deactivate, { refreshToken: REFRESH }).finally(net.restore);
  expect(res.status).toBe(200);
  const gone = net.calls.filter((c) => c.method === "DELETE");
  expect(gone).toHaveLength(1);
  expect(gone[0].url).toContain("/devices?id=eq.dev_1&revoked_at=is.null");
});

test("a database outage asks the customer to try again", async () => {
  const net = fakeFetch(() => ({ status: 400, json: { code: "XX000", message: "db exploded" } }));
  for (const [route, body] of [[activate, computer], [refresh, { refreshToken: REFRESH }], [deactivate, { refreshToken: REFRESH }]] as const) {
    const res = await send(route, body);
    expect(res.status).toBe(503);
    expect(await res.text()).not.toContain("exploded");
  }
  net.restore();
});
