import { useState, useEffect, useId, useRef } from 'react'
import { createPortal } from 'react-dom'
import { Trash2, ArrowLeft, X } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/contexts/AuthContext'
import type { Notification } from '@/types'
import { Button } from '@/components/ui/button'
import { Separator } from '@/components/ui/separator'
import { formatDistanceToNow } from 'date-fns'
import { Link } from 'react-router-dom'
import { cn } from '@/lib/utils'
import { RoundButton } from '@/components/kit'

const TYPE_COLORS: Record<string, string> = {
  payment_confirmed: 'bg-success/10 text-success',
  pool_confirmed: 'bg-accent/10 text-accent-foreground',
  pool_failed: 'bg-destructive/10 text-destructive',
  refund_processed: 'bg-muted text-muted-foreground',
  info: 'bg-primary/10 text-primary',
  follow: 'bg-primary/10 text-primary',
  like: 'bg-destructive/10 text-destructive',
  dm: 'bg-accent/10 text-accent-foreground',
  verification_approved: 'bg-success/10 text-success',
  verification_rejected: 'bg-destructive/10 text-destructive',
  role_change: 'bg-accent/10 text-accent-foreground',
  verification_tier: 'bg-success/10 text-success',
}

export default function NotificationBell({ tone = 'soft' }: { tone?: 'soft' | 'glass' }) {
  // Two bells can be mounted at once, and Supabase rejects a second use of a channel name.
  const channelId = useId()
  const { profile } = useAuth()
  const [notifications, setNotifications] = useState<Notification[]>([])
  const [open, setOpen] = useState(false)
  const [reading, setReading] = useState<Notification | null>(null)
  const panelRef = useRef<HTMLDivElement>(null)

  const unreadCount = notifications.filter(n => !n.read).length

  useEffect(() => {
    if (!profile) return
    fetchNotifications()

    const channel = supabase
      .channel(`notifications-${channelId}`)
      .on('postgres_changes', {
        event: 'INSERT',
        schema: 'public',
        table: 'notifications',
        filter: `user_id=eq.${profile.id}`,
      }, payload => {
        setNotifications(prev => [payload.new as Notification, ...prev])
      })
      .subscribe()

    return () => { supabase.removeChannel(channel) }
  }, [profile])

  useEffect(() => {
    if (!open) return
    const handler = (e: MouseEvent) => {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [open])

  async function fetchNotifications() {
    if (!profile) return
    const { data } = await supabase
      .from('notifications')
      .select('*')
      .eq('user_id', profile.id)
      .order('created_at', { ascending: false })
      .limit(30)
    setNotifications((data ?? []) as Notification[])
  }

  async function markAllRead() {
    if (!profile) return
    await supabase
      .from('notifications')
      .update({ read: true })
      .eq('user_id', profile.id)
      .eq('read', false)
    setNotifications(prev => prev.map(n => ({ ...n, read: true })))
  }

  async function clearAll() {
    if (!profile) return
    await supabase.from('notifications').delete().eq('user_id', profile.id)
    setNotifications([])
    setOpen(false)
  }

  async function markRead(id: string) {
    await supabase.from('notifications').update({ read: true }).eq('id', id)
    setNotifications(prev => prev.map(x => x.id === id ? { ...x, read: true } : x))
    if (reading?.id === id) setReading(prev => prev ? { ...prev, read: true } : prev)
  }

  async function openReader(n: Notification) {
    setOpen(false)
    setReading(n)
    if (!n.read) void markRead(n.id)
  }

  async function deleteNotification(id: string) {
    await supabase.from('notifications').delete().eq('id', id)
    setNotifications(prev => prev.filter(x => x.id !== id))
    setReading(null)
  }

  if (!profile) return null

  return (
    <div className="relative" ref={panelRef}>
      <RoundButton
        icon="bell"
        tone={tone}
        label={unreadCount > 0 ? `Notifications, ${unreadCount} unread` : 'Notifications'}
        onClick={() => setOpen(o => !o)}
      />
      {unreadCount > 0 && (
        <span aria-hidden="true" className="pointer-events-none absolute -top-0.5 -right-0.5 min-w-5 h-5 px-1 rounded-full bg-brand text-ink text-xs font-semibold flex items-center justify-center">
          {unreadCount > 9 ? '9+' : unreadCount}
        </span>
      )}

      {open && (
        <div className="fixed left-4 right-4 top-16 z-50 max-h-[70vh] rounded-[28px] bg-popover text-popover-foreground shadow-2xl flex flex-col overflow-hidden sm:absolute sm:left-auto sm:right-0 sm:top-full sm:mt-2 sm:w-80 sm:max-h-[420px]">
          <div className="flex items-center justify-between px-4 py-3 border-b">
            <span className="font-semibold text-sm">Notifications</span>
            <div className="flex items-center gap-1">
              {unreadCount > 0 && (
                <Button variant="ghost" size="sm" className="text-xs h-6 px-2" onClick={markAllRead}>
                  Mark all read
                </Button>
              )}
              {notifications.length > 0 && (
                <Button variant="ghost" size="icon" className="size-6 text-muted-foreground hover:text-destructive" onClick={() => void clearAll()} title="Clear all">
                  <Trash2 className="size-3.5" />
                </Button>
              )}
            </div>
          </div>

          <div className="overflow-y-auto flex-1">
            {notifications.length === 0 ? (
              <div className="text-center py-8 text-muted-foreground text-sm">No notifications yet</div>
            ) : notifications.map((n, i) => (
              <div key={n.id}>
                {i > 0 && <Separator />}
                <div
                  className={cn(
                    'px-4 py-3 cursor-pointer hover:bg-muted/40 transition-colors',
                    !n.read && 'bg-primary/5'
                  )}
                  onClick={() => openReader(n)}
                >
                  <div className="flex items-start gap-2.5">
                    <span className={cn('mt-0.5 rounded-full px-1.5 py-0.5 text-[10px] font-bold shrink-0', TYPE_COLORS[n.type] ?? TYPE_COLORS.info)}>
                      {n.type.replace(/_/g, ' ')}
                    </span>
                    {!n.read && <span className="size-1.5 rounded-full bg-primary mt-1.5 shrink-0" />}
                  </div>
                  <p className="text-sm font-medium mt-1">{n.title}</p>
                  <p className="text-xs text-muted-foreground leading-relaxed">{n.body}</p>
                  <div className="flex items-center justify-between mt-1.5">
                    <span className="text-[10px] text-muted-foreground">
                      {formatDistanceToNow(new Date(n.created_at), { addSuffix: true })}
                    </span>
                    {n.pool_id && (
                      <Link
                        to={`/pools/${n.pool_id}`}
                        className="text-[10px] text-primary hover:underline"
                        onClick={() => setOpen(false)}
                      >
                        View pool →
                      </Link>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {reading && createPortal(
        <div
          className="fixed inset-0 z-[60] bg-black/40 flex items-end sm:items-center sm:justify-center"
          onClick={() => setReading(null)}
        >
          <div
            className="bg-card w-full sm:max-w-lg max-h-[85vh] flex flex-col rounded-t-2xl sm:rounded-2xl shadow-2xl overflow-hidden"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-4 py-3 border-b bg-background/60 backdrop-blur sticky top-0">
              <div className="flex items-center gap-2">
                <Button variant="ghost" size="icon" className="size-8 sm:hidden" onClick={() => setReading(null)}>
                  <ArrowLeft className="size-4" />
                </Button>
                <span className="font-bold text-sm">Notification</span>
              </div>
              <Button variant="ghost" size="icon" className="size-8" onClick={() => setReading(null)}>
                <X className="size-4" />
              </Button>
            </div>

            <div className="overflow-y-auto flex-1 p-4 space-y-4">
              <span className={cn('inline-block rounded-full px-2 py-0.5 text-[10px] font-bold', TYPE_COLORS[reading.type] ?? TYPE_COLORS.info)}>
                {reading.type.replace(/_/g, ' ')}
              </span>
              <div>
                <h3 className="font-bold text-lg">{reading.title}</h3>
                <p className="text-sm text-muted-foreground leading-relaxed mt-1 whitespace-pre-wrap">{reading.body}</p>
              </div>
              <div className="flex items-center justify-between text-[10px] text-muted-foreground">
                <span>{formatDistanceToNow(new Date(reading.created_at), { addSuffix: true })}</span>
                {reading.pool_id && (
                  <Link to={`/pools/${reading.pool_id}`} className="text-primary font-semibold hover:underline" onClick={() => setReading(null)}>
                    View pool →
                  </Link>
                )}
              </div>
            </div>

            <div className="p-3 border-t flex gap-2">
              <Button variant="outline" size="sm" className="flex-1 text-destructive" onClick={() => void deleteNotification(reading.id)}>
                <Trash2 className="size-3.5" /> Clear this notification
              </Button>
              <Button size="sm" className="flex-1" onClick={() => setReading(null)}>Done</Button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  )
}
