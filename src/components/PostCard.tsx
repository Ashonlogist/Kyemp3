import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { BarChart3, CheckCircle2, Image as ImageIcon, Loader2, MessageCircle, Trash2 } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { formatCount, timeAgo } from '@/lib/utils'
import UserAvatar from '@/components/UserAvatar'
import { DisplayName } from '@/components/VerifiedBadge'
import CommentSection from '@/components/CommentSection'
import type { PollVote, Post, Profile } from '@/types'

interface PostCardProps {
  post: Post
  currentUserId: string | null
  currentProfile?: Profile | null
  onDeleted?: (id: string) => void
  expandComments?: boolean
  autoFocusComments?: boolean
}

export default function PostCard({ post, currentUserId, currentProfile, onDeleted, expandComments, autoFocusComments }: PostCardProps) {
  const navigate = useNavigate()
  const [showComments, setShowComments] = useState(!!expandComments)
  const [commentCount, setCommentCount] = useState(0)
  const [votes, setVotes] = useState<PollVote[]>([])
  const [myVote, setMyVote] = useState<number | null>(null)
  const [voting, setVoting] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [imageOpen, setImageOpen] = useState(false)

  const isPoll = !!post.poll_question && post.poll_options.length > 0
  const canDelete = currentUserId === post.user_id || currentProfile?.role === 'admin'

  useEffect(() => {
    let cancelled = false
    const q: PromiseLike<unknown>[] = [
      supabase.from('comments').select('id', { count: 'exact', head: true }).eq('post_id', post.id),
    ]
    if (isPoll) q.push(supabase.from('poll_votes').select('*').eq('post_id', post.id))
    Promise.all(q).then(([c, v]) => {
      if (cancelled) return
      const count = (c as { count: number | null }).count ?? 0
      setCommentCount(count)
      if (v) {
        const rows = (v as { data: PollVote[] }).data ?? []
        setVotes(rows)
        if (currentUserId) {
          const mine = rows.find(r => r.user_id === currentUserId)
          setMyVote(mine?.option_index ?? null)
        }
      }
    })
    return () => {
      cancelled = true
    }
  }, [post.id, currentUserId, isPoll])

  const totalVotes = votes.length
  const pct = (i: number) => (totalVotes === 0 ? 0 : Math.round((votes.filter(v => v.option_index === i).length / totalVotes) * 100))

  async function vote(index: number) {
    if (!currentUserId || myVote !== null || voting) return
    setVoting(true)
    const { error: delErr } = await supabase.from('poll_votes').delete().eq('post_id', post.id).eq('user_id', currentUserId)
    if (!delErr) {
      await supabase.from('poll_votes').insert({ post_id: post.id, user_id: currentUserId, option_index: index })
    }
    setVoting(false)
    const { data } = await supabase.from('poll_votes').select('*').eq('post_id', post.id)
    setVotes((data ?? []) as PollVote[])
    setMyVote(index)
  }

  async function remove() {
    if (!canDelete) return
    setDeleting(true)
    const { error } = await supabase.from('posts').delete().eq('id', post.id)
    setDeleting(false)
    if (!error) onDeleted?.(post.id)
  }

  const author = post.user ?? (currentUserId === post.user_id ? currentProfile : undefined)

  return (
    <article
      className="bg-card border border-border/60 rounded-2xl p-4 md:p-5"
      onClick={e => {
        if ((e.target as HTMLElement).closest('[data-nonav]')) return
        navigate(`/posts/${post.id}`)
      }}
    >
      <div className="flex gap-3">
        <button data-nonav onClick={() => navigate(`/profile/${post.user_id}`)} className="shrink-0">
          <UserAvatar
            avatar_url={author?.avatar_url}
            display_name={author?.display_name}
            verification_level={author?.verification_level}
            is_verified={author?.is_verified}
            className="size-11"
          />
        </button>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <button
              data-nonav
              onClick={() => navigate(`/profile/${post.user_id}`)}
              className="font-semibold text-[15px] hover:underline"
            >
              <DisplayName
                name={author?.display_name}
                level={author?.verification_level}
                isVerified={author?.is_verified}
              />
            </button>
            <span className="text-xs text-muted-foreground">{timeAgo(post.created_at)}</span>
            {canDelete && (
              <button
                data-nonav
                onClick={remove}
                disabled={deleting}
                className="ml-auto text-muted-foreground hover:text-destructive transition-colors"
                aria-label="Delete post"
              >
                {deleting ? <Loader2 className="size-4 animate-spin" /> : <Trash2 className="size-4" />}
              </button>
            )}
          </div>
        </div>
      </div>

      {post.content && (
        <p className="mt-3 text-[15px] leading-relaxed whitespace-pre-wrap break-words">{post.content}</p>
      )}

      {post.image_url && (
        <button data-nonav onClick={() => setImageOpen(o => !o)} className="mt-3 block w-full">
          <img
            src={post.image_url}
            alt=""
            className={cn(
              'w-full rounded-xl object-cover border border-border/50 transition-all',
              imageOpen ? 'max-h-[480px]' : 'max-h-72',
            )}
          />
        </button>
      )}

      {isPoll && (
        <div data-nonav className="mt-3 rounded-xl border border-border/60 bg-muted/30 p-3 space-y-2">
          <p className="text-sm font-semibold flex items-center gap-1.5">
            <BarChart3 className="size-4 text-primary" />
            {post.poll_question}
          </p>
          {post.poll_options.map((opt, i) => {
            const chosen = myVote === i
            const disabled = myVote !== null || !currentUserId || voting
            return (
              <button
                key={i}
                onClick={() => void vote(i)}
                disabled={disabled}
                className={cn(
                  'relative w-full overflow-hidden rounded-lg border px-3 py-2 text-sm text-left transition-all',
                  chosen
                    ? 'border-primary bg-primary/10 font-semibold'
                    : 'border-border/70 bg-background hover:border-primary/50',
                  disabled && !chosen && 'opacity-80',
                )}
              >
                <span
                  className={cn(
                    'absolute inset-y-0 left-0 bg-primary/15 transition-all duration-500',
                    myVote === null && 'w-0',
                  )}
                  style={{ width: myVote !== null ? `${pct(i)}%` : '0%' }}
                />
                <span className="relative flex items-center justify-between gap-2">
                  <span>{opt}</span>
                  {myVote !== null && (
                    <span className="text-xs font-semibold flex items-center gap-1 shrink-0">
                      {pct(i)}% ({formatCount(votes.filter(v => v.option_index === i).length)})
                    </span>
                  )}
                </span>
                {chosen && (
                  <CheckCircle2 className="absolute top-1/2 -translate-y-1/2 right-2 size-4 text-primary" />
                )}
              </button>
            )
          })}
          <p className="text-[11px] text-muted-foreground">
            {myVote === null
              ? currentUserId
                ? `${formatCount(totalVotes)} vote${totalVotes === 1 ? '' : 's'} · tap to vote`
                : 'Sign in to vote'
              : `${formatCount(totalVotes)} vote${totalVotes === 1 ? '' : 's'}`}
          </p>
        </div>
      )}

      <div className="mt-3 flex items-center gap-1 border-t border-border/50 pt-2">
        <Button
          data-nonav
          variant="ghost"
          size="sm"
          className={cn('text-muted-foreground gap-1.5', showComments && 'text-primary')}
          onClick={() => setShowComments(s => !s)}
        >
          <MessageCircle className="size-4" />
          {formatCount(commentCount)}
        </Button>
        {post.image_url && (
          <span className="text-[11px] text-muted-foreground flex items-center gap-1 ml-auto">
            <ImageIcon className="size-3.5" /> Image
          </span>
        )}
      </div>

      {showComments && (
        <div data-nonav className="mt-3 pt-3 border-t border-border/50">
          <CommentSection
            postId={post.id}
            currentUserId={currentUserId}
            currentProfile={currentProfile}
            onCountChange={setCommentCount}
            autoFocus={autoFocusComments}
          />
        </div>
      )}
    </article>
  )
}
