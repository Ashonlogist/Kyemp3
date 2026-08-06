import React, { useState } from 'react'
import { useNavigate, Link } from 'react-router-dom'
import { Mail, ArrowRight, Eye, EyeOff, User, Sparkles, ShieldCheck, TrendingUp, Users, Phone, MessageCircle, CheckCircle } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/contexts/AuthContext'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { toast } from 'sonner'

type AuthMode = 'phone' | 'otp' | 'signup' | 'signin' | 'phone-signin'

const TRUST_BADGES = [
  { icon: ShieldCheck, text: 'Escrow protected payments' },
  { icon: TrendingUp, text: 'Bulk pricing unlocked' },
  { icon: Users, text: '100% automatic refunds' },
]

export default function AuthPage() {
  const navigate = useNavigate()
  const { refreshProfile } = useAuth()
  const [mode, setMode] = useState<AuthMode>('phone')
  const [phone, setPhone] = useState('')
  const [otp, setOtp] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [loading, setLoading] = useState(false)
  const [otpSent, setOtpSent] = useState(false)
  const [otpTimer, setOtpTimer] = useState(0)

  async function handleSendOTP() {
    if (!phone.trim()) { toast.error('Enter your phone number'); return }
    setLoading(true)
    try {
      const formattedPhone = '+233' + phone.replace(/\D/g, '').replace(/^0/, '')
      await supabase.auth.signInWithOtp({
        phone: formattedPhone,
        options: { shouldCreateUser: true, channel: 'sms' },
      })
      setOtpSent(true)
      setOtpTimer(60)
      toast.success('OTP sent to your phone')
      const interval = setInterval(() => {
        setOtpTimer(prev => {
          if (prev <= 1) { clearInterval(interval); return 0 }
          return prev - 1
        })
      }, 1000)
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to send OTP'
      toast.error(msg.toLowerCase().includes('sms') || msg.toLowerCase().includes('provider')
        ? 'SMS is not enabled yet — try again shortly.'
        : msg)
    } finally {
      setLoading(false)
    }
  }

  async function handleVerifyOTP() {
    if (!otp.trim()) { toast.error('Enter the OTP'); return }
    setLoading(true)
    try {
      const formattedPhone = '+233' + phone.replace(/\D/g, '').replace(/^0/, '')
      const { data, error } = await supabase.auth.verifyOtp({
        phone: formattedPhone,
        token: otp.trim(),
        type: 'sms',
      })
      if (error) throw error

      if (data.session) {
        const { data: existing } = await supabase
          .from('profiles')
          .select('id')
          .eq('id', data.session.user.id)
          .maybeSingle()
        if (existing) {
          await refreshProfile()
          toast.success('Welcome back!')
          navigate('/')
          return
        }
      }

      setMode('signup')
      toast.success('Phone verified! Complete your profile.')
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'OTP verification failed'
      toast.error(msg)
    } finally {
      setLoading(false)
    }
  }

  async function handleSignUp(e: React.FormEvent) {
    e.preventDefault()
    if (!displayName.trim()) { toast.error('Please enter your name'); return }
    if (password.length < 8) { toast.error('Password must be at least 8 characters'); return }
    setLoading(true)
    try {
      const formattedPhone = '+233' + phone.replace(/\D/g, '').replace(/^0/, '')
      const { data, error } = await supabase.auth.updateUser({
        password,
        data: {
          display_name: displayName.trim(),
          email: email.trim() || undefined,
        },
      })
      if (error) throw error

      if (data.user) {
        await supabase.from('profiles').upsert({
          id: data.user.id,
          display_name: displayName.trim(),
          email: email.trim() || null,
          phone: formattedPhone,
          role: 'member',
          phone_verified: true,
        })
      }

      await refreshProfile()
      toast.success('Welcome to Kyemp3!')
      navigate('/')
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Sign up failed'
      toast.error(msg.includes('already registered') ? 'That phone number is already in use.' : msg)
    } finally {
      setLoading(false)
    }
  }

  async function handleSignIn(e: React.FormEvent) {
    e.preventDefault()
    setLoading(true)
    try {
      const formattedPhone = '+233' + phone.replace(/\D/g, '').replace(/^0/, '')
      const { error } = await supabase.auth.signInWithPassword({
        phone: formattedPhone,
        password,
      })
      if (error) throw error
      await refreshProfile()
      toast.success('Welcome back!')
      navigate('/')
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Sign in failed'
      toast.error(msg.includes('Invalid login') ? 'Wrong phone number or password' : msg)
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
            <div className="size-10 rounded-xl bg-white/15 backdrop-blur-sm border border-white/20 flex items-center justify-center">
              <span className="text-sm font-black text-white">K3</span>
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
              <div className="size-14 mx-auto rounded-2xl hero-gradient flex items-center justify-center shadow-xl shadow-primary/30 mb-2">
                <span className="text-lg font-black text-white">K3</span>
              </div>
            </Link>
            <h1 className="text-2xl font-black tracking-tight gradient-text">Kyemp3</h1>
            <p className="text-muted-foreground text-sm">Pool together. Buy smarter. Save more.</p>
          </div>

          {/* Mode indicator */}
          <div className="bg-muted rounded-2xl p-1 flex">
            {(['phone', 'otp', 'signup', 'signin'] as const).map(m => {
              const isActive = mode === m
              const labels = { phone: 'Phone', otp: 'Verify', signup: 'Sign Up', signin: 'Sign In' }
              return (
                <button
                  key={m}
                  type="button"
                  onClick={() => { setMode(m); setOtpSent(false); setOtp('') }}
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

          {/* ── Phone Step ── */}
          {mode === 'phone' && (
            <form onSubmit={e => { e.preventDefault(); handleSendOTP() }} className="space-y-4">
              <div className="space-y-1.5 animate-slide-up">
                <Label htmlFor="phone" className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                  Phone Number
                </Label>
                <div className="flex">
                  <span className="inline-flex items-center px-3 rounded-l-lg border border-r-0 border-muted-foreground/20 bg-muted/70 text-sm text-muted-foreground h-11 shrink-0">
                    🇬🇭 +233
                  </span>
                  <Input
                    id="phone"
                    type="tel"
                    placeholder="0244 000 000"
                    value={phone}
                    onChange={e => setPhone(e.target.value)}
                    className="rounded-l-none h-11 bg-muted/50 border-muted-foreground/20 focus:border-primary/50 focus:ring-2 focus:ring-primary/10 transition-all"
                    required
                  />
                </div>
              </div>

              <Button
                type="submit"
                size="lg"
                className="w-full h-12 relative overflow-hidden bg-primary hover:bg-primary/90 shadow-xl shadow-primary/30 hover:-translate-y-0.5 transition-all duration-200 font-bold text-base animate-slide-up stagger-3"
                disabled={loading}
              >
                {loading ? (
                  <div className="flex items-center gap-2">
                    <div className="size-4 rounded-full border-2 border-primary-foreground/30 border-t-primary-foreground animate-spin" />
                    Sending OTP…
                  </div>
                ) : (
                  <>
                    <MessageCircle className="size-4" />
                    Continue with Phone
                    <ArrowRight className="size-4 ml-1" />
                  </>
                )}
              </Button>

              <p className="text-xs text-center text-muted-foreground">
                We'll send a verification code via SMS
              </p>
            </form>
          )}

          {/* ── OTP Step ── */}
          {mode === 'otp' && (
            <form onSubmit={e => { e.preventDefault(); handleVerifyOTP() }} className="space-y-4">
              <div className="text-center space-y-2">
                <div className="size-12 mx-auto rounded-full bg-primary/10 flex items-center justify-center animate-pulse-glow">
                  <MessageCircle className="size-6 text-primary" />
                </div>
                <h3 className="text-lg font-extrabold">Check your phone</h3>
                <p className="text-sm text-muted-foreground">
                  We sent a 6-digit code to <strong>+233 {phone}</strong>
                </p>
              </div>

              <div className="space-y-1.5 animate-slide-up">
                <Label htmlFor="otp" className="text-xs font-semibold text-muted-foreground uppercase tracking-wider text-center block">
                  Enter OTP
                </Label>
                <Input
                  id="otp"
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  placeholder="000000"
                  value={otp}
                  onChange={e => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  className="h-12 text-center text-2xl font-bold tracking-widest bg-muted/50 border-muted-foreground/20 focus:border-primary/50 focus:ring-2 focus:ring-primary/10"
                  required
                />
              </div>

              {otpTimer > 0 && (
                <p className="text-xs text-center text-muted-foreground">
                  Resend in {otpTimer}s
                </p>
              )}

              <Button
                type="submit"
                size="lg"
                className="w-full h-12 relative overflow-hidden bg-primary hover:bg-primary/90 shadow-xl shadow-primary/30 hover:-translate-y-0.5 transition-all duration-200 font-bold text-base"
                disabled={loading || otp.length < 6}
              >
                {loading ? (
                  <div className="flex items-center gap-2">
                    <div className="size-4 rounded-full border-2 border-primary-foreground/30 border-t-primary-foreground animate-spin" />
                    Verifying…
                  </div>
                ) : (
                  <>
                    <CheckCircle className="size-4" />
                    Verify & Continue
                  </>
                )}
              </Button>

              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="w-full text-muted-foreground"
                onClick={() => { setMode('phone'); setOtpSent(false); setOtp('') }}
              >
                Change phone number
              </Button>
            </form>
          )}

          {/* ── Sign Up Step ── */}
          {mode === 'signup' && (
            <form onSubmit={handleSignUp} className="space-y-4">
              <div className="text-center space-y-2">
                <CheckCircle className="size-12 text-success mx-auto" />
                <h3 className="text-lg font-extrabold">Phone Verified!</h3>
                <p className="text-sm text-muted-foreground">Create your account to continue</p>
              </div>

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
                <Label htmlFor="signup-email" className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Email (optional)</Label>
                <div className="relative">
                  <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
                  <Input
                    id="signup-email"
                    type="email"
                    placeholder="you@example.com"
                    value={email}
                    onChange={e => setEmail(e.target.value)}
                    className="pl-10 h-11 bg-muted/50 border-muted-foreground/20 focus:border-primary/50 focus:ring-2 focus:ring-primary/10 transition-all"
                  />
                </div>
              </div>

              <div className="space-y-1.5 animate-slide-up stagger-2">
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

              <Button
                type="submit"
                size="lg"
                className="w-full h-12 relative overflow-hidden bg-primary hover:bg-primary/90 shadow-xl shadow-primary/30 hover:-translate-y-0.5 transition-all duration-200 font-bold text-base animate-slide-up stagger-3"
                disabled={loading}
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

          {/* ── Sign In Step ── */}
          {mode === 'signin' && (
            <form onSubmit={handleSignIn} className="space-y-4">
              <div className="space-y-1.5 animate-slide-up">
                <Label htmlFor="signin-phone" className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Phone Number</Label>
                <div className="flex">
                  <span className="inline-flex items-center px-3 rounded-l-lg border border-r-0 border-muted-foreground/20 bg-muted/70 text-sm text-muted-foreground h-11 shrink-0">
                    🇬🇭 +233
                  </span>
                  <Input
                    id="signin-phone"
                    type="tel"
                    placeholder="0244 000 000"
                    value={phone}
                    onChange={e => setPhone(e.target.value)}
                    className="rounded-l-none h-11 bg-muted/50 border-muted-foreground/20 focus:border-primary/50 focus:ring-2 focus:ring-primary/10 transition-all"
                    required
                  />
                </div>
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
                    <Sparkles className="size-4" />
                    Sign In
                    <ArrowRight className="size-4 ml-1" />
                  </>
                )}
              </Button>
            </form>
          )}

          <p className="text-xs text-center text-muted-foreground">
            By continuing you agree to our Terms of Service and Privacy Policy.
          </p>
        </div>
      </div>
    </div>
  )
}