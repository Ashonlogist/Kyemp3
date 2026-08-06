import { useState, useEffect } from 'react'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/contexts/AuthContext'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { Send, Inbox, ArrowLeft, MessageCircle } from 'lucide-react'
import { Link } from 'react-router-dom'
import { formatDistanceToNow } from 'date-fns'
import { toast } from 'sonner'
import { sendNotificationEmail, siteUrl } from '@/lib/api'
import type { DM, Profile } from '@/types'

export default function DMsPage() {
  const { profile } = useAuth()
  const [dms, setDms] = useState<(DM & { sender: Profile; recipient: Profile })[]>([])
  const [selectedDm, setSelectedDm] = useState<string | null>(null)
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
        setDms(prev => [payload.new as (DM & { sender: Profile; recipient: Profile }), ...prev])
      })
      .subscribe()
    return () => { supabase.removeChannel(channel) }
  }, [profile])

  async function fetchDMs() {
    const { data } = await supabase
      .from('dms')
      .select('*, sender:profiles!sender_id(id, display_name, avatar_url), recipient:profiles!recipient_id(id, display_name, avatar_url)')
      .or(`sender_id.eq.${profile?.id},recipient_id.eq.${profile?.id}`)
      .order('created_at', { ascending: false })
      .limit(100)
    setDms((data ?? []) as (DM & { sender: Profile; recipient: Profile })[])
    setLoading(false)
  }

  async function handleReply(dmId: string, recipientId: string) {
    if (!reply.trim() || !profile) return
    setSending(true)
    try {
      const { error } = await supabase.from('dms').insert({
        sender_id: profile.id,
        recipient_id: recipientId,
        content: reply.trim(),
      })
      if (error) throw error
      setReply('')
      void sendNotificationEmail({
        userId: recipientId,
        type: 'dm',
        subject: `New message from ${profile.display_name ?? 'a Kyemp3 user'}`,
        title: `New message from ${profile.display_name ?? 'a Kyemp3 user'}`,
        body: reply.trim().slice(0, 200),
        action: { label: 'Open messages', url: siteUrl('/messages') },
      })
      toast.success('Message sent')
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
        <div className="sm:col-span-1 border rounded-xl bg-card overflow-hidden">
          <div className="h-[60vh] overflow-y-auto">
            {loading ? (
              <div className="p-4 space-y-3">
                {Array.from({ length: 4 }).map((_, i) => (
                  <div key={i} className="h-12 shimmer-bg rounded-lg" />
                ))}
              </div>
            ) : dms.length === 0 ? (
              <div className="p-8 text-center text-muted-foreground text-sm">
                <MessageCircle className="size-8 mx-auto mb-2 opacity-30" />
                No messages yet
              </div>
            ) : (
              <div className="divide-y">
                {dms.map(dm => {
                  const otherParty = dm.sender_id === profile.id ? dm.recipient : dm.sender
                  const isUnread = !dm.read && dm.recipient_id === profile.id
                  return (
                    <button
                      key={dm.id}
                      onClick={() => {
                        setSelectedDm(dm.id)
                        if (isUnread) markRead(dm.id)
                      }}
                      className={`w-full text-left px-4 py-3 flex items-center gap-3 hover:bg-muted/40 transition-colors ${
                        isUnread ? 'bg-primary/5' : ''
                      }`}
                    >
                      <Avatar className="size-9 shrink-0">
                        <AvatarFallback className="bg-primary text-primary-foreground text-xs font-bold">
                          {(otherParty as Profile)?.display_name?.charAt(0)?.toUpperCase() ?? '?'}
                        </AvatarFallback>
                      </Avatar>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-sm truncate">
                            {(otherParty as Profile)?.display_name ?? 'Unknown'}
                          </span>
                          {isUnread && <span className="size-2 rounded-full bg-primary shrink-0" />}
                        </div>
                        <p className="text-xs text-muted-foreground truncate">{dm.content}</p>
                      </div>
                    </button>
                  )
                })}
              </div>
            )}
          </div>
        </div>

        <div className="sm:col-span-2 border rounded-xl bg-card flex flex-col" style={{ height: '60vh' }}>
          {selectedDm ? (() => {
            const dm = dms.find(d => d.id === selectedDm)
            if (!dm) return <div className="flex items-center justify-center h-full text-muted-foreground text-sm">Select a conversation</div>
            const other = dm.sender_id === profile.id ? dm.recipient : dm.sender
            const otherProfile = other as Profile

            return (
              <>
                <div className="px-4 py-3 border-b flex items-center gap-2">
                  <Avatar className="size-8">
                    <AvatarFallback className="bg-primary text-primary-foreground text-xs font-bold">
                      {otherProfile?.display_name?.charAt(0)?.toUpperCase() ?? '?'}
                    </AvatarFallback>
                  </Avatar>
                  <span className="font-semibold text-sm">{otherProfile?.display_name ?? 'Unknown'}</span>
                </div>
                <div className="flex-1 overflow-y-auto px-4 py-3 space-y-3">
                  {dms
                    .filter(d =>
                      (d.sender_id === profile.id && d.recipient_id === dm.recipient_id) ||
                      (d.recipient_id === profile.id && d.sender_id === dm.sender_id)
                    )
                    .sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime())
                    .map(d => (
                      <div key={d.id} className={`flex gap-2 ${d.sender_id === profile.id ? 'justify-end' : ''}`}>
                        <div className={`max-w-[80%] rounded-xl px-3 py-2 text-sm ${
                          d.sender_id === profile.id
                            ? 'bg-primary text-primary-foreground'
                            : 'bg-muted text-muted-foreground'
                        }`}>
                          {d.content}
                          <span className="text-[9px] block mt-1 opacity-60">
                            {formatDistanceToNow(new Date(d.created_at), { addSuffix: true })}
                          </span>
                        </div>
                      </div>
                    ))}
                </div>
                <div className="px-4 py-3 border-t flex gap-2">
                  <Input
                    placeholder="Reply…"
                    value={reply}
                    onChange={e => setReply(e.target.value)}
                    onKeyDown={e => e.key === 'Enter' && !e.shiftKey && (e.preventDefault(), handleReply(selectedDm, dm.sender_id))}
                    disabled={sending}
                    className="flex-1"
                  />
                  <Button size="sm" onClick={() => handleReply(selectedDm, dm.sender_id)} disabled={sending || !reply.trim()}>
                    <Send className="size-4" />
                  </Button>
                </div>
              </>
            )
          })() : (
            <div className="flex items-center justify-center h-full text-muted-foreground text-sm">
              Select a conversation to start messaging
            </div>
          )}
        </div>
      </div>
    </div>
  )
}