import { createClient } from "@supabase/supabase-js";

// Service-role client. Bypasses RLS, so it must only ever be imported by
// server-side code: route handlers, server components, cron jobs.
export function adminDb() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } }
  );
}
