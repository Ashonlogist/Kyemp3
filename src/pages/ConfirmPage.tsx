import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom'
import { auth } from '@/lib/db'
import { useAuth } from '@/contexts/AuthContext'
import { useUnconfirmed, type ContactKind } from '@/hooks/useUnconfirmed'
import { Wordmark } from '@/components/Logo'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

const LINK = 'min-h-11 text-[15px] font-medium underline underline-offset-4 disabled:opacity-50 disabled:no-underline'

/** One code for the phone, one for the email, then on to wherever they were going. */
export default function ConfirmPage() {
  const { profile, loading } = useAuth()
  const navigate = useNavigate()
  const { state } = useLocation() as { state: { next?: string } | null }
  const next = state?.next ?? '/profile'
  const waiting = useUnconfirmed(profile)
  const [skipped, setSkipped] = useState<ContactKind[]>([])

  // Reminder texts link here. App brings them back once they've signed in.
  if (!loading && !profile) sessionStorage.setItem('confirm-after-sign-in', '1')
  if (!loading && !profile) return <Navigate to="/auth" replace />
  if (!profile || !waiting) return null
  const left = waiting.filter(k => !skipped.includes(k))
  const kind = left[0]
  if (!kind) return <Navigate to={next} replace />

  return (
    <ConfirmOne
      key={kind} kind={kind} address={(kind === 'phone' ? profile.phone : profile.email)!}
      onLater={() => left.length > 1 ? setSkipped(s => [...s, kind]) : navigate(next, { replace: true })}
    />
  )
}

function ConfirmOne({ kind, address, onLater }: { kind: ContactKind; address: string; onLater: () => void }) {
  const { refreshProfile } = useAuth()
  const [code, setCode] = useState('')
  const [status, setStatus] = useState<'sending' | 'sent' | 'failed'>('sending')
  const [problem, setProblem] = useState('')
  const [checking, setChecking] = useState(false)
  const [wait, setWait] = useState(0)
  const started = useRef(false)

  const send = useCallback(async () => {
    setStatus('sending'); setProblem(''); setCode('')
    try {
      await auth.sendConfirmCode(kind)
      setStatus('sent'); setWait(45)
    } catch (err) {
      setStatus('failed'); setProblem(err instanceof Error ? err.message : "We couldn't send the code.")
    }
  }, [kind])

  useEffect(() => {
    if (started.current) return
    started.current = true
    void send()
  }, [send])

  useEffect(() => {
    if (wait <= 0) return
    const timer = setTimeout(() => setWait(w => w - 1), 1000)
    return () => clearTimeout(timer)
  }, [wait])

  async function check(typed: string) {
    setChecking(true); setProblem('')
    try {
      await auth.confirm(kind, typed)
      await refreshProfile()
    } catch (err) {
      setProblem(err instanceof Error ? err.message : 'That code is wrong or has expired')
      setCode(''); setChecking(false)
    }
  }

  function type(value: string) {
    const digits = value.replace(/\D/g, '').slice(0, 6)
    setCode(digits)
    if (digits.length === 6 && !checking) void check(digits)
  }

  return (
    <main className="mx-auto min-h-dvh w-full max-w-[440px] animate-slide-up bg-background px-5 pt-8 pb-8 sm:pt-20">
      <Link to="/" className="inline-block rounded-sm"><Wordmark className="h-[25px]" /></Link>
      <h1 className="mt-8 text-[clamp(38px,10vw,46px)] leading-none font-medium tracking-[-0.023em] text-balance">{kind === 'phone' ? 'Confirm your number' : 'Confirm your email'}</h1>
      <p role="status" className="mt-4 text-[17px] leading-relaxed">
        {{ sending: 'Sending a 6-digit code to ', sent: `We ${kind === 'phone' ? 'texted' : 'emailed'} a 6-digit code to `, failed: "The code didn't go to " }[status]}
        <strong className="font-semibold break-words">{address}</strong>.{status === 'sent' && kind === 'email' && ' Check spam too.'}
      </p>
      <form onSubmit={e => { e.preventDefault(); void check(code) }} className="mt-7 space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="confirm-code" className="text-[15px]">Code</Label>
          <Input
            id="confirm-code" value={code} onChange={e => type(e.target.value)} inputMode="numeric" autoComplete="one-time-code" autoFocus
            placeholder="000000" readOnly={checking} aria-invalid={!!problem} aria-describedby={problem ? 'confirm-problem' : undefined}
            className="h-14 text-center text-2xl tracking-[.3em] tabular-nums"
          />
        </div>
        {problem && <p id="confirm-problem" role="alert" className="text-[15px] text-brand-text">{problem}</p>}
        <Button type="submit" size="xl" className="w-full" disabled={checking || code.length !== 6}>{checking ? 'One moment…' : 'Confirm'}</Button>
      </form>
      <div className="mt-3 flex flex-wrap gap-x-6">
        <button type="button" className={LINK} disabled={status === 'sending' || wait > 0} onClick={() => void send()}>{wait > 0 ? `Send again in ${wait}s` : 'Send again'}</button>
        <Link to="/profile" className={`${LINK} flex items-center`}>{kind === 'phone' ? 'Wrong number?' : 'Wrong email?'}</Link>
        <button type="button" className={LINK} onClick={onLater}>Later</button>
      </div>
    </main>
  )
}
