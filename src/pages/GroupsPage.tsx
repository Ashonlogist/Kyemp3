import { useState, useEffect } from 'react'
import { Link } from 'react-router-dom'
import { Users, Plus, MessageCircle } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import type { Group, GroupMember } from '@/types'
import { useAuth } from '@/contexts/AuthContext'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { DisplayName } from '@/components/VerifiedBadge'
import ChatTabs from '@/components/ChatTabs'

export default function GroupsPage() {
  const { profile } = useAuth()
  const [groups, setGroups] = useState<Array<Group & { member_count: number; my_role: string | null }>>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    if (!profile) return
    void (async () => {
      try {
        const { data } = await supabase
          .from('group_members')
          .select('role, group:groups(*, creator:profiles!creator_id(id, display_name, avatar_url, verification_level, is_verified))')
          .eq('user_id', profile.id)
        const list = ((data ?? []) as unknown as { role: string; group: Group }[])
          .filter(r => r.group)
          .map(r => ({ ...r.group, my_role: r.role }))
        if (list.length > 0) {
          const ids = list.map(g => g.id)
          const { data: members } = await supabase.from('group_members').select('group_id').in('group_id', ids)
          const counts = new Map<string, number>()
          for (const m of (members ?? []) as { group_id: string }[]) {
            counts.set(m.group_id, (counts.get(m.group_id) ?? 0) + 1)
          }
          setGroups(list.map(g => ({ ...g, member_count: counts.get(g.id) ?? 1 })))
        } else {
          setGroups([])
        }
      } finally {
        setLoading(false)
      }
    })()
  }, [profile])

  if (!profile) {
    return (
      <div className="max-w-2xl mx-auto px-4 py-16 text-center space-y-4">
        <h2 className="text-xl font-bold">Sign in to view groups</h2>
        <Button asChild><Link to="/auth">Sign In</Link></Button>
      </div>
    )
  }

  return (
    <div className="max-w-2xl mx-auto px-4 py-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-extrabold tracking-tight flex items-center gap-2">
            <Users className="size-6 text-primary" />Groups
          </h1>
          <p className="text-muted-foreground text-sm mt-0.5">
            Private circles to coordinate pools and markets together.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ChatTabs />
          <Button asChild className="bg-primary hover:bg-primary/90">
            <Link to="/groups/new"><Plus className="size-4" />New Group</Link>
          </Button>
        </div>
      </div>

      {loading ? (
        <div className="space-y-3">
          {Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-20 rounded-2xl" />)}
        </div>
      ) : groups.length === 0 ? (
        <div className="text-center py-20 space-y-4 border border-dashed border-border/70 rounded-2xl">
          <Users className="size-10 mx-auto text-muted-foreground/40" />
          <div>
            <h3 className="font-bold text-lg">No groups yet</h3>
            <p className="text-sm text-muted-foreground">Create a group to pool money, share deals, and chat with your circle.</p>
          </div>
          <Button asChild size="lg"><Link to="/groups/new"><Plus className="size-4" />Create a Group</Link></Button>
        </div>
      ) : (
        <div className="space-y-3">
          {groups.map(group => (
            <Link
              key={group.id}
              to={`/groups/${group.id}`}
              className="flex items-center gap-4 rounded-2xl border border-border/60 bg-card p-4 hover:border-primary/30 hover:shadow-md transition-all card-hover"
            >
              <div className="size-12 rounded-xl bg-gradient-to-br from-primary/20 to-accent/20 flex items-center justify-center shrink-0">
                <Users className="size-5 text-primary" />
              </div>
              <div className="flex-1 min-w-0">
                <p className="font-bold text-sm truncate">{group.name}</p>
                <p className="text-xs text-muted-foreground truncate">
                  {group.member_count} member{group.member_count === 1 ? '' : 's'} · by{' '}
                  <DisplayName
                    name={group.creator?.display_name}
                    level={group.creator?.verification_level}
                    isVerified={group.creator?.is_verified}
                  />
                </p>
                {group.description && <p className="text-xs text-muted-foreground/70 mt-0.5 line-clamp-1">{group.description}</p>}
              </div>
              <MessageCircle className="size-5 text-muted-foreground/50 shrink-0" />
            </Link>
          ))}
        </div>
      )}
    </div>
  )
}
