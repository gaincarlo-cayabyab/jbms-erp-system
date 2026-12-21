import { NextResponse } from 'next/server'
import type { NextRequest } from 'next/server'
import { createClient as createSupabaseClient } from '@supabase/supabase-js'
import {
  isSessionSigningEnabled,
  SESSION_COOKIE_NAME,
  SESSION_MAX_AGE_SEC,
  signSessionToken,
  verifySessionToken,
} from '@/lib/auth/session-token'

function inferBranchId(fullName: string): string | undefined {
  if (fullName.includes('Manila') || fullName.includes('(MNL)')) return 'manila_branch'
  if (fullName.includes('Dagupan') || fullName.includes('(DAG)') || fullName.startsWith('JAPA ')) {
    return 'dagupan_main'
  }
  return undefined
}

export async function GET(request: NextRequest) {
  const raw = request.cookies.get(SESSION_COOKIE_NAME)?.value
  const verified = await verifySessionToken(raw)
  if (!verified) {
    return NextResponse.json({ user: null, signed: isSessionSigningEnabled() })
  }
  return NextResponse.json({
    user: {
      id: verified.id,
      full_name: verified.full_name,
      role: verified.role,
      branch_id: verified.branch_id,
    },
    signed: isSessionSigningEnabled(),
  })
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json()
    const userId = typeof body?.userId === 'string' ? body.userId.trim() : ''
    const pin = typeof body?.pin === 'string' ? body.pin.trim() : ''

    if (!userId || !pin) {
      return NextResponse.json(
        { error: 'Valid userId and PIN are required to create a server session.' },
        { status: 400 }
      )
    }

    const url = process.env.NEXT_PUBLIC_SUPABASE_URL
    const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
    if (!url || !anonKey) {
      return NextResponse.json({ error: 'Supabase environment not configured' }, { status: 500 })
    }

    // Verify PIN strictly on the server so clients can never forge role or user_id
    const sb = createSupabaseClient(url, serviceKey || anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    })
    const { data, error } = await sb.rpc('verify_user_pin', {
      p_user_id: userId,
      p_pin: pin,
    })

    if (error) {
      return NextResponse.json({ error: error.message || 'PIN verification failed' }, { status: 500 })
    }

    const result = Array.isArray(data) ? data[0] : null
    if (!result?.success || !result?.user_id || !result?.role) {
      return NextResponse.json(
        { error: result?.message || 'Invalid PIN code. Please check and try again.' },
        { status: 401 }
      )
    }

    let branchId: string | undefined
    if (serviceKey) {
      const { data: userRec } = await sb
        .from('app_users')
        .select('branch_id')
        .eq('id', result.user_id)
        .maybeSingle()
      branchId = userRec?.branch_id || undefined
    }
    if (!branchId) {
      branchId = inferBranchId(String(result.full_name || ''))
    }

    const sessionData = {
      id: String(result.user_id),
      full_name: String(result.full_name || 'Team Member'),
      role: String(result.role),
      branch_id: branchId,
    }

    const signed = isSessionSigningEnabled()
    if (!signed) {
      console.warn('[auth/session] JBMS_SESSION_SECRET is not set — cookie is httpOnly but unsigned until configured.')
    }
    const token = await signSessionToken(sessionData)
    const response = NextResponse.json({ success: true, user: sessionData, signed })

    response.cookies.set(SESSION_COOKIE_NAME, token, {
      path: '/',
      maxAge: SESSION_MAX_AGE_SEC,
      sameSite: 'lax',
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
    })

    return response
  } catch {
    return NextResponse.json({ error: 'Failed to create session' }, { status: 500 })
  }
}

export async function DELETE() {
  const response = NextResponse.json({ success: true })
  response.cookies.set(SESSION_COOKIE_NAME, '', {
    path: '/',
    maxAge: 0,
    expires: new Date(0),
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
  })
  return response
}
