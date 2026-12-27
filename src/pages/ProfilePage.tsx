import { useState, useEffect, useRef } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Clock, ShieldCheck, ArrowDownLeft, Star, User, LogOut, Edit3, Mail, Camera, Loader2, Sun, Moon, CreditCard, Trash2, Landmark, Plus, BellRing } from 'lucide-react'
import { auth, db } from '@/lib/db'
import { uploadToStorage, listSavedCards, removeCard, payoutAccountAction } from '@/lib/api'
import { loadPreferences, setPreference, setPromoTexts, wantsPromoTexts, hasPushSubscription, enablePush, disablePush, isPushSupported, DEFAULT_PREFS, CATEGORY_LABELS, CHANNEL_LABELS, type NotificationPref } from '@/lib/push'
import type { PoolContribution, Profile, VerificationLevel, SavedPaymentMethod, PayoutAccount } from '@/types'
import { useAuth } from '@/contexts/AuthContext'
import { useUnconfirmed } from '@/hooks/useUnconfirmed'
import { useTheme } from '@/contexts/ThemeContext'
import { Button } from '@/components/ui/button'
import { FormProblem } from '@/components/ui/form-problem'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Separator } from '@/components/ui/separator'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { format } from 'date-fns'
import { toast } from 'sonner'
import UserAvatar from '@/components/UserAvatar'
import { DisplayName } from '@/components/VerifiedBadge'
import FollowListDialog from '@/components/FollowListDialog'
import { TRANSFER_FEE_GHS, paidFor, refundFor } from '@/lib/pools'
import { usePlatformStats } from '@/hooks/usePlatformStats'

const VERIFIED_BADGE: Record<Exclude<VerificationLevel, 'none'> | 'none', { label: string; variant: 'default' | 'success' | 'warning' | 'destructive' | 'secondary' | 'outline' | 'accent' }> = {
  gray: { label: 'Top Verified', variant: 'destructive' },
  green: { label: 'Verified', variant: 'success' },
  blue: { label: 'Verified', variant: 'default' },
  none: { label: 'Verified', variant: 'success' },
}

const CONTRIBUTION_STATUS_BADGE: Record<string, { label: string; variant: 'default' | 'success' | 'warning' | 'destructive' | 'secondary' | 'outline' | 'accent' }> = {
  confirmed: { label: 'Confirmed', variant: 'success' },
  pending: { label: 'Pending', variant: 'warning' },
  refunded: { label: 'Refunded', variant: 'secondary' },
  failed: { label: 'Failed', variant: 'destructive' },
}

