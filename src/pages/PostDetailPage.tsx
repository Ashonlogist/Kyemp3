import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/contexts/AuthContext'
import PostCard from '@/components/PostCard'
import { Skeleton } from '@/components/ui/skeleton'
import { Button } from '@/components/ui/button'
import type { Post, Profile } from '@/types'

export default function PostDetailPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { profile } = useAuth()
  const [post, setPost] = useState<(Post & { user: Profile }) | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    if (!id) return
    let cancelled = false
    setLoading(true)
    supabase
      .from('posts')
      .select('*, user:profiles(*)')
      .eq('id', id)
      .maybeSingle()
      .then(({ data }) => {
        if (cancelled) return
        setPost((data as (Post & { user: Profile }) | null) ?? null)
        setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [id])

  const back = () => (window.history.length > 1 ? navigate(-1) : navigate('/'))

  return (
    <div className="max-w-xl mx-auto px-4 py-6">
      <div className="sticky top-16 z-10 -mx-4 px-4 py-3 bg-background/80 backdrop-blur border-b border-border/50 flex items-center gap-3">
        <Button variant="ghost" size="icon" className="size-8 -ml-1" onClick={back}>
          <ArrowLeft className="size-4" />
        </Button>
        <span className="font-bold">Post</span>
      </div>

      <div className="mt-4">
        {loading ? (
          <div className="space-y-3">
            <Skeleton className="h-32 rounded-2xl" />
            <Skeleton className="h-40 rounded-2xl" />
          </div>
        ) : !post ? (
          <div className="text-center py-16 text-muted-foreground">This post is gone.</div>
        ) : (
          <PostCard
            post={post}
            currentUserId={profile?.id ?? null}
            currentProfile={profile}
            expandComments
            autoFocusComments
            onDeleted={() => navigate(-1)}
          />
        )}
      </div>
    </div>
  )
}
