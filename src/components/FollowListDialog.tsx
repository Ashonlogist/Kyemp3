import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Loader2, MessageCircle, Users } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import type { Profile } from '@/types'
import { useAuth } from '@/contexts/AuthContext'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Button } from '@/components/ui/button'
import UserAvatar from '@/components/UserAvatar'
import { DisplayName } from '@/components/VerifiedBadge'
import FollowButton from '@/components/FollowButton'

interface FollowListDialogProps {
  userId: string
  userName: string | null
  open: boolean
  onOpenChange: (open: boolean) => void
  initialTab?: 'followers' | 'following'
}

export default function FollowListDialog({
  userId,
  userName,
  open,
  onOpenChange,
  initialTab = 'followers',
}: FollowListDialogProps) {
  const navigate = useNavigate()
  const { profile } = useAuth()
  const [tab, setTab] = useState<'followers' | 'following'>(initialTab)
  const [followers, setFollowers] = useState<Profile[]>([])
  const [following, setFollowing] = useState<Profile[]>([])
  const [followingIds, setFollowingIds] = useState<Set<string>>(new Set())
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    if (!open) return
    setLoading(true)
    setTab(initialTab)
    if (profile) {
      supabase
        .from('follows')
        .select('following_id')
        .eq('follower_id', profile.id)
        .then(({ data }) => {
          setFollowingIds(new Set((data ?? []).map((r: { following_id: string }) => r.following_id)))
        })
    }
    Promise.all([
      supabase
        .from('follows')
        .select('follower:profiles!follows_follower_id_fkey(*)')
        .eq('following_id', userId),
      supabase
        .from('follows')
        .select('following:profiles!follows_following_id_fkey(*)')
        .eq('follower_id', userId),
    ]).then(([f, g]) => {
      const fRows = (f.data ?? []) as unknown as { follower: Profile | null }[]
      const gRows = (g.data ?? []) as unknown as { following: Profile | null }[]
      setFollowers(
        fRows.map(r => r.follower).filter((p): p is Profile => !!p),
      )
      setFollowing(
        gRows.map(r => r.following).filter((p): p is Profile => !!p),
      )
      setLoading(false)
    })
  }, [open, userId, initialTab, profile?.id])

  function refreshFollowingIds() {
    if (!profile) return
    supabase
      .from('follows')
      .select('following_id')
      .eq('follower_id', profile.id)
      .then(({ data }) => {
        setFollowingIds(new Set((data ?? []).map((r: { following_id: string }) => r.following_id)))
      })
  }

  function renderRow(p: Profile) {
    const isSelf = profile?.id === p.id
    return (
      <div key={p.id} className="flex items-center gap-3 px-1 py-2.5 rounded-xl hover:bg-muted/50 transition-colors">
        <button onClick={() => { onOpenChange(false); navigate(`/profile/${p.id}`) }} className="shrink-0">
          <UserAvatar
            avatar_url={p.avatar_url}
            display_name={p.display_name}
            verification_level={p.verification_level}
            is_verified={p.is_verified}
            className="size-11"
          />
        </button>
        <div className="flex-1 min-w-0">
          <button
            onClick={() => { onOpenChange(false); navigate(`/profile/${p.id}`) }}
            className="font-semibold text-sm hover:underline block"
          >
            <DisplayName
              name={p.display_name}
              level={p.verification_level}
              isVerified={p.is_verified}
            />
          </button>
          <p className="text-xs text-muted-foreground truncate">{p.followers_count ?? 0} followers</p>
        </div>
        {!isSelf && (
          <div className="flex items-center gap-1.5 shrink-0">
            {profile && (
              <Button
                variant="outline"
                size="sm"
                className="h-8 px-2.5"
                onClick={() => { onOpenChange(false); navigate(`/messages?user=${p.id}`) }}
                title="Message"
                aria-label={`Message ${p.display_name ?? 'user'}`}
              >
                <MessageCircle className="size-3.5" />
              </Button>
            )}
            <FollowButton userId={p.id} followersCount={p.followers_count ?? 0} initialFollowing={followingIds.has(p.id)} onFollowChange={refreshFollowingIds} />
          </div>
        )}
      </div>
    )
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md max-h-[80vh] flex flex-col overflow-hidden">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Users className="size-4" />
            {userName ?? 'User'}
          </DialogTitle>
        </DialogHeader>
        <Tabs value={tab} onValueChange={v => setTab(v as 'followers' | 'following')} className="flex-1 min-h-0 flex flex-col">
          <TabsList className="grid grid-cols-2">
            <TabsTrigger value="followers">Followers ({followers.length})</TabsTrigger>
            <TabsTrigger value="following">Following ({following.length})</TabsTrigger>
          </TabsList>
          <TabsContent value="followers" className="flex-1 min-h-0 overflow-y-auto -mx-1 px-1 mt-3">
            {renderList(followers, 'No followers yet')}
          </TabsContent>
          <TabsContent value="following" className="flex-1 min-h-0 overflow-y-auto -mx-1 px-1 mt-3">
            {renderList(following, 'Not following anyone yet')}
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  )

  function renderList(list: Profile[], emptyText: string) {
    if (loading) {
      return (
        <div className="flex items-center justify-center py-8">
          <Loader2 className="size-5 animate-spin text-muted-foreground" />
        </div>
      )
    }
    if (list.length === 0) {
      return <p className="text-center text-sm text-muted-foreground py-8">{emptyText}</p>
    }
    return <div className="space-y-1">{list.map(renderRow)}</div>
  }
}
