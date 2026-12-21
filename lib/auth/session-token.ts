export interface SessionPayload {
  id: string
  full_name: string
  role: string
  branch_id?: string
  iat: number
  exp: number
}

const SESSION_COOKIE_NAME = 'japa_session'
const SESSION_MAX_AGE_SEC = 60 * 60 * 24 * 7 // 7 days

function getSigningSecret(): string | null {
  const secret = process.env.JBMS_SESSION_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY || ''
  return secret.length >= 16 ? secret : null
}

export function isSessionSigningEnabled(): boolean {
  return getSigningSecret() !== null
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i])
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
}

function base64UrlToBytes(input: string): Uint8Array {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((input.length + 3) % 4)
  const binary = atob(padded)
  const out = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i)
  return out
}

function encodeUtf8(str: string): Uint8Array {
  return new TextEncoder().encode(str)
}

function decodeUtf8(bytes: Uint8Array): string {
  return new TextDecoder().decode(bytes)
}

async function hmacSha256(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    encodeUtf8(secret) as BufferSource,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  )
  const sig = await crypto.subtle.sign('HMAC', key, encodeUtf8(message) as BufferSource)
  return bytesToBase64Url(new Uint8Array(sig))
}

function timingSafeEqualStr(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

export async function signSessionToken(user: {
  id: string
  full_name: string
  role: string
  branch_id?: string
}): Promise<string> {
  const nowSec = Math.floor(Date.now() / 1000)
  const payload: SessionPayload = {
    id: user.id,
    full_name: user.full_name || 'Team Member',
    role: user.role,
    ...(user.branch_id ? { branch_id: user.branch_id } : {}),
    iat: nowSec,
    exp: nowSec + SESSION_MAX_AGE_SEC,
  }
  const bodyB64 = bytesToBase64Url(encodeUtf8(JSON.stringify(payload)))
  const secret = getSigningSecret()
  if (!secret) {
    // Fallback only while JBMS_SESSION_SECRET / SUPABASE_SERVICE_ROLE_KEY is not yet added in Vercel.
    // Once set in env vars, full HMAC-SHA256 verification flips on automatically.
    return `v0.${bodyB64}`
  }
  const sig = await hmacSha256(secret, `v1.${bodyB64}`)
  return `v1.${bodyB64}.${sig}`
}

export async function verifySessionToken(rawCookie: string | undefined | null): Promise<SessionPayload | null> {
  if (!rawCookie) return null
  const secret = getSigningSecret()
  const decoded = (() => {
    try {
      return decodeURIComponent(rawCookie)
    } catch {
      return rawCookie
    }
  })()

  // Signed v1.<payloadB64>.<sig>
  if (decoded.startsWith('v1.')) {
    const parts = decoded.split('.')
    if (parts.length !== 3) return null
    const [, bodyB64, sig] = parts
    if (!secret) return null
    const expected = await hmacSha256(secret, `v1.${bodyB64}`)
    if (!timingSafeEqualStr(sig, expected)) return null
    try {
      const payload = JSON.parse(decodeUtf8(base64UrlToBytes(bodyB64))) as SessionPayload
      if (!payload?.id || !payload?.role) return null
      if (typeof payload.exp === 'number' && payload.exp < Math.floor(Date.now() / 1000)) return null
      return payload
    } catch {
      return null
    }
  }

  // Strictly reject unsigned / legacy cookies whenever a signing secret is configured!
  if (secret) {
    return null
  }

  // Temporary compatibility while Vercel secret is being added: v0.<payloadB64> only
  if (decoded.startsWith('v0.')) {
    try {
      const bodyB64 = decoded.slice(3)
      const payload = JSON.parse(decodeUtf8(base64UrlToBytes(bodyB64))) as SessionPayload
      if (!payload?.id || !payload?.role) return null
      if (typeof payload.exp === 'number' && payload.exp < Math.floor(Date.now() / 1000)) return null
      return payload
    } catch {
      return null
    }
  }

  return null
}

export { SESSION_COOKIE_NAME, SESSION_MAX_AGE_SEC }
