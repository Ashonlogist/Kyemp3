import { useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { BarChart3, ImagePlus, Loader2, Send, Trash2, X } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { uploadToStorage } from '@/lib/api'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { Input } from '@/components/ui/input'
import type { Profile } from '@/types'

interface ComposePostProps {
  profile: Profile
  onPosted?: () => void
}

export default function ComposePost({ profile, onPosted }: ComposePostProps) {
  const navigate = useNavigate()
  const fileRef = useRef<HTMLInputElement>(null)
  const [content, setContent] = useState('')
  const [image, setImage] = useState<string | null>(null)
  const [imageFile, setImageFile] = useState<File | null>(null)
  const [pollMode, setPollMode] = useState(false)
  const [pollQuestion, setPollQuestion] = useState('')
  const [pollOptions, setPollOptions] = useState<string[]>(['', ''])
  const [posting, setPosting] = useState(false)
  const [error, setError] = useState('')

  function pickImage(file: File | undefined | null) {
    if (!file) return
    if (!file.type.startsWith('image/')) {
      setError('Please choose an image file')
      return
    }
    setError('')
    setImageFile(file)
    setImage(URL.createObjectURL(file))
  }

  function setOption(i: number, v: string) {
    setPollOptions(prev => prev.map((o, idx) => (idx === i ? v : o)))
  }

  const validOptions = pollOptions.map(o => o.trim()).filter(Boolean)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const body = content.trim()
    if (!body && !imageFile && !pollMode) return
    if (pollMode && (validOptions.length < 2 || !pollQuestion.trim())) {
      setError('Add a poll question and at least 2 options')
      return
    }
    setPosting(true)
    setError('')
    try {
      let imageUrl: string | null = null
      if (imageFile) {
        const { data: { session } } = await supabase.auth.getSession()
        if (!session?.user) throw new Error('Not authenticated')
        imageUrl = await uploadToStorage(`posts/${session.user.id}`, imageFile)
      }
      const { error: err } = await supabase.from('posts').insert({
        user_id: profile.id,
        content: body || null,
        image_url: imageUrl,
        poll_question: pollMode ? pollQuestion.trim() : null,
        poll_options: pollMode ? validOptions : [],
      })
      if (err) throw err
      setContent('')
      setImage(null)
      setImageFile(null)
      setPollMode(false)
      setPollQuestion('')
      setPollOptions(['', ''])
      onPosted?.()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to post')
    } finally {
      setPosting(false)
    }
  }

  return (
    <form onSubmit={submit} className="bg-card border border-border/60 rounded-2xl p-4">
      <div className="flex gap-3">
        <button onClick={() => navigate('/profile')} className="shrink-0">
          <Avatar className="size-10">
            <AvatarImage src={profile.avatar_url ?? undefined} />
            <AvatarFallback className="bg-primary/15 text-primary font-bold">
              {(profile.display_name ?? '?').charAt(0).toUpperCase()}
            </AvatarFallback>
          </Avatar>
        </button>
        <div className="flex-1 min-w-0 space-y-2">
          <Textarea
            value={content}
            onChange={e => setContent(e.target.value)}
            placeholder="Share a thought with the community…"
            rows={content ? 3 : 2}
            className="resize-none text-[15px]"
          />

          {image && (
            <div className="relative">
              <img src={image} alt="" className="max-h-64 rounded-xl object-cover border border-border/60" />
              <button
                type="button"
                onClick={() => { setImage(null); setImageFile(null) }}
                className="absolute top-2 right-2 size-7 rounded-full bg-black/60 text-white flex items-center justify-center hover:bg-black/80"
                aria-label="Remove image"
              >
                <X className="size-4" />
              </button>
            </div>
          )}

          {pollMode && (
            <div className="rounded-xl border border-border/60 bg-muted/30 p-3 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-widest text-muted-foreground flex items-center gap-1.5">
                  <BarChart3 className="size-3.5" /> Poll
                </span>
                <button
                  type="button"
                  onClick={() => setPollMode(false)}
                  className="text-muted-foreground hover:text-foreground"
                  aria-label="Remove poll"
                >
                  <Trash2 className="size-4" />
                </button>
              </div>
              <Input
                value={pollQuestion}
                onChange={e => setPollQuestion(e.target.value)}
                placeholder="Poll question"
                className="bg-background"
              />
              {pollOptions.map((opt, i) => (
                <div key={i} className="flex items-center gap-2">
                  <Input
                    value={opt}
                    onChange={e => setOption(i, e.target.value)}
                    placeholder={`Option ${i + 1}`}
                    className="bg-background"
                  />
                  {pollOptions.length > 2 && (
                    <button
                      type="button"
                      onClick={() => setPollOptions(prev => prev.filter((_, idx) => idx !== i))}
                      className="text-muted-foreground hover:text-destructive shrink-0"
                      aria-label="Remove option"
                    >
                      <X className="size-4" />
                    </button>
                  )}
                </div>
              ))}
              {pollOptions.length < 4 && (
                <button
                  type="button"
                  onClick={() => setPollOptions(prev => [...prev, ''])}
                  className="text-xs text-primary font-semibold hover:underline"
                >
                  + Add option
                </button>
              )}
            </div>
          )}

          {error && <p className="text-xs text-destructive">{error}</p>}

          <div className="flex items-center gap-1 pt-1">
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={e => pickImage(e.target.files?.[0])}
            />
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="text-muted-foreground"
              onClick={() => fileRef.current?.click()}
              disabled={!!imageFile}
            >
              <ImagePlus className="size-4" /> Photo
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="text-muted-foreground"
              onClick={() => setPollMode(m => !m)}
              disabled={pollMode}
            >
              <BarChart3 className="size-4" /> Poll
            </Button>
            <Button
              type="submit"
              size="sm"
              className="ml-auto gap-1.5"
              disabled={posting || (!content.trim() && !imageFile && !pollMode)}
            >
              {posting ? <Loader2 className="size-3.5 animate-spin" /> : <Send className="size-3.5" />}
              Post
            </Button>
          </div>
        </div>
      </div>
    </form>
  )
}
