import type { Metadata } from "next";
import Link from "next/link";
import { ensureLicenseFromSession } from "@/lib/licensing";
import { tooMany } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

// The address shows the licence key to whoever has it, so never pass it on to other sites.
export const metadata: Metadata = { title: "Your licence", referrer: "no-referrer" };

type Params = { searchParams: Promise<{ session_id?: string | string[] }> };

export default async function Welcome({ searchParams }: Params) {
  const { session_id } = await searchParams;

  // Anything that isn't shaped like a Stripe session is refused before calling Stripe.
  if (typeof session_id !== "string" || !/^cs_(test|live)_\w+$/.test(session_id)) {
    return (
      <main style={{ padding: 40, fontFamily: "ui-monospace, monospace" }}>
        <h1>Missing checkout session</h1>
        <p>Open this page from the link Stripe gave you after paying.</p>
        <Link href="/pricing">Back to pricing</Link>
      </main>
    );
  }

  if (await tooMany("WELCOME_LIMITER")) {
    return (
      <main style={{ padding: 40, fontFamily: "ui-monospace, monospace" }}>
        <h1>Too many tries</h1>
        <p>Please wait a minute, then refresh. Your licence is safe.</p>
      </main>
    );
  }

  let licence = null;
  try {
    licence = await ensureLicenseFromSession(session_id);
  } catch (err) {
    console.error(err);
  }

  if (!licence) {
    return (
      <main style={{ padding: 40, fontFamily: "ui-monospace, monospace" }}>
        <h1>Setting up your licence</h1>
        <p>This normally takes a second. Refresh in a moment.</p>
        <p>
          <a href={`/welcome?session_id=${session_id}`}>Refresh</a>
        </p>
      </main>
    );
  }

  return (
    <main style={{ padding: 40, fontFamily: "ui-monospace, monospace" }}>
      <h1>Your licence key</h1>
      <code
        style={{
          display: "block",
          padding: 20,
          background: "#111",
          color: "#4ade80",
          borderRadius: 8,
          userSelect: "all",
          fontSize: 18,
          letterSpacing: 1,
        }}
      >
        {licence.key}
      </code>
      <p style={{ maxWidth: 520 }}>
        Screenshot this now. It activates up to {licence.seats} devices.
        Plan: {licence.plan}. Status: {licence.status}.
      </p>
      <p>
        <Link href="/">Continue</Link>
      </p>
    </main>
  );
}
