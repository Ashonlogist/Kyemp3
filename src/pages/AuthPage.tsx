import React, { useEffect, useState } from 'react'
import { useNavigate, Link } from 'react-router-dom'
import { Mail, ArrowRight, Eye, EyeOff, User, Phone, Check } from 'lucide-react'
import { auth, db } from '@/lib/db'
import { Wordmark } from '@/components/Logo'
import { SlidingPill } from '@/components/motion'
import { useAuth } from '@/contexts/AuthContext'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog'
import { ScrollArea } from '@/components/ui/scroll-area'
import { TermsContent } from '@/components/TermsContent'
import { TERMS_META } from '@/content/terms'
import { toast } from 'sonner'

type AuthMode = 'signin' | 'signup' | 'forgot' | 'code'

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
  const [agreeToTerms, setAgreeToTerms] = useState(false)
  const [resetSent, setResetSent] = useState(false)
  const [termsOpen, setTermsOpen] = useState(false)
  const [canText, setCanText] = useState(false)
  const [codeSent, setCodeSent] = useState(false)
  const [code, setCode] = useState('')

  useEffect(() => { void auth.canTextCodes().then(setCanText) }, [])

  async function handleSendCode(e?: React.FormEvent) {
    e?.preventDefault()
    setLoading(true)
    try {
      await auth.sendCode(login)
      setCode('')
      setCodeSent(true)
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Could not send the code')
    } finally {
      setLoading(false)
    }
  }

  async function handleSignUp(e: React.FormEvent) {
    e.preventDefault()
    if (!displayName.trim()) { toast.error('Please enter your name'); return }
    if (!phone.trim()) { toast.error('Please enter your phone number'); return }
    if (!email.trim()) { toast.error('Please enter your email'); return }
    if (password.length < 8) { toast.error('Password must be at least 8 characters'); return }
    if (!agreeToTerms) { toast.error('Please read and accept the Terms & Conditions'); return }
    setLoading(true)
    try {
      await auth.signUp({ email, password, display_name: displayName, phone })
      await refreshProfile()
      toast.success('Welcome to Kyempɛ!')
      navigate('/')
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Sign up failed')
    } finally {
      setLoading(false)
    }
  }

  async function handleForgot(e: React.FormEvent) {
    e.preventDefault()
    setLoading(true)
    try {
      await auth.forgotPassword(login)
      setResetSent(true)
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Could not send the link')
    } finally {
      setLoading(false)
    }
  }

  function handleSignIn(e: React.FormEvent) {
    e.preventDefault()
    if (!login.trim() || !password) { toast.error('Enter your phone number or email and password'); return }
    void enter(() => auth.signIn(login, password))
  }

  function handleCode(e: React.FormEvent) {
    e.preventDefault()
    void enter(() => auth.signInWithCode(login, code))
  }

  async function enter(signIn: () => Promise<void>) {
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
      toast.error(err instanceof Error ? err.message : 'Sign in failed')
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
        <div className="w-full max-w-sm space-y-8">

          {/* Mobile logo */}
          <Link to="/" className="inline-block rounded-sm lg:hidden"><Wordmark className="h-[25px]" /></Link>
          <h1 key={`${mode}${codeSent}`} className="animate-slide-up text-[46px] leading-none font-medium tracking-[-0.023em]">{{ signup: 'Join Kyempɛ', signin: 'Welcome back', forgot: 'Reset your password', code: codeSent ? 'Enter your code' : 'Sign in with a code' }[mode]}</h1>

          {/* Mode indicator */}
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

          {/* ── Sign Up ── */}
          {mode === 'signup' && (
            <form onSubmit={handleSignUp} className="space-y-4">
              <div className="space-y-1.5 animate-slide-up">
                <Label htmlFor="name" className="text-[15px]">Your name</Label>
                <div className="relative">
                  <User className="absolute left-3.5 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
                  <Input
                    id="name"
                    type="text"
                    placeholder="e.g. Kofi Acheampong"
                    value={displayName}
                    onChange={e => setDisplayName(e.target.value)}
                    className="pl-10 h-11 bg-muted/50 border-muted-foreground/20 focus:border-primary/50 focus:ring-2 focus:ring-primary/10 transition-all"
                    required
                  />
                </div>
              </div>

              <div className="space-y-1.5 animate-slide-up stagger-1">
                <Label htmlFor="signup-phone" className="text-[15px]">Phone number</Label>
                <div className="flex">
                  <span className="inline-flex items-center px-3 rounded-l-lg border border-r-0 border-muted-foreground/20 bg-muted/70 text-sm text-muted-foreground h-11 shrink-0">
                    🇬🇭 +233
                  </span>
                  <Input
                    id="signup-phone"
                    type="tel"
                    placeholder="0244 000 000"
                    value={phone}
                    onChange={e => setPhone(e.target.value)}
                    className="rounded-l-none h-11 bg-muted/50 border-muted-foreground/20 focus:border-primary/50 focus:ring-2 focus:ring-primary/10 transition-all"
                    required
                  />
                </div>
              </div>

              <div className="space-y-1.5 animate-slide-up stagger-2">
                <Label htmlFor="signup-email" className="text-[15px]">Email</Label>
                <div className="relative">
                  <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
                  <Input
                    id="signup-email"
                    type="email"
                    placeholder="you@example.com"
                    value={email}
                    onChange={e => setEmail(e.target.value)}
                    className="pl-10 h-11 bg-muted/50 border-muted-foreground/20 focus:border-primary/50 focus:ring-2 focus:ring-primary/10 transition-all"
                    required
                  />
                </div>
              </div>

              <div className="space-y-1.5 animate-slide-up stagger-3">
                <Label htmlFor="signup-password" className="text-[15px]">Password</Label>
                <div className="relative">
                  <Input
                    id="signup-password"
                    type={showPassword ? 'text' : 'password'}
                    placeholder="At least 8 characters"
                    value={password}
                    onChange={e => setPassword(e.target.value)}
                    className="h-11 pr-11 bg-muted/50 border-muted-foreground/20 focus:border-primary/50 focus:ring-2 focus:ring-primary/10 transition-all"
                    required
                    autoComplete="new-password"
                  />
                  <button
                    type="button"
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
                    onClick={() => setShowPassword(s => !s)}
                    tabIndex={-1}
                  >
                    {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                  </button>
                </div>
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

              <Button
                type="submit"
                size="lg"
                className="w-full h-12 relative overflow-hidden bg-primary hover:bg-primary/90 font-bold text-base animate-slide-up stagger-4"
                disabled={loading || !agreeToTerms}
              >
                {loading ? (
                  <div className="flex items-center gap-2">
                    <div className="size-4 rounded-full border-2 border-primary-foreground/30 border-t-primary-foreground animate-spin" />
                    Creating account…
                  </div>
                ) : (
                  <>
                    Create account
                    <ArrowRight className="size-4 ml-1" />
                  </>
                )}
              </Button>
            </form>
          )}

          {/* ── Sign In ── */}
          {mode === 'signin' && (
            <form onSubmit={handleSignIn} className="space-y-4">
              <div className="space-y-1.5 animate-slide-up">
                <Label htmlFor="signin-login" className="text-[15px]">Phone number or email</Label>
                <div className="flex">
                  <span className="inline-flex items-center px-3 rounded-l-lg border border-r-0 border-muted-foreground/20 bg-muted/70 text-sm text-muted-foreground h-11 shrink-0">
                    🇬🇭
                  </span>
                  <Input
                    id="signin-login"
                    type="text"
                    placeholder="0244 000 000 or you@example.com"
                    value={login}
                    onChange={e => setLogin(e.target.value)}
                    className="rounded-l-none h-11 bg-muted/50 border-muted-foreground/20 focus:border-primary/50 focus:ring-2 focus:ring-primary/10 transition-all"
                    required
                  />
                </div>
                <p className="text-xs text-muted-foreground">Use the phone number or email you signed up with.</p>
              </div>

              <div className="space-y-1.5 animate-slide-up stagger-1">
                <Label htmlFor="signin-password" className="text-[15px]">Password</Label>
                <div className="relative">
                  <Input
                    id="signin-password"
                    type={showPassword ? 'text' : 'password'}
                    placeholder="••••••••"
                    value={password}
                    onChange={e => setPassword(e.target.value)}
                    className="h-11 pr-11 bg-muted/50 border-muted-foreground/20 focus:border-primary/50 focus:ring-2 focus:ring-primary/10 transition-all"
                    required
                    autoComplete="current-password"
                  />
                  <button
                    type="button"
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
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
                {canText && (
                  <button type="button" onClick={() => { setCodeSent(false); if (login.includes('@')) setLogin(''); setMode('code') }} className="min-h-11 text-[15px] font-medium underline underline-offset-4">
                    Text me a code instead
                  </button>
                )}
              </div>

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
                <Input id="code" value={code} onChange={e => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" autoComplete="one-time-code"
                  placeholder="000000" autoFocus className="h-11 bg-muted/50 border-muted-foreground/20 tabular-nums" required />
              </div>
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
                <Input id="code-phone" type="tel" autoComplete="tel" value={login} onChange={e => setLogin(e.target.value)} placeholder="0244 000 000"
                  className="h-11 bg-muted/50 border-muted-foreground/20" required />
              </div>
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
                <Input id="forgot-login" value={login} onChange={e => setLogin(e.target.value)} placeholder="0244 000 000 or you@example.com"
                  className="h-11 bg-muted/50 border-muted-foreground/20" required />
              </div>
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
