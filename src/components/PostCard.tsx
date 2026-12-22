import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { CheckCircle2, Loader2, Trash2 } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { Icon } from '@/components/kit'
import FollowButton from '@/components/FollowButton'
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
  showFollow?: boolean
}

export default function PostCard({ post, currentUserId, currentProfile, onDeleted, expandComments, autoFocusComments, showFollow }: PostCardProps) {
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
      className="pt-[34px] cursor-pointer"
      onClick={e => {
        if ((e.target as HTMLElement).closest('[data-nonav]')) return
        navigate(`/posts/${post.id}`)
      }}
    >
      <div className="flex items-center gap-3">
        <button data-nonav onClick={() => navigate(`/profile/${post.user_id}`)} className="flex min-w-0 flex-1 items-center gap-3 text-left">
          <UserAvatar avatar_url={author?.avatar_url} display_name={author?.display_name} className="size-11" />
          <span className="min-w-0">
            <DisplayName name={author?.display_name} level={author?.verification_level} isVerified={author?.is_verified} className="font-semibold tracking-[-0.004em]" />
            <span className="block text-[15px] text-muted-foreground">{timeAgo(post.created_at)}</span>
          </span>
        </button>
        {canDelete && (
          <button data-nonav onClick={remove} disabled={deleting} className="flex size-11 items-center justify-center rounded-full text-muted-foreground hover:bg-secondary hover:text-destructive transition-colors" aria-label="Delete post">
            {deleting ? <Loader2 className="size-4 animate-spin" /> : <Trash2 className="size-4" />}
          </button>
        )}
        {showFollow && currentUserId !== post.user_id && <span data-nonav><FollowButton userId={post.user_id} /></span>}
      </div>

      {post.content && (
        <p className="mt-3.5 text-[17px] tracking-[-0.004em] whitespace-pre-wrap break-words">{post.content}</p>
      )}

      {post.image_url && (
        <button data-nonav onClick={() => setImageOpen(o => !o)} className="mt-3.5 block w-full" aria-label={imageOpen ? 'Shrink photo' : 'Show full photo'}>
          <img
            src={post.image_url}
            alt=""
            className={cn(
              'w-full rounded-[28px] object-cover',
              imageOpen ? 'max-h-none' : 'max-h-[420px]',
            )}
          />
        </button>
      )}

      {isPoll && (
        <div data-nonav className="mt-3.5 rounded-[28px] bg-muted p-5 space-y-2">
          <p className="pb-1 text-[17px] font-medium">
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
                  'relative w-full overflow-hidden rounded-full bg-background min-h-12 px-5 text-left transition-colors',
                  chosen
                    ? 'font-medium shadow-[inset_0_0_0_1.5px_var(--primary)]'
                    : 'enabled:hover:bg-accent',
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
                    <span className="text-[15px] shrink-0 pr-5">
                      {pct(i)}% ({formatCount(votes.filter(v => v.option_index === i).length)})
                    </span>
                  )}
                </span>
                {chosen && (
                  <CheckCircle2 className="absolute top-1/2 -translate-y-1/2 right-4 size-4 text-primary" />
                )}
              </button>
            )
          })}
          <p className="pt-1 text-[15px] text-muted-foreground">
            {myVote === null
              ? currentUserId
                ? `${formatCount(totalVotes)} vote${totalVotes === 1 ? '' : 's'}, tap to vote`
                : 'Sign in to vote'
              : `${formatCount(totalVotes)} vote${totalVotes === 1 ? '' : 's'}`}
          </p>
        </div>
      )}

      <button
        data-nonav aria-expanded={showComments} aria-label={`${commentCount} ${commentCount === 1 ? 'comment' : 'comments'}`}
        className="mt-1.5 flex min-h-[46px] items-center gap-[7px] pr-3" onClick={() => setShowComments(s => !s)}
      >
        <Icon name="chat" className="size-[22px]" />
        {formatCount(commentCount)}
      </button>

      {showComments && (
        <div data-nonav className="pt-2">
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
