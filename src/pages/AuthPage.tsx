import React, { useEffect, useState } from 'react'
import { useLocation, useNavigate, useSearchParams, Link } from 'react-router-dom'
import { Mail, ArrowLeft, ArrowRight, Eye, EyeOff, Phone, Check } from 'lucide-react'
import { ghanaPhone } from '../../shared/phone'
import { firstName } from '@/lib/pools'
import { cn } from '@/lib/utils'
import { auth, db } from '@/lib/db'
import { Wordmark } from '@/components/Logo'
import { SlidingPill } from '@/components/motion'
import { useAuth } from '@/contexts/AuthContext'
import { Button } from '@/components/ui/button'
import { FormProblem } from '@/components/ui/form-problem'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog'
import { ScrollArea } from '@/components/ui/scroll-area'
import { TermsContent } from '@/components/TermsContent'
import { TERMS_META } from '@/content/terms'
import { toast } from 'sonner'

/** Joining, one thing at a time. Google has the first two answers already. */
type Step = 'login' | 'name' | 'phone'
const STEPS: Step[] = ['login', 'name', 'phone']
const FIELD = 'h-14 px-5 text-lg'

const longEnough = (v: string) => v.length < 8 ? 'Use at least 8 characters.' : null
const realPhone = (v: string) => ghanaPhone(v) ? null : 'Enter a Ghanaian number, like 0244 000 000.'
const phoneOrEmail = (v: string) => v.includes('@') || ghanaPhone(v) ? null : 'Enter your full phone number or email.'

type AuthMode = 'signin' | 'signup' | 'forgot' | 'code'

function GoogleButton() {
  return (
    <div className="space-y-5">
      <a href="/api/auth/google" className="flex h-12 w-full items-center justify-center gap-3 rounded-full border border-[#747775] bg-white text-[15px] font-medium text-[#1F1F1F] transition-[background-color,scale] duration-200 hover:bg-[#F6F6F6] active:scale-[.97]">
        <svg aria-hidden="true" viewBox="0 0 48 48" className="size-5">
          <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
          <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
          <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
          <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
        </svg>
        Continue with Google
      </a>
      <div className="flex items-center gap-3 text-sm text-muted-foreground"><span className="h-px flex-1 bg-border" />or<span className="h-px flex-1 bg-border" /></div>
    </div>
  )
}

