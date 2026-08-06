import React, { useState } from 'react'
import { useNavigate, Link } from 'react-router-dom'
import { Mail, ArrowRight, Eye, EyeOff, User, Sparkles, ShieldCheck, TrendingUp, Users, Phone, Check } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/contexts/AuthContext'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog'
import { ScrollArea } from '@/components/ui/scroll-area'
import { TermsContent } from '@/components/TermsContent'
import { TERMS_META } from '@/content/terms'
import { toast } from 'sonner'

type AuthMode = 'signin' | 'signup'

const TRUST_BADGES = [
  { icon: ShieldCheck, text: 'Escrow protected payments' },
  { icon: TrendingUp, text: 'Bulk pricing unlocked' },
  { icon: Users, text: '100% automatic refunds' },
]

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
  const [termsOpen, setTermsOpen] = useState(false)

  const formattedPhone = '+233' + phone.replace(/\D/g, '').replace(/^0/, '')

  async function handleSignUp(e: React.FormEvent) {
    e.preventDefault()
    if (!displayName.trim()) { toast.error('Please enter your name'); return }
    if (!phone.trim()) { toast.error('Please enter your phone number'); return }
    if (!email.trim()) { toast.error('Please enter your email'); return }
    if (password.length < 8) { toast.error('Password must be at least 8 characters'); return }
    if (!agreeToTerms) { toast.error('Please read and accept the Terms & Conditions'); return }
    setLoading(true)
    try {
      const { data, error } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: {
          data: {
            display_name: displayName.trim(),
            phone: formattedPhone,
          },
        },
      })
      if (error) throw error

      if (!data.session) {
        toast.info('Account created! Check your email to confirm, then sign in.')
        return
      }

      if (data.user) {
        await supabase.from('profiles').upsert({
          id: data.user.id,
          display_name: displayName.trim(),
          email: email.trim(),
          phone: formattedPhone,
          role: 'member',
        })
      }

      await refreshProfile()
      toast.success('Welcome to Kyemp3!')
      navigate('/')
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Sign up failed'
      toast.error(msg.includes('already registered') ? 'That email is already in use.' : msg)
    } finally {
      setLoading(false)
    }
  }

  async function handleSignIn(e: React.FormEvent) {
    e.preventDefault()
    if (!login.trim() || !password) { toast.error('Enter your phone number or email and password'); return }
    setLoading(true)
    try {
      let email: string | null = null

      if (login.includes('@')) {
        email = login.trim()
      } else {
        const p = '+233' + login.replace(/\D/g, '').replace(/^0/, '')
        try {
          const res = await fetch(`${window.location.origin}/.netlify/functions/resolve-email?phone=${encodeURIComponent(p)}`)
          if (res.ok) {
            const data = await res.json()
            email = data.email ?? null
          }
        } catch {
          email = null
        }
        if (!email) { toast.error('No account found with that phone number.'); return }
      }

      const { error } = await supabase.auth.signInWithPassword({ email, password })
      if (error) throw error
      await refreshProfile()

      const { data: { session } } = await supabase.auth.getSession()
      const uid = session?.user?.id
      let role: string | null = null
      if (uid) {
        const { data: prof } = await supabase
          .from('profiles')
          .select('role')
          .eq('id', uid)
          .maybeSingle()
        role = (prof as { role?: string } | null)?.role ?? null
      }

      toast.success('Welcome back!')
      navigate(role === 'staff' ? '/staff' : role === 'admin' ? '/admin' : '/')
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Sign in failed'
      toast.error(msg.includes('Invalid login') ? 'Wrong phone number/email or password' : msg)
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="min-h-screen grid lg:grid-cols-2">

      {/* ── Left: Visual Panel ──────────────────────────────────── */}
      <div className="hidden lg:flex relative hero-gradient overflow-hidden flex-col justify-between p-12">
        <div className="absolute size-80 rounded-full bg-green-400/20 blur-3xl -top-20 -left-20 animate-float-slow" />
        <div className="absolute size-64 rounded-full bg-yellow-400/15 blur-3xl bottom-10 right-0 animate-float" />
        <div className="absolute size-48 rounded-full bg-emerald-300/20 blur-3xl top-1/2 -translate-y-1/2 -right-10 animate-float-delayed" />

        <div
          className="absolute inset-0 opacity-[0.05]"
          style={{
            backgroundImage: 'url(/kente-pattern.webp)',
            backgroundSize: '200px 200px',
            backgroundRepeat: 'repeat',
          }}
        />

        <div className="relative z-10 flex items-center gap-3">
          <Link to="/pools" className="flex items-center gap-3">
            <div className="size-10 rounded-xl overflow-hidden shadow-lg shadow-black/30 border border-white/20">
              <img src="/favicon.svg" alt="Kyemp3" className="size-full object-cover" />
            </div>
            <span className="text-xl font-black text-white">Kyemp3</span>
          </Link>
        </div>

        <div className="relative z-10 space-y-8">
          <div className="space-y-4">
            <h2 className="text-4xl font-black text-white leading-tight">
              Pool Together.{' '}
              <span className="text-transparent bg-clip-text"
                style={{ backgroundImage: 'linear-gradient(135deg, oklch(0.90 0.18 86), oklch(0.78 0.16 86))' }}>
                Save More.
              </span>
            </h2>
            <p className="text-white/70 text-base leading-relaxed max-w-xs">
              Join thousands of Ghanaians unlocking bulk pricing,
              group discounts, and pooled investments — safely.
            </p>
          </div>

          <div className="relative rounded-2xl overflow-hidden shadow-2xl shadow-black/40 animate-float-slow">
            <img
              src="/auth-visual.webp"
              alt="Pool together and save"
              className="w-full h-56 object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-black/40 to-transparent" />
          </div>

          <div className="space-y-3">
            {TRUST_BADGES.map(({ icon: Icon, text }) => (
              <div key={text} className="flex items-center gap-3 bg-white/10 backdrop-blur-sm rounded-xl px-4 py-3 border border-white/10">
                <div className="size-7 rounded-lg bg-white/15 flex items-center justify-center shrink-0">
                  <Icon className="size-4 text-white/90" />
                </div>
                <span className="text-white/85 text-sm font-medium">{text}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="relative z-10 text-white/50 text-xs">
          Payments powered by Paystack · Funds held in escrow
        </div>
      </div>

      {/* ── Right: Auth Form ────────────────────────────────────── */}
      <div className="flex items-center justify-center min-h-screen lg:min-h-0 p-6 sm:p-10 bg-background">
        <div className="w-full max-w-sm space-y-8">

          {/* Mobile logo */}
          <div className="lg:hidden text-center space-y-2">
            <Link to="/pools" className="inline-block">
              <div className="size-14 mx-auto rounded-2xl overflow-hidden shadow-xl shadow-primary/30 mb-2">
                <img src="/favicon.svg" alt="Kyemp3" className="size-full object-cover" />
              </div>
            </Link>
            <h1 className="text-2xl font-black tracking-tight gradient-text">Kyemp3</h1>
            <p className="text-muted-foreground text-sm">Pool together. Buy smarter. Save more.</p>
          </div>

          {/* Mode indicator */}
          <div className="bg-muted rounded-2xl p-1 flex">
            {(['signup', 'signin'] as const).map(m => {
              const isActive = mode === m
              const labels = { signup: 'Create Account', signin: 'Sign In' }
              return (
                <button
                  key={m}
                  type="button"
                  onClick={() => setMode(m)}
                  className={`flex-1 py-2.5 rounded-xl text-sm font-bold transition-all duration-200 cursor-pointer ${
                    isActive
                      ? 'bg-card text-foreground shadow-sm shadow-black/10'
                      : 'text-muted-foreground hover:text-foreground'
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
                <Label htmlFor="name" className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Your Name</Label>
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
                <Label htmlFor="signup-phone" className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Phone Number</Label>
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
                <Label htmlFor="signup-email" className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Email</Label>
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
                <Label htmlFor="signup-password" className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Password</Label>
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
                      Kyemp3 Terms &amp; Conditions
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
                className="w-full h-12 relative overflow-hidden bg-primary hover:bg-primary/90 shadow-xl shadow-primary/30 hover:-translate-y-0.5 transition-all duration-200 font-bold text-base animate-slide-up stagger-4"
                disabled={loading || !agreeToTerms}
              >
                {loading ? (
                  <div className="flex items-center gap-2">
                    <div className="size-4 rounded-full border-2 border-primary-foreground/30 border-t-primary-foreground animate-spin" />
                    Creating account…
                  </div>
                ) : (
                  <>
                    <Sparkles className="size-4" />
                    Create Account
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
                <Label htmlFor="signin-login" className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Phone Number or Email</Label>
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
                <Label htmlFor="signin-password" className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Password</Label>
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

              <Button
                type="submit"
                size="lg"
                className="w-full h-12 relative overflow-hidden bg-primary hover:bg-primary/90 shadow-xl shadow-primary/30 hover:-translate-y-0.5 transition-all duration-200 font-bold text-base animate-slide-up stagger-2"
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
