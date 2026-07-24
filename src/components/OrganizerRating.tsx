import { useState } from 'react'
import { Star } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/contexts/AuthContext'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { toast } from 'sonner'

interface Props {
  organizerId: string
  poolId: string
  onSubmitted?: () => void
}

export default function OrganizerRating({ organizerId, poolId, onSubmitted }: Props) {
  const { profile } = useAuth()
  const [rating, setRating] = useState(0)
  const [hovered, setHovered] = useState(0)
  const [comment, setComment] = useState('')
  const [submitting, setSubmitting] = useState(false)

  async function submit() {
    if (!profile || rating === 0) return
    setSubmitting(true)
    try {
      const { error } = await supabase.from('organizer_reviews').insert({
        organizer_id: organizerId,
        reviewer_id: profile.id,
        pool_id: poolId,
        rating,
        comment: comment.trim() || null,
      })
      if (error) throw error

      // Recalculate organizer trust score (average of all ratings)
      const { data: reviews } = await supabase
        .from('organizer_reviews')
        .select('rating')
        .eq('organizer_id', organizerId)
      if (reviews && reviews.length > 0) {
        const avg = reviews.reduce((s, r) => s + r.rating, 0) / reviews.length
        await supabase.from('profiles').update({ trust_score: parseFloat(avg.toFixed(1)) })
          .eq('id', organizerId)
      }

      toast.success('Review submitted. Thank you!')
      onSubmitted?.()
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to submit review'
      if (msg.includes('duplicate') || msg.includes('unique')) {
        toast.error('You have already reviewed this pool.')
      } else {
        toast.error(msg)
      }
    } finally {
      setSubmitting(false)
    }
  }

  if (!profile || profile.id === organizerId) return null

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base flex items-center gap-2">
          <Star className="size-4 text-accent-foreground" />
          Rate the Organizer
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-xs text-muted-foreground">
          How well did the organizer manage this pool? Your rating is public and affects their trust score.
        </p>
        {/* Star selector */}
        <div className="flex gap-1">
          {[1, 2, 3, 4, 5].map(star => (
            <button
              key={star}
              type="button"
              onClick={() => setRating(star)}
              onMouseEnter={() => setHovered(star)}
              onMouseLeave={() => setHovered(0)}
              className="p-0.5 transition-transform hover:scale-110"
            >
              <Star
                className={`size-7 transition-colors ${
                  star <= (hovered || rating)
                    ? 'fill-accent text-accent-foreground'
                    : 'text-muted-foreground'
                }`}
              />
            </button>
          ))}
          {rating > 0 && (
            <span className="text-sm text-muted-foreground ml-2 self-center">
              {['', 'Poor', 'Fair', 'Good', 'Very Good', 'Excellent'][rating]}
            </span>
          )}
        </div>
        <Textarea
          placeholder="Optional comment about this pool organizer…"
          value={comment}
          onChange={e => setComment(e.target.value)}
          rows={2}
        />
        <Button size="sm" onClick={submit} disabled={rating === 0 || submitting}>
          {submitting ? 'Submitting…' : 'Submit Review'}
        </Button>
      </CardContent>
    </Card>
  )
}
