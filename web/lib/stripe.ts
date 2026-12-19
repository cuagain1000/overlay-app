import Stripe from "stripe";

let client: Stripe | undefined;

// Created on first use, not on import: next build loads every route, and the key
// only exists on the Worker at runtime.
// createFetchHttpClient + createSubtleCryptoProvider are required on Workers:
// the default Node https client and node crypto are not available there.
export function getStripe(): Stripe {
  client ??= new Stripe(process.env.STRIPE_SECRET_KEY!, {
    httpClient: Stripe.createFetchHttpClient(),
    maxNetworkRetries: 2,
    timeout: 20000,
  });
  return client;
}
