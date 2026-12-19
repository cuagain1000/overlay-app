"use client";

import { useState } from "react";

export default function Pricing() {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function go() {
    setBusy(true);
    setErr(null);
    try {
      const res = await fetch("/api/stripe/checkout", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(email ? { email } : {}),
      });
      const json = (await res.json()) as { url?: string; error?: string };
      if (!res.ok || !json.url) throw new Error(json.error ?? "checkout failed");
      window.location.href = json.url;
    } catch (e) {
      setErr((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <main style={{ padding: 40, fontFamily: "ui-monospace, monospace", maxWidth: 560 }}>
      <h1>Overlay Monthly</h1>
      <p style={{ fontSize: 32, margin: "8px 0 24px" }}>
        $30 <span style={{ fontSize: 16 }}>/ month</span>
      </p>
      <ul>
        <li>Answer overlay on screen</li>
        <li>2 devices</li>
        <li>500 answers per day</li>
      </ul>
      <label style={{ display: "block", margin: "20px 0 8px" }}>
        Email (optional, for the receipt)
      </label>
      <input
        type="email"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        placeholder="you@example.com"
        style={{ padding: 10, width: "100%", maxWidth: 360, border: "1px solid", borderRadius: 6 }}
      />
      <button
        onClick={go}
        disabled={busy}
        style={{ display: "block", marginTop: 20, padding: "12px 24px", fontSize: 16, border: "1px solid", borderRadius: 6, cursor: "pointer" }}
      >
        {busy ? "Opening checkout…" : "Subscribe"}
      </button>
      {err && <p style={{ color: "#b00" }}>{err}</p>}
    </main>
  );
}
