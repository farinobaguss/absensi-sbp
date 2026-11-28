import { createClient } from '@supabase/supabase-js';

const supabaseUrl = (
  process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://tzfshrnwmumfdumscxpm.supabase.co'
).replace('/rest/v1/', '').trim();

const supabaseAnonKey = (
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || 'sb_publishable_Ln1aN48n1OKdY-_JtYpS4A_ckukldW2'
).trim();

export const supabase = createClient(supabaseUrl, supabaseAnonKey);