import { useState, useEffect } from 'react'
import { useSearchParams } from 'react-router-dom'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/contexts/AuthContext'
import { sendNotificationEmail, siteUrl } from '@/lib/api'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Send, Inbox, ArrowLeft, MessageCircle, Users } from 'lucide-react'
import { Link } from 'react-router-dom'
import { formatDistanceToNow } from 'date-fns'
import { toast } from 'sonner'
import UserAvatar from '@/components/UserAvatar'
import { DisplayName } from '@/components/VerifiedBadge'
import type { DM, Profile } from '@/types'

interface Contact {
  profile: Profile
  lastContent?: string
  lastTime?: string
  hasThread: boolean
}

const PROFILE_SELECT = 'id, display_name, avatar_url, verification_level, is_verified, followers_count'

export default function DMsPage() {
  const { profile } = useAuth()
  const [searchParams, setSearchParams] = useSearchParams()
  const [dms, setDms] = useState<(DM & { sender: Profile; recipient: Profile })[]>([])
  const [contacts, setContacts] = useState<Contact[]>([])
  const [selectedId, setSelectedId] = useState<string | null>(searchParams.get('user'))
  const [reply, setReply] = useState('')
  const [loading, setLoading] = useState(true)
  const [sending, setSending] = useState(false)

  useEffect(() => {
    if (!profile) return
    fetchDMs()
    const channel = supabase
      .channel('dms')
      .on('postgres_changes', {
        event: 'INSERT',
        schema: 'public',
        table: 'dms',
        filter: `recipient_id=eq.${profile.id}`,
      }, payload => {
        const dm = payload.new as DM & { sender: Profile; recipient: Profile }
        setDms(prev => [dm, ...prev])
      })
      .subscribe()
    return () => { supabase.removeChannel(channel) }
  }, [profile])

  useEffect(() => {
    if (!profile) return
    Promise.all([
      supabase
        .from('follows')
        .select(`follower:profiles!follows_follower_id_fkey(${PROFILE_SELECT})`)
        .eq('following_id', profile.id),
      supabase
        .from('follows')
        .select(`following:profiles!follows_following_id_fkey(${PROFILE_SELECT})`)
        .eq('follower_id', profile.id),
    ]).then(([f, g]) => {
      const followers = ((f.data ?? []) as unknown as { follower: Profile | null }[])
        .map(r => r.follower).filter((p): p is Profile => !!p)
      const following = ((g.data ?? []) as unknown as { following: Profile | null }[])
        .map(r => r.following).filter((p): p is Profile => !!p)
      const merged = [...new Map([...followers, ...following].map(p => [p.id, p])).values()]
        .filter(p => p.id !== profile.id)
      setContacts(prev => mergeContacts(prev, merged, dms))
    })
  }, [profile])

  async function fetchDMs() {
    const { data } = await supabase
      .from('dms')
      .select('*, sender:profiles!sender_id(id, display_name, avatar_url, verification_level, is_verified), recipient:profiles!recipient_id(id, display_name, avatar_url, verification_level, is_verified)')
      .or(`sender_id.eq.${profile?.id},recipient_id.eq.${profile?.id}`)
      .order('created_at', { ascending: false })
      .limit(200)
    const list = (data ?? []) as (DM & { sender: Profile; recipient: Profile })[]
    setDms(list)
    setContacts(prev => mergeContacts(prev, [], list))
    setLoading(false)
  }

  function mergeContacts(prev: Contact[], newProfiles: Profile[], dmList: typeof dms): Contact[] {
    const map = new Map<string, Contact>()
    for (const c of prev) map.set(c.profile.id, c)
    for (const p of newProfiles) {
      if (!map.has(p.id)) map.set(p.id, { profile: p, hasThread: false })
    }
    for (const dm of dmList) {
      const other = dm.sender_id === profile?.id ? dm.recipient : dm.sender
      if (!other) continue
      const existing = map.get(other.id)
      if (existing) {
        existing.hasThread = true
        if (!existing.lastTime || new Date(dm.created_at).getTime() > new Date(existing.lastTime).getTime()) {
          existing.lastContent = dm.content
          existing.lastTime = dm.created_at
        }
      } else {
        map.set(other.id, { profile: other, hasThread: true, lastContent: dm.content, lastTime: dm.created_at })
      }
    }
    return [...map.values()].sort((a, b) =>
      (b.lastTime ?? '').localeCompare(a.lastTime ?? '') ||
      (a.profile.display_name ?? '').localeCompare(b.profile.display_name ?? '')
    )
  }

  function selectConversation(userId: string) {
    setSelectedId(userId)
    setSearchParams(userId ? { user: userId } : {}, { replace: true })
    const unread = dms.find(d => d.sender_id === userId && d.recipient_id === profile?.id && !d.read)
    if (unread) markRead(unread.id)
  }

  async function handleReply(recipientId: string) {
    if (!reply.trim() || !profile) return
    setSending(true)
    try {
      const { data, error } = await supabase.from('dms').insert({
        sender_id: profile.id,
        recipient_id: recipientId,
        content: reply.trim(),
      }).select('*, sender:profiles!sender_id(id, display_name, avatar_url), recipient:profiles!recipient_id(id, display_name, avatar_url)').single()
      if (error) throw error
      setDms(prev => [data, ...prev])
      setContacts(prev => {
        const other = data.recipient
        const map = new Map(prev.map(c => [c.profile.id, c]))
        map.set(other.id, { profile: other, hasThread: true, lastContent: data.content, lastTime: data.created_at })
        return [...map.values()]
      })
      setReply('')
      void sendNotificationEmail({
        userId: recipientId,
        type: 'dm',
        subject: `New message from ${profile.display_name ?? 'a Kyemp3 user'}`,
        title: `New message from ${profile.display_name ?? 'a Kyemp3 user'}`,
        body: reply.trim().slice(0, 200),
        action: { label: 'Open messages', url: siteUrl('/messages') },
      })
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to send'
      toast.error(msg)
    } finally {
      setSending(false)
    }
  }

  async function markRead(dmId: string) {
    await supabase.from('dms').update({ read: true }).eq('id', dmId)
    setDms(prev => prev.map(d => d.id === dmId ? { ...d, read: true } : d))
  }

  if (!profile) {
    return (
      <div className="max-w-xl mx-auto px-4 py-16 text-center space-y-4">
        <h2 className="text-xl font-bold">Sign in to view messages</h2>
        <Button asChild><Link to="/auth">Sign In</Link></Button>
      </div>
    )
  }

  const unreadCount = dms.filter(d => !d.read && d.recipient_id === profile.id).length
  const selectedContact = contacts.find(c => c.profile.id === selectedId) ?? null

  const threadDms = selectedId
    ? dms
        .filter(d =>
          (d.sender_id === profile.id && d.recipient_id === selectedId) ||
          (d.recipient_id === profile.id && d.sender_id === selectedId)
        )
        .sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime())
    : []

  return (
    <div className="max-w-3xl mx-auto px-4 py-6 space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Inbox className="size-5 text-primary" />
          <h1 className="text-2xl font-extrabold tracking-tight">Messages</h1>
          {unreadCount > 0 && (
            <Badge variant="destructive" className="text-[10px]">{unreadCount} new</Badge>
          )}
        </div>
        <Button variant="ghost" size="sm" asChild>
          <Link to="/pools"><ArrowLeft className="size-4" />Back to Pools</Link>
        </Button>
      </div>

      <div className="grid sm:grid-cols-3 gap-4">
        <div className={`${selectedId ? 'hidden sm:block' : ''} sm:col-span-1 border rounded-xl bg-card overflow-hidden`}>
          <div className="h-[70vh] sm:h-[60vh] overflow-y-auto">
            {loading ? (
              <div className="p-4 space-y-3">
                {Array.from({ length: 4 }).map((_, i) => (
                  <div key={i} className="h-12 shimmer-bg rounded-lg" />
                ))}
              </div>
            ) : contacts.length === 0 ? (
              <div className="p-8 text-center text-muted-foreground text-sm">
                <Users className="size-8 mx-auto mb-2 opacity-30" />
                No conversations yet.
                <br />Follow people or check who follows you to start messaging.
              </div>
            ) : (
              <div className="divide-y">
                {contacts.map(contact => {
                  const isUnread = dms.some(d => d.sender_id === contact.profile.id && d.recipient_id === profile.id && !d.read)
                  const isSelected = contact.profile.id === selectedId
                  return (
                    <button
                      key={contact.profile.id}
                      onClick={() => selectConversation(contact.profile.id)}
                      className={`w-full text-left px-4 py-3 flex items-center gap-3 hover:bg-muted/40 transition-colors ${
                        isSelected ? 'bg-primary/5' : isUnread ? 'bg-primary/5' : ''
                      }`}
                    >
                      <UserAvatar
                        avatar_url={contact.profile.avatar_url}
                        display_name={contact.profile.display_name}
                        verification_level={contact.profile.verification_level}
                        is_verified={contact.profile.is_verified}
                        className="size-9 shrink-0"
                      />
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-sm">
                            <DisplayName
                              name={contact.profile.display_name}
                              level={contact.profile.verification_level}
                              isVerified={contact.profile.is_verified}
                            />
                          </span>
                          {isUnread && <span className="size-2 rounded-full bg-primary shrink-0" />}
                        </div>
                        <p className="text-xs text-muted-foreground truncate">
                          {contact.lastContent ?? 'Send a message…'}
                        </p>
                      </div>
                    </button>
                  )
                })}
              </div>
            )}
          </div>
        </div>

        <div className={`${selectedId ? 'fixed inset-0 z-50 flex flex-col h-dvh' : 'hidden'} sm:static sm:flex sm:flex-col sm:h-[60vh] sm:col-span-2 sm:border sm:rounded-xl bg-card`}>
          {selectedId ? (() => {
            const otherName = selectedContact?.profile.display_name ?? 'this user'
            return (
              <>
                <div className="px-4 py-3 border-b flex items-center gap-2 pt-[calc(0.75rem+env(safe-area-inset-top))] sm:pt-3">
                  <button
                    onClick={() => { setSelectedId(null); setReply(''); setSearchParams({}, { replace: true }) }}
                    className="sm:hidden -ml-1 p-1.5 rounded-full hover:bg-muted transition-colors"
                    aria-label="Back to conversations"
                  >
                    <ArrowLeft className="size-5" />
                  </button>
                  <UserAvatar
                    avatar_url={selectedContact?.profile.avatar_url}
                    display_name={selectedContact?.profile.display_name}
                    verification_level={selectedContact?.profile.verification_level}
                    is_verified={selectedContact?.profile.is_verified}
                    className="size-8"
                  />
                  <span className="font-semibold text-sm">
                    <DisplayName
                      name={otherName}
                      level={selectedContact?.profile.verification_level}
                      isVerified={selectedContact?.profile.is_verified}
                    />
                  </span>
                </div>
                <div className="flex-1 overflow-y-auto px-4 py-3 space-y-3 chat-wallpaper">
                  {threadDms.length === 0 ? (
                    <div className="flex items-center justify-center h-full text-muted-foreground text-sm text-center px-6">
                      You're connected with {otherName}.
                      <br />Start the conversation below.
                    </div>
                  ) : (
                    threadDms.map(d => (
                      <div key={d.id} className={`flex gap-2 ${d.sender_id === profile.id ? 'justify-end' : ''}`}>
                        <div className={`max-w-[80%] rounded-xl px-3 py-2 text-sm shadow-sm ${
                          d.sender_id === profile.id
                            ? 'bg-primary text-primary-foreground'
                            : 'bg-card text-foreground'
                        }`}>
                          {d.content}
                          <span className="text-[9px] block mt-1 opacity-60">
                            {formatDistanceToNow(new Date(d.created_at), { addSuffix: true })}
                          </span>
                        </div>
                      </div>
                    ))
                  )}
                </div>
                <div className="px-4 py-3 border-t flex gap-2 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
                  <Input
                    placeholder={`Send ${otherName} a message…`}
                    value={reply}
                    onChange={e => setReply(e.target.value)}
                    onKeyDown={e => e.key === 'Enter' && !e.shiftKey && (e.preventDefault(), handleReply(selectedId))}
                    disabled={sending}
                    className="flex-1"
                  />
                  <Button size="sm" onClick={() => handleReply(selectedId)} disabled={sending || !reply.trim()}>
                    <Send className="size-4" />
                  </Button>
                </div>
              </>
            )
          })() : (
            <div className="flex items-center justify-center h-full text-muted-foreground text-sm px-6 text-center">
              <div>
                <MessageCircle className="size-8 mx-auto mb-2 opacity-30" />
                Select a person to start messaging
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
