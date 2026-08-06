import { useState, useEffect } from 'react'
import { Link } from 'react-router-dom'
import {
  CheckCircle, XCircle, ShoppingBag, BarChart3, Clock,
  Users, AlertOctagon, Package, DollarSign, RefreshCw,
  Truck, MapPin, PackageCheck, ShieldCheck, BadgeCheck,
  FileText, MessageSquare, Trash2, UserPlus, UserMinus, Mail, Search, Star
} from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { processDeadlines, sendNotificationEmail, siteUrl } from '@/lib/api'
import type { Pool, DisputeFlag, PoolContribution, VerificationRequest, Profile } from '@/types'
import { useAuth } from '@/contexts/AuthContext'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Separator } from '@/components/ui/separator'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Input } from '@/components/ui/input'
import {
  AlertDialog, AlertDialogContent, AlertDialogHeader, AlertDialogTitle,
  AlertDialogDescription, AlertDialogFooter, AlertDialogAction, AlertDialogCancel,
} from '@/components/ui/alert-dialog'
import { toast } from 'sonner'
import { format } from 'date-fns'
import type { VerificationLevel } from '@/types'
import UserAvatar from '@/components/UserAvatar'
import { DisplayName } from '@/components/VerifiedBadge'

interface LedgerRow {
  pool_id: string
  pool_title: string
  total_held: number
  participant_count: number
  status: string
}

const VERIFY_TIERS: { value: VerificationLevel; label: string }[] = [
  { value: 'none', label: 'None' },
  { value: 'blue', label: 'Blue (3rd)' },
  { value: 'green', label: 'Green (2nd)' },
  { value: 'gray', label: 'Gray (Top)' },
]

const TIER_BADGE: Record<VerificationLevel, { label: string; variant: 'default' | 'success' | 'warning' | 'destructive' | 'secondary' | 'outline' | 'accent' }> = {
  none: { label: 'Unverified', variant: 'secondary' },
  blue: { label: 'Verified', variant: 'default' },
  green: { label: 'Verified', variant: 'success' },
  gray: { label: 'Top Verified', variant: 'destructive' },
}

const TIER_LABELS: Record<VerificationLevel, string> = {
  none: 'Unverified',
  blue: 'Verified (Blue)',
  green: 'Verified (Green)',
  gray: 'Top Verified (Gray)',
}

const FULFILLMENT_OPTIONS = [
  { value: 'ready_pickup', label: 'Ready for Pickup', icon: MapPin },
  { value: 'out_for_delivery', label: 'Out for Delivery', icon: Truck },
  { value: 'delivered', label: 'Delivered', icon: PackageCheck },
]

