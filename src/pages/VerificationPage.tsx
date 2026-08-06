import React, { useRef, useState } from 'react'
import { useNavigate, Link } from 'react-router-dom'
import {
  ShieldCheck, CheckCircle2, AlertCircle, ArrowLeft, ArrowRight,
  Phone, IdCard, Camera, UploadCloud, X, Eye, Lock, BadgeCheck, Hourglass, FileWarning,
} from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/contexts/AuthContext'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { cn } from '@/lib/utils'
import { toast } from 'sonner'

type Step = 'phone' | 'docs' | 'review'

const STEPS: { id: Step; label: string; icon: typeof Phone }[] = [
  { id: 'phone', label: 'Phone', icon: Phone },
  { id: 'docs', label: 'Documents', icon: IdCard },
  { id: 'review', label: 'Review', icon: BadgeCheck },
]

interface Upload {
  file?: File
  url?: string
}

export default function VerificationPage() {
  const { profile, refreshProfile } = useAuth()
  const navigate = useNavigate()
  const [step, setStep] = useState<Step>(profile?.phone_verified ? 'docs' : 'phone')
  const [phone, setPhone] = useState('')
  const [otp, setOtp] = useState('')
  const [otpSent, setOtpSent] = useState(false)
  const [otpTimer, setOtpTimer] = useState(0)
  const [loading, setLoading] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [idUpload, setIdUpload] = useState<Upload | null>(null)
  const [selfieUpload, setSelfieUpload] = useState<Upload | null>(null)
  const idInputRef = useRef<HTMLInputElement>(null)
  const selfieInputRef = useRef<HTMLInputElement>(null)

  const formattedPhone = '+233' + phone.replace(/\D/g, '').replace(/^0/, '')

  function handlePhone(e: React.FormEvent) {
    e.preventDefault()
    sendOtp()
  }

  async function sendOtp() {
    if (!phone.trim()) { toast.error('Enter your phone number'); return }
    setLoading(true)
    try {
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
      toast.error(err instanceof Error ? err.message : 'Failed to send OTP')
    } finally {
      setLoading(false)
    }
  }

  async function verifyOtp() {
    if (!otp.trim()) { toast.error('Enter the OTP'); return }
    setLoading(true)
    try {
      const { error } = await supabase.auth.verifyOtp({
        phone: formattedPhone,
        token: otp.trim(),
        type: 'sms',
      })
      if (error) throw error
      await supabase.from('profiles').update({ phone_verified: true }).eq('id', profile!.id)
      await refreshProfile()
      toast.success('Phone number verified!')
      setStep('docs')
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'OTP verification failed')
    } finally {
      setLoading(false)
    }
  }

  function pickUpload(e: React.ChangeEvent<HTMLInputElement>, setter: (u: Upload) => void) {
    const file = e.target.files?.[0]
    if (!file) return
    if (!file.type.startsWith('image/')) { toast.error('Please choose an image file'); return }
    if (file.size > 10 * 1024 * 1024) { toast.error('Image must be under 10MB'); return }
    setter({ file, url: URL.createObjectURL(file) })
    e.target.value = ''
  }

  async function uploadFile(file: File, key: string): Promise<string> {
    const { data, error } = await supabase.storage
      .from('kyc-documents')
      .upload(`${profile!.id}/${crypto.randomUUID()}-${key}`, file, { cacheControl: '3600', upsert: false })
    if (error) throw error
    const { data: urlData } = await supabase.storage.from('kyc-documents').getPublicUrl(data.path)
    return urlData.publicUrl
  }

  async function handleSubmit() {
    if (!profile || !idUpload?.file || !selfieUpload?.file) {
      toast.error('Upload both documents to continue')
      return
    }
    setSubmitting(true)
    try {
      const [idDocumentUrl, selfieUrl] = await Promise.all([
        uploadFile(idUpload.file, 'id'),
        uploadFile(selfieUpload.file, 'selfie'),
      ])
      const { error } = await supabase.from('verification_requests').insert({
        user_id: profile.id,
        id_document_url: idDocumentUrl,
        selfie_url: selfieUrl,
        status: 'pending',
      })
      if (error) throw error
      await supabase.from('profiles').update({ kyc_status: 'pending' }).eq('id', profile.id)
      await refreshProfile()
      toast.success('Verification submitted! You will be notified once reviewed.')
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to submit verification')
    } finally {
      setSubmitting(false)
    }
  }

  if (!profile) {
    return (
      <div className="max-w-xl mx-auto px-4 py-16 text-center space-y-4">
        <ShieldCheck className="size-16 text-primary mx-auto" />
        <h2 className="text-xl font-bold">Sign in to verify</h2>
        <p className="text-muted-foreground text-sm">You need an account to start verification.</p>
        <Button asChild><Link to="/auth">Sign In</Link></Button>
      </div>
    )
  }

  if (profile.kyc_status === 'verified') {
    return (
      <div className="max-w-xl mx-auto px-4 py-16 text-center space-y-4 animate-slide-up">
        <div className="relative mx-auto size-24">
          <div className="absolute inset-0 rounded-full bg-success/20 animate-ping opacity-60" />
          <div className="relative size-24 rounded-full bg-success/10 border-2 border-success/30 flex items-center justify-center">
            <BadgeCheck className="size-12 text-success" />
          </div>
        </div>
        <h2 className="text-2xl font-extrabold">You're Verified!</h2>
        <p className="text-muted-foreground">Your account is verified. You can now create and manage pools.</p>
        <Button asChild size="lg"><Link to="/pools">Browse Pools</Link></Button>
      </div>
    )
  }

  if (profile.kyc_status === 'pending') {
    return (
      <div className="max-w-xl mx-auto px-4 py-16 text-center space-y-4 animate-slide-up">
        <div className="mx-auto size-24 rounded-full bg-warning/10 border-2 border-warning/30 flex items-center justify-center">
          <Hourglass className="size-12 text-warning" />
        </div>
        <h2 className="text-2xl font-extrabold">Under Review</h2>
        <p className="text-muted-foreground">
          Your documents are being reviewed by our team. You'll be notified as soon as it's done (usually within 24–48 hours).
        </p>
        <Button asChild variant="outline" size="lg"><Link to="/pools">Back to Pools</Link></Button>
      </div>
    )
  }

  if (profile.kyc_status === 'rejected') {
    return (
      <div className="max-w-xl mx-auto px-4 py-16 text-center space-y-4 animate-slide-up">
        <div className="mx-auto size-24 rounded-full bg-destructive/10 border-2 border-destructive/30 flex items-center justify-center">
          <FileWarning className="size-12 text-destructive" />
        </div>
        <h2 className="text-2xl font-extrabold">Verification Rejected</h2>
        <p className="text-muted-foreground">
          We couldn't approve your documents. Please make sure your ID is clear, legible, and matches your profile, then try again.
        </p>
        <Button size="lg" onClick={() => setStep('docs')}>Re-submit</Button>
      </div>
    )
  }

  const docsReady = Boolean(idUpload?.file && selfieUpload?.file)

  return (
    <div className="max-w-2xl mx-auto px-4 py-6 space-y-6">
      <Button variant="ghost" size="sm" asChild>
        <Link to="/pools"><ArrowLeft className="size-4" />Back to Pools</Link>
      </Button>

      <div>
        <h1 className="text-2xl font-extrabold tracking-tight">Verify Your Account</h1>
        <p className="text-muted-foreground text-sm mt-1">
          Complete verification to create and manage pools — it only takes a couple of minutes.
        </p>
      </div>

      {/* Stepper */}
      <div className="flex items-center gap-2">
        {STEPS.map((s, i) => {
          const current = s.id === step
          const done = (step === 'docs' && s.id === 'phone') || (step === 'review' && i < STEPS.length - 1)
          return (
            <React.Fragment key={s.id}>
              {i > 0 && <div className={cn('h-0.5 flex-1 rounded-full', done ? 'bg-primary' : 'bg-border')} />}
              <div className={cn(
                'flex items-center gap-2 px-3 py-1.5 rounded-full border text-xs font-bold transition-all duration-300 shrink-0',
                current ? 'border-primary/40 bg-primary/10 text-primary' : done
                  ? 'border-transparent bg-success/10 text-success'
                  : 'border-border/70 text-muted-foreground'
              )}>
                <s.icon className="size-3.5" />
                {done ? <CheckCircle2 className="size-3.5" /> : <span>{s.label}</span>}
              </div>
            </React.Fragment>
          )
        })}
      </div>

      {/* ── Step 1: Phone ── */}
      {step === 'phone' && (
        <div className="rounded-2xl border border-border/60 bg-card shadow-sm overflow-hidden animate-slide-up">
          <div className="p-6 space-y-5">
            <div className="flex items-center gap-4">
              <div className="size-12 rounded-2xl bg-primary/10 flex items-center justify-center shrink-0">
                <Phone className="size-6 text-primary" />
              </div>
              <div>
                <h2 className="font-extrabold text-lg">Verify your phone number</h2>
                <p className="text-sm text-muted-foreground">We'll send a one-time code to confirm it's really you.</p>
              </div>
            </div>

            {!otpSent ? (
              <form onSubmit={handlePhone} className="space-y-4">
                <div className="space-y-1.5">
                  <Label htmlFor="verify-phone" className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                    Phone Number
                  </Label>
                  <div className="flex">
                    <span className="inline-flex items-center px-3 rounded-l-xl border border-r-0 border-muted-foreground/20 bg-muted/70 text-sm text-muted-foreground h-12 shrink-0">
                      🇬🇭 +233
                    </span>
                    <Input
                      id="verify-phone"
                      type="tel"
                      placeholder="0244 000 000"
                      value={phone}
                      onChange={e => setPhone(e.target.value)}
                      className="rounded-l-none h-12 bg-muted/50 focus:border-primary/50 focus:ring-2 focus:ring-primary/10 transition-all"
                      required
                    />
                  </div>
                </div>
                <Button type="submit" size="lg" className="w-full h-12" disabled={loading}>
                  {loading ? 'Sending…' : <><MessageIcon /> Send Code</>}
                </Button>
              </form>
            ) : (
              <div className="space-y-4">
                <div className="text-center space-y-1">
                  <p className="text-sm text-muted-foreground">Enter the 6-digit code sent to</p>
                  <p className="font-bold">{formattedPhone}</p>
                </div>
                <div className="space-y-1.5">
                  <Input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    placeholder="000000"
                    value={otp}
                    onChange={e => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    className="h-14 text-center text-2xl font-bold tracking-widest bg-muted/50 focus:border-primary/50 focus:ring-2 focus:ring-primary/10"
                    autoFocus
                  />
                </div>
                {otpTimer > 0 && (
                  <p className="text-xs text-center text-muted-foreground">Resend in {otpTimer}s</p>
                )}
                <Button size="lg" className="w-full h-12" onClick={verifyOtp} disabled={loading || otp.length < 6}>
                  {loading ? 'Verifying…' : <><BadgeCheck className="size-4" /> Verify Phone</>}
                </Button>
                <button
                  type="button"
                  onClick={() => { setOtpSent(false); setOtp('') }}
                  className="w-full text-sm text-muted-foreground hover:text-foreground transition-colors"
                >
                  Change phone number
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ── Step 2: Documents ── */}
      {step === 'docs' && (
        <div className="rounded-2xl border border-border/60 bg-card shadow-sm overflow-hidden animate-slide-up">
          <div className="p-6 space-y-6">
            <div>
              <h2 className="font-extrabold text-lg flex items-center gap-2">
                <IdCard className="size-5 text-primary" /> Upload your documents
              </h2>
              <p className="text-sm text-muted-foreground mt-1">
                A government-issued ID (passport, driver's license, or Ghana Card) plus a clear selfie of you holding it.
              </p>
            </div>

            <UploadBox
              title="Government ID"
              hint="Front of your passport, license, or Ghana Card"
              upload={idUpload}
              inputRef={idInputRef}
              onPick={e => pickUpload(e, setIdUpload)}
              onRemove={() => setIdUpload(null)}
              accent
            />

            <UploadBox
              title="Selfie with your ID"
              hint="Hold your ID next to your face in a well-lit room"
              upload={selfieUpload}
              inputRef={selfieInputRef}
              onPick={e => pickUpload(e, setSelfieUpload)}
              onRemove={() => setSelfieUpload(null)}
            />

            <div className="bg-muted/60 border border-border/60 rounded-xl p-4 flex gap-3">
              <Lock className="size-5 text-muted-foreground shrink-0 mt-0.5" />
              <p className="text-xs text-muted-foreground leading-relaxed">
                Your documents are <strong>private and encrypted</strong>. Only Kyemp3's verification team can view them, and they're deleted shortly after review.
              </p>
            </div>

            <Button size="lg" className="w-full h-12" disabled={!docsReady} onClick={() => setStep('review')}>
              Review & Continue <ArrowRight className="size-4 ml-1" />
            </Button>
          </div>
        </div>
      )}

      {/* ── Step 3: Review ── */}
      {step === 'review' && (
        <div className="rounded-2xl border border-border/60 bg-card shadow-sm overflow-hidden animate-slide-up">
          <div className="p-6 space-y-6">
            <div>
              <h2 className="font-extrabold text-lg flex items-center gap-2">
                <Eye className="size-5 text-primary" /> Review & submit
              </h2>
              <p className="text-sm text-muted-foreground mt-1">
                Double-check your documents look clear before submitting.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Government ID</p>
                <img src={idUpload?.url} alt="Government ID" className="w-full h-40 object-cover rounded-xl border border-border/60" />
              </div>
              <div className="space-y-2">
                <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Selfie with ID</p>
                <img src={selfieUpload?.url} alt="Selfie with ID" className="w-full h-40 object-cover rounded-xl border border-border/60" />
              </div>
            </div>

            <div className="bg-warning/10 border border-warning/30 rounded-xl p-4 flex gap-3">
              <AlertCircle className="size-5 text-warning-foreground shrink-0 mt-0.5" />
              <p className="text-xs text-muted-foreground">
                <strong className="text-warning-foreground">What happens next?</strong>{' '}
                An admin reviews your documents within 24–48 hours. You'll get a notification the moment you're approved.
              </p>
            </div>

            <div className="flex gap-3">
              <Button variant="outline" size="lg" className="h-12 flex-1" onClick={() => setStep('docs')}>
                <ArrowLeft className="size-4 mr-1" /> Back
              </Button>
              <Button size="lg" className="h-12 flex-1" onClick={handleSubmit} disabled={submitting}>
                {submitting ? 'Submitting…' : <><ShieldCheck className="size-4 mr-1" /> Submit</>}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function MessageIcon() {
  return <svg className="size-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" /></svg>
}

function UploadBox({ title, hint, upload, inputRef, onPick, onRemove, accent }: {
  title: string
  hint: string
  upload: Upload | null
  inputRef: React.RefObject<HTMLInputElement | null>
  onPick: (e: React.ChangeEvent<HTMLInputElement>) => void
  onRemove: () => void
  accent?: boolean
}) {
  const [dragging, setDragging] = useState(false)

  return (
    <div>
      <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground mb-2">{title} *</p>
      <input ref={inputRef} type="file" accept="image/*" className="hidden" onChange={onPick} />
      {upload?.url ? (
        <div className="relative rounded-xl overflow-hidden group">
          <img src={upload.url} alt={title} className="w-full h-44 object-cover" />
          <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              className="px-3 py-1.5 rounded-lg bg-white/90 text-black text-xs font-bold hover:bg-white transition-colors"
            >
              Replace
            </button>
            <button
              type="button"
              onClick={onRemove}
              className="p-1.5 rounded-lg bg-white/90 text-red-600 hover:bg-white transition-colors"
              aria-label="Remove"
            >
              <X className="size-4" />
            </button>
          </div>
          <div className="absolute top-2 left-2 px-2 py-1 rounded-full bg-black/60 text-white text-[10px] font-bold flex items-center gap-1">
            <CheckCircle2 className="size-3 text-success" /> Ready
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          onDragOver={e => { e.preventDefault(); setDragging(true) }}
          onDragLeave={() => setDragging(false)}
          onDrop={e => {
            e.preventDefault()
            setDragging(false)
            const file = e.dataTransfer.files?.[0]
            if (file) {
              const dt = new DataTransfer()
              dt.items.add(file)
              onPick({ target: { files: dt.files } } as React.ChangeEvent<HTMLInputElement>)
            }
          }}
          className={cn(
            'w-full rounded-xl border-2 border-dashed p-6 flex flex-col items-center gap-2 text-center transition-all duration-200',
            dragging
              ? 'border-primary bg-primary/10 scale-[1.02]'
              : accent
                ? 'border-primary/40 bg-primary/5 hover:bg-primary/10 hover:border-primary/70'
                : 'border-border/70 bg-muted/40 hover:bg-muted/70 hover:border-primary/50'
          )}
        >
          <div className={cn('size-12 rounded-2xl flex items-center justify-center', accent ? 'bg-primary/15' : 'bg-muted')}>
            <Camera className={cn('size-6', accent ? 'text-primary' : 'text-muted-foreground')} />
          </div>
          <div>
            <p className="text-sm font-bold flex items-center gap-1.5 justify-center">
              <UploadCloud className="size-4" /> Tap to upload
            </p>
            <p className="text-xs text-muted-foreground mt-0.5">{hint}</p>
          </div>
          <span className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground/70 px-2.5 py-1 rounded-full border border-border/60">
            JPG · PNG · max 10MB
          </span>
        </button>
      )}
    </div>
  )
}
