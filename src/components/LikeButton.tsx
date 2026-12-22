import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { db } from '@/lib/db'
import { useAuth } from '@/contexts/AuthContext'
import { RoundButton } from '@/components/kit'
import { toast } from 'sonner'

/** Members can only read their own likes, so this shows a state and no count. */
export default function LikeButton({ poolId, tone = 'glass' }: { poolId: string; tone?: 'glass' | 'soft' }) {
  const { profile } = useAuth()
  const navigate = useNavigate()
  const [liked, setLiked] = useState(false)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!profile) return
    let cancelled = false
    void db.from('likes').select('id').eq('user_id', profile.id).eq('pool_id', poolId).maybeSingle()
      .then(({ data }) => { if (!cancelled) setLiked(!!data) })
    return () => { cancelled = true }
  }, [profile, poolId])

  async function toggle() {
    if (!profile) return navigate('/auth')
    if (saving) return
    setSaving(true)
    setLiked(!liked)
    const { error } = liked
      ? await db.from('likes').delete().eq('user_id', profile.id).eq('pool_id', poolId)
      : await db.from('likes').insert({ user_id: profile.id, pool_id: poolId })
    if (error) { setLiked(liked); toast.error(error.message) }
    setSaving(false)
  }

  return (
    <RoundButton
      icon="heart" tone={tone} filled={liked} label={liked ? 'Unlike' : 'Like'} aria-pressed={liked}
      onClick={() => void toggle()} aria-disabled={saving} className={liked ? 'text-brand [&_svg]:animate-pop' : undefined}
    />
  )
}
