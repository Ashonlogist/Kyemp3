import { useState, useEffect, useRef } from 'react'
import { db } from '@/lib/db'
import { addOnce, watchNew } from '@/lib/live'
import { useAuth } from '@/contexts/AuthContext'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { Send, MessageSquare, X } from 'lucide-react'
import { formatDistanceToNow } from 'date-fns'
import { toast } from 'sonner'
import type { Message, Profile } from '@/types'
import { DisplayName } from '@/components/VerifiedBadge'

interface Props {
  poolId: string
  onClose?: () => void
}

export default function PoolChatRoom({ poolId, onClose }: Props) {
  const { profile } = useAuth()
  const [chatRoom, setChatRoom] = useState<{ id: string } | null>(null)
  const [messages, setMessages] = useState<(Message & { sender: Profile })[]>([])
  const [input, setInput] = useState('')
  const [loading, setLoading] = useState(true)
  const [sending, setSending] = useState(false)
  const scrollRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!profile || !poolId) return
    loadChatRoom()
  }, [profile, poolId])

  const roomId = chatRoom?.id
  useEffect(() => {
    if (!roomId) return
    return watchNew<Message & { sender: Profile }>(
      { table: 'messages', column: 'chat_room_id', value: roomId, select: '*, sender:profiles!sender_id(id, display_name, avatar_url, verification_level, is_verified)' },
      row => setMessages(prev => addOnce(prev, row)))
  }, [roomId])

  async function loadChatRoom() {
    try {
      const { data: room } = await db
        .from('chat_rooms')
        .select('id')
        .eq('pool_id', poolId)
        .maybeSingle()

      let roomId: string
      if (room) {
        roomId = room.id
      } else {
        const { data: newRoom, error: roomErr } = await db
          .from('chat_rooms')
          .insert({ pool_id: poolId })
          .select('id')
          .single()
        if (roomErr) throw roomErr
        roomId = newRoom.id
      }

      setChatRoom({ id: roomId })

      const { data: msgs } = await db
        .from('messages')
        .select('*, sender:profiles!sender_id(id, display_name, avatar_url, verification_level, is_verified)')
        .eq('chat_room_id', roomId)
        .order('created_at', { ascending: true })
        .limit(200)

      setMessages((msgs ?? []) as (Message & { sender: Profile })[])
    } catch (err) {
      console.error('Failed to load chat room:', err)
    } finally {
      setLoading(false)
    }
  }

  async function handleSend() {
    if (!input.trim() || !chatRoom || !profile) return
    setSending(true)
    try {
      const { data, error } = await db.from('messages').insert({
        chat_room_id: chatRoom.id,
        content: input.trim(),
      }).select('*, sender:profiles!sender_id(id, display_name, avatar_url, verification_level, is_verified)').single()
      if (error) throw error
      setMessages(prev => addOnce(prev, data))
      setInput('')
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to send message'
      toast.error(msg)
    } finally {
      setSending(false)
    }
  }

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight
    }
  }, [messages])

  if (!profile) return null

  return (
    <div className="border rounded-xl bg-card flex flex-col" style={{ height: 400 }}>
      <div className="flex items-center justify-between px-4 py-3 border-b">
        <div className="flex items-center gap-2">
          <MessageSquare className="size-4 text-primary" />
          <span className="font-semibold text-sm">Pool Chat</span>
        </div>
        {onClose && (
          <Button variant="ghost" size="icon" className="size-7" onClick={onClose}>
            <X className="size-4" />
          </Button>
        )}
      </div>

      <ScrollArea className="flex-1 px-4 py-3 space-y-3" ref={scrollRef as React.RefObject<HTMLDivElement>}>
        {loading ? (
          <div className="text-center text-muted-foreground text-sm py-8">Loading messages…</div>
        ) : messages.length === 0 ? (
          <div className="text-center text-muted-foreground text-sm py-8">
            No messages yet. Start the conversation!
          </div>
        ) : (
          messages.map(msg => (
            <div key={msg.id} className={`flex gap-2 ${msg.sender_id === profile.id ? 'justify-end' : ''}`}>
              {msg.sender_id !== profile.id && (
                <Avatar className="size-6 shrink-0 mt-0.5">
                  <AvatarFallback className="bg-primary text-primary-foreground text-[10px] font-bold">
                    {(msg.sender as Profile)?.display_name?.charAt(0)?.toUpperCase() ?? '?'}
                  </AvatarFallback>
                </Avatar>
              )}
              <div className={`max-w-[80%] rounded-xl px-3 py-2 text-sm ${
                msg.sender_id === profile.id
                  ? 'bg-primary text-primary-foreground'
                  : 'bg-muted text-muted-foreground'
              }`}>
                {msg.sender_id !== profile.id && (
                  <span className="text-[10px] font-semibold block mb-0.5 opacity-70">
                    <DisplayName
                      name={(msg.sender as Profile)?.display_name}
                      level={(msg.sender as Profile)?.verification_level}
                      isVerified={(msg.sender as Profile)?.is_verified}
                    />
                  </span>
                )}
                {msg.content}
                <span className={`text-[9px] block mt-1 opacity-60 ${
                  msg.sender_id === profile.id ? 'text-right' : ''
                }`}>
                  {formatDistanceToNow(new Date(msg.created_at), { addSuffix: true })}
                </span>
              </div>
            </div>
          ))
        )}
      </ScrollArea>

      <div className="px-4 py-3 border-t flex gap-2">
        <Input
          placeholder="Type a message…"
          value={input}
          onChange={e => setInput(e.target.value)}
          onKeyDown={e => e.key === 'Enter' && !e.shiftKey && (e.preventDefault(), handleSend())}
          disabled={sending}
          className="flex-1"
        />
        <Button size="sm" onClick={handleSend} disabled={sending || !input.trim()}>
          <Send className="size-4" />
        </Button>
      </div>
    </div>
  )
}