export default function ProfilePage() {
  const { profile, signOut, refreshProfile } = useAuth()
  const navigate = useNavigate()
  const { theme, setTheme } = useTheme()
  const stats = usePlatformStats()
  const [contributions, setContributions] = useState<PoolContribution[]>([])
  const [loading, setLoading] = useState(true)
  const [totalContributed, setTotalContributed] = useState(0)
  const [totalRefunded, setTotalRefunded] = useState(0)
  const [editingBio, setEditingBio] = useState(false)
  const [displayName, setDisplayName] = useState('')
  const [email, setEmail] = useState('')
  const waiting = useUnconfirmed(profile)
  const [promoOn, setPromoOn] = useState(true)
  const [emailPassword, setEmailPassword] = useState('')
  const [phone, setPhone] = useState('')
  const [socialHandle, setSocialHandle] = useState('')
  const [bio, setBio] = useState('')
  const [location, setLocation] = useState('')
  const [website, setWebsite] = useState('')
  const [savingProfile, setSavingProfile] = useState(false)
  const [problem, setProblem] = useState('')
  const avatarRef = useRef<HTMLInputElement>(null)
  const [uploadingAvatar, setUploadingAvatar] = useState(false)
  const [followOpen, setFollowOpen] = useState(false)
  const [followTab, setFollowTab] = useState<'followers' | 'following'>('followers')
  const [savedCards, setSavedCards] = useState<SavedPaymentMethod[]>([])
  const [loadingCards, setLoadingCards] = useState(false)
  const [payoutAccounts, setPayoutAccounts] = useState<PayoutAccount[]>([])
  const [loadingPayouts, setLoadingPayouts] = useState(false)
  const [showAddPayout, setShowAddPayout] = useState(false)
  const [payoutType, setPayoutType] = useState<'bank' | 'mobile_money'>('bank')
  const [banks, setBanks] = useState<Array<{ name: string; code: string }>>([])
  const [bankCode, setBankCode] = useState('')
  const [bankName, setBankName] = useState('')
  const [accountNumber, setAccountNumber] = useState('')
  const [recipientName, setRecipientName] = useState('')
  const [resolvedName, setResolvedName] = useState('')
  const [savingPayout, setSavingPayout] = useState(false)
  const [prefs, setPrefs] = useState<Record<string, Record<string, boolean>>>({})
  const [prefsLoading, setPrefsLoading] = useState(true)
  const [pushEnabled, setPushEnabled] = useState(false)
  const [pushLoading, setPushLoading] = useState(false)

  useEffect(() => {
    if (!profile) return
    db
      .from('pool_contributions')
      .select('*, pool:pools(id, title, pool_type, status, organizer_id)')
      .eq('user_id', profile.id)
      .order('created_at', { ascending: false })
      .then(({ data }) => {
        const contribs = (data ?? []) as unknown as PoolContribution[]
        setContributions(contribs)
        setTotalContributed(contribs.filter(c => c.status === 'confirmed').reduce((s, c) => s + paidFor(c), 0))
        setTotalRefunded(contribs.filter(c => c.status === 'refunded').reduce((s, c) => s + refundFor(c), 0))
        setLoading(false)
      })
  }, [profile])

  useEffect(() => {
    if (!profile) return
    setLoadingCards(true)
    listSavedCards().then(setSavedCards).catch(() => setSavedCards([])).finally(() => setLoadingCards(false))
  }, [profile])

  useEffect(() => {
    if (!profile) return
    let cancelled = false
    setLoadingPayouts(true)
    const load = async () => {
      const { data, error } = await db
        .from('payout_accounts')
        .select('*')
        .eq('organizer_id', profile.id)
        .order('created_at', { ascending: false })
      if (!cancelled && !error) setPayoutAccounts((data ?? []) as PayoutAccount[])
      if (!cancelled) setLoadingPayouts(false)
    }
    void load()
    return () => { cancelled = true }
  }, [profile])

  useEffect(() => {
    if (!profile) return
    let cancelled = false
    const load = async () => {
      setPrefsLoading(true)
      try {
        const rows = await loadPreferences(profile.id)
        if (cancelled) return
        const map: Record<string, Record<string, boolean>> = {}
        for (const cat of ['payments', 'fulfillment', 'social', 'account']) {
          map[cat] = { ...DEFAULT_PREFS[cat] }
          for (const ch of ['email', 'sms', 'push']) {
            const row = rows.find(r => r.category === cat && r.channel === ch)
            if (row) map[cat][ch] = row.enabled
          }
        }
        setPrefs(map)
        setPromoOn(await wantsPromoTexts(profile.id))
        setPushEnabled(await hasPushSubscription(profile.id))
      } catch {
        // Leave defaults shown if preferences can't be read.
      } finally {
        if (!cancelled) setPrefsLoading(false)
      }
    }
    void load()
    return () => { cancelled = true }
  }, [profile])

  async function togglePromo() {
    if (!profile) return
    setPromoOn(!promoOn)
    try { await setPromoTexts(profile.id, !promoOn) } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not update preference')
      setPromoOn(promoOn)
    }
  }

  async function togglePref(category: string, channel: string, enabled: boolean) {
    if (!profile) return
    setPrefs(prev => ({ ...prev, [category]: { ...prev[category], [channel]: enabled } }))
    try {
      await setPreference({
        user_id: profile.id,
        category,
        channel,
        enabled,
      } as NotificationPref)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not update preference')
      setPrefs(prev => ({ ...prev, [category]: { ...prev[category], [channel]: !enabled } }))
    }
  }

  async function handleEnablePush() {
    if (!profile) return
    setPushLoading(true)
    try {
      await enablePush(profile.id)
      setPushEnabled(true)
      toast.success('Push notifications enabled')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not enable push notifications')
    } finally {
      setPushLoading(false)
    }
  }

  async function handleDisablePush() {
    if (!profile) return
    setPushLoading(true)
    try {
      await disablePush(profile.id)
      setPushEnabled(false)
      toast.success('Push notifications disabled')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not disable push notifications')
    } finally {
      setPushLoading(false)
    }
  }

  async function loadBanks() {
    try {
      const res = await payoutAccountAction({ action: 'list_banks', type: payoutType })
      setBanks((res.banks ?? []) as Array<{ name: string; code: string }>)
      setBankCode('')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not load banks')
    }
  }

  async function handleAddPayout() {
    if (!profile) return
    setSavingPayout(true)
    try {
      const res = await payoutAccountAction({
        action: 'create',
        recipient_type: payoutType === 'bank' ? 'ghipss' : 'mobile_money',
        bank_code: bankCode,
        account_number: accountNumber.trim(),
        name: payoutType === 'mobile_money' ? recipientName.trim() : undefined,
      })
      toast.success(res.ok ? 'Payout account added' : 'Payout account added')
      setShowAddPayout(false)
      setAccountNumber('')
      setRecipientName('')
      setResolvedName('')
      const { data } = await db
        .from('payout_accounts')
        .select('*')
        .eq('organizer_id', profile.id)
        .order('created_at', { ascending: false })
      setPayoutAccounts((data ?? []) as PayoutAccount[])
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not add payout account')
    } finally {
      setSavingPayout(false)
    }
  }

  async function handleRemovePayout(accountId: string) {
    try {
      await payoutAccountAction({ action: 'remove', account_id: accountId })
      setPayoutAccounts(prev => prev.filter(a => a.id !== accountId))
      toast.success('Payout account removed')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not remove payout account')
    }
  }

  async function handleResolve() {
    if (!bankCode || !accountNumber.trim()) {
      toast.error('Select a bank and enter an account number')
      return
    }
    setSavingPayout(true)
    try {
      const res = await payoutAccountAction({
        action: 'resolve',
        bank_code: bankCode,
        account_number: accountNumber.trim(),
      })
      setResolvedName((res.account_name as string) ?? '')
      if (res.account_name) toast.success(`Account verified: ${res.account_name}`)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not resolve account')
    } finally {
      setSavingPayout(false)
    }
  }

  function startEditing() {
    if (!profile) return
    setDisplayName(profile.display_name ?? '')
    setEmail(profile.email ?? '')
    setPhone(profile.phone ?? '')
    setSocialHandle(profile.social_handle ?? '')
    setBio(profile.bio ?? '')
    setLocation(profile.location ?? '')
    setWebsite(profile.website ?? '')
    setEditingBio(true)
  }

  async function handleSaveProfile() {
    if (!profile) return
    setSavingProfile(true)
    setProblem('')
    try {
      const updates: Record<string, string | boolean | null> = {
        display_name: displayName.trim() || profile.display_name,
        bio: bio.trim() || null,
        location: location.trim() || null,
        website: website.trim() || null,
        social_handle: socialHandle.trim() || null,
      }

      if (phone.trim()) {
        updates.phone = phone.trim()
      }

      const emailChanged = email.trim() && email.trim() !== profile.email
      if (emailChanged) {
        await auth.changeEmail(email, emailPassword)
        setEmailPassword('')
      }

      const { error } = await db.from('profiles').update(updates).eq('id', profile.id)
      if (error) throw error

      await refreshProfile()
      setEditingBio(false)
      toast.success('Profile updated')
    } catch (err: unknown) {
      setProblem(err instanceof Error ? err.message : 'Failed to update profile')
    } finally {
      setSavingProfile(false)
    }
  }

  async function handleAvatarUpload(file: File | undefined) {
    if (!file || !profile) return
    if (!file.type.startsWith('image/')) {
      toast.error('Please choose an image file')
      return
    }
    setUploadingAvatar(true)
    try {
      const url = await uploadToStorage(file)
      const { error } = await db.from('profiles').update({ avatar_url: url }).eq('id', profile.id)
      if (error) throw error
      await refreshProfile()
      toast.success('Profile picture updated')
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Upload failed'
      toast.error(msg)
    } finally {
      setUploadingAvatar(false)
    }
  }

  async function handleSignOut() {
    await signOut()
    navigate('/')
    toast.success('Signed out')
  }

  if (!profile) {
    return (
      <div className="max-w-xl mx-auto px-4 py-16 text-center space-y-4">
        <h2 className="text-xl font-bold">Sign in to view your profile</h2>
        <Button asChild><Link to="/auth">Sign In</Link></Button>
      </div>
    )
  }

  return (
    <div className="min-h-screen">
      {/* Hero profile banner */}
      <div className="mx-auto w-full max-w-[1920px] px-4 pt-4 lg:px-7">
        <div className="rounded-[36px] bg-ink p-6 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4 min-w-0">
            <div className="relative shrink-0">
              <UserAvatar
                avatar_url={profile.avatar_url}
                display_name={profile.display_name}
                verification_level={profile.verification_level}
                is_verified={profile.is_verified}
                className="size-20 rounded-full "
              />
              <input
                ref={avatarRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={e => void handleAvatarUpload(e.target.files?.[0])}
              />
              <button
                onClick={() => avatarRef.current?.click()}
                disabled={uploadingAvatar}
                className="absolute -bottom-1 -right-1 size-7 rounded-full bg-primary text-primary-foreground border-2 border-white flex items-center justify-center shadow-lg hover:bg-primary/90 transition-colors disabled:opacity-70"
                aria-label="Upload profile picture"
                title="Upload profile picture"
              >
                {uploadingAvatar ? <Loader2 className="size-3.5 animate-spin" /> : <Camera className="size-3.5" />}
              </button>
            </div>
            <div className="min-w-0">
              <h1 className="text-[clamp(26px,7vw,32px)] leading-[1.1] font-medium text-white">
                <DisplayName
                  wrap
                  name={profile.display_name}
                  level={profile.verification_level}
                  isVerified={profile.is_verified}
                  badgeClassName="size-[1em]"
                />
              </h1>
              <div className="flex items-center gap-2 mt-2 flex-wrap">
                {profile.role === 'admin' && <Badge variant="accent" className="text-xs">Admin</Badge>}
                {profile.role === 'staff' && <Badge variant="accent" className="text-xs">Staff</Badge>}
                {profile.is_verified && (
                  <Badge variant={VERIFIED_BADGE[profile.verification_level ?? 'none'].variant} className="text-xs flex items-center gap-0.5">
                    <ShieldCheck className="size-3" />
                    {VERIFIED_BADGE[profile.verification_level ?? 'none'].label}
                  </Badge>
                )}
                {profile.kyc_status === 'pending' && (
                  <Badge variant="warning" className="text-xs">Verification Pending</Badge>
                )}
                <div className="flex items-center gap-1 bg-white/15 rounded-full px-2 py-0.5">
                  <Star className="size-3 fill-current text-white" />
                  <span className="text-xs font-medium text-white">{profile.trust_score?.toFixed(1) ?? '—'}</span>
                </div>
              </div>
            </div>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={handleSignOut}
            className="bg-white/14 text-white hover:bg-white/24 shrink-0"
          >
            <LogOut className="size-4" />
            <span>Sign out</span>
          </Button>
        </div>
      </div>

      <div className="mx-auto w-full max-w-[1920px] space-y-3.5 px-4 pt-3.5 pb-8 lg:px-7">
        {/* Platform stats */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <Link to="/pools" className="bg-card border border-border/60 rounded-2xl p-4 hover:border-primary/40 transition-colors">
            <div className="text-2xl font-black text-primary">{stats.pools}</div>
            <div className="text-xs text-muted-foreground mt-0.5">Open pools</div>
          </Link>
          <Link to="/markets" className="bg-card border border-border/60 rounded-2xl p-4 hover:border-primary/40 transition-colors">
            <div className="text-2xl font-black text-primary">{stats.markets}</div>
            <div className="text-xs text-muted-foreground mt-0.5">Open markets</div>
          </Link>
          <div className="bg-card border border-border/60 rounded-2xl p-4">
            <div className="text-2xl font-black text-primary">GHS {(stats.raised / 1000).toFixed(1)}k</div>
            <div className="text-xs text-muted-foreground mt-0.5">Paid into pools</div>
          </div>
          <div className="bg-card border border-border/60 rounded-2xl p-4">
            <div className="text-2xl font-black text-primary">{stats.members.toLocaleString()}</div>
            <div className="text-xs text-muted-foreground mt-0.5">Members</div>
          </div>
        </div>

        <div className="space-y-3.5 lg:grid lg:grid-cols-2 lg:items-start lg:gap-3.5 lg:space-y-0 xl:grid-cols-3">
        <div className="min-w-0 space-y-3.5">
        {/* Bio & social */}
        <Card>
          <CardContent className="pt-5 space-y-4">
            {editingBio ? (
              <div className="space-y-3">
                <div>
                  <Label htmlFor="pf-username">Username</Label>
                  <Input id="pf-username" placeholder="Your username" value={displayName} onChange={e => setDisplayName(e.target.value)} className="mt-1" />
                </div>
                <div>
                  <Label htmlFor="pf-email">Email</Label>
                  <Input id="pf-email" type="email" placeholder="you@example.com" value={email} onChange={e => setEmail(e.target.value)} className="mt-1" />
                  {email.trim() !== (profile.email ?? '') && (
                    <div className="mt-3">
                      <Label htmlFor="pf-email-password">Your password, to change your email</Label>
                      <Input id="pf-email-password" type="password" autoComplete="current-password" value={emailPassword} onChange={e => setEmailPassword(e.target.value)} className="mt-1" />
                    </div>
                  )}
                  <p className="text-[11px] text-muted-foreground mt-1">A new email needs confirming again.</p>
                </div>
                <div>
                  <Label htmlFor="pf-phone">Phone number</Label>
                  <Input id="pf-phone" placeholder="+233..." value={phone} onChange={e => setPhone(e.target.value)} className="mt-1" />
                  {profile.phone_verified && (
                    <p className="text-[11px] text-muted-foreground mt-1">A new number needs confirming again.</p>
                  )}
                </div>
                <div>
                  <Label htmlFor="pf-social">Social handle</Label>
                  <Input id="pf-social" placeholder="@yourhandle" value={socialHandle} onChange={e => setSocialHandle(e.target.value)} className="mt-1" />
                </div>
                <Textarea
                  placeholder="Tell people about yourself…"
                  value={bio}
                  onChange={e => setBio(e.target.value)}
                  rows={3}
                />
                <Input placeholder="Location" value={location} onChange={e => setLocation(e.target.value)} />
                <Input placeholder="Website" value={website} onChange={e => setWebsite(e.target.value)} />
                <FormProblem>{problem}</FormProblem>
                <div className="flex gap-2">
                  <Button size="sm" onClick={handleSaveProfile} disabled={savingProfile}>
                    {savingProfile ? 'Saving…' : 'Save'}
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => setEditingBio(false)}>Cancel</Button>
                </div>
              </div>
            ) : (
              <>
                {profile.bio ? (
                  <p className="text-sm text-muted-foreground leading-relaxed">{profile.bio}</p>
                ) : (
                  <p className="text-sm text-muted-foreground italic">No bio yet.</p>
                )}
                <dl className="space-y-1 text-[15px]">
                  {([['phone', 'Phone', profile.phone, profile.phone_verified], ['email', 'Email', profile.email, profile.email_verified]] as const).map(([kind, label, value, done]) => value && (
                    <div key={kind} className="flex min-h-11 items-center justify-between gap-3">
                      <div className="min-w-0"><dt className="text-xs text-muted-foreground">{label}</dt><dd className="truncate">{value}</dd></div>
                      {done ? <span className="flex shrink-0 items-center gap-1 text-success"><ShieldCheck aria-hidden="true" className="size-4" />Confirmed</span>
                        : waiting?.includes(kind) && <Button asChild size="sm" variant="outline"><Link to="/confirm" state={{ next: '/profile' }}>Confirm<span className="sr-only"> your {kind}</span></Link></Button>}
                    </div>
                  ))}
                </dl>
                <div className="flex items-center gap-3 flex-wrap text-xs text-muted-foreground">
                  {profile.location && <span>{profile.location}</span>}
                  {profile.website && (
                    <a href={profile.website} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">
                      {profile.website}
                    </a>
                  )}
                </div>
                <div className="flex items-center gap-3">
                  <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={startEditing}>
                    <Edit3 className="size-3" /> Edit profile
                  </Button>
                </div>
              </>
            )}
          </CardContent>
        </Card>

        {/* Stats */}
        <div className="grid grid-cols-3 gap-3">
          {[
            { value: contributions.length, label: 'Pools Joined', color: 'text-primary' },
            { value: `GHS ${totalContributed.toLocaleString()}`, label: 'Contributed', color: 'text-foreground' },
            { value: `GHS ${totalRefunded.toLocaleString()}`, label: 'Refunded', color: 'text-muted-foreground' },
          ].map(stat => (
            <div key={stat.label} className="bg-card rounded-2xl border border-border/60 shadow-sm p-4 text-center animate-scale-in">
              <div className={`text-lg font-extrabold ${stat.color}`}>{stat.value}</div>
              <div className="text-xs text-muted-foreground mt-0.5">{stat.label}</div>
            </div>
          ))}
        </div>

        {/* Followers / Following */}
        <Card>
          <CardContent className="pt-5">
            <div className="grid grid-cols-2 gap-3">
              <button
                onClick={() => { setFollowTab('followers'); setFollowOpen(true) }}
                className="bg-muted/60 rounded-2xl p-4 text-center hover:bg-muted transition-colors cursor-pointer"
              >
                <div className="text-2xl font-extrabold text-primary">{profile.followers_count}</div>
                <div className="text-xs text-muted-foreground">Followers</div>
              </button>
              <button
                onClick={() => { setFollowTab('following'); setFollowOpen(true) }}
                className="bg-muted/60 rounded-2xl p-4 text-center hover:bg-muted transition-colors cursor-pointer"
              >
                <div className="text-2xl font-extrabold text-primary">{profile.following_count}</div>
                <div className="text-xs text-muted-foreground">Following</div>
              </button>
            </div>
          </CardContent>
        </Card>

        {/* Appearance */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2">
              <Sun className="size-4" />
              Appearance
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="bg-muted rounded-2xl p-1 flex">
              <button
                type="button"
                onClick={() => setTheme('light')}
                className={`flex-1 py-2.5 rounded-xl text-sm font-bold transition-all duration-200 cursor-pointer flex items-center justify-center gap-2 ${
                  theme === 'light' ? 'bg-background shadow-sm text-primary' : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <Sun className="size-4" />
                Light
              </button>
              <button
                type="button"
                onClick={() => setTheme('dark')}
                className={`flex-1 py-2.5 rounded-xl text-sm font-bold transition-all duration-200 cursor-pointer flex items-center justify-center gap-2 ${
                  theme === 'dark' ? 'bg-background shadow-sm text-primary' : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <Moon className="size-4" />
                Dark
              </button>
            </div>
            <p className="text-[11px] text-muted-foreground mt-2">
              Easier on the eyes at night.
            </p>
          </CardContent>
        </Card>
        </div>

        <div className="min-w-0 space-y-3.5">
        {/* Transaction history */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2">
              <Clock className="size-4" />
              Transaction History
            </CardTitle>
          </CardHeader>
          <CardContent>
            {loading ? (
              <p className="text-muted-foreground text-sm text-center py-6">Loading…</p>
            ) : contributions.length === 0 ? (
              <div className="text-center py-10 space-y-2">
                <User className="size-10 mx-auto opacity-20" />
                <p className="text-muted-foreground text-sm">No transactions yet</p>
                <Button size="sm" asChild variant="outline"><Link to="/pools">Browse Pools</Link></Button>
              </div>
            ) : (
              <div className="space-y-3">
                {contributions.map((c, i) => {
                  const status = CONTRIBUTION_STATUS_BADGE[c.status] ?? { label: c.status, variant: 'secondary' as const }
                  const pool = c.pool as { id?: string; title?: string; pool_type?: string; status?: string }
                  return (
                    <div key={c.id}>
                      {i > 0 && <Separator className="my-3" />}
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-start gap-3 min-w-0">
                          <div className={`mt-1 rounded-full p-1.5 shrink-0 ${c.status === 'refunded' ? 'bg-muted' : 'bg-primary/10'}`}>
                            {c.status === 'refunded'
                              ? <ArrowDownLeft className="size-3.5 text-muted-foreground" />
                              : <ShieldCheck className="size-3.5 text-primary" />
                            }
                          </div>
                          <div className="min-w-0">
                            <Link
                              to={`/pools/${pool?.id}`}
                              className="text-sm font-medium hover:underline truncate block"
                            >
                              {pool?.title ?? 'Unknown pool'}
                            </Link>
                            <div className="text-xs text-muted-foreground flex gap-1.5 flex-wrap mt-0.5">
                              <span>{format(new Date(c.created_at), 'PP')}</span>
                              {c.units > 1 && <span>· {c.units} units</span>}
                              <Badge variant={status.variant} className="text-[10px] px-1 py-0">{status.label}</Badge>
                            </div>
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className={`font-bold text-sm ${c.status === 'refunded' ? 'text-muted-foreground' : 'text-foreground'}`}>
                            {c.status === 'refunded' ? '–' : ''}GHS {(c.status === 'refunded' ? refundFor(c) : paidFor(c)).toLocaleString()}
                          </div>
                          {pool?.status && (
                            <div className="text-[10px] text-muted-foreground capitalize">{pool.status.replace(/_/g, ' ')}</div>
                          )}
                        </div>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Payment methods (saved cards) */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2">
              <CreditCard className="size-4" />
              Payment Methods
            </CardTitle>
          </CardHeader>
          <CardContent>
            {loadingCards ? (
              <p className="text-muted-foreground text-sm text-center py-4">Loading…</p>
            ) : savedCards.length === 0 ? (
              <p className="text-muted-foreground text-sm text-center py-6">
                No saved cards yet. When you pay for a pool with a card, you can choose to save it for faster checkout.
              </p>
            ) : (
              <div className="space-y-2">
                {savedCards.map(card => (
                  <div key={card.id} className="flex items-center justify-between gap-2 rounded-lg border p-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <CreditCard className="size-5 text-primary shrink-0" />
                      <div className="min-w-0">
                        <div className="text-sm font-semibold">
                          {(card.brand || card.card_type || 'Card')} •••• {card.last4}
                        </div>
                        <div className="text-xs text-muted-foreground">
                          {card.exp_month && card.exp_year ? `${card.exp_month}/${card.exp_year.slice(-2)}` : ''}
                          {card.bank ? ` · ${card.bank}` : ''}
                        </div>
                      </div>
                    </div>
                    <Button
                      variant="ghost" size="icon" className="text-muted-foreground hover:text-destructive shrink-0"
                      title="Remove card"
                      onClick={async () => {
                        try {
                          await removeCard(card.id)
                          setSavedCards(prev => prev.filter(c => c.id !== card.id))
                          toast.success('Card removed')
                        } catch (err) {
                          toast.error(err instanceof Error ? err.message : 'Could not remove card')
                        }
                      }}
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Button variant="outline" size="sm" className="w-full" asChild>
          <Link to="/messages"><Mail className="size-4 mr-1" />Messages</Link>
        </Button>

        {profile.role === 'admin' && (
          <Button variant="outline" className="w-full" asChild>
            <Link to="/admin">Go to Admin Dashboard</Link>
          </Button>
        )}
        </div>

        <div className="min-w-0 space-y-3.5">
        {/* Payout accounts (organizers) */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2">
              <Landmark className="size-4" />
              Payout Accounts
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <p className="text-xs text-muted-foreground">
              When a pool you organized completes, proceeds are paid out to the account you register here. Paystack's transfer charge comes out of each payout: GHS {TRANSFER_FEE_GHS.mobile_money} to mobile money, GHS {TRANSFER_FEE_GHS.bank} to a bank.
            </p>
            {loadingPayouts ? (
              <p className="text-muted-foreground text-sm text-center py-4">Loading…</p>
            ) : payoutAccounts.length === 0 ? (
              <p className="text-muted-foreground text-sm text-center py-4">No payout accounts yet.</p>
            ) : (
              <div className="space-y-2">
                {payoutAccounts.map(acc => (
                  <div key={acc.id} className="flex items-center justify-between gap-2 rounded-lg border p-3">
                    <div className="min-w-0">
                      <div className="text-sm font-semibold">
                        {acc.bank_name || (acc.recipient_type === 'mobile_money' ? 'Mobile Money' : 'Bank')}
                      </div>
                      <div className="text-xs text-muted-foreground">
                        {acc.account_name ?? ''} · •••• {acc.account_number_masked}
                      </div>
                    </div>
                    <Button
                      variant="ghost" size="icon" className="text-muted-foreground hover:text-destructive shrink-0"
                      title="Remove payout account"
                      onClick={() => void handleRemovePayout(acc.id)}
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  </div>
                ))}
              </div>
            )}

            {!showAddPayout ? (
              <Button variant="outline" size="sm" onClick={() => { setShowAddPayout(true); void loadBanks() }}>
                <Plus className="size-4" />Add payout account
              </Button>
            ) : (
              <div className="space-y-3 rounded-lg border p-3 bg-muted/40">
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => { setPayoutType('bank'); setBankCode(''); setResolvedName(''); void loadBanks() }}
                    className={`rounded-lg border-2 p-2 text-xs font-semibold cursor-pointer transition-all ${
                      payoutType === 'bank' ? 'border-primary bg-primary/5 text-primary' : 'border-border text-muted-foreground'
                    }`}
                  >
                    Bank Account
                  </button>
                  <button
                    type="button"
                    onClick={() => { setPayoutType('mobile_money'); setBankCode(''); setResolvedName('') }}
                    className={`rounded-lg border-2 p-2 text-xs font-semibold cursor-pointer transition-all ${
                      payoutType === 'mobile_money' ? 'border-primary bg-primary/5 text-primary' : 'border-border text-muted-foreground'
                    }`}
                  >
                    Mobile Money
                  </button>
                </div>

                {payoutType === 'bank' ? (
                  <>
                    <div className="space-y-1.5">
                      <Label>Bank</Label>
                      <select
                        value={bankCode}
                        onChange={e => { setBankCode(e.target.value); setResolvedName('') }}
                        className="w-full h-10 rounded-md border border-input bg-background px-3 text-sm"
                      >
                        <option value="">Select bank…</option>
                        {banks.map(b => (
                          <option key={b.code} value={b.code}>{b.name}</option>
                        ))}
                      </select>
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="pa-acct">Account number</Label>
                      <Input
                        id="pa-acct"
                        placeholder="e.g. 0023415627845"
                        value={accountNumber}
                        onChange={e => { setAccountNumber(e.target.value); setResolvedName('') }}
                      />
                    </div>
                    <div className="flex gap-2">
                      <Button size="sm" variant="outline" onClick={() => void handleResolve()} disabled={savingPayout}>
                        Verify account
                      </Button>
                      {resolvedName && (
                        <div className="flex-1 self-center text-xs font-medium text-success truncate">
                          ✓ {resolvedName}
                        </div>
                      )}
                    </div>
                  </>
                ) : (
                  <div className="space-y-1.5">
                    <Label htmlFor="pa-momo">Mobile money number (0…)</Label>
                    <Input
                      id="pa-momo"
                      placeholder="e.g. 0244000000"
                      value={accountNumber}
                      onChange={e => setAccountNumber(e.target.value)}
                    />
                    <div className="space-y-1.5">
                      <Label htmlFor="pa-name">Account holder name</Label>
                      <Input
                        id="pa-name"
                        placeholder="Name on the wallet"
                        value={recipientName}
                        onChange={e => setRecipientName(e.target.value)}
                      />
                    </div>
                  </div>
                )}

                <div className="flex gap-2">
                  <Button
                    size="sm"
                    onClick={() => void handleAddPayout()}
                    disabled={savingPayout || !bankCode || !accountNumber.trim()}
                  >
                    {savingPayout ? <Loader2 className="size-4 animate-spin" /> : 'Save payout account'}
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setShowAddPayout(false)}>Cancel</Button>
                </div>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Notifications */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2">
              <BellRing className="size-4" />
              Notifications
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {isPushSupported() ? (
              <div className="flex items-center justify-between gap-3 rounded-lg border p-3">
                <div className="min-w-0">
                  <div className="text-sm font-semibold">Browser push</div>
                  <div className="text-xs text-muted-foreground">
                    {pushEnabled
                      ? 'Enabled on this device. Notifications arrive even when the app is closed.'
                      : 'Get a browser notification for payments, fulfillment and account updates.'}
                  </div>
                </div>
                {pushEnabled ? (
                  <Button size="sm" variant="outline" onClick={handleDisablePush} disabled={pushLoading} className="shrink-0">
                    {pushLoading ? <Loader2 className="size-4 animate-spin" /> : 'Disable'}
                  </Button>
                ) : (
                  <Button size="sm" onClick={handleEnablePush} disabled={pushLoading} className="shrink-0">
                    {pushLoading ? <Loader2 className="size-4 animate-spin" /> : 'Enable'}
                  </Button>
                )}
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">Browser push isn't supported in this browser.</p>
            )}

            <div className="text-xs text-muted-foreground">
              Choose how you're reached for each type of update. In-app notifications are always on.
              Email for payments can't be turned off.
            </div>

            {prefsLoading ? (
              <p className="text-muted-foreground text-sm text-center py-4">Loading…</p>
            ) : (
              <div className="space-y-3">
                {['payments', 'fulfillment', 'social', 'account'].map(cat => (
                  <div key={cat} className="rounded-lg border p-3 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold">{CATEGORY_LABELS[cat]}</span>
                      <div className="flex items-center gap-1.5">
                        {(['email', 'sms', 'push'] as const).map(ch => {
                          const locked = cat === 'payments' && ch === 'email'
                          const enabled = prefs[cat]?.[ch] ?? DEFAULT_PREFS[cat][ch]
                          return (
                            <button
                              key={ch}
                              type="button"
                              disabled={locked}
                              title={locked ? 'Payments email alerts are always on' : `${CATEGORY_LABELS[cat]} via ${CHANNEL_LABELS[ch]}`}
                              onClick={() => void togglePref(cat, ch, !enabled)}
                              className={`flex items-center gap-1 rounded-full px-2 py-1 text-[10px] font-bold transition-all cursor-pointer disabled:cursor-not-allowed ${
                                enabled
                                  ? 'bg-primary text-primary-foreground'
                                  : 'bg-muted text-muted-foreground hover:text-foreground'
                              } ${locked ? 'opacity-70' : ''}`}
                            >
                              <span className={`size-1.5 rounded-full ${enabled ? 'bg-primary-foreground' : 'bg-muted-foreground'}`} />
                              {CHANNEL_LABELS[ch]}
                            </button>
                          )
                        })}
                      </div>
                    </div>
                  </div>
                ))}
                <div className="flex items-center justify-between gap-3 rounded-lg border p-3">
                  <div>
                    <div id="promo-texts" className="text-sm font-semibold">Promotions by SMS</div>
                    <p className="text-xs text-muted-foreground">Offers and new pools. Order updates aren't affected.</p>
                  </div>
                  <button
                    type="button" role="switch" aria-checked={promoOn} aria-labelledby="promo-texts" onClick={() => void togglePromo()}
                    className={`flex min-h-11 min-w-16 shrink-0 cursor-pointer items-center justify-center rounded-full px-4 text-sm font-medium ${promoOn ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground'}`}
                  >
                    {promoOn ? 'On' : 'Off'}
                  </button>
                </div>
                {!profile.phone && (
                  <p className="text-[11px] text-muted-foreground">
                    SMS alerts need a phone number — add one under Edit profile.
                  </p>
                )}
                {waiting?.includes('phone') && (
                  <p className="text-xs text-muted-foreground">
                    <Link to="/confirm" state={{ next: '/profile' }} className="text-primary underline underline-offset-2">Confirm your number</Link> to get SMS alerts.
                  </p>
                )}
              </div>
            )}
          </CardContent>
        </Card>
        </div>
        </div>
      </div>

      <FollowListDialog
        userId={profile.id}
        userName={profile.display_name}
        open={followOpen}
        onOpenChange={setFollowOpen}
        initialTab={followTab}
      />
    </div>
  )
}