export default function AdminDashboard() {
  const { profile } = useAuth()
  const [pendingPools, setPendingPools] = useState<Pool[]>([])
  const [activePools, setActivePools] = useState<Pool[]>([])
  const [disputes, setDisputes] = useState<DisputeFlag[]>([])
  const [ledgerRows, setLedgerRows] = useState<LedgerRow[]>([])
  const [ledgerTotals, setLedgerTotals] = useState({ totalHeld: 0, pendingCount: 0, poolCount: 0 })
  const [loading, setLoading] = useState(true)
  const [processingDeadlines, setProcessingDeadlines] = useState(false)
  const [expandedPool, setExpandedPool] = useState<string | null>(null)
  const [poolContribs, setPoolContribs] = useState<Record<string, PoolContribution[]>>({})
  const [verificationRequests, setVerificationRequests] = useState<VerificationRequest[]>([])
  const [activeTab, setActiveTab] = useState('pending')
  const [users, setUsers] = useState<Profile[]>([])
  const [userSearch, setUserSearch] = useState('')
  const [roleUpdating, setRoleUpdating] = useState<string | null>(null)
  const [verifying, setVerifying] = useState<string | null>(null)
  const [scoreUpdating, setScoreUpdating] = useState<string | null>(null)
  const [deletePoolId, setDeletePoolId] = useState<string | null>(null)
  const [deletingPool, setDeletingPool] = useState(false)
  const [forceFollowTarget, setForceFollowTarget] = useState<string | null>(null)
  const [forceFollowing, setForceFollowing] = useState(false)

  useEffect(() => {
    if (profile?.role === 'admin') fetchAll()
  }, [profile])

  async function fetchAll() {
    setLoading(true)
    await Promise.all([fetchPools(), fetchDisputes(), fetchLedger(), fetchVerifications(), fetchUsers()])
    setLoading(false)
  }

  async function fetchUsers() {
    const { data } = await supabase
      .from('profiles')
      .select('*')
      .order('created_at', { ascending: false })
    setUsers((data ?? []) as Profile[])
  }

  async function changeRole(target: Profile, makeAdmin: boolean) {
    if (target.id === profile?.id) {
      toast.error("You can't change your own role")
      return
    }
    setRoleUpdating(target.id)
    try {
      const { error } = await supabase.from('profiles')
        .update({ role: makeAdmin ? 'admin' : 'member' })
        .eq('id', target.id)
      if (error) throw error
      await supabase.from('notifications').insert(
        makeAdmin
          ? {
              user_id: target.id,
              title: "You're now an admin",
              body: `${profile?.display_name ?? 'An admin'} promoted you to administrator on Kyemp3. You now have full platform control and a badge on your profile.`,
              type: 'role_change',
            }
          : {
              user_id: target.id,
              title: 'Admin access removed',
              body: `Your administrator access on Kyemp3 was removed by ${profile?.display_name ?? 'an admin'}.`,
              type: 'role_change',
            },
      )
      if (makeAdmin) {
        void sendNotificationEmail({
          userId: target.id,
          type: 'role_change',
          subject: "You're now an admin on Kyemp3",
          title: "You're now an admin",
          body: `${profile?.display_name ?? 'An admin'} promoted you to administrator on Kyemp3. You now have full platform control and an admin badge on your profile.`,
          action: { label: 'Open Kyemp3', url: siteUrl() },
        })
      } else {
        void sendNotificationEmail({
          userId: target.id,
          type: 'role_change',
          subject: 'Admin access removed on Kyemp3',
          title: 'Admin access removed',
          body: `Your administrator access on Kyemp3 was removed by ${profile?.display_name ?? 'an admin'}.`,
          action: { label: 'Open Kyemp3', url: siteUrl() },
        })
      }
      toast.success(`${target.display_name ?? 'User'} is now ${makeAdmin ? 'an admin' : 'a member'}`)
      fetchUsers()
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to update role')
    } finally {
      setRoleUpdating(null)
    }
  }

  async function setVerificationLevel(target: Profile, level: VerificationLevel) {
    setVerifying(target.id)
    try {
      const updates = level === 'none'
        ? { is_verified: false, verification_level: 'none' }
        : { is_verified: true, verification_level: level }
      const { error } = await supabase.from('profiles')
        .update(updates)
        .eq('id', target.id)
      if (error) throw error
      await supabase.from('notifications').insert(
        level === 'none'
          ? {
              user_id: target.id,
              title: 'Verification removed',
              body: `Your Kyemp3 verification badge was removed by ${profile?.display_name ?? 'an admin'}.`,
              type: 'verification_tier',
            }
          : {
              user_id: target.id,
              title: `You're now ${TIER_LABELS[level]} on Kyemp3`,
              body: `${profile?.display_name ?? 'An admin'} approved your verification at the ${level} tier. Your badge now shows on your profile and across the platform.`,
              type: 'verification_tier',
            },
      )
      void sendNotificationEmail(
        level === 'none'
          ? {
              userId: target.id,
              type: 'verification_tier',
              subject: 'Your Kyemp3 verification badge was removed',
              title: 'Verification removed',
              body: `Your Kyemp3 verification badge was removed by ${profile?.display_name ?? 'an admin'}. You can request verification again from your account settings.`,
              action: { label: 'Open Kyemp3', url: siteUrl() },
            }
          : {
              userId: target.id,
              type: 'verification_tier',
              subject: `You're now ${TIER_LABELS[level]} on Kyemp3`,
              title: `You're now ${TIER_LABELS[level]} on Kyemp3`,
              body: `${profile?.display_name ?? 'An admin'} verified your account at the ${level} tier. Your badge now shows next to your name across the platform.`,
              rows: [
                { label: 'Verification tier', value: TIER_LABELS[level] },
                { label: 'Level', value: level === 'gray' ? '1 (Top)' : level === 'green' ? '2' : '3' },
              ],
              action: { label: 'View your profile', url: siteUrl(`/profile/${target.id}`) },
            },
      )
      toast.success(`${target.display_name ?? 'User'} set to ${level === 'none' ? 'unverified' : `verified (${level})`}`)
      fetchUsers()
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to update verification tier')
    } finally {
      setVerifying(null)
    }
  }

  async function updateTrustScore(target: Profile, score: string) {
    const value = Number(score)
    if (Number.isNaN(value) || value < 0 || value > 5) {
      toast.error('Enter a trust score between 0 and 5')
      return
    }
    setScoreUpdating(target.id)
    try {
      const { error } = await supabase.from('profiles')
        .update({ trust_score: value })
        .eq('id', target.id)
      if (error) throw error
      toast.success(`Trust score updated for ${target.display_name ?? 'User'}`)
      fetchUsers()
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to update trust score')
    } finally {
      setScoreUpdating(null)
    }
  }

  async function deletePool(poolId: string) {
    setDeletingPool(true)
    try {
      const { error } = await supabase.from('pools').delete().eq('id', poolId)
      if (error) throw error
      toast.success('Pool deleted')
      setDeletePoolId(null)
      fetchAll()
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to delete pool')
    } finally {
      setDeletingPool(false)
    }
  }

  async function fetchVerifications() {
    const { data } = await supabase
      .from('verification_requests')
      .select('*, user:profiles!user_id(id, display_name, trust_score)')
      .order('created_at', { ascending: false })
    setVerificationRequests((data ?? []) as unknown as VerificationRequest[])
  }

  async function fetchPools() {
    const [{ data: pending }, { data: active }] = await Promise.all([
      supabase.from('pools').select('*, organizer:profiles!organizer_id(display_name, trust_score)')
        .eq('status', 'pending_approval').order('created_at'),
      supabase.from('pools').select('*, organizer:profiles!organizer_id(display_name, trust_score)')
        .in('status', ['open', 'confirmed_purchasing', 'purchased']).order('deadline'),
    ])
    setPendingPools((pending ?? []) as unknown as Pool[])
    setActivePools((active ?? []) as unknown as Pool[])
  }

  async function fetchDisputes() {
    const { data } = await supabase
      .from('dispute_flags')
      .select('*, pool:pools(title), flagger:profiles!flagger_id(display_name)')
      .eq('status', 'open').order('created_at')
    setDisputes((data ?? []) as unknown as DisputeFlag[])
  }

  async function fetchLedger() {
    const { data: contribs } = await supabase
      .from('pool_contributions')
      .select('amount, status, pool_id, pool:pools(title, status)')
      .in('status', ['confirmed', 'pending'])

    const rows = contribs ?? []
    const byPool: Record<string, { title: string; held: number; count: number; status: string }> = {}
    let totalHeld = 0
    let pendingCount = 0

    for (const r of rows as Array<{ amount: number; status: string; pool_id: string; pool: { title: string; status: string } | null | { title: string; status: string }[] }>) {
      const poolObj = Array.isArray(r.pool) ? r.pool[0] : r.pool
      if (!byPool[r.pool_id]) byPool[r.pool_id] = { title: poolObj?.title ?? r.pool_id, held: 0, count: 0, status: poolObj?.status ?? '' }
      if (r.status === 'confirmed') {
        byPool[r.pool_id].held += r.amount
        byPool[r.pool_id].count++
        totalHeld += r.amount
      } else {
        pendingCount++
      }
    }

    setLedgerRows(Object.entries(byPool).map(([pid, v]) => ({
      pool_id: pid, pool_title: v.title, total_held: v.held, participant_count: v.count, status: v.status,
    })))
    setLedgerTotals({ totalHeld, pendingCount, poolCount: Object.keys(byPool).length })
  }

  async function loadPoolContribs(poolId: string) {
    if (poolContribs[poolId]) return
    const { data } = await supabase
      .from('pool_contributions')
      .select('*, user:profiles!user_id(display_name)')
      .eq('pool_id', poolId)
      .eq('status', 'confirmed')
    setPoolContribs(prev => ({ ...prev, [poolId]: (data ?? []) as unknown as PoolContribution[] }))
  }

  async function approvePool(poolId: string) {
    const { error } = await supabase.from('pools').update({ status: 'open' }).eq('id', poolId)
    if (error) { toast.error('Failed to approve pool'); return }
    toast.success('Pool approved and now live!')
    fetchPools()
  }

  async function rejectPool(poolId: string) {
    const reason = prompt('Reason for rejection:')
    if (!reason?.trim()) return
    const { error } = await supabase.from('pools').update({ status: 'cancelled' }).eq('id', poolId)
    if (error) { toast.error('Failed to reject pool'); return }
    toast.success('Pool rejected')
    fetchPools()
  }

  async function markPurchased(poolId: string) {
    const { error } = await supabase.from('pools')
      .update({ status: 'purchased', purchased_at: new Date().toISOString() }).eq('id', poolId)
    if (error) { toast.error('Failed to update'); return }
    toast.success('Pool marked as Purchased')
    fetchAll()
  }

  async function markFulfilled(poolId: string) {
    const { error } = await supabase.from('pools')
      .update({ status: 'fulfilled', fulfilled_at: new Date().toISOString() }).eq('id', poolId)
    if (error) { toast.error('Failed to update'); return }
    toast.success('Pool marked as Fulfilled')
    fetchAll()
  }

  async function updateFulfillmentStatus(contribId: string, poolId: string, status: string) {
    const { error } = await supabase.from('pool_contributions')
      .update({ fulfillment_status: status }).eq('id', contribId)
    if (error) { toast.error('Failed to update'); return }
    setPoolContribs(prev => ({
      ...prev,
      [poolId]: prev[poolId]?.map(c =>
        c.id === contribId ? { ...c, fulfillment_status: status as 'ready_pickup' | 'out_for_delivery' | 'delivered' } : c
      ) ?? [],
    }))
    toast.success('Fulfillment status updated')
  }

  async function resolveDispute(disputeId: string) {
    const notes = prompt('Admin notes (optional):')
    const { error } = await supabase.from('dispute_flags')
      .update({ status: 'resolved', admin_notes: notes ?? '' }).eq('id', disputeId)
    if (error) { toast.error('Failed to resolve'); return }
    toast.success('Dispute resolved')
    fetchDisputes()
  }

  async function runDeadlineCheck() {
    setProcessingDeadlines(true)
    try {
      const result = await processDeadlines()
      toast.success(`Processed ${result.processed} expired pool(s)`)
      fetchAll()
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed')
    } finally {
      setProcessingDeadlines(false)
    }
  }

  async function forceFollow() {
    if (!forceFollowTarget) {
      toast.error('Select a target account first')
      return
    }
    setForceFollowing(true)
    try {
      const { data: { session } } = await supabase.auth.getSession()
      const res = await fetch('/.netlify/functions/force-follow', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session?.access_token ?? ''}`,
        },
        body: JSON.stringify({ targetId: forceFollowTarget }),
      })
      const data = await res.json().catch(() => null)
      if (!res.ok) throw new Error(data?.error ?? `Request failed (${res.status})`)
      toast.success(`All ${data.total} users now follow this account`)
      fetchUsers()
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to force follow')
    } finally {
      setForceFollowing(false)
    }
  }

  async function reviewVerification(reqId: string, status: 'approved' | 'rejected') {
    const notes = status === 'rejected' ? prompt('Rejection reason (optional):') : null
    const { error } = await supabase.from('verification_requests')
      .update({
        status,
        admin_notes: notes ?? '',
        reviewed_by: profile?.id,
        reviewed_at: new Date().toISOString(),
      })
      .eq('id', reqId)
    if (error) { toast.error('Failed to update'); return }

    if (status === 'approved') {
      const req = verificationRequests.find(r => r.id === reqId)
      if (req) {
        await supabase.from('profiles').update({
          is_verified: true,
          kyc_status: 'verified',
          verification_level: 'blue',
        }).eq('id', req.user_id)
        await supabase.from('notifications').insert({
          user_id: req.user_id,
          title: "You're now Verified (Blue) on Kyemp3",
          body: `${profile?.display_name ?? 'An admin'} approved your KYC verification at the blue tier. Your badge now shows on your profile and across the platform.`,
          type: 'verification_tier',
        })
        void sendNotificationEmail({
          userId: req.user_id,
          type: 'verification_tier',
          subject: "You're now Verified (Blue) on Kyemp3",
          title: "You're now Verified (Blue) on Kyemp3",
          body: `${profile?.display_name ?? 'An admin'} approved your KYC verification. Your badge now shows next to your name across the platform.`,
          rows: [
            { label: 'Verification tier', value: 'Verified (Blue)' },
            { label: 'Level', value: '3' },
          ],
          action: { label: 'View your profile', url: siteUrl('/profile') },
        })
      }
      toast.success('Verification approved — user is now verified')
    } else {
      if (reqId) {
        const req = verificationRequests.find(r => r.id === reqId)
        if (req) {
          await supabase.from('notifications').insert({
            user_id: req.user_id,
            title: 'Verification rejected',
            body: `Your KYC verification was rejected${notes ? `: ${notes}` : ''}. You can resubmit from your account settings.`,
            type: 'verification_rejected',
          })
          void sendNotificationEmail({
            userId: req.user_id,
            type: 'verification_rejected',
            subject: 'Your Kyemp3 verification was rejected',
            title: 'Verification rejected',
            body: `Your KYC verification was rejected${notes ? `: ${notes}` : ' by an admin'}. You can resubmit your documents from your account settings.`,
            action: { label: 'Open Kyemp3', url: siteUrl() },
          })
        }
      }
      toast.success('Verification rejected')
    }
    fetchVerifications()
  }

  if (!profile || profile.role !== 'admin') {
    return (
      <div className="max-w-xl mx-auto px-4 py-16 text-center space-y-3">
        <AlertOctagon className="size-12 text-destructive mx-auto" />
        <h2 className="text-xl font-bold">Access Denied</h2>
        <p className="text-muted-foreground">This area is for platform administrators only.</p>
        <Button asChild variant="outline"><Link to="/">Go Home</Link></Button>
      </div>
    )
  }

  return (
    <div className="max-w-5xl mx-auto px-4 py-6 space-y-6">
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight">Admin Dashboard</h1>
          <p className="text-muted-foreground text-sm">Manage pools, approvals, escrow ledger, fulfillment, and verifications.</p>
        </div>
        <Button variant="outline" size="sm" onClick={runDeadlineCheck} disabled={processingDeadlines}>
          {processingDeadlines
            ? <><RefreshCw className="size-4 animate-spin" />Processing…</>
            : <><RefreshCw className="size-4" />Run Deadline Check</>}
        </Button>
      </div>

      {/* Ledger stats */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[
          { icon: DollarSign, value: `GHS ${ledgerTotals.totalHeld.toLocaleString()}`, label: 'Total Held (Escrow)', color: 'text-primary' },
          { icon: Users, value: users.length, label: 'Total Members', color: 'text-foreground' },
          { icon: Package, value: pendingPools.length, label: 'Awaiting Approval', color: 'text-foreground' },
          { icon: AlertOctagon, value: disputes.length, label: 'Open Disputes', color: 'text-destructive' },
        ].map(({ icon: Icon, value, label, color }) => (
          <Card key={label}>
            <CardContent className="pt-5 pb-4 text-center">
              <Icon className={`size-6 ${color} mx-auto mb-1`} />
              <div className="text-xl font-extrabold">{value}</div>
              <div className="text-xs text-muted-foreground">{label}</div>
            </CardContent>
          </Card>
        ))}
      </div>

      <Tabs defaultValue="pending" value={activeTab} onValueChange={setActiveTab}>
        <TabsList className="flex flex-wrap gap-1 h-auto">
          <TabsTrigger value="pending" className="flex items-center gap-1.5">
            <Clock className="size-3.5" />Pending
            {pendingPools.length > 0 && <Badge variant="destructive" className="text-[10px] px-1 py-0 ml-0.5">{pendingPools.length}</Badge>}
          </TabsTrigger>
          <TabsTrigger value="active"><BarChart3 className="size-3.5 mr-1" />Active Pools</TabsTrigger>
          <TabsTrigger value="fulfillment"><Truck className="size-3.5 mr-1" />Fulfillment</TabsTrigger>
          <TabsTrigger value="disputes">
            <AlertOctagon className="size-3.5 mr-1" />Disputes
            {disputes.length > 0 && <Badge variant="destructive" className="text-[10px] px-1 py-0 ml-0.5">{disputes.length}</Badge>}
          </TabsTrigger>
          <TabsTrigger value="verification">
            <ShieldCheck className="size-3.5 mr-1" />Verification
            {verificationRequests.filter(r => r.status === 'pending').length > 0 && <Badge variant="destructive" className="text-[10px] px-1 py-0 ml-0.5">{verificationRequests.filter(r => r.status === 'pending').length}</Badge>}
          </TabsTrigger>
          <TabsTrigger value="users"><Users className="size-3.5 mr-1" />Users</TabsTrigger>
          <TabsTrigger value="ledger"><DollarSign className="size-3.5 mr-1" />Ledger</TabsTrigger>
        </TabsList>

        {/* Pending approval */}
        <TabsContent value="pending" className="space-y-3 mt-4">
          {loading ? (
            <p className="text-muted-foreground text-sm">Loading…</p>
          ) : pendingPools.length === 0 ? (
            <div className="text-center py-12 text-muted-foreground">
              <CheckCircle className="size-10 mx-auto mb-2 opacity-30" />
              <p>No pools awaiting approval</p>
            </div>
          ) : pendingPools.map(pool => (
            <Card key={pool.id}>
              <CardContent className="pt-5 space-y-3">
                <div className="flex items-start gap-2 flex-wrap">
                  <Link to={`/pools/${pool.id}`} className="font-semibold hover:underline">{pool.title}</Link>
                  <Badge variant="secondary" className="text-xs">{pool.pool_type}</Badge>
                </div>
                <p className="text-xs text-muted-foreground line-clamp-2">{pool.description}</p>
                <div className="flex items-center gap-2 text-xs text-muted-foreground">
                  <Users className="size-3" />
                  <span>By {(pool.organizer as { display_name?: string })?.display_name ?? 'Unknown'}</span>
                  <span>·</span>
                  <span>Deadline: {format(new Date(pool.deadline), 'PP')}</span>
                </div>
                <Separator />
                <div className="flex gap-2 flex-wrap">
                  <Button size="sm" variant="success" onClick={() => approvePool(pool.id)}>
                    <CheckCircle className="size-4" />Approve
                  </Button>
                  <Button size="sm" variant="destructive" onClick={() => rejectPool(pool.id)}>
                    <XCircle className="size-4" />Reject
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => setDeletePoolId(pool.id)}>
                    <Trash2 className="size-4" />Delete
                  </Button>
                  <Button size="sm" variant="outline" asChild>
                    <Link to={`/pools/${pool.id}`}>View Details</Link>
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </TabsContent>

        {/* Active pools */}
        <TabsContent value="active" className="space-y-3 mt-4">
          {activePools.length === 0 ? (
            <div className="text-center py-12 text-muted-foreground">
              <ShoppingBag className="size-10 mx-auto mb-2 opacity-30" /><p>No active pools</p>
            </div>
          ) : activePools.map(pool => (
            <Card key={pool.id}>
              <CardContent className="pt-5 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <Link to={`/pools/${pool.id}`} className="font-semibold hover:underline text-sm">{pool.title}</Link>
                    <div className="flex gap-2 mt-1 flex-wrap">
                      <Badge variant="secondary" className="text-xs">{pool.pool_type}</Badge>
                      <Badge variant={pool.status === 'open' ? 'success' : 'accent'} className="text-xs">
                        {pool.status.replace(/_/g, ' ')}
                      </Badge>
                    </div>
                  </div>
                  <span className="text-xs text-muted-foreground shrink-0">
                    {format(new Date(pool.deadline), 'PP')}
                  </span>
                </div>
                <div className="flex gap-2 flex-wrap">
                  {pool.status === 'confirmed_purchasing' && (
                    <Button size="sm" variant="success" onClick={() => markPurchased(pool.id)}>
                      <ShoppingBag className="size-4" />Mark Purchased
                    </Button>
                  )}
                  {pool.status === 'purchased' && (
                    <Button size="sm" variant="success" onClick={() => markFulfilled(pool.id)}>
                      <CheckCircle className="size-4" />Mark Fulfilled
                    </Button>
                  )}
                  <Button size="sm" variant="outline" onClick={() => setDeletePoolId(pool.id)}>
                    <Trash2 className="size-4" />Delete
                  </Button>
                  <Button size="sm" variant="outline" asChild>
                    <Link to={`/pools/${pool.id}`}>View</Link>
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </TabsContent>

        {/* Fulfillment per participant */}
        <TabsContent value="fulfillment" className="space-y-3 mt-4">
          <p className="text-sm text-muted-foreground">Set per-participant delivery status for purchased pools.</p>
          {activePools.filter(p => p.status === 'purchased' || p.status === 'confirmed_purchasing').length === 0 ? (
            <div className="text-center py-12 text-muted-foreground">
              <PackageCheck className="size-10 mx-auto mb-2 opacity-30" />
              <p>No pools ready for fulfillment tracking</p>
            </div>
          ) : activePools
            .filter(p => p.status === 'purchased' || p.status === 'confirmed_purchasing')
            .map(pool => (
              <Card key={pool.id}>
                <CardContent className="pt-5 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <Link to={`/pools/${pool.id}`} className="font-semibold text-sm hover:underline">{pool.title}</Link>
                    <Button
                      variant="ghost" size="sm"
                      onClick={() => {
                        if (expandedPool === pool.id) {
                          setExpandedPool(null)
                        } else {
                          setExpandedPool(pool.id)
                          loadPoolContribs(pool.id)
                        }
                      }}
                    >
                      {expandedPool === pool.id ? 'Collapse' : 'Manage Participants'}
                    </Button>
                  </div>
                  {expandedPool === pool.id && (
                    <div className="space-y-2 pt-1">
                      {!poolContribs[pool.id] ? (
                        <p className="text-sm text-muted-foreground">Loading…</p>
                      ) : poolContribs[pool.id].length === 0 ? (
                        <p className="text-sm text-muted-foreground">No confirmed participants yet.</p>
                      ) : poolContribs[pool.id].map(c => (
                        <div key={c.id} className="flex items-center justify-between gap-3 bg-muted/40 rounded-lg px-3 py-2">
                          <span className="text-sm font-medium">
                            {(c.user as { display_name?: string })?.display_name ?? 'Member'}
                          </span>
                          <Select
                            value={(c as PoolContribution & { fulfillment_status?: string }).fulfillment_status ?? ''}
                            onValueChange={val => updateFulfillmentStatus(c.id, pool.id, val)}
                          >
                            <SelectTrigger className="w-44 h-8 text-xs">
                              <SelectValue placeholder="Set status…" />
                            </SelectTrigger>
                            <SelectContent>
                              {FULFILLMENT_OPTIONS.map(opt => (
                                <SelectItem key={opt.value} value={opt.value} className="text-xs">
                                  {opt.label}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>
            ))}
        </TabsContent>

        {/* Disputes */}
        <TabsContent value="disputes" className="space-y-3 mt-4">
          {disputes.length === 0 ? (
            <div className="text-center py-12 text-muted-foreground">
              <CheckCircle className="size-10 mx-auto mb-2 opacity-30" /><p>No open disputes</p>
            </div>
          ) : disputes.map(dispute => (
            <Card key={dispute.id} className="border-destructive/20">
              <CardContent className="pt-5 space-y-3">
                <div className="font-semibold text-sm">
                  Pool: {(dispute as { pool?: { title?: string } }).pool?.title ?? dispute.pool_id}
                </div>
                <div className="text-xs text-muted-foreground">
                  Flagged by: {(dispute as { flagger?: { display_name?: string } }).flagger?.display_name ?? 'Unknown'}
                  {' · '}{format(new Date(dispute.created_at), 'PP')}
                </div>
                <p className="text-sm bg-muted/60 rounded p-2">{dispute.reason}</p>
                <div className="flex gap-2">
                  <Button size="sm" variant="success" onClick={() => resolveDispute(dispute.id)}>
                    <CheckCircle className="size-4" />Mark Resolved
                  </Button>
                  <Button size="sm" variant="outline" asChild>
                    <Link to={`/pools/${dispute.pool_id}`}>View Pool</Link>
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </TabsContent>

        {/* Verification */}
        <TabsContent value="verification" className="space-y-3 mt-4">
          <p className="text-sm text-muted-foreground">Review and approve KYC verification requests.</p>
          {verificationRequests.length === 0 ? (
            <div className="text-center py-12 text-muted-foreground">
              <ShieldCheck className="size-10 mx-auto mb-2 opacity-30" />
              <p>No verification requests</p>
            </div>
          ) : verificationRequests.map(req => (
            <Card key={req.id}>
              <CardContent className="pt-5 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Badge variant={req.status === 'pending' ? 'warning' : req.status === 'approved' ? 'success' : 'destructive'} className="text-xs">
                      {req.status}
                    </Badge>
                    <span className="font-semibold text-sm">
                      {(req.user as { display_name?: string })?.display_name ?? 'Unknown'}
                    </span>
                  </div>
                  <span className="text-xs text-muted-foreground">{format(new Date(req.created_at), 'PP')}</span>
                </div>
                {req.id_document_url && (
                  <div className="text-xs">
                    <span className="text-muted-foreground">ID Document: </span>
                    <a href={req.id_document_url} target="_blank" rel="noopener noreferrer" className="text-primary underline">View</a>
                  </div>
                )}
                {req.selfie_url && (
                  <div className="text-xs">
                    <span className="text-muted-foreground">Selfie: </span>
                    <a href={req.selfie_url} target="_blank" rel="noopener noreferrer" className="text-primary underline">View</a>
                  </div>
                )}
                {req.admin_notes && (
                  <p className="text-xs text-muted-foreground bg-muted/60 rounded p-2">Admin notes: {req.admin_notes}</p>
                )}
                {req.status === 'pending' && (
                  <div className="flex gap-2">
                    <Button size="sm" variant="success" onClick={() => reviewVerification(req.id, 'approved')}>
                      <BadgeCheck className="size-4" />Approve
                    </Button>
                    <Button size="sm" variant="destructive" onClick={() => reviewVerification(req.id, 'rejected')}>
                      <XCircle className="size-4" />Reject
                    </Button>
                  </div>
                )}
              </CardContent>
            </Card>
          ))}
        </TabsContent>

        {/* Users */}
        <TabsContent value="users" className="space-y-3 mt-4">
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-sm flex items-center gap-2">
                <UserPlus className="size-4" /> Force Follow (Company Account)
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <p className="text-xs text-muted-foreground">
                Every existing member will be made to follow the chosen account automatically (new signups are not affected).
              </p>
              <div className="flex flex-col sm:flex-row gap-2">
                <Select value={forceFollowTarget ?? undefined} onValueChange={setForceFollowTarget}>
                  <SelectTrigger className="w-full sm:flex-1">
                    <SelectValue placeholder="Select the account to follow" />
                  </SelectTrigger>
                  <SelectContent>
                    {users.map(u => (
                      <SelectItem key={u.id} value={u.id}>
                        {u.display_name ?? 'Unknown'} ({u.email ?? u.phone})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Button onClick={forceFollow} disabled={forceFollowing || users.length === 0}>
                  <RefreshCw className={`size-4 mr-1.5 ${forceFollowing ? 'animate-spin' : ''}`} />
                  Make all users follow
                </Button>
              </div>
            </CardContent>
          </Card>

          <div className="flex flex-col sm:flex-row gap-2 sm:items-center justify-between">
            <p className="text-sm text-muted-foreground">
              Manage staff roles and review member status. Admins have full platform control.
            </p>
            <div className="relative w-full sm:w-64">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
              <Input
                placeholder="Search members…"
                value={userSearch}
                onChange={e => setUserSearch(e.target.value)}
                className="pl-9 h-9 bg-card"
              />
            </div>
          </div>

          {users.length === 0 ? (
            <div className="text-center py-12 text-muted-foreground">
              <Users className="size-10 mx-auto mb-2 opacity-30" />
              <p>No members found</p>
            </div>
          ) : (
            users
              .filter(u => !userSearch
                || (u.display_name ?? '').toLowerCase().includes(userSearch.toLowerCase())
                || (u.email ?? '').toLowerCase().includes(userSearch.toLowerCase())
                || (u.phone ?? '').toLowerCase().includes(userSearch.toLowerCase()))
              .map(u => (
                <Card key={u.id}>
                  <CardContent className="pt-5 space-y-3">
                    <div className="flex items-start gap-3 flex-wrap">
                      <UserAvatar
                        avatar_url={u.avatar_url}
                        display_name={u.display_name}
                        verification_level={u.verification_level}
                        is_verified={u.is_verified}
                        className="size-10"
                      />
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-semibold text-sm">
                            <DisplayName
                              name={u.display_name}
                              level={u.verification_level}
                              isVerified={u.is_verified}
                            />
                          </span>
                          <Badge variant={u.role === 'admin' ? 'destructive' : 'secondary'} className="text-[10px]">
                            {u.role}
                          </Badge>
                          {u.verification_level && u.verification_level !== 'none' && (
                            <Badge variant={TIER_BADGE[u.verification_level].variant} className="text-[10px] flex items-center gap-0.5">
                              <BadgeCheck className="size-3" />{TIER_BADGE[u.verification_level].label}
                            </Badge>
                          )}
                          {u.kyc_status === 'pending' && (
                            <Badge variant="warning" className="text-[10px]">KYC pending</Badge>
                          )}
                          {u.kyc_status === 'rejected' && (
                            <Badge variant="destructive" className="text-[10px]">KYC rejected</Badge>
                          )}
                        </div>
                        <div className="text-xs text-muted-foreground mt-1 flex items-center gap-3 flex-wrap">
                          <span className="flex items-center gap-1"><Mail className="size-3" />{u.email || 'no email'}</span>
                          <span>{u.phone}</span>
                          <span className="flex items-center gap-0.5">
                            <Star className="size-3 fill-amber-500 text-amber-500" />
                            {u.trust_score?.toFixed(1) ?? '—'}
                          </span>
                          <span>Joined {format(new Date(u.created_at), 'PP')}</span>
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <Select
                          value={u.verification_level ?? 'none'}
                          onValueChange={val => setVerificationLevel(u, val as VerificationLevel)}
                          disabled={verifying === u.id}
                        >
                          <SelectTrigger className="h-8 w-40 text-xs">
                            <BadgeCheck className="size-3.5 mr-1 text-muted-foreground shrink-0" />
                            <SelectValue placeholder="Verify tier…" />
                          </SelectTrigger>
                          <SelectContent>
                            {VERIFY_TIERS.map(t => (
                              <SelectItem key={t.value} value={t.value} className="text-xs">
                                {t.label}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <Button
                          size="sm"
                          variant={u.role === 'admin' ? 'outline' : 'default'}
                          disabled={roleUpdating === u.id || u.id === profile?.id}
                          onClick={() => changeRole(u, u.role !== 'admin')}
                        >
                          {roleUpdating === u.id ? (
                            'Saving…'
                          ) : u.role === 'admin' ? (
                            <><UserMinus className="size-4" />Demote</>
                          ) : (
                            <><UserPlus className="size-4" />Make Admin</>
                          )}
                        </Button>
                      </div>
                      <form
                        className="flex items-center gap-2 w-full sm:w-auto"
                        onSubmit={e => {
                          e.preventDefault()
                          const form = e.currentTarget
                          void updateTrustScore(u, (form.elements.namedItem('score') as HTMLInputElement).value)
                        }}
                      >
                        <span className="text-xs text-muted-foreground flex items-center gap-0.5 shrink-0">
                          <Star className="size-3.5 fill-amber-500 text-amber-500" />Rate
                        </span>
                        <Input
                          name="score"
                          type="number"
                          min={0}
                          max={5}
                          step={0.1}
                          defaultValue={u.trust_score ?? 0}
                          className="w-20 h-8 text-xs bg-card"
                        />
                        <Button type="submit" size="sm" variant="outline" className="h-8 text-xs" disabled={scoreUpdating === u.id}>
                          {scoreUpdating === u.id ? 'Saving…' : 'Save'}
                        </Button>
                      </form>
                    </div>
                  </CardContent>
                </Card>
              ))
          )}
        </TabsContent>

        {/* Ledger */}
        <TabsContent value="ledger" className="mt-4 space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Escrow Ledger — Per Pool</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-3 gap-3 mb-4">
                <div className="bg-primary/5 border border-primary/20 rounded-lg p-3 text-center">
                  <div className="text-xl font-extrabold text-primary">GHS {ledgerTotals.totalHeld.toLocaleString()}</div>
                  <div className="text-xs text-muted-foreground">Total Held</div>
                </div>
                <div className="bg-muted/60 rounded-lg p-3 text-center">
                  <div className="text-xl font-extrabold">{ledgerTotals.poolCount}</div>
                  <div className="text-xs text-muted-foreground">Pools with Funds</div>
                </div>
                <div className="bg-warning/10 rounded-lg p-3 text-center">
                  <div className="text-xl font-extrabold text-warning-foreground">{ledgerTotals.pendingCount}</div>
                  <div className="text-xs text-muted-foreground">Pending Payments</div>
                </div>
              </div>

              {ledgerRows.length === 0 ? (
                <p className="text-sm text-muted-foreground text-center py-4">No contributions recorded yet.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b text-muted-foreground text-xs">
                        <th className="text-left py-2 pr-4">Pool</th>
                        <th className="text-right py-2 px-3">Participants</th>
                        <th className="text-right py-2 px-3">Held (GHS)</th>
                        <th className="text-left py-2 pl-3">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {ledgerRows.map(row => (
                        <tr key={row.pool_id} className="border-b last:border-0">
                          <td className="py-2 pr-4">
                            <Link to={`/pools/${row.pool_id}`} className="hover:underline font-medium">
                              {row.pool_title}
                            </Link>
                          </td>
                          <td className="text-right py-2 px-3 text-muted-foreground">{row.participant_count}</td>
                          <td className="text-right py-2 px-3 font-bold">{row.total_held.toLocaleString()}</td>
                          <td className="py-2 pl-3">
                            <Badge variant={row.status === 'open' ? 'success' : row.status === 'confirmed_purchasing' ? 'accent' : 'secondary'} className="text-[10px]">
                              {row.status.replace(/_/g, ' ')}
                            </Badge>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <p className="text-xs text-muted-foreground pt-2">
                Cross-reference with your Paystack dashboard for full reconciliation.
                Run the deadline check above to automatically process expired pools and initiate refunds.
              </p>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      <AlertDialog open={deletePoolId !== null} onOpenChange={open => { if (!open) setDeletePoolId(null) }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2">
              <Trash2 className="size-5 text-destructive" />Delete this pool?
            </AlertDialogTitle>
            <AlertDialogDescription>
              This permanently removes the pool and all of its contribution and escrow records. Consider cancelling and refunding first. This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deletingPool}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => deletePoolId && deletePool(deletePoolId)}
              disabled={deletingPool}
              className="bg-destructive hover:bg-destructive/90"
            >
              {deletingPool ? 'Deleting…' : 'Delete Pool'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
