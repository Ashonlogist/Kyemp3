import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { db } from '@/lib/db'
import { fulfillmentAction } from '@/lib/api'
import type { Pool, PoolContribution } from '@/types'
import { useAuth } from '@/contexts/AuthContext'
import { PickupScreen } from '@/components/checkout'
import { Notice } from '@/components/kit'
import { Button } from '@/components/ui/button'
import { toast } from 'sonner'
import { picksText } from '../../shared/options'

export default function PickupPage() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const { profile, loading: authLoading } = useAuth()
  const [order, setOrder] = useState<(PoolContribution & { pool: Pool }) | null>(null)
  const [loading, setLoading] = useState(true)
  const [confirming, setConfirming] = useState(false)

  useEffect(() => {
    if (!id || authLoading) return
    if (!profile) { setLoading(false); return }
    let cancelled = false
    void db.from('pool_contributions').select('*, pool:pools(*)')
      .eq('pool_id', id).eq('user_id', profile.id).eq('status', 'confirmed').maybeSingle()
      .then(({ data }) => {
        if (cancelled) return
        setOrder(data as (PoolContribution & { pool: Pool }) | null)
        setLoading(false)
      })
    return () => { cancelled = true }
  }, [id, profile, authLoading])

  if (loading) return null

  const back = `/pools/${id}`
  if (!order?.pickup_code || order.fulfillment_status !== 'ready_pickup') {
    return (
      <Notice
        title={order?.fulfillment_status === 'delivered' ? 'You already collected this' : 'No pickup code yet'}
        body={order?.fulfillment_status === 'delivered' ? undefined : "We'll notify you when your order is ready to collect."}
      >
        <Button asChild size="lg"><Link to={profile ? back : '/auth'}>{profile ? 'Back to the pool' : 'Sign in'}</Link></Button>
      </Notice>
    )
  }

  const code = order.pickup_code

  async function share() {
    const text = `Pickup code for ${order!.pool.title}: ${code}`
    try {
      if (navigator.share) await navigator.share({ text })
      else {
        await navigator.clipboard.writeText(text)
        toast.success('Code copied')
      }
    } catch (err) {
      if ((err as Error).name !== 'AbortError') toast.error('Could not share the code')
    }
  }

  async function confirm() {
    setConfirming(true)
    try {
      await fulfillmentAction({ action: 'verify_pickup', pool_id: id, pickup_code: code })
      toast.success('Pickup confirmed. Enjoy it!')
      navigate(back)
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Could not confirm pickup')
      setConfirming(false)
    }
  }

  return (
    <PickupScreen
      picture={{ src: order.pool.image_url, kind: order.pool.pool_type }} code={code} title={order.pool.title}
      units={picksText(order.picks) || `${order.units} ${order.units === 1 ? 'unit' : 'units'}`} backTo={back} onShare={() => void share()}
      action={
        <>
          <Button asChild size="xl" variant="glass" className="mt-2.5 w-full"><Link to={`/messages?user=${order.pool.organizer_id}`}>Ask about delivery instead</Link></Button>
          <button type="button" className="min-h-[50px]" onClick={() => void confirm()} disabled={confirming}>{confirming ? 'Confirming…' : "I've collected it"}</button>
        </>
      }
    />
  )
}
