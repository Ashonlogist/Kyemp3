import React, { useState } from 'react'
import { useNavigate, Link } from 'react-router-dom'
import { ShieldCheck, Upload, CheckCircle, AlertCircle, ArrowLeft } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/contexts/AuthContext'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { toast } from 'sonner'

export default function VerificationPage() {
  const { profile } = useAuth()
  const navigate = useNavigate()
  const [step, setStep] = useState<'upload' | 'review' | 'done'>('upload')
  const [idDocumentUrl, setIdDocumentUrl] = useState('')
  const [selfieUrl, setSelfieUrl] = useState('')
  const [uploading, setUploading] = useState(false)
  const [submitting, setSubmitting] = useState(false)

  async function uploadFile(file: File, path: string): Promise<string> {
    const { data, error } = await supabase.storage
      .from('kyc-documents')
      .upload(path, file, { cacheControl: '3600', upsert: false })
    if (error) throw error
    const { data: urlData } = await supabase.storage
      .from('kyc-documents')
      .getPublicUrl(data.path)
    return urlData.publicUrl
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!profile) return
    if (!idDocumentUrl.trim() || !selfieUrl.trim()) {
      toast.error('Please upload both documents')
      return
    }
    setSubmitting(true)
    try {
      const { error } = await supabase.from('verification_requests').insert({
        user_id: profile.id,
        id_document_url: idDocumentUrl.trim(),
        selfie_url: selfieUrl.trim(),
        status: 'pending',
      })
      if (error) throw error
      setStep('done')
      toast.success('Verification submitted! You will be notified once reviewed.')
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to submit verification'
      toast.error(msg)
    } finally {
      setSubmitting(false)
    }
  }

  if (!profile) {
    return (
      <div className="max-w-xl mx-auto px-4 py-16 text-center space-y-4">
        <h2 className="text-xl font-bold">Sign in to verify</h2>
        <Button asChild><Link to="/auth">Sign In</Link></Button>
      </div>
    )
  }

  if (profile.kyc_status === 'verified') {
    return (
      <div className="max-w-xl mx-auto px-4 py-16 text-center space-y-4">
        <CheckCircle className="size-16 text-success mx-auto" />
        <h2 className="text-xl font-extrabold">Already Verified</h2>
        <p className="text-muted-foreground">Your account is verified. You can create and manage pools.</p>
        <Button asChild><Link to="/pools">Go to Pools</Link></Button>
      </div>
    )
  }

  if (profile.kyc_status === 'rejected') {
    return (
      <div className="max-w-xl mx-auto px-4 py-16 text-center space-y-4">
        <AlertCircle className="size-16 text-destructive mx-auto" />
        <h2 className="text-xl font-extrabold">Verification Rejected</h2>
        <p className="text-muted-foreground">
          Your verification was not approved. Please review your documents and try again.
        </p>
        <Button onClick={() => setStep('upload')}>Re-submit</Button>
      </div>
    )
  }

  if (step === 'done') {
    return (
      <div className="max-w-xl mx-auto px-4 py-16 text-center space-y-4">
        <CheckCircle className="size-16 text-success mx-auto" />
        <h2 className="text-xl font-extrabold">Submitted!</h2>
        <p className="text-muted-foreground">
          Your verification is under review. You will be notified once an admin reviews your documents.
        </p>
        <Button asChild><Link to="/pools">Back to Pools</Link></Button>
      </div>
    )
  }

  return (
    <div className="max-w-xl mx-auto px-4 py-6 space-y-6">
      <Button variant="ghost" size="sm" asChild>
        <Link to="/pools"><ArrowLeft className="size-4" />Back to Pools</Link>
      </Button>

      <div>
        <h1 className="text-2xl font-extrabold tracking-tight">Verify Your Account</h1>
        <p className="text-muted-foreground text-sm mt-1">
          Verified accounts can create and manage pools. This helps keep our community safe.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2">
            <ShieldCheck className="size-5 text-primary" />
            KYC Verification
          </CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-6">
            <div className="space-y-1.5">
              <Label htmlFor="id_document">Government ID Document URL *</Label>
              <Input
                id="id_document"
                type="url"
                placeholder="https://your-storage-url/id-front.jpg"
                value={idDocumentUrl}
                onChange={e => setIdDocumentUrl(e.target.value)}
                required
              />
              <p className="text-xs text-muted-foreground">
                Upload a clear photo of your Ghanaian ID, passport, or driver's license to a public URL (e.g., Supabase Storage).
              </p>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="selfie">Selfie with ID *</Label>
              <Input
                id="selfie"
                type="url"
                placeholder="https://your-storage-url/selfie.jpg"
                value={selfieUrl}
                onChange={e => setSelfieUrl(e.target.value)}
                required
              />
              <p className="text-xs text-muted-foreground">
                A selfie holding your ID next to your face. This helps confirm identity.
              </p>
            </div>

            <div className="bg-warning/10 border border-warning/30 rounded-xl p-4 flex gap-3">
              <AlertCircle className="size-5 text-warning-foreground shrink-0 mt-0.5" />
              <div className="text-sm text-warning-foreground">
                <p className="font-semibold">What happens next?</p>
                <p className="text-muted-foreground text-xs mt-0.5">
                  An admin will review your documents within 24–48 hours. Once approved, you'll be able to create and manage pools.
                </p>
              </div>
            </div>

            <Button type="submit" size="lg" className="w-full" disabled={submitting}>
              {submitting ? 'Submitting…' : 'Submit Verification'}
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  )
}