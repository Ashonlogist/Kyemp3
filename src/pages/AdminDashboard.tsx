import { useState, useEffect, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { format } from 'date-fns'
import { toast } from 'sonner'
import { api, db } from '@/lib/db'
import { processDeadlines, poolStatusAction, sendNotificationEmail, siteUrl, deleteUser as apiDeleteUser, payoutTransferAction } from '@/lib/api'
import type { DeletedAccount, Pool, DisputeFlag, VerificationRequest, VerificationLevel, Profile, PayoutTransfer, PayoutAccount } from '@/types'
import { useAuth } from '@/contexts/AuthContext'
import { daysLabel, ghs, poolFill, poolPrice, transferFee, withPoolStats } from '@/lib/pools'
import { cn } from '@/lib/utils'
import { Wordmark } from '@/components/Logo'
import { Bar, Money, Notice, Photo, SearchPill } from '@/components/kit'
import AdminTexts from '@/components/AdminTexts'
import AccountMenu from '@/components/AccountMenu'
import UserAvatar from '@/components/UserAvatar'
import { DisplayName } from '@/components/VerifiedBadge'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { SlidingPill } from '@/components/motion'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import {
  AlertDialog, AlertDialogContent, AlertDialogHeader, AlertDialogTitle,
  AlertDialogDescription, AlertDialogFooter, AlertDialogAction, AlertDialogCancel,
} from '@/components/ui/alert-dialog'

type Tab = 'overview' | 'approvals' | 'pools' | 'payouts' | 'disputes' | 'verification' | 'users' | 'texts' | 'ledger' | 'shares'

interface EligiblePool {
  pool: Pool
  total: number
  payoutAccount: PayoutAccount | null
  activeTransfer: PayoutTransfer | null
}

/** A confirmation, with an optional note passed on to the action. */
interface Ask {
  title: string
  body: string
  action: string
  note?: 'required' | 'optional'
  run: (note: string) => Promise<unknown>
}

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
  { value: 'none', label: 'No badge' },
  { value: 'blue', label: 'Blue badge' },
  { value: 'green', label: 'Green badge' },
  { value: 'gray', label: 'Gray, top' },
]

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
  const [paidOut, setPaidOut] = useState<Record<string, number>>({})
  const [ledgerTotals, setLedgerTotals] = useState({ totalHeld: 0, pendingCount: 0, poolCount: 0 })
  const [loading, setLoading] = useState(true)
  const [processingDeadlines, setProcessingDeadlines] = useState(false)
  const [verificationRequests, setVerificationRequests] = useState<VerificationRequest[]>([])
  const [params, setParams] = useSearchParams()
  const [ask, setAsk] = useState<Ask | null>(null)
  const [transfers, setTransfers] = useState<PayoutTransfer[]>([])
  const [eligiblePools, setEligiblePools] = useState<EligiblePool[]>([])
  const [transferring, setTransferring] = useState(false)
  const [otpTarget, setOtpTarget] = useState<string | null>(null)
  const [otpInput, setOtpInput] = useState('')
  const [users, setUsers] = useState<Profile[]>([])
  const [userSearch, setUserSearch] = useState('')
  const [deleted, setDeleted] = useState<DeletedAccount[]>([])
  const [roleUpdating, setRoleUpdating] = useState<string | null>(null)
  const [verifying, setVerifying] = useState<string | null>(null)
  const [scoreUpdating, setScoreUpdating] = useState<string | null>(null)
  const [forceFollowTarget, setForceFollowTarget] = useState<string | null>(null)
  const [forceFollowing, setForceFollowing] = useState(false)
  const [shares, setShares] = useState<ShareRow[]>([])

  useEffect(() => {
    if (profile?.role === 'admin') fetchAll()
  }, [profile])

  async function fetchAll() {
    setLoading(true)
    await Promise.all([fetchPools(), fetchDisputes(), fetchLedger(), fetchVerifications(), fetchUsers(), fetchDeleted(), fetchPayouts(), fetchShares()])
    setLoading(false)
  }

  async function fetchShares() {
    const { data } = await db
      .from('share_events')
      .select('*, pool:pools!pool_id(title), market:markets!market_id(title), group:groups!destination_id(name), sharer:profiles!shared_by_user_id(display_name)')
      .order('created_at', { ascending: false })
      .limit(200)
    setShares((data ?? []) as unknown as ShareRow[])
  }

  async function fetchUsers() {
    const { data } = await db
      .from('profiles')
      .select('*')
      .order('created_at', { ascending: false })
    setUsers((data ?? []) as Profile[])
  }

  async function fetchDeleted() {
    const { data } = await db.from('deleted_accounts').select('*').order('created_at', { ascending: false }).limit(50)
    setDeleted((data ?? []) as DeletedAccount[])
  }

  async function changeRole(target: Profile, newRole: 'member' | 'staff' | 'admin') {
    if (target.id === profile?.id) {
      toast.error("You can't change your own role")
      return
    }
    setRoleUpdating(target.id)
    try {
      const { error } = await db.rpc('kyemp3_set_user_role', {
        p_user_id: target.id,
        p_new_role: newRole,
      })
      if (error) throw error
      await db.from('notifications').insert(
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
      const { error } = await db.rpc('kyemp3_set_verification', {
        p_user_id: target.id,
        p_verified: level !== 'none',
        p_level: level,
      })
      if (error) throw error
      await db.from('notifications').insert(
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
      const { error } = await db.from('profiles')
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
    try {
      const { error } = await db.from('pools').delete().eq('id', poolId)
      if (error) throw error
      toast.success('Pool deleted')
      fetchAll()
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to delete pool')
    }
  }

  async function removeUser(userId: string) {
    try {
      await apiDeleteUser(userId)
      toast.success('User deleted')
      setUsers(prev => prev.filter(u => u.id !== userId))
      fetchAll()
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to delete user')
    }
  }

  async function fetchVerifications() {
    const { data } = await db
      .from('verification_requests')
      .select('*, user:profiles!user_id(id, display_name, trust_score)')
      .order('created_at', { ascending: false })
    setVerificationRequests((data ?? []) as unknown as VerificationRequest[])
  }

  async function fetchPools() {
    const [{ data: pending }, { data: active }] = await Promise.all([
      db.from('pools').select('*, organizer:profiles!organizer_id(display_name, trust_score)')
        .eq('status', 'pending_approval').order('created_at'),
      db.from('pools').select('*, organizer:profiles!organizer_id(display_name, trust_score)')
        .in('status', ['open', 'confirmed_purchasing', 'purchased']).order('deadline'),
    ])
    setPendingPools((pending ?? []) as unknown as Pool[])
    setActivePools(await withPoolStats((active ?? []) as unknown as Pool[]))
  }

  async function fetchDisputes() {
    const { data } = await db
      .from('dispute_flags')
      .select('*, pool:pools(title), flagger:profiles!flagger_id(display_name)')
      .eq('status', 'open').order('created_at')
    setDisputes((data ?? []) as unknown as DisputeFlag[])
  }

  async function fetchLedger() {
    const [{ data: contribs, error }, { data: sent, error: sentError }] = await Promise.all([
      db.from('pool_contributions').select('amount, status, pool_id, pool:pools(title, status)').in('status', ['confirmed', 'pending']),
      db.from('payout_transfers').select('pool_id, amount_ghs, transfer_fee_ghs').eq('status', 'success'),
    ])
    // Without both halves the balance would be wrong, so keep the last good one.
    if (error || sentError) { toast.error("Couldn't load the escrow balance"); return }

    // Money leaves escrow only once its transfer has gone through.
    const paid: Record<string, number> = {}
    for (const t of sent ?? []) paid[t.pool_id] = (paid[t.pool_id] ?? 0) + Number(t.amount_ghs) + Number(t.transfer_fee_ghs ?? 0)
    setPaidOut(paid)

    const rows = contribs ?? []
    const byPool: Record<string, { title: string; held: number; count: number; status: string }> = {}
    let pendingCount = 0

    for (const r of rows as Array<{ amount: number; status: string; pool_id: string; pool: { title: string; status: string } | null | { title: string; status: string }[] }>) {
      const poolObj = Array.isArray(r.pool) ? r.pool[0] : r.pool
      if (!byPool[r.pool_id]) byPool[r.pool_id] = { title: poolObj?.title ?? r.pool_id, held: 0, count: 0, status: poolObj?.status ?? '' }
      if (r.status === 'confirmed') {
        byPool[r.pool_id].held += r.amount
        byPool[r.pool_id].count++
      } else {
        pendingCount++
      }
    }

    for (const [pid, row] of Object.entries(byPool)) row.held = Math.max(0, row.held - (paid[pid] ?? 0))
    const totalHeld = Object.values(byPool).reduce((sum, row) => sum + row.held, 0)

    setLedgerRows(Object.entries(byPool).map(([pid, v]) => ({
      pool_id: pid, pool_title: v.title, total_held: v.held, participant_count: v.count, status: v.status,
    })))
    setLedgerTotals({ totalHeld, pendingCount, poolCount: Object.keys(byPool).length })
  }

  async function fetchPayouts() {
    const [{ data: txns }, { data: pools }, { data: contribs }, { data: accounts }, { data: active }] = await Promise.all([
      db.from('payout_transfers')
        .select('*, pool:pools(title, status), payout_account:payout_accounts(id, bank_name, account_number_masked), triggerer:profiles!triggered_by(display_name)')
        .order('created_at', { ascending: false }),
      db.from('pools').select('*, organizer:profiles!organizer_id(display_name)')
        .in('status', ['purchased', 'fulfilled']).order('deadline'),
      db.from('pool_contributions').select('amount, pool_id').eq('status', 'confirmed'),
      db.from('payout_accounts').select('*'),
      db.from('payout_transfers').select('*').in('status', ['pending', 'otp', 'success']),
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

    setEligiblePools(((pools ?? []) as (Pool & { organizer: any })[]).map(p => ({
      pool: p as Pool,
      total: byPool[(p as Pool).id] ?? 0,
      payoutAccount: accountsByOrganizer[(p as Pool).organizer_id] ?? null,
      activeTransfer: activeByPool[(p as Pool).id] ?? null,
    })))
  }

  async function handleInitiatePayout(pool: Pool, payoutAccountId: string) {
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
      fetchLedger()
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
      fetchLedger()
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

  async function rejectPool(poolId: string, reason: string) {
    try {
      await poolStatusAction({ action: 'cancel', pool_id: poolId, reason })
      toast.success('Pool rejected')
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to reject pool')
    }
    fetchPools()
  }

  async function cancelPool(poolId: string, reason: string) {
    try {
      const { refunds } = await poolStatusAction({ action: 'cancel', pool_id: poolId, reason })
      if (refunds?.failed) toast.error(`Pool cancelled, but ${refunds.failed} ${refunds.failed === 1 ? 'refund' : 'refunds'} failed. Check your Paystack balance, then run the deadline check to try again.`, { duration: 12000 })
      else toast.success(refunds?.started ? `Pool cancelled. ${refunds.started} ${refunds.started === 1 ? 'refund is' : 'refunds are'} on the way.` : 'Pool cancelled')
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to cancel pool')
    }
    fetchAll()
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

  async function resolveDispute(disputeId: string, notes: string) {
    const { error } = await db.from('dispute_flags')
      .update({ status: 'resolved', admin_notes: notes }).eq('id', disputeId)
    if (error) { toast.error('Failed to resolve'); return }
    toast.success('Dispute resolved')
    fetchDisputes()
  }

  async function runDeadlineCheck() {
    setProcessingDeadlines(true)
    try {
      const result = await processDeadlines()
      toast.success(`${result.processed} expired ${result.processed === 1 ? 'pool' : 'pools'} closed${result.refunds_retried ? `, ${result.refunds_retried} earlier ${result.refunds_retried === 1 ? 'refund' : 'refunds'} sent` : ''}`)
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
      const data = await api<{ total: number }>('fn/force-follow', { targetId: forceFollowTarget })
      toast.success(`All ${data.total} users now follow this account`)
      fetchUsers()
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to force follow')
    } finally {
      setForceFollowing(false)
    }
  }

  async function reviewVerification(reqId: string, status: 'approved' | 'rejected', notes: string) {
    const { error } = await db.from('verification_requests')
      .update({
        status,
        admin_notes: notes,
        reviewed_by: profile?.id,
        reviewed_at: new Date().toISOString(),
      })
      .eq('id', reqId)
    if (error) { toast.error('Failed to update'); return }

    if (status === 'approved') {
      const req = verificationRequests.find(r => r.id === reqId)
      if (req) {
        const { error: verr } = await db.rpc('kyemp3_set_verification', {
          p_user_id: req.user_id,
          p_verified: true,
          p_level: 'blue',
          p_kyc_status: 'verified',
        })
        if (verr) { toast.error(verr.message); return }
        await db.from('notifications').insert({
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
          await db.from('notifications').insert({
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

  if (profile?.role !== 'admin') {
    return <Notice title="This page is for admins"><Button asChild size="lg"><Link to="/">Go home</Link></Button></Notice>
  }

  const askReject = (pool: Pool) => setAsk({
    title: `Reject “${pool.title}”?`, body: 'The organizer sees your reason.', note: 'required', action: 'Reject pool', run: reason => rejectPool(pool.id, reason),
  })
  const askDeletePool = (pool: Pool) => setAsk({
    title: 'Delete this pool?', body: `“${pool.title}” and all of its payment and escrow records are deleted for good. Nobody is refunded. If people have paid, cancel and refund it first.`, action: 'Delete pool', run: () => deletePool(pool.id),
  })
  const askCancelPool = (pool: Pool) => setAsk({
    title: `Cancel “${pool.title}”?`,
    body: pool.total_raised ? 'Everyone who paid is refunded the price and our fee right away. Paystack keeps its charge. You can\'t undo this.' : 'Nobody has paid yet. You can\'t undo this.',
    note: 'required', action: pool.total_raised ? 'Cancel and refund' : 'Cancel pool', run: reason => cancelPool(pool.id, reason),
  })
  const askPayout = (e: EligiblePool) => e.payoutAccount && setAsk({
    title: `Pay out ${ghs(e.total - transferFee(e.payoutAccount.recipient_type))}?`,
    body: `For “${e.pool.title}”, to ${accountLabel(e.payoutAccount)}. That's ${ghs(e.total)} less Paystack's ${ghs(transferFee(e.payoutAccount.recipient_type))} transfer charge. This moves real money and can't be reversed.`,
    action: 'Start payout', run: () => handleInitiatePayout(e.pool, e.payoutAccount!.id),
  })

  const pendingIds = verificationRequests.filter(r => r.status === 'pending')
  const payable = eligiblePools.filter(e => !e.activeTransfer && e.payoutAccount && e.total > 0)
  const tabs: { id: Tab; label: string; count?: number }[] = [
    { id: 'overview', label: 'Overview' },
    { id: 'approvals', label: 'Approvals', count: pendingPools.length },
    { id: 'pools', label: 'Pools' },
    { id: 'payouts', label: 'Payouts', count: payable.length },
    { id: 'disputes', label: 'Disputes', count: disputes.length },
    { id: 'verification', label: 'Verification', count: pendingIds.length },
    { id: 'users', label: 'Users' },
    { id: 'texts', label: 'Texts' },
    { id: 'ledger', label: 'Ledger' },
    { id: 'shares', label: 'Shares' },
  ]
  const tab = tabs.find(t => t.id === params.get('tab')) ?? tabs[0]
  const go = (id: Tab) => setParams(id === 'overview' ? {} : { tab: id })

  const approvals = pendingPools.length === 0
    ? <Empty>New pools wait here before they go live.</Empty>
    : pendingPools.map(pool => (
      <div key={pool.id} className="flex flex-wrap items-center gap-3.5 border-t py-3">
        <Thumb pool={pool} className="size-16 rounded-[18px]" />
        <div className="min-w-40 flex-1">
          <Link to={`/pools/${pool.id}`} className="text-[17px] font-medium tracking-[-0.006em] hover:underline">{pool.title}</Link>
          <div className="text-[15px] text-muted-foreground">{pool.organizer?.display_name ?? 'Unknown organizer'}, {ghs(poolPrice(pool))}, closes {format(new Date(pool.deadline), 'd MMM')}</div>
        </div>
        {tab.id === 'approvals' && <Button variant="ghost" onClick={() => askDeletePool(pool)}>Delete</Button>}
        <Button variant="ghost" onClick={() => askReject(pool)} aria-label={`Reject ${pool.title}`}>Reject</Button>
        <Button onClick={() => void approvePool(pool.id)} aria-label={`Approve ${pool.title}`}>Approve</Button>
      </div>
    ))

  const poolTable = (actions: boolean) => activePools.length === 0 ? <Empty>No pools are running.</Empty> : (
    <Table head={['Pool', 'Organizer', 'Joined', 'Closes', 'Held, GHS', ...(actions ? [''] : [])]} right={[4]}>
      {activePools.map(pool => {
        const fill = poolFill(pool)
        return (
          <tr key={pool.id}>
            <Td className="font-medium">
              <Link to={`/pools/${pool.id}`} className="flex items-center gap-3.5 hover:underline"><Thumb pool={pool} className="size-12 rounded-[14px]" />{pool.title}</Link>
            </Td>
            <Td>{pool.organizer?.display_name ?? 'Unknown'}</Td>
            <Td>
              <span className="flex items-center gap-3 whitespace-nowrap">
                <Bar pct={fill.pct} className="h-1.5 w-24 shrink-0" />
                {fill.filled}/{fill.total}
              </span>
            </Td>
            <Td className="whitespace-nowrap">{pool.status === 'open' ? daysLabel(pool.deadline) : pool.status === 'purchased' ? 'Purchased' : 'Purchasing'}</Td>
            <Td className="text-right font-medium">{Math.max(0, (pool.total_raised ?? 0) - (paidOut[pool.id] ?? 0)).toLocaleString('en-US')}</Td>
            {actions && (
              <Td>
                <span className="flex justify-end gap-1.5">
                  {pool.status === 'open' && fill.left === 0 && (
                    <Button size="sm" onClick={() => setAsk({ title: `Close “${pool.title}”?`, body: "Nobody else can join and the purchase starts. You can't undo this.", action: 'Close and purchase', run: () => closePool(pool.id) })}>Close</Button>
                  )}
                  {pool.status === 'confirmed_purchasing' && <Button size="sm" onClick={() => void markPurchased(pool.id)}>Mark purchased</Button>}
                  {pool.status === 'purchased' && <Button size="sm" onClick={() => void markFulfilled(pool.id)}>Mark fulfilled</Button>}
                  {pool.status === 'open' && <Button size="sm" variant="secondary" onClick={() => askCancelPool(pool)} aria-label={`Cancel ${pool.title}`}>{pool.total_raised ? 'Cancel and refund' : 'Cancel'}</Button>}
                  <Button size="sm" variant="secondary" onClick={() => askDeletePool(pool)}>Delete</Button>
                </span>
              </Td>
            )}
          </tr>
        )
      })}
    </Table>
  )

  const q = userSearch.trim().toLowerCase()
  const shownUsers = users.filter(u => !q || [u.display_name, u.email, u.phone].some(v => (v ?? '').toLowerCase().includes(q)))

  return (
    <div className="flex-1 bg-canvas">
      <div className="mx-auto max-w-[1920px] px-3.5 pt-[22px] pb-8 lg:px-7">
        <header className="mb-[34px] flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
          <Link to="/"><Wordmark className="h-[24px]" /></Link>
          <nav aria-label="Admin" className="no-scrollbar relative order-last flex w-full gap-0.5 overflow-x-auto rounded-full bg-card p-[5px] xl:order-none xl:w-auto">
            <SlidingPill />
            {tabs.map(t => (
              <button
                key={t.id} type="button" aria-current={t.id === tab.id ? 'page' : undefined} onClick={() => go(t.id)}
                className={cn('relative min-h-11 rounded-full px-[18px] text-[15px] font-medium whitespace-nowrap transition-colors duration-300', t.id === tab.id ? 'text-primary-foreground' : 'hover:bg-secondary')}
              >
                {t.label}{!!t.count && <span className="ml-1.5 opacity-60">{t.count}</span>}
              </button>
            ))}
          </nav>
          <AccountMenu />
        </header>

        <div className="mb-[26px] flex flex-wrap items-end justify-between gap-4">
          <h1 className="text-[clamp(44px,5vw,58px)] leading-none font-medium tracking-[-0.023em]">{tab.label}</h1>
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="secondary" className="h-12 bg-card"><Link to="/staff">Hand over orders</Link></Button>
            <Button variant="secondary" className="h-12 bg-card" onClick={() => void runDeadlineCheck()} disabled={processingDeadlines}>{processingDeadlines ? 'Checking…' : 'Run deadline check'}</Button>
          </div>
        </div>

        {loading ? (
          <div className="grid gap-3.5 lg:grid-cols-[2fr_1fr]"><Skeleton className="h-[440px] rounded-[32px] bg-card" /><Skeleton className="h-[440px] rounded-[32px] bg-card" /></div>
        ) : tab.id === 'overview' ? (
          <div className="space-y-3.5">
            <div className="grid gap-3.5 lg:grid-cols-[minmax(0,2fr)_minmax(300px,1fr)]">
              <EscrowChart rows={ledgerRows} total={ledgerTotals.totalHeld} />
              <PayoutCard next={payable[0]} more={payable.length - 1} busy={transferring} onPay={askPayout} />
            </div>
            <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-[minmax(0,2fr)_minmax(200px,.7fr)_minmax(200px,.7fr)]">
              <Panel title={pendingPools.length ? `${pendingPools.length} waiting for approval` : 'Nothing to approve'} className="sm:col-span-2 lg:col-span-1">{approvals}</Panel>
              <CountCard title="Open disputes" count={disputes.length} note={disputes[0] ? `${disputes[0].flagger?.display_name ?? 'A member'}: ${disputes[0].reason}` : 'Nobody has reported a problem.'} action="Review" onClick={() => go('disputes')} />
              <CountCard title="IDs to check" count={pendingIds.length} note={pendingIds.length ? pendingIds.slice(0, 2).map(r => r.user?.display_name ?? 'Unknown').join(' and ') : 'Everyone has been checked.'} action="Verify" onClick={() => go('verification')} />
            </div>
            <Panel title="Pools">{poolTable(false)}</Panel>
          </div>
        ) : tab.id === 'approvals' ? <Panel>{approvals}</Panel>
        : tab.id === 'pools' ? <Panel>{poolTable(true)}</Panel>
        : tab.id === 'disputes' ? (
          <Panel>
            {disputes.length === 0 ? <Empty>Nobody has reported a problem.</Empty> : disputes.map(d => (
              <div key={d.id} className="flex flex-wrap items-start gap-3.5 border-t py-4">
                <div className="min-w-56 flex-1">
                  <Link to={`/pools/${d.pool_id}`} className="text-[17px] font-medium hover:underline">{d.pool?.title ?? 'Deleted pool'}</Link>
                  <p className="my-1 max-w-[65ch] whitespace-pre-wrap">{d.reason}</p>
                  <p className="text-[15px] text-muted-foreground">{d.flagger?.display_name ?? 'Unknown'}, {format(new Date(d.created_at), 'd MMM yyyy')}</p>
                </div>
                <Button onClick={() => setAsk({ title: 'Mark this as resolved?', body: 'Add a note for the record if you like.', note: 'optional', action: 'Mark resolved', run: notes => resolveDispute(d.id, notes) })}>Mark resolved</Button>
              </div>
            ))}
          </Panel>
        ) : tab.id === 'verification' ? (
          <Panel>
            {verificationRequests.length === 0 ? <Empty>Nobody has asked to be verified.</Empty> : verificationRequests.map(r => (
              <div key={r.id} className="flex flex-wrap items-center gap-3.5 border-t py-4">
                <UserAvatar display_name={r.user?.display_name} className="size-[46px]" />
                <div className="min-w-48 flex-1">
                  <div className="text-[17px] font-medium">{r.user?.display_name ?? 'Unknown'}</div>
                  <div className="flex flex-wrap gap-x-4 text-[15px] text-muted-foreground">
                    <span>{format(new Date(r.created_at), 'd MMM yyyy')}</span>
                    {r.id_document_url && <a href={r.id_document_url} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">ID document</a>}
                    {r.selfie_url && <a href={r.selfie_url} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">Selfie</a>}
                  </div>
                  {r.admin_notes && <p className="text-[15px] text-muted-foreground">Note: {r.admin_notes}</p>}
                </div>
                {r.status === 'pending' ? (
                  <>
                    <Button variant="ghost" onClick={() => setAsk({ title: `Reject ${r.user?.display_name ?? 'this person'}'s ID?`, body: 'They see your reason and can send new documents.', note: 'optional', action: 'Reject', run: notes => reviewVerification(r.id, 'rejected', notes) })}>Reject</Button>
                    <Button onClick={() => void reviewVerification(r.id, 'approved', '')}>Approve</Button>
                  </>
                ) : <Badge variant={r.status === 'approved' ? 'success' : 'destructive'}>{r.status === 'approved' ? 'Approved' : 'Rejected'}</Badge>}
              </div>
            ))}
          </Panel>
        ) : tab.id === 'texts' ? <AdminTexts users={users} pools={activePools} to={params.get('to')} />
        : tab.id === 'users' ? (
          <div className="space-y-3.5">
            <div className="[&_label]:bg-card"><SearchPill label="Search members" placeholder="Name, email or phone" value={userSearch} onChange={setUserSearch} /></div>
            <Panel title={`${shownUsers.length} ${shownUsers.length === 1 ? 'member' : 'members'}`}>
              {shownUsers.length === 0 ? <Empty>No members match that.</Empty> : shownUsers.map(u => (
                <div key={u.id} className="flex flex-wrap items-center gap-x-3.5 gap-y-3 border-t py-4">
                  <UserAvatar avatar_url={u.avatar_url} display_name={u.display_name} className="size-[46px]" />
                  <div className="min-w-56 flex-1">
                    <Link to={`/profile/${u.id}`} className="hover:underline"><DisplayName name={u.display_name} level={u.verification_level} isVerified={u.is_verified} className="text-[17px] font-medium" /></Link>
                    <div className="text-[15px] wrap-anywhere text-muted-foreground">{[u.email, u.phone, `joined ${format(new Date(u.created_at), 'd MMM yyyy')}`].filter(Boolean).join(', ')}</div>
                    {u.kyc_status === 'pending' && <div className="text-[15px] text-brand-text">ID waiting to be checked</div>}
                    {u.kyc_status === 'rejected' && <div className="text-[15px] text-brand-text">ID rejected</div>}
                  </div>
                  <form noValidate className="flex items-center gap-1.5" onSubmit={e => { e.preventDefault(); void updateTrustScore(u, String(new FormData(e.currentTarget).get('score'))) }}>
                    <Input name="score" aria-label={`Trust score for ${u.display_name ?? 'this member'}`} title="Trust score, 0 to 5" type="number" min={0} max={5} step={0.1} defaultValue={u.trust_score ?? 0} className="h-10 w-20" />
                    <Button type="submit" size="sm" variant="secondary" disabled={scoreUpdating === u.id}>{scoreUpdating === u.id ? 'Saving…' : 'Save score'}</Button>
                  </form>
                  <Select value={u.verification_level ?? 'none'} onValueChange={v => void setVerificationLevel(u, v as VerificationLevel)} disabled={verifying === u.id}>
                    <SelectTrigger aria-label="Badge" className="h-10 w-36"><SelectValue /></SelectTrigger>
                    <SelectContent>{VERIFY_TIERS.map(t => <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>)}</SelectContent>
                  </Select>
                  <Select value={u.role} onValueChange={v => void changeRole(u, v as 'member' | 'staff' | 'admin')} disabled={roleUpdating === u.id || u.id === profile.id}>
                    <SelectTrigger aria-label="Role" className="h-10 w-28"><SelectValue /></SelectTrigger>
                    <SelectContent><SelectItem value="member">Member</SelectItem><SelectItem value="staff">Staff</SelectItem><SelectItem value="admin">Admin</SelectItem></SelectContent>
                  </Select>
                  {u.phone && <Button size="sm" variant="secondary" onClick={() => setParams({ tab: 'texts', to: u.id })}>Text<span className="sr-only"> {u.display_name}</span></Button>}
                  <Button
                    size="sm" variant="ghost" className="text-brand-text" disabled={u.id === profile.id}
                    onClick={() => setAsk({ title: `Delete ${u.display_name ?? 'this member'}?`, body: 'Their account and everything tied to it goes: pools they organized, payments, messages and disputes. You can\'t undo this.', action: 'Delete member', run: () => removeUser(u.id) })}
                  >
                    Delete
                  </Button>
                </div>
              ))}
            </Panel>
            <Panel title="Deleted accounts">
              {deleted.length === 0 ? <Empty>No accounts have been deleted since this list was added.</Empty> : deleted.map(d => (
                <div key={d.user_id} className="border-t py-4">
                  <div className="text-[17px] font-medium">{d.name ?? 'No name'}</div>
                  <div className="text-[15px] wrap-anywhere text-muted-foreground">
                    {[d.email_hint, format(new Date(d.created_at), 'd MMM yyyy, h:mm a'), d.deleted_by_name ? `deleted by ${d.deleted_by_name}` : 'deleted directly in the database'].filter(Boolean).join(', ')}
                  </div>
                </div>
              ))}
            </Panel>
            <Panel title="Company account">
              <p className="mb-4 text-muted-foreground">Makes every current member follow the account you choose. People who sign up later aren't affected.</p>
              <div className="flex flex-col gap-2 sm:flex-row">
                <Select value={forceFollowTarget ?? undefined} onValueChange={setForceFollowTarget}>
                  <SelectTrigger aria-label="Account to follow" className="sm:flex-1"><SelectValue placeholder="Choose an account" /></SelectTrigger>
                  <SelectContent>{users.map(u => <SelectItem key={u.id} value={u.id}>{u.display_name ?? 'Unknown'} ({u.email ?? u.phone})</SelectItem>)}</SelectContent>
                </Select>
                <Button className="h-12" onClick={() => void forceFollow()} disabled={forceFollowing || !forceFollowTarget}>{forceFollowing ? 'Working…' : 'Make everyone follow'}</Button>
              </div>
            </Panel>
          </div>
        ) : tab.id === 'ledger' ? (
          <Panel>
            <div className="mb-7 flex flex-wrap gap-x-14 gap-y-5">
              <Figure label="Held in escrow"><Money amount={ledgerTotals.totalHeld} /></Figure>
              <Figure label="Pools with payments">{ledgerTotals.poolCount}</Figure>
              <Figure label="Payments pending">{ledgerTotals.pendingCount}</Figure>
            </div>
            {ledgerRows.length === 0 ? <Empty>No payments yet.</Empty> : (
              <Table head={['Pool', 'Status', 'Paid orders', 'Held, GHS']} right={[2, 3]}>
                {ledgerRows.map(r => (
                  <tr key={r.pool_id}>
                    <Td className="font-medium"><Link to={`/pools/${r.pool_id}`} className="hover:underline">{r.pool_title}</Link></Td>
                    <Td>{statusLabel(r.status)}</Td>
                    <Td className="text-right">{r.participant_count}</Td>
                    <Td className="text-right font-medium">{r.total_held.toLocaleString('en-US')}</Td>
                  </tr>
                ))}
              </Table>
            )}
            <p className="pt-5 text-[15px] text-muted-foreground">Check these against your Paystack dashboard. The deadline check closes expired pools and starts their refunds.</p>
          </Panel>
        ) : tab.id === 'payouts' ? (
          <div className="space-y-3.5">
            {otpTarget && (
              <Panel title="Paystack needs a code" className="shadow-[inset_0_0_0_2px_var(--color-brand)]">
                <p className="mb-4 text-muted-foreground">Enter the one-time code Paystack sent to finish this transfer.</p>
                <form className="flex flex-wrap gap-2" onSubmit={e => { e.preventDefault(); void handleFinalizeOtp(otpTarget) }}>
                  <Input aria-label="One-time code" inputMode="numeric" autoComplete="one-time-code" value={otpInput} onChange={e => setOtpInput(e.target.value)} className="max-w-xs" />
                  <Button type="submit" className="h-12" disabled={transferring || !otpInput.trim()}>{transferring ? 'Confirming…' : 'Confirm transfer'}</Button>
                </form>
              </Panel>
            )}
            <Panel title="Ready to pay out">
              {eligiblePools.length === 0 ? <Empty>Pools show up here once their order is bought.</Empty> : eligiblePools.map(e => (
                <div key={e.pool.id} className="flex flex-wrap items-center gap-3.5 border-t py-3.5">
                  <Thumb pool={e.pool} className="size-16 rounded-[18px]" />
                  <div className="min-w-48 flex-1">
                    <Link to={`/pools/${e.pool.id}`} className="text-[17px] font-medium hover:underline">{e.pool.title}</Link>
                    <div className="text-[15px] text-muted-foreground">{e.pool.organizer?.display_name ?? 'Unknown'}, {e.payoutAccount ? accountLabel(e.payoutAccount) : 'no payout account yet'}</div>
                  </div>
                  <span className="text-[17px] font-medium tabular-nums">{ghs(e.total)}</span>
                  {e.activeTransfer
                    ? <Badge variant={e.activeTransfer.status === 'success' ? 'success' : 'warning'}>{TRANSFER_LABELS[e.activeTransfer.status] ?? e.activeTransfer.status}</Badge>
                    : <Button disabled={transferring || !e.payoutAccount || e.total <= 0} onClick={() => askPayout(e)}>Start payout</Button>}
                </div>
              ))}
            </Panel>
            <Panel title="Past transfers">
              {transfers.length === 0 ? <Empty>No transfers yet.</Empty> : (
                <Table head={['Pool', 'Status', 'Started by', 'Date', 'Amount, GHS']} right={[4]}>
                  {transfers.map(t => (
                    <tr key={t.id}>
                      <Td className="font-medium"><Link to={`/pools/${t.pool_id}`} className="hover:underline">{(t.pool as { title?: string } | null | undefined)?.title ?? 'Deleted pool'}</Link></Td>
                      <Td>{TRANSFER_LABELS[t.status] ?? t.status}</Td>
                      <Td>{(t.triggerer as { display_name?: string } | null | undefined)?.display_name ?? 'Unknown'}</Td>
                      <Td className="whitespace-nowrap">{format(new Date(t.created_at), 'd MMM, HH:mm')}</Td>
                      <Td className="text-right font-medium">{t.amount_ghs.toLocaleString('en-US')}</Td>
                    </tr>
                  ))}
                </Table>
              )}
            </Panel>
          </div>
        ) : (
          <Panel>
            {shares.length === 0 ? <Empty>Nobody has shared a pool or market yet.</Empty> : (
              <Table head={['Shared', 'Where', 'By', 'Date']}>
                {shares.map(s => (
                  <tr key={s.id}>
                    <Td className="font-medium">
                      {s.pool_id ? <Link to={`/pools/${s.pool_id}`} className="hover:underline">{s.pool?.title ?? 'Pool'}</Link>
                        : s.market_id ? <Link to={`/markets/${s.market_id}`} className="hover:underline">{s.market?.title ?? 'Market'}</Link> : 'Unknown'}
                    </Td>
                    <Td className="first-letter:uppercase">{s.group?.name ?? s.platform ?? s.destination_type.replace(/_/g, ' ')}</Td>
                    <Td>{s.sharer?.display_name ?? 'Unknown'}</Td>
                    <Td className="whitespace-nowrap">{format(new Date(s.created_at), 'd MMM, HH:mm')}</Td>
                  </tr>
                ))}
              </Table>
            )}
          </Panel>
        )}
      </div>

      {ask && <AskDialog ask={ask} onClose={() => setAsk(null)} />}
    </div>
  )
}

const TRANSFER_LABELS: Record<string, string> = { pending: 'On its way', otp: 'Needs a code', success: 'Paid', failed: 'Failed' }

const statusLabel = (s: string) => s.replace(/_/g, ' ').replace(/^\w/, c => c.toUpperCase())
const accountLabel = (a: PayoutAccount) => `${a.bank_name ?? 'account'} ending ${a.account_number_masked.replace(/\D/g, '').slice(-4) || a.account_number_masked}`

function Panel({ title, className, children }: { title?: string; className?: string; children: ReactNode }) {
  return (
    <section className={cn('min-w-0 rounded-[32px] bg-card p-5 lg:p-[26px]', className)}>
      {title && <h2 className="mb-3.5 text-xl font-medium">{title}</h2>}
      {children}
    </section>
  )
}

function Empty({ children }: { children: ReactNode }) {
  return <p className="py-12 text-center text-muted-foreground">{children}</p>
}

function Thumb({ pool, className }: { pool: Pool; className: string }) {
  return <span className={cn('relative shrink-0 overflow-hidden', className)}><Photo src={pool.image_url} kind={pool.pool_type} /></span>
}

function Table({ head, right = [], children }: { head: string[]; right?: number[]; children: ReactNode }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[720px] tabular-nums">
        <thead><tr>{head.map((h, i) => <th key={i} scope="col" className={cn('px-2.5 pb-3 text-[15px] font-normal text-muted-foreground', right.includes(i) ? 'text-right' : 'text-left')}>{h}</th>)}</tr></thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  )
}

function Td({ className, children }: { className?: string; children: ReactNode }) {
  return <td className={cn('border-t px-2.5 py-3', className)}>{children}</td>
}

function Figure({ label, children }: { label: string; children: ReactNode }) {
  return <div><div className="mb-1.5 text-muted-foreground">{label}</div><div className="text-[44px] leading-none tracking-[-0.019em]">{children}</div></div>
}

function CountCard({ title, count, note, action, onClick }: { title: string; count: number; note: string; action: string; onClick: () => void }) {
  return (
    <section className="flex min-w-0 flex-col justify-between gap-5 rounded-[32px] bg-card p-5 lg:p-[26px]">
      <h2 className="text-xl font-medium">{title}</h2>
      <div>
        <div className="text-[76px] leading-none tracking-[-0.021em]">{count}</div>
        <p className="mt-2 mb-[18px] line-clamp-3 text-muted-foreground">{note}</p>
        <Button variant="secondary" className="w-full" onClick={onClick}>{action}</Button>
      </div>
    </section>
  )
}

/** The six biggest balances, tallest first. Only the largest is in colour. */
function EscrowChart({ rows, total }: { rows: LedgerRow[]; total: number }) {
  const held = rows.filter(r => r.total_held > 0).sort((a, b) => b.total_held - a.total_held)
  return (
    <section className="min-w-0 rounded-[32px] bg-card p-5 lg:p-[26px]">
      <div className="flex justify-between gap-3"><h2 className="text-xl font-medium">Held in escrow</h2><span className="text-muted-foreground">{held.length} {held.length === 1 ? 'pool' : 'pools'}</span></div>
      <div className="mt-[18px] mb-1"><Money amount={total} className="text-[clamp(42px,5.6vw,76px)]" /></div>
      {held.length === 0 ? <Empty>Money shows up here when people join pools.</Empty> : (
        <ol className="flex h-[292px] items-end gap-2.5">
          {held.slice(0, 6).map((r, i) => (
            <li key={r.pool_id} className="min-w-0 max-w-44 flex-1">
              <Link to={`/pools/${r.pool_id}`} title={r.pool_title} className="flex flex-col gap-2">
                <span className="truncate text-[15px] font-medium tabular-nums">{r.total_held.toLocaleString('en-US')}</span>
                <span className={cn('rounded-[14px]', i === 0 ? 'bg-linear-to-b from-brand to-[#FFB199]' : 'hatch')} style={{ height: Math.max(8, (r.total_held / held[0].total_held) * 200) }} />
                <span className="truncate text-sm text-muted-foreground">{r.pool_title}</span>
              </Link>
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}

function PayoutCard({ next, more, busy, onPay }: { next?: EligiblePool; more: number; busy: boolean; onPay: (e: EligiblePool) => void }) {
  return (
    <section className="relative flex min-h-[440px] items-end overflow-hidden rounded-[32px] p-6 text-white">
      <Photo src={next ? next.pool.image_url : '/img/bottle.jpg'} kind={next?.pool.pool_type} />
      <span className="scrim h-4/5" />
      <div className="relative w-full">
        <h2 className="text-lg font-medium">Ready to pay out</h2>
        {next && next.payoutAccount ? (
          <>
            <div className="mt-2.5 mb-2"><Money amount={next.total} className="text-[clamp(40px,4vw,58px)]" /></div>
            <p className="mb-5 text-white/88">{next.pool.organizer?.display_name ?? 'The organizer'}, {next.pool.title}. To {accountLabel(next.payoutAccount)}.{more > 0 && ` ${more} more after this.`}</p>
            <Button size="lg" variant="white" className="w-full" disabled={busy} onClick={() => onPay(next)}>Start payout</Button>
          </>
        ) : <p className="mt-2 text-white/88">Nothing is waiting. Pools show up here once their order is bought and the organizer has added an account.</p>}
      </div>
    </section>
  )
}

function AskDialog({ ask, onClose }: { ask: Ask; onClose: () => void }) {
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  return (
    <AlertDialog open onOpenChange={open => { if (!open && !busy) onClose() }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{ask.title}</AlertDialogTitle>
          <AlertDialogDescription>{ask.body}</AlertDialogDescription>
        </AlertDialogHeader>
        {ask.note && <Textarea aria-label={ask.note === 'required' ? 'Reason' : 'Note (optional)'} placeholder={ask.note === 'required' ? 'Reason' : 'Note (optional)'} value={note} onChange={e => setNote(e.target.value)} />}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>Go back</AlertDialogCancel>
          <AlertDialogAction
            disabled={busy || (ask.note === 'required' && !note.trim())}
            onClick={async e => { e.preventDefault(); setBusy(true); await ask.run(note.trim()); onClose() }}
          >
            {busy ? 'Working…' : ask.action}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
