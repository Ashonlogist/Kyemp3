import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Loader2, MessageCircle, Send, Trash2 } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import UserAvatar from '@/components/UserAvatar'
import { DisplayName } from '@/components/VerifiedBadge'
import { timeAgo } from '@/lib/utils'
import { cn } from '@/lib/utils'
import type { Comment, Profile } from '@/types'

interface CommentRow extends Comment {
  user: Profile
}

interface CommentSectionProps {
  postId?: string
  poolId?: string
  currentUserId: string | null
  currentProfile?: Profile | null
  autoFocus?: boolean
  onCountChange?: (n: number) => void
}

interface CommentNode {
  comment: CommentRow
  replies: CommentNode[]
}

export default function CommentSection({
  postId,
  poolId,
  currentUserId,
  currentProfile,
  autoFocus,
  onCountChange,
}: CommentSectionProps) {
  const navigate = useNavigate()
  const [comments, setComments] = useState<CommentNode[]>([])
  const [loading, setLoading] = useState(true)
  const [draft, setDraft] = useState('')
  const [replyTo, setReplyTo] = useState<CommentRow | null>(null)
  const [posting, setPosting] = useState(false)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    const target = postId ? { post_id: postId } : { pool_id: poolId }
    const { data, error: err } = await supabase
      .from('comments')
      .select('*, user:profiles(*)')
      .match(target)
      .order('created_at', { ascending: true })
    if (!err) {
      const rows = (data ?? []) as unknown as CommentRow[]
      const top: CommentNode[] = []
      const map = new Map<string, CommentNode>()
      for (const row of rows) {
        const node = { comment: row, replies: [] }
        map.set(row.id, node)
        if (row.parent_id && map.has(row.parent_id)) {
          map.get(row.parent_id)!.replies.push(node)
        } else {
          top.push(node)
        }
      }
      setComments(top)
      onCountChange?.(rows.length)
    }
    setLoading(false)
  }, [postId, poolId, onCountChange])

  useEffect(() => {
    void load()
  }, [load])

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const content = draft.trim()
    if (!content || !currentUserId || posting) return
    setPosting(true)
    setError('')
    const { error: err } = await supabase.from('comments').insert({
      post_id: postId ?? null,
      pool_id: poolId ?? null,
      parent_id: replyTo?.id ?? null,
      user_id: currentUserId,
      content,
    })
    setPosting(false)
    if (err) {
      setError(err.message)
      return
    }
    setDraft('')
    setReplyTo(null)
    void load()
  }

  async function remove(comment: CommentRow) {
    const { error: err } = await supabase.from('comments').delete().eq('id', comment.id)
    if (!err) void load()
  }

  const canDelete = (c: CommentRow) => currentUserId === c.user_id || currentProfile?.role === 'admin'

  function renderComment(node: CommentNode, depth: number) {
    const c = node.comment
    return (
      <div key={c.id} className={cn(depth > 0 && 'ml-9 md:ml-11 mt-2')}>
        <div className="flex gap-2.5">
          <button
            onClick={() => navigate(`/profile/${c.user_id}`)}
            className="mt-0.5 shrink-0"
          >
            <UserAvatar
              avatar_url={c.user?.avatar_url}
              display_name={c.user?.display_name}
              verification_level={c.user?.verification_level}
              is_verified={c.user?.is_verified}
              className="size-8"
            />
          </button>
          <div className="flex-1 min-w-0">
            <div className="bg-muted/50 border border-border/60 rounded-2xl rounded-tl-sm px-3.5 py-2.5">
              <div className="flex items-center gap-2">
                <button
                  onClick={() => navigate(`/profile/${c.user_id}`)}
                  className="text-sm font-semibold hover:underline truncate"
                >
                  <DisplayName
                    name={c.user?.display_name}
                    level={c.user?.verification_level}
                    isVerified={c.user?.is_verified}
                  />
                </button>
                <span className="text-[11px] text-muted-foreground shrink-0">{timeAgo(c.created_at)}</span>
              </div>
              <p className="text-sm whitespace-pre-wrap break-words mt-0.5">{c.content}</p>
            </div>
            <div className="flex items-center gap-3 mt-1 px-1">
              {currentUserId && (
                <button
                  onClick={() => setReplyTo(replyTo?.id === c.id ? null : c)}
                  className="text-xs text-muted-foreground hover:text-foreground font-medium transition-colors"
                >
                  Reply
                </button>
              )}
              {canDelete(c) && (
                <button
                  onClick={() => remove(c)}
                  className="text-xs text-muted-foreground hover:text-destructive font-medium transition-colors flex items-center gap-1"
                >
                  <Trash2 className="size-3" /> Delete
                </button>
              )}
            </div>
            {node.replies.map(r => renderComment(r, depth + 1))}
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-3">
      <form onSubmit={submit} className="flex gap-2.5">
        <Avatar className="size-8 shrink-0">
          <AvatarImage src={currentProfile?.avatar_url ?? undefined} />
          <AvatarFallback className="bg-primary/15 text-primary text-xs font-bold">
            {(currentProfile?.display_name ?? '?').charAt(0).toUpperCase()}
          </AvatarFallback>
        </Avatar>
        <div className="flex-1 space-y-2">
          {replyTo && (
            <div className="flex items-center justify-between text-xs text-muted-foreground bg-muted/50 rounded-lg px-3 py-1.5">
              <span>
                Replying to <b>{replyTo.user?.display_name}</b>
              </span>
              <button onClick={() => setReplyTo(null)} className="text-muted-foreground hover:text-foreground">
                ✕
              </button>
            </div>
          )}
          <Textarea
            value={draft}
            onChange={e => setDraft(e.target.value)}
            placeholder={currentUserId ? 'Write a comment…' : 'Sign in to comment'}
            disabled={!currentUserId}
            rows={1}
            autoFocus={autoFocus}
            className="min-h-9 resize-none text-sm"
          />
          {error && <p className="text-xs text-destructive">{error}</p>}
          {currentUserId && draft.trim().length > 0 && (
            <div className="flex justify-end">
              <Button type="submit" size="sm" disabled={posting}>
                {posting ? <Loader2 className="size-3.5 animate-spin" /> : <Send className="size-3.5" />}
                {replyTo ? 'Reply' : 'Comment'}
              </Button>
            </div>
          )}
        </div>
      </form>

      {loading ? (
        <div className="flex items-center justify-center py-4">
          <Loader2 className="size-4 animate-spin text-muted-foreground" />
        </div>
      ) : comments.length === 0 ? (
        <p className="text-xs text-muted-foreground px-1 pb-1 flex items-center gap-1.5">
          <MessageCircle className="size-3.5" /> No comments yet
        </p>
      ) : (
        <div className="space-y-3">{comments.map(c => renderComment(c, 0))}</div>
      )}
    </div>
  )
}
