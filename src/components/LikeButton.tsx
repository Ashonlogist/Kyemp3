import { useState } from 'react'
import { Heart } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/contexts/AuthContext'
import { Button } from '@/components/ui/button'
import { toast } from 'sonner'

interface Props {
  poolId: string
  initialLikes?: number
  initialLiked?: boolean
  onLikeChange?: () => void
}

export default function LikeButton({ poolId, initialLikes = 0, initialLiked = false, onLikeChange }: Props) {
  const { profile } = useAuth()
  const [liked, setLiked] = useState(initialLiked)
  const [count, setCount] = useState(initialLikes)
  const [loading, setLoading] = useState(false)

  async function toggle() {
    if (!profile) return
    setLoading(true)
    try {
      if (liked) {
        await supabase.from('likes')
          .delete()
          .eq('user_id', profile.id)
          .eq('pool_id', poolId)
        setCount(c => c - 1)
      } else {
        await supabase.from('likes').insert({
          user_id: profile.id,
          pool_id: poolId,
        })
        setCount(c => c + 1)
      }
      setLiked(!liked)
      onLikeChange?.()
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Action failed'
      toast.error(msg)
    } finally {
      setLoading(false)
    }
  }

  if (!profile) return null

  return (
    <Button
      variant="ghost"
      size="sm"
      onClick={toggle}
      disabled={loading}
      className={`gap-1.5 ${liked ? 'text-destructive hover:text-destructive' : 'text-muted-foreground hover:text-destructive'}`}
    >
      {loading ? (
        <Heart className="size-4 animate-pulse" />
      ) : (
        <Heart className={`size-4 ${liked ? 'fill-destructive' : ''}`} />
      )}
      {count}
    </Button>
  )
}