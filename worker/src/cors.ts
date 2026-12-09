import { isLocalAuthHost, resolveAuthBaseURL } from './authUrl.ts'
import type { Env } from './env.ts'

export const API_SECURITY = {
  'Strict-Transport-Security': 'max-age=63072000; includeSubDomains; preload',
  'X-Content-Type-Options': 'nosniff',
}

export const API_CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization, content-type, cookie, range, x-dayspring-token',
  'Access-Control-Expose-Headers': 'accept-ranges, content-length, content-range',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
  ...API_SECURITY,
}

const AUTH_CORS_ALLOW = {
  'Access-Control-Allow-Headers':
    'authorization, content-type, cookie, x-dayspring-token',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Credentials': 'true',
  Vary: 'Origin',
} as const

/**
 * The Tauri webview's origin on iOS and macOS. The native apps call
 * /api/auth/* cross-origin from here; without it in the allowlist WebKit
 * rejects the preflight and every native sign-in fails with "Load failed".
 * A web page cannot claim this origin.
 */
export const NATIVE_APP_ORIGINS = ['tauri://localhost'] as const

/** Web origins a browser sign-in may return to (never the native scheme). */
export function webAuthOrigins(env: Env): string[] {
  return trustedAuthOrigins(env).filter((o) => !(NATIVE_APP_ORIGINS as readonly string[]).includes(o))
}

/** The production web app is still reached through this Vercel proxy. */
export const WEB_PROXY_ORIGIN = 'https://dayspring-eosin.vercel.app'

export function trustedAuthOrigins(env: Env): string[] {
  const base = resolveAuthBaseURL(env)
  if (!isLocalAuthHost(base)) return [base, WEB_PROXY_ORIGIN, ...NATIVE_APP_ORIGINS]
  return [...new Set([
    base,
    ...NATIVE_APP_ORIGINS,
    'http://localhost:5173',
    'http://localhost:5180',
    'http://localhost:8787',
    'http://127.0.0.1:5173',
    'http://127.0.0.1:5180',
    'http://127.0.0.1:8787',
    'http://[::1]:5173',
    'http://[::1]:5180',
    'http://[::1]:8787',
  ])]
}

function credentialedCors(origin: string): Record<string, string> {
  return {
    'Access-Control-Allow-Origin': origin,
    ...AUTH_CORS_ALLOW,
    ...API_SECURITY,
  }
}

/** Credentialed auth: echo an allowlisted Origin. Never ACAO * + credentials. */
export function authCors(origin: string | null | undefined, env: Env): Record<string, string> {
  const allowed = trustedAuthOrigins(env)
  const echoed = origin && allowed.includes(origin) ? origin : allowed[0]
  return credentialedCors(echoed)
}

/** JSON 500 when auth config throws. Echo ACAO+credentials only for loopback Origins. */
export function authConfigErrorResponse(
  origin: string | null | undefined,
  err: unknown,
): Response {
  const message = err instanceof Error ? err.message : String(err)
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...API_SECURITY,
  }
  if (origin && isLocalAuthHost(origin)) {
    Object.assign(headers, credentialedCors(origin))
  }
  return new Response(JSON.stringify({ error: message }), { status: 500, headers })
}

export function beginAuthCors(
  origin: string | null | undefined,
  env: Env,
): { ok: true; cors: Record<string, string> } | { ok: false; response: Response } {
  try {
    return { ok: true, cors: authCors(origin, env) }
  } catch (err) {
    return { ok: false, response: authConfigErrorResponse(origin, err) }
  }
}

export function json(
  body: unknown,
  status = 200,
  extra: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...API_SECURITY, ...extra },
  })
}
