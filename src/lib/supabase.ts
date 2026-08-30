import { createClient, type SupabaseClient } from '@supabase/supabase-js';

let supabaseClient: SupabaseClient | null = null;
let supabaseAdminClient: SupabaseClient | null = null;

function getSupabaseUrl() {
  const url = process.env.SUPABASE_URL;
  if (!url) throw new Error('SUPABASE_URL environment variable is required');
  return url;
}

export function getSupabase(): SupabaseClient {
  if (!supabaseClient) {
    const key = process.env.SUPABASE_ANON_KEY;
    if (!key) throw new Error('SUPABASE_ANON_KEY environment variable is required');
    supabaseClient = createClient(getSupabaseUrl(), key);
  }
  return supabaseClient;
}

export function getSupabaseAdmin(): SupabaseClient {
  if (!supabaseAdminClient) {
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!key) throw new Error('SUPABASE_SERVICE_ROLE_KEY environment variable is required');
    supabaseAdminClient = createClient(getSupabaseUrl(), key);
  }
  return supabaseAdminClient;
}

// Proxy objects for backward compatibility with existing code using `supabase.from()` etc.
export const supabase = new Proxy({} as SupabaseClient, {
  get: (target, prop, receiver) => {
    return Reflect.get(getSupabase(), prop, receiver);
  }
});

export const supabaseAdmin = new Proxy({} as SupabaseClient, {
  get: (target, prop, receiver) => {
    return Reflect.get(getSupabaseAdmin(), prop, receiver);
  }
});
