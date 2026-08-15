import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import {
  ArrowLeft, Send, Users, Plus, LayoutGrid, Store, UserPlus, Trash2
} from 'lucide-react'
import { supabase } from '@/lib/supabase'
import type { Group, GroupMessage, GroupMember } from '@/types'
import { useAuth } from '@/contexts/AuthContext'
import { sendGroupMessage, addGroupMember, removeGroupMember } from '@/lib/api'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import { DisplayName } from '@/components/VerifiedBadge'
import { formatDistanceToNow } from 'date-fns'
import { toast } from 'sonner'

const PROFILE_SELECT = 'id, display_name, avatar_url, verification_level, is_verified'

export default function GroupDetailPage() {
  const { id } = useParams<{ id: string }>()
  const { profile } = useAuth()
  const [group, setGroup] = useState<Group | null>(null)
  const [members, setMembers] = useState<GroupMember[]>([])
  const [messages, setMessages] = useState<GroupMessage[]>([])
  const [text, setText] = useState('')
  const [loading, setLoading] = useState(true)
  const [sending, setSending] = useState(false)
  const [showMembers, setShowMembers] = useState(false)
  const [addUserId, setAddUserId] = useState('')
  const [notFound, setNotFound] = useState(false)
  const scrollRef = useRef<HTMLDivElement>(null)
  const myMembership = members.find(m => m.user_id === profile?.id)
  const isAdmin = myMembership?.role === 'owner' || myMembership?.role === 'admin'

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight })
  }, [messages.length])

  const load = useCallback(async () => {
    if (!id) return
    const [gRes, mRes] = await Promise.all([
      supabase.from('groups').select('*').eq('id', id).maybeSingle(),
      supabase.from('group_members').select('*, user:profiles!user_id(id, display_name, avatar_url, verification_level, is_verified)').eq('group_id', id),
    ])
    if (!gRes.data) { setNotFound(true); setLoading(false); return }
    setGroup(gRes.data as Group)
    setMembers((mRes.data ?? []) as GroupMember[])
    setLoading(false)
  }, [id])

  useEffect(() => { void load() }, [load])

  const loadMessages = useCallback(async () => {
    if (!id) return
    const { data } = await supabase
      .from('group_messages')
      .select('*, sender:profiles!sender_id(id, display_name, avatar_url, verification_level, is_verified), pool:pools(*), market:markets(*)')
      .eq('group_id', id)
      .order('created_at', { ascending: false })
      .limit(100)
    setMessages(((data ?? []) as GroupMessage[]).slice().reverse())
  }, [id])

  useEffect(() => { void loadMessages() }, [loadMessages])

  useEffect(() => {
    if (!id) return
    const channel = supabase
      .channel(`group-messages-${id}`)
      .on('postgres_changes', {
        event: 'INSERT',
        schema: 'public',
        table: 'group_messages',
        filter: `group_id=eq.${id}`,
      }, async payload => {
        const msg = payload.new as GroupMessage
        const { data: full } = await supabase
          .from('group_messages')
          .select('*, sender:profiles!sender_id(id, display_name, avatar_url, verification_level, is_verified), pool:pools(*), market:markets(*)')
          .eq('id', msg.id)
          .maybeSingle()
        if (full) setMessages(prev => [...prev, full as GroupMessage])
      })
      .subscribe()
    return () => { supabase.removeChannel(channel) }
  }, [id])

  async function handleSend() {
    if (!id || !text.trim() || !profile) return
    setSending(true)
    try {
      await sendGroupMessage({ group_id: id, content: text.trim() })
      setText('')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to send')
    } finally {
      setSending(false)
    }
  }

  async function handleAdd() {
    if (!id || !addUserId.trim()) return
    try {
      await addGroupMember(id, addUserId.trim())
      setAddUserId('')
      toast.success('Member added')
      void load()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not add member')
    }
  }

  async function handleRemove(member: GroupMember) {
    if (!id) return
    try {
      await removeGroupMember(id, member.user_id)
      toast.success('Member removed')
      void load()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not remove member')
    }
  }

  if (loading) {
    return (
      <div className="max-w-2xl mx-auto px-4 py-8 space-y-4">
        <Skeleton className="h-8 w-56" />
        <Skeleton className="h-96 w-full rounded-2xl" />
      </div>
    )
  }

  if (notFound || !group) {
    return (
      <div className="max-w-xl mx-auto px-4 py-16 text-center space-y-4">
        <Users className="size-10 text-muted-foreground/40 mx-auto" />
        <p>Group not found or you're not a member.</p>
        <Button asChild><Link to="/groups">Back to Groups</Link></Button>
      </div>
    )
  }

  return (
    <div className="max-w-2xl mx-auto px-4 py-6 space-y-4">
      <div className="flex items-center justify-between">
        <Button variant="ghost" size="sm" asChild>
          <Link to="/groups"><ArrowLeft className="size-4" />Back to Groups</Link>
        </Button>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => setShowMembers(o => !o)}>
            <Users className="size-4" />{members.length}
          </Button>
          {isAdmin && (
            <Button size="sm" asChild className="bg-primary hover:bg-primary/90">
              <Link to={`/pools/new?group=${group.id}`}><Plus className="size-4" />Pool</Link>
            </Button>
          )}
          {isAdmin && (
            <Button size="sm" variant="outline" asChild>
              <Link to={`/markets/new?group=${group.id}`}><Store className="size-4" />Market</Link>
            </Button>
          )}
        </div>
      </div>

      <div className="rounded-2xl overflow-hidden border border-border/60">
        {group.cover_image_url ? (
          <div className="h-32 bg-cover bg-center" style={{ backgroundImage: `url(${group.cover_image_url})` }} />
        ) : (
          <div className="h-24 bg-gradient-to-br from-primary/30 via-primary/10 to-accent/30" />
        )}
        <div className="p-4 bg-card">
          <h1 className="text-xl font-extrabold tracking-tight">{group.name}</h1>
          {group.description && <p className="text-sm text-muted-foreground mt-1">{group.description}</p>}
        </div>
      </div>

      {showMembers && (
        <div className="rounded-2xl border border-border/60 bg-card p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-bold text-sm flex items-center gap-1.5"><Users className="size-4 text-primary" />Members</h2>
            {isAdmin && (
              <div className="flex gap-2">
                <Input value={addUserId} onChange={e => setAddUserId(e.target.value)} placeholder="User ID" className="h-8 w-40 text-xs" />
                <Button size="sm" variant="outline" onClick={() => void handleAdd()}><UserPlus className="size-3" />Add</Button>
              </div>
            )}
          </div>
          <div className="space-y-2">
            {members.map(member => (
              <div key={member.id} className="flex items-center justify-between gap-2">
                <Link to={`/profile/${member.user_id}`} className="flex items-center gap-2.5 min-w-0 flex-1">
                  <div className="size-8 rounded-full bg-primary/15 flex items-center justify-center shrink-0">
                    <span className="text-[10px] font-black text-primary">
                      {(member.user?.display_name ?? '?').slice(0, 2).toUpperCase()}
                    </span>
                  </div>
                  <span className="text-sm font-semibold truncate">
                    <DisplayName
                      name={member.user?.display_name}
                      level={member.user?.verification_level}
                      isVerified={member.user?.is_verified}
                    />
                  </span>
                </Link>
                <Badge variant={member.role === 'owner' ? 'accent' : member.role === 'admin' ? 'warning' : 'secondary'} className="text-[10px]">
                  {member.role}
                </Badge>
                {isAdmin && member.user_id !== profile?.id && (
                  <Button size="icon" variant="ghost" className="size-7 text-muted-foreground hover:text-destructive" onClick={() => void handleRemove(member)}>
                    <Trash2 className="size-3.5" />
                  </Button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="border rounded-2xl bg-card overflow-hidden">
        <div ref={scrollRef} className="h-[60vh] overflow-y-auto px-4 py-3 space-y-3 chat-wallpaper">
          {messages.length === 0 ? (
            <div className="flex items-center justify-center h-full text-muted-foreground text-sm text-center px-6">
              <div>
                <Users className="size-8 mx-auto mb-2 opacity-30" />
                No messages yet.
                {isAdmin && <>Create a pool or market to start coordinating.</>}
              </div>
            </div>
          ) : messages.map(msg => {
            const mine = msg.sender_id === profile?.id
            return (
              <div key={msg.id} className={`flex gap-2 ${mine ? 'justify-end' : ''}`}>
                <div className={`max-w-[85%] rounded-xl px-3 py-2 text-sm shadow-sm ${mine ? 'bg-primary text-primary-foreground' : 'bg-muted/50 text-foreground'}`}>
                  {!mine && (
                    <p className="text-[10px] font-bold mb-0.5 opacity-70">
                      <DisplayName
                        name={msg.sender?.display_name}
                        level={msg.sender?.verification_level}
                        isVerified={msg.sender?.is_verified}
                      />
                    </p>
                  )}
                  <p className="whitespace-pre-wrap break-words">{msg.content}</p>
                  {msg.message_type !== 'text' && msg.pool && (
                    <Link
                      to={`/pools/${msg.pool.id}`}
                      className={`mt-2 flex items-center gap-2 rounded-lg p-2 text-xs font-semibold ${mine ? 'bg-primary-foreground/10 hover:bg-primary-foreground/20' : 'bg-primary/10 text-primary hover:bg-primary/20'}`}
                    >
                      <LayoutGrid className="size-4 shrink-0" />{msg.pool.title}
                    </Link>
                  )}
                  {msg.message_type !== 'text' && msg.market && (
                    <Link
                      to={`/markets/${msg.market.id}`}
                      className={`mt-2 flex items-center gap-2 rounded-lg p-2 text-xs font-semibold ${mine ? 'bg-primary-foreground/10 hover:bg-primary-foreground/20' : 'bg-primary/10 text-primary hover:bg-primary/20'}`}
                    >
                      <Store className="size-4 shrink-0" />{msg.market.title}
                    </Link>
                  )}
                  <span className="text-[9px] block mt-1 opacity-60">
                    {formatDistanceToNow(new Date(msg.created_at), { addSuffix: true })}
                  </span>
                </div>
              </div>
            )
          })}
        </div>
        <div className="px-4 py-3 border-t flex gap-2">
          <Input
            placeholder="Message your group…"
            value={text}
            onChange={e => setText(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && !e.shiftKey && (e.preventDefault(), void handleSend())}
            disabled={sending}
            className="flex-1"
          />
          <Button size="sm" onClick={() => void handleSend()} disabled={sending || !text.trim()}>
            <Send className="size-4" />
          </Button>
        </div>
      </div>
    </div>
  )
}
