import { useEffect, useState } from 'react'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/contexts/AuthContext'
import { Button } from '@/components/ui/button'
import { toast } from 'sonner'

interface Props {
  userId: string
  initialFollowing?: boolean
  onFollowChange?: () => void
}

export default function FollowButton({ userId, initialFollowing = false, onFollowChange }: Props) {
  const { profile } = useAuth()
  const [following, setFollowing] = useState(initialFollowing)
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (!profile || profile.id === userId) return
    let cancelled = false
    void supabase.from('follows').select('id').eq('follower_id', profile.id).eq('following_id', userId).maybeSingle()
      .then(({ data }) => { if (!cancelled) setFollowing(!!data) })
    return () => { cancelled = true }
  }, [profile, userId])

  async function toggle() {
    if (!profile || profile.id === userId) return
    setLoading(true)
    try {
      if (following) {
        await supabase.from('follows')
          .delete()
          .eq('follower_id', profile.id)
          .eq('following_id', userId)
      } else {
        await supabase.from('follows').insert({
          follower_id: profile.id,
          following_id: userId,
        })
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
      variant={following ? 'secondary' : 'default'}
      aria-pressed={following}
      onClick={toggle}
      disabled={loading}
    >
      {following ? 'Following' : 'Follow'}
    </Button>
  )
}