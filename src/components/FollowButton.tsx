import { useState } from 'react'
import { UserPlus, UserCheck, Users } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/contexts/AuthContext'
import { Button } from '@/components/ui/button'
import { toast } from 'sonner'

interface Props {
  userId: string
  initialFollowing?: boolean
  followersCount?: number
  onFollowChange?: () => void
}

export default function FollowButton({ userId, initialFollowing = false, followersCount = 0, onFollowChange }: Props) {
  const { profile } = useAuth()
  const [following, setFollowing] = useState(initialFollowing)
  const [count, setCount] = useState(followersCount)
  const [loading, setLoading] = useState(false)

  async function toggle() {
    if (!profile || profile.id === userId) return
    setLoading(true)
    try {
      if (following) {
        await supabase.from('follows')
          .delete()
          .eq('follower_id', profile.id)
          .eq('following_id', userId)
        setCount(c => c - 1)
      } else {
        await supabase.from('follows').insert({
          follower_id: profile.id,
          following_id: userId,
        })
        setCount(c => c + 1)
      }
      setFollowing(!following)
      onFollowChange?.()
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Action failed'
      toast.error(msg)
    } finally {
      setLoading(false)
    }
  }

  if (!profile || profile.id === userId) return null

  return (
    <Button
      size="sm"
      variant={following ? 'outline' : 'default'}
      onClick={toggle}
      disabled={loading}
      className={following ? 'border-primary text-primary hover:bg-primary/10' : ''}
    >
      {loading ? (
        <Users className="size-4 animate-spin" />
      ) : following ? (
        <>
          <UserCheck className="size-4" />
          Following
        </>
      ) : (
        <>
          <UserPlus className="size-4" />
          Follow
        </>
      )}
    </Button>
  )
}