import { QueryBuilder, type QueryError } from '../../shared/query'

/** Like fetch, but losing the connection is explained in our own words. */
export async function reach(url: string, init?: RequestInit): Promise<Response> {
  try { return await fetch(url, init) }
  catch { throw new Error("We couldn't connect. Check your internet and try again.") }
}

/** Calls our own server. The session is a cookie, so the browser adds it. */
export async function api<T>(path: string, body?: unknown): Promise<T> {
  const res = await reach(`/api/${path}`, body === undefined ? undefined : {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const data = await res.json().catch(() => null)
  if (!res.ok || !data) throw Object.assign(new Error(data?.error ?? `Something went wrong (${res.status})`), { code: data?.code })
  return data as T
}

export interface AuthUser { id: string; email: string }
interface Session { user: AuthUser }

let session: Promise<Session | null> | null = null
const listeners = new Set<(s: Session | null) => void>()

function become(user: AuthUser | null) {
  const next = user ? { user } : null
  session = Promise.resolve(next)
  listeners.forEach(l => l(next))
}

export const auth = {
  /** Who's signed in. Asked once, then remembered until it changes. */
  getSession(): Promise<Session | null> {
    session ??= api<{ user: AuthUser | null }>('auth/session')
      .then(r => r.user ? { user: r.user } : null)
      .catch(() => { session = null; return null })
    return session
  },
  onChange(listener: (s: Session | null) => void) {
    listeners.add(listener)
    return () => { listeners.delete(listener) }
  },
  async signUp(input: { email: string; phone: string; password: string; display_name: string }) { become((await api<Session>('auth/signup', input)).user) },
  /** `login` is a phone number or an email. */
  async signIn(login: string, password: string) { become((await api<Session>('auth/signin', { login, password })).user) },
  /** Which extra ways to sign in are switched on. */
  options: () => api<{ codes: boolean; google: boolean; emails: boolean }>('auth/options').catch(() => ({ codes: false, google: false, emails: false })),
  /** Someone back from Google who still has a step to do. */
  googlePending: () => api<{ pending: { email: string; name: string } | null }>('auth/google/pending').then(r => r.pending).catch(() => null),
  async finishGoogle(input: { display_name: string; phone: string }) { become((await api<Session>('auth/google/finish', input)).user) },
  sendCode: (phone: string) => api('auth/send-code', { phone }),
  async signInWithCode(phone: string, code: string) { become((await api<Session>('auth/code', { phone, code })).user) },
  sendConfirmCode: (kind: 'phone' | 'email') => api('auth/confirm/send', { kind }),
  confirm: (kind: 'phone' | 'email', code: string) => api('auth/confirm', { kind, code }),
  async signOut() { await api('auth/signout', {}); become(null) },
  changeEmail: (email: string, password: string) => api('auth/email', { email, password }),
  forgotPassword: (login: string) => api('auth/forgot', { login }),
  async resetPassword(token: string, password: string) { become((await api<Session>('auth/reset', { token, password })).user) },
}

export const db = {
  from: (table: string) => new QueryBuilder(q => api('db', q), table),
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  async rpc(name: string, args: Record<string, unknown>): Promise<{ data: any; error: (Error & QueryError) | null }> {
    try { return { data: (await api<{ data: unknown }>(`rpc/${name}`, args)).data, error: null } }
    catch (err) { return { data: null, error: err as Error } }
  },
}