export default function AuthPage() {
  const navigate = useNavigate()
  const { refreshProfile } = useAuth()
  const [mode, setMode] = useState<AuthMode>('signup')
  const [phone, setPhone] = useState('')
  const [login, setLogin] = useState('')
  const [password, setPassword] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [email, setEmail] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [loading, setLoading] = useState(false)
  // Shown under the field it's about, or above the button.
  const [problem, setProblem] = useState<{ text: string; about?: 'email' | 'phone' | 'password' | 'code' } | null>(null)
  const [agreeToTerms, setAgreeToTerms] = useState(false)
  const [resetSent, setResetSent] = useState(false)
  const [termsOpen, setTermsOpen] = useState(false)
  const [options, setOptions] = useState({ codes: false, google: false, emails: false })
  const [params, setParams] = useSearchParams()
  // Back from Google: `finish` is someone new, `connect` already has an account.
  const [google, setGoogle] = useState<{ step: 'finish' | 'connect'; email: string; name: string } | null>(null)
  const [codeSent, setCodeSent] = useState(false)
  const [code, setCode] = useState('')

  useEffect(() => { void auth.options().then(setOptions) }, [])
  useEffect(() => setProblem(null), [mode])

  const cameBack = params.get('google')
  useEffect(() => {
    if (!cameBack) return
    void (async () => {
      const who = cameBack === 'failed' ? null : await auth.googlePending()
      if (!who) setProblem({ text: "Google sign-in didn't work. Please try again." })
      else if (cameBack === 'connect') { setMode('signin'); setLogin(who.email); setGoogle({ step: 'connect', email: who.email, name: who.name }) }
      else { setMode('signup'); setDisplayName(who.name); setGoogle({ step: 'finish', email: who.email, name: who.name.trim() }) }
      setParams({}, { replace: true })
    })()
  }, [cameBack, setParams])

  const finishing = mode === 'signup' && google?.step === 'finish'

  // Kept in the browser's history, so the phone's Back button goes back one step.
  const { state } = useLocation() as { state: { step?: Step } | null }
  const wanted = state?.step ?? (finishing && google.name ? 'phone' : finishing ? 'name' : 'login')
  // A reload empties the form, so start over instead of showing a later step.
  const started = finishing || (email.trim() && password.length >= 8)
  const step: Step = !started ? 'login' : wanted === 'phone' && !displayName.trim() ? 'name' : wanted === 'login' && finishing ? 'phone' : wanted
  const partway = mode === 'signup' && step !== 'login'
  const under = (field: string) => problem?.about === field ? problem.text : undefined
  const above = <FormProblem>{problem?.about ? null : problem?.text}</FormProblem>
  const failed = (err: unknown, otherwise: string) => err instanceof Error ? err.message : otherwise
  const goTo = (to: Step) => navigate('/auth', { state: { step: to } })

  async function handleSendCode(e?: React.FormEvent) {
    e?.preventDefault()
    setProblem(null)
    setLoading(true)
    try {
      await auth.sendCode(login)
      setCode('')
      setCodeSent(true)
    } catch (err: unknown) {
      setProblem({ text: failed(err, 'Could not send the code') })
    } finally {
      setLoading(false)
    }
  }

  function handleStep(e: React.FormEvent) {
    e.preventDefault()
    if (step === 'login') goTo('name')
    else if (step === 'name') goTo('phone')
    else void signUp()
  }

  async function signUp() {
    if (!agreeToTerms) { setProblem({ text: 'Please read and accept the terms.' }); return }
    setProblem(null)
    setLoading(true)
    try {
      if (finishing) await auth.finishGoogle({ display_name: displayName, phone })
      else await auth.signUp({ email, password, display_name: displayName, phone })
      await refreshProfile()
      // Google has checked the email already.
      if (options.codes || (options.emails && !finishing)) navigate('/confirm', { replace: true, state: { next: '/' } })
      else { toast.success('Welcome to Kyempɛ!'); navigate('/', { replace: true }) }
    } catch (err: unknown) {
      const text = failed(err, 'Sign up failed')
      const [email, phone] = [/email/i.test(text), /phone/i.test(text)]
      setProblem({ text, about: email === phone ? undefined : email ? 'email' : 'phone' })
      if (!finishing && email && !phone) goTo('login')
    } finally {
      setLoading(false)
    }
  }

  async function handleForgot(e: React.FormEvent) {
    e.preventDefault()
    setProblem(null)
    setLoading(true)
    try {
      await auth.forgotPassword(login)
      setResetSent(true)
    } catch (err: unknown) {
      setProblem({ text: failed(err, 'Could not send the link') })
    } finally {
      setLoading(false)
    }
  }

  function handleSignIn(e: React.FormEvent) {
    e.preventDefault()
    void enter(() => auth.signIn(login, password))
  }

  function handleCode(e: React.FormEvent) {
    e.preventDefault()
    void enter(() => auth.signInWithCode(login, code))
  }

  async function enter(signIn: () => Promise<void>) {
    setProblem(null)
    setLoading(true)
    try {
      await signIn()
      await refreshProfile()

      const session = await auth.getSession()
      const uid = session?.user?.id
      let role: string | null = null
      if (uid) {
        const { data: prof } = await db
          .from('profiles')
          .select('role')
          .eq('id', uid)
          .maybeSingle()
        role = (prof as { role?: string } | null)?.role ?? null
      }

      toast.success('Welcome back!')
      navigate(role === 'staff' ? '/staff' : role === 'admin' ? '/admin' : '/')
    } catch (err: unknown) {
      const text = failed(err, 'Sign in failed')
      setProblem({ text, about: /^Wrong/.test(text) ? 'password' : /^That code/.test(text) ? 'code' : undefined })
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="min-h-screen grid lg:grid-cols-2">

      {/* ── Left: Visual Panel ──────────────────────────────────── */}
      <div className="relative m-4 hidden overflow-hidden rounded-[36px] bg-black text-white lg:block">
        <img src="/img/hero-chairs.jpg" alt="" className="absolute inset-0 size-full object-cover object-[88%_100%]" />
        <div className="absolute inset-x-0 top-0 h-3/5 bg-linear-to-b from-black to-transparent" />
        <div className="relative flex h-full flex-col p-10">
          <Link to="/" className="self-start rounded-sm"><Wordmark className="h-[25px]" /></Link>
          <h2 className="mt-14 text-[clamp(48px,5.4vw,84px)] leading-[.94] font-medium tracking-[-0.025em]">Buy one at the<br />price of fifty.</h2>
          <ul className="mt-auto space-y-1 border-t border-white/20 pt-5 text-[#E4E4E8]">
            <li>Money held in escrow until the pool fills</li>
            <li>Refunded if it doesn't</li>
          </ul>
        </div>
      </div>

      {/* ── Right: Auth Form ────────────────────────────────────── */}
      <div className="flex items-center justify-center min-h-screen lg:min-h-0 p-5 sm:p-10 max-lg:items-start max-lg:pt-8 bg-background">
        <div className="w-full max-w-sm space-y-8" onInput={() => setProblem(null)}>

          {/* Mobile logo */}
          <Link to="/" className="inline-block rounded-sm lg:hidden"><Wordmark className="h-[25px]" /></Link>
          {partway && !finishing && (
            <div className="flex items-center justify-between">
              <button type="button" onClick={() => navigate(-1)} className="-ml-2 flex min-h-11 items-center gap-1.5 px-2 text-[15px] font-medium"><ArrowLeft className="size-4" />Back</button>
              <div role="img" aria-label={`Step ${STEPS.indexOf(step) + 1} of 3`} className="flex gap-1.5">
                {STEPS.map((x, i) => <span key={x} className={cn('h-2 rounded-full transition-[width,background-color] duration-300', x === step ? 'w-7 bg-brand' : i < STEPS.indexOf(step) ? 'w-2 bg-brand' : 'w-2 bg-border')} />)}
              </div>
            </div>
          )}
          <h1 key={`${mode}${codeSent}${step}`} className="animate-slide-up text-[46px] leading-none font-medium tracking-[-0.023em] text-balance">{{ signup: { login: 'Join Kyempɛ', name: "What's your name?", phone: finishing ? `Hi ${firstName(displayName, 'there')}. What's your number?` : "What's your number?" }[step], signin: 'Welcome back', forgot: 'Reset your password', code: codeSent ? 'Enter your code' : 'Sign in with a code' }[mode]}</h1>

          {/* Mode indicator */}
          {!partway && (
          <div className="relative bg-muted rounded-full p-1 flex">
            <SlidingPill />
            {(['signup', 'signin'] as const).map(m => {
              const isActive = mode === m
              const labels = { signup: 'Create account', signin: 'Sign in' }
              return (
                <button
                  key={m}
                  type="button"
                  aria-pressed={isActive}
                  onClick={() => setMode(m)}
                  className={`relative flex-1 min-h-11 rounded-full text-[15px] font-medium transition-colors duration-300 cursor-pointer ${
                    isActive
                      ? 'text-primary-foreground'
                      : 'hover:bg-accent'
                  }`}
                >
                  {labels[m]}
                </button>
              )
            })}
          </div>
          )}

          {options.google && !google && !partway && (mode === 'signup' || mode === 'signin') && <GoogleButton />}
          {mode === 'signin' && google?.step === 'connect' && (
            <p role="status" className="leading-relaxed">You already have an account with {google.email}. Enter its password once to connect Google. If you've forgotten it, reset it below.</p>
          )}

          {/* ── Create an account, one step at a time ── */}
          {mode === 'signup' && (
            <form key={step} onSubmit={handleStep} className="animate-slide-up space-y-5">
              {step === 'login' && <>
                <div className="space-y-1.5">
                  <Label htmlFor="signup-email" className="text-[15px]">Email</Label>
                  <Input problem={under('email')} id="signup-email" type="email" autoComplete="email" placeholder="you@example.com" value={email} onChange={e => setEmail(e.target.value)} className={FIELD} required />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="signup-password" className="text-[15px]">Password</Label>
                  <div className="relative">
                    <Input id="signup-password" type={showPassword ? 'text' : 'password'} autoComplete="new-password" placeholder="At least 8 characters" value={password} onChange={e => setPassword(e.target.value)} check={longEnough} className={cn(FIELD, 'pr-12')} required />
                  <button
                    type="button"
                    className="absolute right-4 top-7 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
                    onClick={() => setShowPassword(s => !s)}
                    tabIndex={-1}
                  >
                    {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                  </button>
                  </div>
                </div>
              </>}

              {step === 'name' && (
                <div className="space-y-1.5">
                  <Label htmlFor="name" className="text-[15px]">Your name</Label>
                  <Input id="name" autoComplete="name" autoFocus placeholder="e.g. Kofi Acheampong" value={displayName} onChange={e => setDisplayName(e.target.value)} className={FIELD} required />
                </div>
              )}

              {step === 'phone' && <>
                <p className="text-[17px] leading-relaxed">We use it for your orders and MoMo.</p>
                <div className="space-y-1.5">
                  <Label htmlFor="signup-phone" className="text-[15px]">Phone number</Label>
                  <Input problem={under('phone')} id="signup-phone" type="tel" autoComplete="tel" autoFocus placeholder="0244 000 000" value={phone} onChange={e => setPhone(e.target.value)} check={realPhone} className={FIELD} required />
                </div>
                <div className="animate-slide-up stagger-4">
                  <div className="flex items-start gap-3 rounded-lg border border-muted-foreground/20 bg-muted/40 p-3 transition-colors hover:border-primary/40 hover:bg-muted/70">
                    <button
                      type="button"
                      role="checkbox"
                      aria-checked={agreeToTerms}
                      aria-label="Accept terms and conditions"
                      onClick={() => setAgreeToTerms(a => !a)}
                      className={`mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-md border transition-all ${
                        agreeToTerms
                          ? 'border-primary bg-primary text-primary-foreground'
                          : 'border-muted-foreground/40 bg-background'
                      }`}
                    >
                      {agreeToTerms && <Check className="size-3.5" strokeWidth={3} />}
                    </button>
                    <p className="text-xs leading-relaxed text-muted-foreground">
                      I am 18 or older and I have read and agree to the{' '}
                      <button
                        type="button"
                        onClick={() => setTermsOpen(true)}
                        className="font-semibold text-primary underline-offset-2 hover:underline"
                      >
                        Kyempɛ terms
                      </button>{' '}
                      (a full copy is always available on the{' '}
                      <Link to="/terms" className="font-semibold text-primary underline-offset-2 hover:underline">
                        Terms page
                      </Link>
                      ).
                    </p>
                  </div>
                </div>
              </>}

              {above}
              <Button type="submit" size="xl" className="w-full" disabled={loading || (step === 'phone' && !agreeToTerms)}>
                {loading ? 'Creating account…' : step === 'phone' ? 'Create account' : <>Continue<ArrowRight className="size-4" /></>}
              </Button>

              {finishing && (
                <p className="text-[15px] leading-relaxed text-muted-foreground">
                  Joining with <span className="break-words text-foreground">{google.email}</span>.{' '}
                  <button type="button" onClick={() => { setGoogle(null); setDisplayName(''); navigate('/auth', { replace: true }) }} className="font-medium text-foreground underline underline-offset-4">Use another account</button>
                </p>
              )}
            </form>
          )}

          {/* ── Sign In ── */}
          {mode === 'signin' && (
            <form onSubmit={handleSignIn} className="space-y-4">
              <div className="space-y-1.5 animate-slide-up">
                <Label htmlFor="signin-login" className="text-[15px]">Phone number or email</Label>
                <Input id="signin-login" autoComplete="username" placeholder="0244 000 000 or you@example.com" value={login} onChange={e => setLogin(e.target.value)} check={phoneOrEmail} className={FIELD} required />
                <p className="text-xs text-muted-foreground">Use the phone number or email you signed up with.</p>
              </div>

              <div className="space-y-1.5 animate-slide-up stagger-1">
                <Label htmlFor="signin-password" className="text-[15px]">Password</Label>
                <div className="relative">
                  <Input
                    id="signin-password"
                    problem={under('password')}
                    type={showPassword ? 'text' : 'password'}
                    placeholder="Your password"
                    value={password}
                    onChange={e => setPassword(e.target.value)}
                    className={cn(FIELD, 'pr-12')}
                    required
                    autoComplete="current-password"
                  />
                  <button
                    type="button"
                    className="absolute right-4 top-7 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
                    onClick={() => setShowPassword(s => !s)}
                    tabIndex={-1}
                  >
                    {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap gap-x-6">
                <button type="button" onClick={() => { setResetSent(false); setMode('forgot') }} className="min-h-11 text-[15px] font-medium underline underline-offset-4">
                  Forgot your password?
                </button>
                {options.codes && (
                  <button type="button" onClick={() => { setCodeSent(false); if (login.includes('@')) setLogin(''); setMode('code') }} className="min-h-11 text-[15px] font-medium underline underline-offset-4">
                    Text me a code instead
                  </button>
                )}
              </div>

              {above}
              <Button
                type="submit"
                size="lg"
                className="w-full h-12 relative overflow-hidden bg-primary hover:bg-primary/90 font-bold text-base animate-slide-up stagger-2"
                disabled={loading}
              >
                {loading ? (
                  <div className="flex items-center gap-2">
                    <div className="size-4 rounded-full border-2 border-primary-foreground/30 border-t-primary-foreground animate-spin" />
                    Signing in…
                  </div>
                ) : (
                  <>
                    <Phone className="size-4" />
                    Sign In
                    <ArrowRight className="size-4 ml-1" />
                  </>
                )}
              </Button>
            </form>
          )}

          {/* ── Sign in with a texted code ── */}
          {mode === 'code' && (codeSent ? (
            <form onSubmit={handleCode} className="animate-slide-up space-y-4">
              <p role="status" className="leading-relaxed">If {login} has an account, we've texted it a 6-digit code. It works for 10 minutes.</p>
              <div className="space-y-1.5">
                <Label htmlFor="code" className="text-[15px]">Code</Label>
                <Input problem={under('code')} id="code" value={code} onChange={e => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" autoComplete="one-time-code"
                  placeholder="000000" autoFocus className="h-11 bg-muted/50 border-muted-foreground/20 tabular-nums" required />
              </div>
              {above}
              <Button type="submit" size="lg" className="w-full h-12 font-bold text-base" disabled={loading || code.length !== 6}>
                {loading ? 'One moment…' : 'Sign in'}
              </Button>
              <div className="flex flex-wrap gap-x-6">
                <button type="button" disabled={loading} onClick={() => void handleSendCode()} className="min-h-11 text-[15px] font-medium underline underline-offset-4">Send a new code</button>
                <button type="button" onClick={() => setCodeSent(false)} className="min-h-11 text-[15px] font-medium underline underline-offset-4">Change number</button>
              </div>
            </form>
          ) : (
            <form onSubmit={handleSendCode} className="animate-slide-up space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="code-phone" className="text-[15px]">Phone number</Label>
                <Input id="code-phone" check={realPhone} type="tel" autoComplete="tel" value={login} onChange={e => setLogin(e.target.value)} placeholder="0244 000 000"
                  className="h-11 bg-muted/50 border-muted-foreground/20" required />
              </div>
              {above}
              <Button type="submit" size="lg" className="w-full h-12 font-bold text-base" disabled={loading}>
                {loading ? 'Sending…' : 'Text me a code'}
              </Button>
            </form>
          ))}

          {/* ── Forgotten password ── */}
          {mode === 'forgot' && (resetSent ? (
            <p role="status" className="leading-relaxed">
              If that account exists, we've emailed it a link to choose a new password. It works for the next hour.
            </p>
          ) : (
            <form onSubmit={handleForgot} className="animate-slide-up space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="forgot-login" className="text-[15px]">Phone number or email</Label>
                <Input id="forgot-login" check={phoneOrEmail} value={login} onChange={e => setLogin(e.target.value)} placeholder="0244 000 000 or you@example.com"
                  className="h-11 bg-muted/50 border-muted-foreground/20" required />
              </div>
              {above}
              <Button type="submit" size="lg" className="w-full h-12 font-bold text-base" disabled={loading}>
                {loading ? 'Sending…' : 'Email me a link'}
              </Button>
            </form>
          ))}

          <p className="text-xs text-center text-muted-foreground">
            By continuing you agree to our{' '}
            <button type="button" onClick={() => setTermsOpen(true)} className="font-medium text-primary underline-offset-2 hover:underline">
              Terms of Service
            </button>{' '}
            and{' '}
            <Link to="/terms" className="font-medium text-primary underline-offset-2 hover:underline">
              Privacy Policy
            </Link>
            .
          </p>
        </div>
      </div>

      <Dialog open={termsOpen} onOpenChange={setTermsOpen}>
        <DialogContent className="max-w-2xl h-[85vh] p-0 flex flex-col gap-0">
          <DialogHeader className="px-6 pr-12 pt-6 pb-3 border-b shrink-0 text-left">
            <DialogTitle className="text-base">{TERMS_META.title}</DialogTitle>
            <DialogDescription className="text-xs">
              Version {TERMS_META.version} · Last updated {TERMS_META.lastUpdated} · Operator: {TERMS_META.operator}
            </DialogDescription>
          </DialogHeader>
          <ScrollArea className="flex-1 min-h-0">
            <TermsContent className="px-6 py-5" />
          </ScrollArea>
        </DialogContent>
      </Dialog>
    </div>
  )
}
