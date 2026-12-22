import React, { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import { Wordmark } from '@/components/Logo'
import { Button } from '@/components/ui/button'
import { FormProblem } from '@/components/ui/form-problem'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { auth } from '@/lib/db'

/** Opened from the emailed link, which carries its token after the #. */
export default function ResetPasswordPage() {
  const navigate = useNavigate()
  const [token] = useState(() => window.location.hash.slice(1))
  const [password, setPassword] = useState('')
  const [saving, setSaving] = useState(false)
  const [problem, setProblem] = useState('')

  async function save(e: React.FormEvent) {
    e.preventDefault()
    setSaving(true)
    setProblem('')
    try {
      await auth.resetPassword(token, password)
      toast.success('Password changed. You’re signed in.')
      navigate('/', { replace: true })
    } catch (err: unknown) {
      setProblem(err instanceof Error ? err.message : 'Could not change your password')
    } finally {
      setSaving(false)
    }
  }

  return (
    <main className="mx-auto min-h-dvh w-full max-w-sm space-y-8 bg-background p-5 pt-8 sm:pt-20">
      <Link to="/" className="inline-block rounded-sm"><Wordmark className="h-[25px]" /></Link>
      <h1 className="text-[46px] leading-none font-medium tracking-[-0.023em]">Choose a new password</h1>
      {token ? (
        <form onSubmit={save} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="new-password" className="text-[15px]">New password</Label>
            <Input id="new-password" type="password" autoComplete="new-password" minLength={8} required placeholder="At least 8 characters"
              value={password} onChange={e => setPassword(e.target.value)} className="h-11 bg-muted/50 border-muted-foreground/20" />
          </div>
          <FormProblem>{problem}</FormProblem>
          <Button type="submit" size="lg" className="h-12 w-full text-base font-bold" disabled={saving}>{saving ? 'Saving…' : 'Save and sign in'}</Button>
        </form>
      ) : (
        <p>This link is incomplete. <Link to="/auth" className="font-medium underline underline-offset-4">Ask for a new one</Link> from the sign-in page.</p>
      )}
    </main>
  )
}
