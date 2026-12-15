import { createClient } from '@supabase/supabase-js'

export class SupabaseServiceConfigError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'SupabaseServiceConfigError'
  }
}

export function getSupabaseServiceStatus() {
  return {
    hasUrl: Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL),
    hasServiceRoleKey: Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY),
    hasSyncSecret: Boolean(process.env.JBMS_QASHIER_SYNC_SECRET),
  }
}

/**
 * Server-only Supabase client using SUPABASE_SERVICE_ROLE_KEY so automated
 * integration routes can upsert into RLS-protected staging tables cleanly.
 */
export function createServiceClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim()
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()

  if (!url) {
    throw new SupabaseServiceConfigError('NEXT_PUBLIC_SUPABASE_URL is not configured.')
  }
  if (!serviceKey) {
    throw new SupabaseServiceConfigError(
      'SUPABASE_SERVICE_ROLE_KEY is not configured in server environment (.env.local / hosting env).'
    )
  }

  return createClient(url, serviceKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  })
}
