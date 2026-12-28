import React, { useEffect, useRef, useState } from 'react'
import { useNavigate, Link } from 'react-router-dom'
import {
  ShieldCheck, CheckCircle2, AlertCircle, ArrowLeft, ArrowRight,
  IdCard, Camera, UploadCloud, X, Eye, Lock, BadgeCheck, Hourglass, FileWarning,
} from 'lucide-react'
import { uploadPrivate } from '@/lib/api'
import { db } from '@/lib/db'
import { useAuth } from '@/contexts/AuthContext'
import { useUnconfirmed } from '@/hooks/useUnconfirmed'
import { Button } from '@/components/ui/button'
import { FormProblem } from '@/components/ui/form-problem'
import { cn } from '@/lib/utils'
import { toast } from 'sonner'

type Step = 'docs' | 'review'

const STEPS: { id: Step; label: string; icon: typeof IdCard }[] = [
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
  const waiting = useUnconfirmed(profile)
  const [step, setStep] = useState<Step>('docs')
  const [submitting, setSubmitting] = useState(false)
  const [problem, setProblem] = useState('')
  const [idUpload, setIdUpload] = useState<Upload | null>(null)
  const [selfieUpload, setSelfieUpload] = useState<Upload | null>(null)
  const idInputRef = useRef<HTMLInputElement>(null)
  const selfieInputRef = useRef<HTMLInputElement>(null)
  const [again, setAgain] = useState(false)
  const [reason, setReason] = useState('')

  const rejected = profile?.kyc_status === 'rejected' ? profile.id : null
  useEffect(() => {
    if (!rejected) return
    void db.from('verification_requests').select('admin_notes').eq('user_id', rejected).eq('status', 'rejected')
      .order('created_at', { ascending: false }).limit(1).maybeSingle().then(({ data }) => setReason(data?.admin_notes ?? ''))
  }, [rejected])

  function pickUpload(e: React.ChangeEvent<HTMLInputElement>, setter: (u: Upload) => void) {
    const file = e.target.files?.[0]
    if (!file) return
    if (!file.type.startsWith('image/')) { toast.error('Please choose an image file'); return }
    if (file.size > 10 * 1024 * 1024) { toast.error('Image must be under 10MB'); return }
    setter({ file, url: URL.createObjectURL(file) })
    e.target.value = ''
  }

  async function handleSubmit() {
    if (!profile || !idUpload?.file || !selfieUpload?.file) {
      toast.error('Upload both documents to continue')
      return
    }
    setSubmitting(true)
    setProblem('')
    try {
      const [idDocumentUrl, selfieUrl] = await Promise.all([
        uploadPrivate(idUpload.file),
        uploadPrivate(selfieUpload.file),
      ])
      const { error } = await db.from('verification_requests').insert({
        user_id: profile.id,
        id_document_url: idDocumentUrl,
        selfie_url: selfieUrl,
        status: 'pending',
      })
      if (error) throw error
      setAgain(false); setIdUpload(null); setSelfieUpload(null)
      await refreshProfile()
      toast.success('Verification submitted! You will be notified once reviewed.')
    } catch (err: unknown) {
      setProblem(err instanceof Error ? err.message : 'Failed to submit verification')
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

  if (profile.kyc_status === 'rejected' && !again) {
    return (
      <div className="max-w-xl mx-auto px-4 py-16 text-center space-y-4 animate-slide-up">
        <div className="mx-auto size-24 rounded-full bg-destructive/10 border-2 border-destructive/30 flex items-center justify-center">
          <FileWarning className="size-12 text-destructive" />
        </div>
        <h2 className="text-2xl font-extrabold">We couldn't verify your ID</h2>
        {reason && <p className="rounded-2xl bg-secondary px-4 py-3 text-left wrap-anywhere">{reason}</p>}
        <p className="text-muted-foreground">
          Make sure your ID is easy to read and the name on it matches your profile, then send new photos.
        </p>
        <Button size="lg" onClick={() => { setStep('docs'); setAgain(true) }}>Send new photos</Button>
      </div>
    )
  }

  if (waiting?.length) {
    const what = waiting.length > 1 ? 'phone number and email' : waiting[0] === 'phone' ? 'phone number' : 'email'
    return (
      <div className="max-w-xl mx-auto px-4 py-16 text-center space-y-4 animate-slide-up">
        <ShieldCheck className="size-16 text-primary mx-auto" />
        <h2 className="text-2xl font-extrabold">First, confirm your {what}</h2>
        <p className="text-muted-foreground">We'll send you a code. Then you can add your ID.</p>
        <Button asChild size="lg"><Link to="/confirm" state={{ next: '/verify' }}>Send my code</Link></Button>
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
          const done = step === 'review' && i < STEPS.length - 1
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

      {/* ── Step 1: Documents ── */}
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
                Only you and Kyempɛ's admins can open these photos. We delete them 7 days after we decide.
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
                <p className="font-medium">Government ID</p>
                <img src={idUpload?.url} alt="Government ID" className="w-full h-40 object-cover rounded-xl border border-border/60" />
              </div>
              <div className="space-y-2">
                <p className="font-medium">Selfie with ID</p>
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

            <FormProblem>{problem}</FormProblem>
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
      <p className="font-medium mb-2">{title} *</p>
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
          <span className="text-sm text-muted-foreground">
            JPG · PNG · max 10MB
          </span>
        </button>
      )}
    </div>
  )
}
