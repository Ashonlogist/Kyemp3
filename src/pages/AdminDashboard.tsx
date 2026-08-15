import { useState, useEffect } from 'react'
import { Link } from 'react-router-dom'
import {
  CheckCircle, XCircle, ShoppingBag, BarChart3, Clock,
  Users, AlertOctagon, Package, DollarSign, RefreshCw,
  Truck, ShieldCheck, BadgeCheck,
  FileText, MessageSquare, Trash2, UserPlus, Mail, Search, Star,
  Landmark, Send, Lock, Share2
} from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { processDeadlines, poolStatusAction, sendNotificationEmail, siteUrl, deleteUser as apiDeleteUser, payoutTransferAction } from '@/lib/api'
import type { Pool, DisputeFlag, VerificationRequest, Profile, PayoutTransfer, PayoutAccount } from '@/types'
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

interface ShareRow {
  id: string
  created_at: string
  pool_id: string | null
  market_id: string | null
  destination_type: string
  destination_id: string | null
  platform: string | null
  shared_by_user_id: string | null
  pool?: { title: string } | null
  market?: { title: string } | null
  group?: { name: string } | null
  sharer?: { display_name: string | null } | null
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

export default function AdminDashboard() {
  const { profile } = useAuth()
  const [pendingPools, setPendingPools] = useState<Pool[]>([])
  const [activePools, setActivePools] = useState<Pool[]>([])
  const [disputes, setDisputes] = useState<DisputeFlag[]>([])
  const [ledgerRows, setLedgerRows] = useState<LedgerRow[]>([])
  const [ledgerTotals, setLedgerTotals] = useState({ totalHeld: 0, pendingCount: 0, poolCount: 0 })
  const [loading, setLoading] = useState(true)
  const [processingDeadlines, setProcessingDeadlines] = useState(false)
  const [verificationRequests, setVerificationRequests] = useState<VerificationRequest[]>([])
  const [activeTab, setActiveTab] = useState('pending')
  const [transfers, setTransfers] = useState<PayoutTransfer[]>([])
  const [eligiblePools, setEligiblePools] = useState<Array<{ pool: Pool; total: number; payoutAccount: PayoutAccount | null; activeTransfer: PayoutTransfer | null }>>([])
  const [transferring, setTransferring] = useState(false)
  const [otpTarget, setOtpTarget] = useState<string | null>(null)
  const [otpInput, setOtpInput] = useState('')
  const [users, setUsers] = useState<Profile[]>([])
  const [userSearch, setUserSearch] = useState('')
  const [roleUpdating, setRoleUpdating] = useState<string | null>(null)
  const [verifying, setVerifying] = useState<string | null>(null)
  const [scoreUpdating, setScoreUpdating] = useState<string | null>(null)
  const [deletePoolId, setDeletePoolId] = useState<string | null>(null)
  const [deletingPool, setDeletingPool] = useState(false)
  const [deleteUserId, setDeleteUserId] = useState<string | null>(null)
  const [deletingUser, setDeletingUser] = useState(false)
  const [forceFollowTarget, setForceFollowTarget] = useState<string | null>(null)
  const [forceFollowing, setForceFollowing] = useState(false)
  const [shares, setShares] = useState<ShareRow[]>([])

  useEffect(() => {
    if (profile?.role === 'admin') fetchAll()
  }, [profile])

  async function fetchAll() {
    setLoading(true)
    await Promise.all([fetchPools(), fetchDisputes(), fetchLedger(), fetchVerifications(), fetchUsers(), fetchPayouts(), fetchShares()])
    setLoading(false)
  }

  async function fetchShares() {
    const { data } = await supabase
      .from('share_events')
      .select('*, pool:pools!pool_id(title), market:markets!market_id(title), group:groups!destination_id(name), sharer:profiles!shared_by_user_id(display_name)')
      .order('created_at', { ascending: false })
      .limit(200)
    setShares((data ?? []) as unknown as ShareRow[])
  }

  async function fetchUsers() {
    const { data } = await supabase
      .from('profiles')
      .select('*')
      .order('created_at', { ascending: false })
    setUsers((data ?? []) as Profile[])
  }

  async function changeRole(target: Profile, newRole: 'member' | 'staff' | 'admin') {
    if (target.id === profile?.id) {
      toast.error("You can't change your own role")
      return
    }
    setRoleUpdating(target.id)
    try {
      const { error } = await supabase.rpc('kyemp3_set_user_role', {
        p_user_id: target.id,
        p_new_role: newRole,
      })
      if (error) throw error
      await supabase.from('notifications').insert(
        newRole === 'member'
          ? {
              user_id: target.id,
              title: 'Platform access changed',
              body: `Your platform role on Kyemp3 was set to member by ${profile?.display_name ?? 'an admin'}.`,
              type: 'role_change',
            }
          : {
              user_id: target.id,
              title: newRole === 'admin' ? "You're now an admin" : "You're now staff",
              body: `${profile?.display_name ?? 'An admin'} made you ${newRole === 'admin' ? 'an administrator' : 'staff'} on Kyemp3.${newRole === 'staff' ? ' You can manage order fulfilment.' : ''}`,
              type: 'role_change',
            },
      )
      if (newRole === 'member') {
        void sendNotificationEmail({
          userId: target.id,
          type: 'role_change',
          subject: 'Platform access changed on Kyemp3',
          title: 'Platform access changed',
          body: `Your platform role on Kyemp3 was set to member by ${profile?.display_name ?? 'an admin'}.`,
          action: { label: 'Open Kyemp3', url: siteUrl() },
        })
      } else {
        void sendNotificationEmail({
          userId: target.id,
          type: 'role_change',
          subject: newRole === 'admin' ? "You're now an admin on Kyemp3" : "You're now staff on Kyemp3",
          title: newRole === 'admin' ? "You're now an admin" : "You're now staff",
          body: newRole === 'admin'
            ? `${profile?.display_name ?? 'An admin'} promoted you to administrator on Kyemp3. You now have full platform control and an admin badge on your profile.`
            : `${profile?.display_name ?? 'An admin'} added you as staff on Kyemp3. You can now manage order fulfilment in the Staff Dashboard.`,
          action: { label: 'Open Kyemp3', url: siteUrl() },
        })
      }
      toast.success(`${target.display_name ?? 'User'} is now ${newRole}`)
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
      const { error } = await supabase.rpc('kyemp3_set_verification', {
        p_user_id: target.id,
        p_verified: level !== 'none',
        p_level: level,
      })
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

  async function removeUser(userId: string) {
    setDeletingUser(true)
    try {
      await apiDeleteUser(userId)
      toast.success('User deleted')
      setDeleteUserId(null)
      setUsers(prev => prev.filter(u => u.id !== userId))
      fetchAll()
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to delete user')
    } finally {
      setDeletingUser(false)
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

  async function fetchPayouts() {
    const [{ data: txns }, { data: pools }, { data: contribs }, { data: accounts }, { data: active }] = await Promise.all([
      supabase.from('payout_transfers')
        .select('*, pool:pools(title, status), payout_account:payout_accounts(id, bank_name, account_number_masked), triggerer:profiles!triggered_by(display_name)')
        .order('created_at', { ascending: false }),
      supabase.from('pools').select('*, organizer:profiles!organizer_id(display_name)')
        .in('status', ['purchased', 'fulfilled']).order('deadline'),
      supabase.from('pool_contributions').select('amount, pool_id').eq('status', 'confirmed'),
      supabase.from('payout_accounts').select('*'),
      supabase.from('payout_transfers').select('*').in('status', ['pending', 'otp', 'success']),
    ])

    setTransfers((txns ?? []) as unknown as PayoutTransfer[])

    const byPool: Record<string, number> = {}
    for (const c of (contribs ?? []) as Array<{ amount: number; pool_id: string }>) {
      byPool[c.pool_id] = (byPool[c.pool_id] ?? 0) + c.amount
    }
    const accountsByOrganizer: Record<string, PayoutAccount> = {}
    for (const a of (accounts ?? []) as PayoutAccount[]) {
      if (!accountsByOrganizer[a.organizer_id]) accountsByOrganizer[a.organizer_id] = a
    }
    const activeByPool: Record<string, PayoutTransfer> = {}
    for (const t of (active ?? []) as PayoutTransfer[]) {
      if (!activeByPool[t.pool_id]) activeByPool[t.pool_id] = t
    }

    setEligiblePools((pools ?? []).map(p => ({
      pool: p as Pool,
      total: byPool[(p as Pool).id] ?? 0,
      payoutAccount: accountsByOrganizer[(p as Pool).organizer_id] ?? null,
      activeTransfer: activeByPool[(p as Pool).id] ?? null,
    })))
  }

  async function handleInitiatePayout(pool: Pool, payoutAccountId: string) {
    if (!window.confirm(`Initiate a payout of GHS ${(eligiblePools.find(e => e.pool.id === pool.id)?.total ?? 0).toLocaleString()} for "${pool.title}"?`)) return
    setTransferring(true)
    try {
      const res = await payoutTransferAction({ action: 'initiate', pool_id: pool.id, payout_account_id: payoutAccountId })
      if (res.status === 'otp') {
        setOtpTarget(res.transfer_id ?? null)
        setOtpInput('')
        toast.info('OTP required — check Paystack for the confirmation code')
      } else {
        toast.success('Payout initiated')
      }
      fetchPayouts()
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to initiate payout')
    } finally {
      setTransferring(false)
    }
  }

  async function handleFinalizeOtp(transferId: string) {
    if (!otpInput.trim()) return
    setTransferring(true)
    try {
      await payoutTransferAction({ action: 'finalize', transfer_id: transferId, otp: otpInput.trim() })
      toast.success('Transfer confirmed')
      setOtpTarget(null)
      setOtpInput('')
      fetchPayouts()
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Could not finalize transfer')
    } finally {
      setTransferring(false)
    }
  }

  async function approvePool(poolId: string) {
    try {
      await poolStatusAction({ action: 'approve', pool_id: poolId })
      toast.success('Pool approved and now live!')
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to approve pool')
    }
    fetchPools()
  }

  async function rejectPool(poolId: string) {
    const reason = prompt('Reason for rejection:')
    if (!reason?.trim()) return
    try {
      await poolStatusAction({ action: 'cancel', pool_id: poolId, reason })
      toast.success('Pool rejected')
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to reject pool')
    }
    fetchPools()
  }

  async function markPurchased(poolId: string) {
    try {
      await poolStatusAction({ action: 'mark_purchased', pool_id: poolId })
      toast.success('Pool marked as Purchased')
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to update')
    }
    fetchAll()
  }

  async function closePool(poolId: string) {
    if (!window.confirm('Close this pool now? This ends the opt-in phase and starts the purchase. This cannot be undone.')) return
    try {
      await poolStatusAction({ action: 'close', pool_id: poolId })
      toast.success('Pool closed — purchase starting')
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to close pool')
    }
    fetchAll()
  }

  async function markFulfilled(poolId: string) {
    try {
      await poolStatusAction({ action: 'mark_fulfilled', pool_id: poolId })
      toast.success('Pool marked as Fulfilled')
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to update')
    }
    fetchAll()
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
        const { error: verr } = await supabase.rpc('kyemp3_set_verification', {
          p_user_id: req.user_id,
          p_verified: true,
          p_level: 'blue',
          p_kyc_status: 'verified',
        })
        if (verr) throw verr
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
          <TabsTrigger value="payouts"><Landmark className="size-3.5 mr-1" />Payouts</TabsTrigger>
          <TabsTrigger value="shares"><Share2 className="size-3.5 mr-1" />Shares</TabsTrigger>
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
                  {pool.status === 'open' && (
                    <Button size="sm" variant="success" onClick={() => closePool(pool.id)}>
                      <ShoppingBag className="size-4" />Close Pool
                    </Button>
                  )}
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
          <p className="text-sm text-muted-foreground">
            Per-participant fulfilment (pickup codes, delivery handoff) is managed in the Staff Dashboard.
          </p>
          <Button size="sm" asChild>
            <Link to="/staff">
              <Package className="size-4" />Open Staff Dashboard
            </Link>
          </Button>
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
                        <Select
                          value={u.role}
                          onValueChange={val => changeRole(u, val as 'member' | 'staff' | 'admin')}
                          disabled={roleUpdating === u.id || u.id === profile?.id}
                        >
                          <SelectTrigger className="h-8 w-32 text-xs">
                            <ShieldCheck className="size-3.5 mr-1 text-muted-foreground shrink-0" />
                            <SelectValue placeholder="Role…" />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="member" className="text-xs">Member</SelectItem>
                            <SelectItem value="staff" className="text-xs">Staff</SelectItem>
                            <SelectItem value="admin" className="text-xs">Admin</SelectItem>
                          </SelectContent>
                        </Select>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-8 text-xs text-destructive hover:text-destructive"
                          title={u.id === profile?.id ? "You can't delete your own account" : `Delete ${u.display_name ?? 'this user'} and all their data`}
                          disabled={u.id === profile?.id}
                          onClick={() => setDeleteUserId(u.id)}
                        >
                          <Trash2 className="size-3.5" />Remove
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

        <TabsContent value="payouts" className="mt-4 space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base flex items-center gap-2">
                <Send className="size-4" />
                Ready to Pay Out
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="bg-warning/10 border border-warning/20 rounded-lg p-3 text-xs text-warning-foreground flex gap-2">
                <Lock className="size-4 shrink-0 mt-0.5" />
                <span>
                  Transfers move real money from the escrow balance to the organizer's registered bank account.
                  Confirm the amount and recipient before initiating. Payments to the listed account cannot be reversed.
                </span>
              </div>
              {eligiblePools.length === 0 ? (
                <p className="text-sm text-muted-foreground text-center py-4">
                  No purchased or fulfilled pools awaiting payout.
                </p>
              ) : (
                <div className="space-y-2">
                  {eligiblePools.map(({ pool, total, payoutAccount, activeTransfer }) => (
                    <div key={pool.id} className="rounded-xl border border-border/60 p-3 space-y-2">
                      <div className="flex items-center justify-between gap-3 flex-wrap">
                        <div className="min-w-0">
                          <Link to={`/pools/${pool.id}`} className="font-semibold text-sm hover:underline">
                            {pool.title}
                          </Link>
                          <div className="text-xs text-muted-foreground">
                            Organizer: {((pool as unknown as { organizer?: { display_name?: string | null } }).organizer?.display_name) ?? '—'}
                          </div>
                        </div>
                        <div className="text-right">
                          <div className="font-extrabold text-primary">GHS {total.toLocaleString()}</div>
                          <div className="text-[10px] text-muted-foreground capitalize">{pool.status.replace(/_/g, ' ')}</div>
                        </div>
                      </div>

                      {activeTransfer ? (
                        <div className="flex items-center gap-2 text-xs">
                          <Badge variant={activeTransfer.status === 'success' ? 'success' : activeTransfer.status === 'otp' ? 'warning' : 'accent'}>
                            {activeTransfer.status.toUpperCase()}
                          </Badge>
                          <span className="text-muted-foreground">Transfer already in progress.</span>
                        </div>
                      ) : !payoutAccount ? (
                        <p className="text-xs text-destructive">
                          No payout account registered for this organizer yet.
                        </p>
                      ) : (
                        <div className="flex items-center justify-between gap-3 flex-wrap">
                          <div className="text-xs text-muted-foreground">
                            To: <span className="font-medium text-foreground">{payoutAccount.bank_name ?? 'Payout account'}</span>
                            {' · '}{payoutAccount.account_name ?? ''} •••• {payoutAccount.account_number_masked}
                          </div>
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={transferring}
                            onClick={() => void handleInitiatePayout(pool, payoutAccount.id)}
                          >
                            <Send className="size-3" />
                            Initiate Payout
                          </Button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          {otpTarget && (
            <Card className="border-warning/40">
              <CardHeader>
                <CardTitle className="text-base flex items-center gap-2 text-warning-foreground">
                  <Lock className="size-4" />
                  Transfer OTP required
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <p className="text-xs text-muted-foreground">
                  Paystack requires a one-time code to finalize this transfer. Enter the OTP to confirm.
                </p>
                <div className="flex gap-2">
                  <Input
                    placeholder="Enter OTP"
                    value={otpInput}
                    onChange={e => setOtpInput(e.target.value)}
                    className="max-w-xs"
                  />
                  <Button size="sm" onClick={() => void handleFinalizeOtp(otpTarget)} disabled={transferring || !otpInput.trim()}>
                    {transferring ? <RefreshCw className="size-3 animate-spin" /> : 'Confirm transfer'}
                  </Button>
                </div>
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Transfer History</CardTitle>
            </CardHeader>
            <CardContent>
              {transfers.length === 0 ? (
                <p className="text-sm text-muted-foreground text-center py-4">No transfers initiated yet.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b text-muted-foreground text-xs">
                        <th className="text-left py-2 pr-4">Pool</th>
                        <th className="text-right py-2 px-3">Amount</th>
                        <th className="text-left py-2 px-3">Status</th>
                        <th className="text-left py-2 px-3">Triggered By</th>
                        <th className="text-right py-2 pl-3">Date</th>
                      </tr>
                    </thead>
                    <tbody>
                      {transfers.map(t => (
                        <tr key={t.id} className="border-b last:border-0">
                          <td className="py-2 pr-4">
                            <Link to={`/pools/${t.pool_id}`} className="hover:underline font-medium">
                              {((t.pool as unknown as { title?: string })?.title) ?? '—'}
                            </Link>
                          </td>
                          <td className="text-right py-2 px-3 font-bold">{t.amount_ghs.toLocaleString()}</td>
                          <td className="py-2 px-3">
                            <Badge variant={t.status === 'success' ? 'success' : t.status === 'failed' ? 'destructive' : t.status === 'otp' ? 'warning' : 'accent'} className="text-[10px]">
                              {t.status.toUpperCase()}
                            </Badge>
                          </td>
                          <td className="py-2 px-3 text-muted-foreground text-xs">
                            {((t.triggerer as unknown as { display_name?: string })?.display_name) ?? '—'}
                          </td>
                          <td className="text-right py-2 pl-3 text-xs text-muted-foreground">
                            {format(new Date(t.created_at), 'MMM d, HH:mm')}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="shares" className="mt-4 space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base flex items-center gap-2">
                <Share2 className="size-4" />
                Share Activity
              </CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-xs text-muted-foreground mb-4">
                Recent pool and market shares across DMs, groups, and external platforms.
              </p>
              {shares.length === 0 ? (
                <p className="text-sm text-muted-foreground text-center py-4">No shares recorded yet.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b text-muted-foreground text-xs">
                        <th className="text-left py-2 pr-4">Target</th>
                        <th className="text-left py-2 px-3">Destination</th>
                        <th className="text-left py-2 px-3">Shared By</th>
                        <th className="text-left py-2 px-3">Platform</th>
                        <th className="text-right py-2 pl-3">Date</th>
                      </tr>
                    </thead>
                    <tbody>
                      {shares.map(s => (
                        <tr key={s.id} className="border-b last:border-0">
                          <td className="py-2 pr-4">
                            {s.pool_id ? (
                              <Link to={`/pools/${s.pool_id}`} className="hover:underline font-medium">
                                {s.pool?.title ?? 'Pool'}
                              </Link>
                            ) : s.market_id ? (
                              <Link to={`/markets/${s.market_id}`} className="hover:underline font-medium">
                                {s.market?.title ?? 'Market'}
                              </Link>
                            ) : '—'}
                          </td>
                          <td className="py-2 px-3 text-xs">
                            <Badge variant="secondary" className="text-[10px] capitalize">{s.destination_type.replace(/_/g, ' ')}</Badge>
                            <span className="ml-2 text-muted-foreground">
                              {s.destination_type === 'group'
                                ? s.group?.name ?? s.destination_id ?? ''
                                : s.destination_type === 'dm'
                                  ? s.destination_id ?? ''
                                  : ''}
                            </span>
                          </td>
                          <td className="py-2 px-3 text-xs text-muted-foreground">{s.sharer?.display_name ?? '—'}</td>
                          <td className="py-2 px-3 text-xs text-muted-foreground capitalize">{s.platform ?? '—'}</td>
                          <td className="text-right py-2 pl-3 text-xs text-muted-foreground">
                            {format(new Date(s.created_at), 'MMM d, HH:mm')}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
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

      <AlertDialog open={deleteUserId !== null} onOpenChange={open => { if (!open) setDeleteUserId(null) }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2">
              <Trash2 className="size-5 text-destructive" />Delete this user?
            </AlertDialogTitle>
            <AlertDialogDescription>
              This permanently deletes the account and every record tied to it — profile, pools they organized,
              contributions, payments, notifications, messages and disputes. This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deletingUser}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => deleteUserId && removeUser(deleteUserId)}
              disabled={deletingUser}
              className="bg-destructive hover:bg-destructive/90"
            >
              {deletingUser ? 'Deleting…' : 'Delete User'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
