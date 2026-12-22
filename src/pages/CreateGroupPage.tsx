import React, { useState } from 'react'
import { useNavigate, Link } from 'react-router-dom'
import { ArrowLeft, Users } from 'lucide-react'
import { db } from '@/lib/db'
import { useAuth } from '@/contexts/AuthContext'
import { Button } from '@/components/ui/button'
import { FormProblem } from '@/components/ui/form-problem'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Card, CardContent } from '@/components/ui/card'
import { toast } from 'sonner'

export default function CreateGroupPage() {
  const navigate = useNavigate()
  const { profile } = useAuth()
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [cover, setCover] = useState('')
  const [loading, setLoading] = useState(false)
  const [problem, setProblem] = useState('')

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!profile) return
    const trimmed = name.trim()
    setLoading(true)
    setProblem('')
    try {
      const { data, error } = await db
        .from('groups')
        .insert({
          name: trimmed,
          description: description.trim(),
          cover_image_url: cover.trim() || null,
          creator_id: profile.id,
        })
        .select('id')
        .single()
      if (error) throw error
      toast.success('Group created!')
      navigate(`/groups/${data.id}`)
    } catch (err: unknown) {
      setProblem(err instanceof Error ? err.message : 'Failed to create group')
    } finally {
      setLoading(false)
    }
  }

  if (!profile) {
    return (
      <div className="max-w-xl mx-auto px-4 py-16 text-center space-y-4">
        <h2 className="text-xl font-bold">Sign in to create a group</h2>
        <Button asChild><Link to="/auth">Sign In</Link></Button>
      </div>
    )
  }

  return (
    <div className="max-w-xl mx-auto px-4 py-6 space-y-6">
      <Button variant="ghost" size="sm" asChild>
        <Link to="/groups"><ArrowLeft className="size-4" />Back to Groups</Link>
      </Button>

      <div>
        <h1 className="text-2xl font-extrabold tracking-tight flex items-center gap-2">
          <Users className="size-6 text-primary" />Create a Group
        </h1>
        <p className="text-muted-foreground text-sm mt-1">
          Start a private circle to coordinate pools, markets, and order pickups with people you trust.
        </p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        <Card>
          <CardContent className="pt-6 space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="name">Group Name *</Label>
              <Input id="name" placeholder="e.g. Madina Market Friends" value={name} onChange={e => setName(e.target.value)} required />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="description">Description</Label>
              <Textarea id="description" rows={3} placeholder="What is this group for?" value={description} onChange={e => setDescription(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="cover">Cover Image URL (optional)</Label>
              <Input id="cover" type="url" placeholder="https://…" value={cover} onChange={e => setCover(e.target.value)} />
            </div>
          </CardContent>
        </Card>
        <FormProblem>{problem}</FormProblem>
        <Button type="submit" size="lg" className="w-full" disabled={loading}>
          {loading ? 'Creating…' : 'Create Group'}
        </Button>
      </form>
    </div>
  )
}
