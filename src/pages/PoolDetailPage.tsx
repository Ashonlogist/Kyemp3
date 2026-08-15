import { useState, useEffect, useRef } from 'react'
import { useParams, Link, useNavigate } from 'react-router-dom'
import {
  ArrowLeft, Clock, Users, Star, Package, Stethoscope, BarChart3,
  ExternalLink, Flag, ShieldCheck, AlertTriangle, ChevronRight, ChevronLeft, MessageCircle, Heart, Trash2, ShoppingBag, RotateCcw, Share2
} from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { fulfillmentAction, poolStatusAction, flagDispute as apiFlagDispute } from '@/lib/api'
import type { Pool, PoolContribution } from '@/types'
import { useAuth } from '@/contexts/AuthContext'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Progress } from '@/components/ui/progress'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Separator } from '@/components/ui/separator'
import { Skeleton } from '@/components/ui/skeleton'
import {
  AlertDialog, AlertDialogContent, AlertDialogHeader, AlertDialogTitle,
  AlertDialogDescription, AlertDialogFooter, AlertDialogAction, AlertDialogCancel,
} from '@/components/ui/alert-dialog'
import OrganizerRating from '@/components/OrganizerRating'
import PoolChatRoom from '@/components/PoolChatRoom'
import FollowButton from '@/components/FollowButton'
import LikeButton from '@/components/LikeButton'
import UserAvatar from '@/components/UserAvatar'
import { DisplayName } from '@/components/VerifiedBadge'
import CommentSection from '@/components/CommentSection'
import ShareSheet from '@/components/ShareSheet'
import { formatDistanceToNow, format, isPast } from 'date-fns'
import { toast } from 'sonner'

const POOL_TYPE_ICONS = {
  product: Package,
  service: Stethoscope,
  investment: BarChart3,
}

function linkify(text: string) {
  return text.split(/(\s+)/).map((part, i) =>
    /^https?:\/\/\S+$/i.test(part) ? (
      <a key={i} href={part} target="_blank" rel="noopener noreferrer"
        className="text-primary underline break-all">
        {part}
      </a>
    ) : (
      <span key={i}>{part}</span>
    ),
  )
}

interface MediaItem {
  type: 'image' | 'video'
  src: string
}

function parseDescription(desc: string): { text: string; media: MediaItem[] } {
  const urlRe = /https?:\/\/\S+/gi
  const urls = desc.match(urlRe) ?? []
  const media: MediaItem[] = []
  const seen = new Set<string>()
  for (const u of urls) {
    if (seen.has(u)) continue
    seen.add(u)
    if (/\.mp4(\?|#|$)/i.test(u)) media.push({ type: 'video', src: u })
    else if (/\.(webp|jpe?g|png|gif|avif|svg)(\?|#|$)/i.test(u)) media.push({ type: 'image', src: u })
  }
  const text = desc
    .replace(urlRe, '')
    .split('\n')
    .map(line => line.replace(/^\s*[\d.)\-–—]+\s*$/, '').trim())
    .filter(line => line && !/^(more\s*photos?|watch\s*(the\s*)?(product\s*)?video|photos?|gallery|videos?)\s*:?$/i.test(line))
    .join('\n')
  return { text: text.trim(), media }
}

function MediaSlider({ items }: { items: MediaItem[] }) {
  const ref = useRef<HTMLDivElement>(null)
  const [active, setActive] = useState(0)

  const onScroll = () => {
    const el = ref.current
    if (!el) return
    const idx = Math.round(el.scrollLeft / el.clientWidth)
    setActive(Math.max(0, Math.min(items.length - 1, idx)))
  }

  const scrollTo = (i: number) => {
    const el = ref.current
    if (!el) return
    el.scrollTo({ left: i * el.clientWidth, behavior: 'smooth' })
  }

  if (items.length === 0) return null

  return (
    <div className="space-y-2">
      <div
        ref={ref}
        onScroll={onScroll}
        className="flex overflow-x-auto snap-x snap-mandatory scrollbar-hide rounded-2xl"
      >
        {items.map((item, i) => (
          <div
            key={i}
            className="shrink-0 w-full snap-center aspect-[4/3] rounded-2xl overflow-hidden bg-black"
          >
            {item.type === 'image' ? (
              <img src={item.src} alt="" loading="lazy" className="w-full h-full object-cover" />
            ) : (
              <video src={item.src} controls preload="metadata" className="w-full h-full object-contain" />
            )}
          </div>
        ))}
      </div>

      {items.length > 1 && (
        <>
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={() => scrollTo(active - 1)}
              disabled={active === 0}
              className="size-9 rounded-full bg-muted flex items-center justify-center text-muted-foreground hover:bg-primary/10 hover:text-primary transition-colors disabled:opacity-30 cursor-pointer"
              aria-label="Previous media"
            >
              <ChevronLeft className="size-5" />
            </button>
            <div className="flex items-center gap-1.5">
              {items.map((_, i) => (
                <button
                  key={i}
                  type="button"
                  onClick={() => scrollTo(i)}
                  aria-label={`Go to media ${i + 1}`}
                  className={`h-1.5 rounded-full transition-all cursor-pointer ${
                    i === active ? 'w-5 bg-primary' : 'w-1.5 bg-muted-foreground/30 hover:bg-muted-foreground/60'
                  }`}
                />
              ))}
            </div>
            <button
              type="button"
              onClick={() => scrollTo(active + 1)}
              disabled={active === items.length - 1}
              className="size-9 rounded-full bg-muted flex items-center justify-center text-muted-foreground hover:bg-primary/10 hover:text-primary transition-colors disabled:opacity-30 cursor-pointer"
              aria-label="Next media"
            >
              <ChevronRight className="size-5" />
            </button>
          </div>
        </>
      )}
    </div>
  )
}

function poolProgress(pool: Pool) {
  if (pool.pool_type === 'product') {
    const filled = pool.contribution_count ?? 0
    const total = pool.moq_units ?? 1
    return { pct: Math.min(100, (filled / total) * 100), label: `${filled} of ${total} units committed`, filled, total }
  }
  if (pool.pool_type === 'service') {
    const filled = pool.participant_count ?? 0
    const total = pool.required_participants ?? 1
    return { pct: Math.min(100, (filled / total) * 100), label: `${filled} of ${total} participants`, filled, total }
  }
  const raised = pool.total_raised ?? 0
  const needed = pool.total_amount_needed ?? 1
  return { pct: Math.min(100, (raised / needed) * 100), label: `GHS ${raised.toLocaleString()} of GHS ${needed.toLocaleString()} raised`, filled: raised, total: needed }
}

export default function PoolDetailPage() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const { profile } = useAuth()
  const [pool, setPool] = useState<Pool | null>(null)
  const [contributions, setContributions] = useState<PoolContribution[]>([])
  const [loading, setLoading] = useState(true)
  const [userContribution, setUserContribution] = useState<PoolContribution | null>(null)
  const [showChat, setShowChat] = useState(false)
  const [shareOpen, setShareOpen] = useState(false)
  const [likeCount, setLikeCount] = useState(0)
  const [liked, setLiked] = useState(false)
  const [activeContributionCount, setActiveContributionCount] = useState(0)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [closeOpen, setCloseOpen] = useState(false)
  const [closing, setClosing] = useState(false)
  const [markingPurchased, setMarkingPurchased] = useState(false)

  useEffect(() => {
    if (!id) return
    fetchPool()
    const interval = setInterval(fetchPool, 15000)
    return () => clearInterval(interval)
  }, [id])

  async function fetchPool() {
    if (!id) return
    const { data: poolData, error } = await supabase
      .from('pools')
      .select(`
        *,
        organizer:profiles!organizer_id(id, display_name, trust_score, avatar_url, phone, created_at, is_verified, verification_level)
      `)
      .eq('id', id)
      .maybeSingle()

    if (error || !poolData) {
      navigate('/pools')
      return
    }

    const { data: contribStats } = await supabase
      .from('pool_contributions')
      .select('*, user:profiles!user_id(id, display_name)')
      .eq('pool_id', id)
      .eq('status', 'confirmed')

    const contribs = (contribStats ?? []) as PoolContribution[]

    const { data: statsData } = await supabase
      .from('pool_stats')
      .select('*')
      .eq('pool_id', id)
      .maybeSingle()

    const totalRaised = statsData?.total_raised ?? 0
    const participantCount = statsData?.participant_count ?? 0
    const contributionCount = statsData?.contribution_count ?? 0

    setPool({ ...poolData, total_raised: totalRaised, participant_count: participantCount, contribution_count: contributionCount } as Pool)
    setContributions(contribs)

    const { count } = await supabase
      .from('pool_contributions')
      .select('id', { count: 'exact', head: true })
      .eq('pool_id', id)
      .in('status', ['pending', 'confirmed'])
    setActiveContributionCount(count ?? 0)

    if (profile) {
      const myContrib = contribs.find(c => c.user_id === profile.id) ?? null
      setUserContribution(myContrib)
    }
    setLoading(false)
  }

  async function deletePool() {
    if (!pool) return
    setDeleting(true)
    try {
      const { error } = await supabase.from('pools').delete().eq('id', pool.id)
      if (error) throw error
      toast.success('Pool deleted')
      navigate('/pools')
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to delete pool'
      toast.error(msg.includes('policy') ? 'This pool has active contributions — only an admin can delete it.' : msg)
    } finally {
      setDeleting(false)
      setDeleteOpen(false)
    }
  }

  async function closePoolNow() {
    if (!pool) return
    setClosing(true)
    try {
      await poolStatusAction({ action: 'close', pool_id: pool.id })
      toast.success('Pool closed — purchase starting!')
      setCloseOpen(false)
      await fetchPool()
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to close pool')
    } finally {
      setClosing(false)
    }
  }

  async function markPurchasedNow() {
    if (!pool) return
    setMarkingPurchased(true)
    try {
      await poolStatusAction({ action: 'mark_purchased', pool_id: pool.id })
      toast.success('Pool marked as purchased — fulfillment starts now')
      await fetchPool()
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to mark purchased')
    } finally {
      setMarkingPurchased(false)
    }
  }

  async function flagDispute() {
    if (!profile || !pool) return
    const reason = prompt('Briefly describe the issue (this will be reviewed by admin):')
    if (!reason?.trim()) return

    try {
      await apiFlagDispute(pool.id, reason.trim())
      toast.success('Dispute flagged — admin will review shortly')
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to submit flag')
    }
  }

  if (loading) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-8 space-y-4">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-48 w-full rounded-xl" />
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-3/4" />
      </div>
    )
  }

  if (!pool) return null

  const prog = poolProgress(pool)
  const Icon = POOL_TYPE_ICONS[pool.pool_type]
  const deadlinePast = isPast(new Date(pool.deadline))
  const canJoin = profile && !userContribution && pool.status === 'open' && !deadlinePast
  const isOrganizer = profile?.id === pool.organizer_id
  const isAdmin = profile?.role === 'admin'
  const canDelete = isAdmin || (isOrganizer && activeContributionCount === 0)

  const parsedDesc = parseDescription(pool.description ?? '')
  if (pool.image_url) {
    const hero = pool.image_url
    parsedDesc.media = parsedDesc.media.filter(m => !(m.type === 'image' && m.src === hero))
  }

  const statusBg: Record<string, string> = {
    open: 'bg-success/10 text-success border-success/20',
    confirmed_purchasing: 'bg-accent/10 text-accent-foreground border-accent/20',
    purchased: 'bg-accent/10 text-accent-foreground border-accent/20',
    fulfilled: 'bg-muted text-muted-foreground border-border',
    failed_refunded: 'bg-destructive/10 text-destructive border-destructive/20',
    pending_approval: 'bg-warning/10 text-warning-foreground border-warning/20',
  }

  return (
    <div className="max-w-3xl mx-auto px-4 py-6 space-y-6">
      <Button variant="ghost" size="sm" asChild>
        <Link to="/pools"><ArrowLeft className="size-4" />All Pools</Link>
      </Button>

      <div className="space-y-3">
        <div className="flex items-center gap-2 flex-wrap">
          <div className="flex items-center gap-1.5 text-muted-foreground text-sm">
            <Icon className="size-4 text-primary" />
            <span>{pool.pool_type.charAt(0).toUpperCase() + pool.pool_type.slice(1)} Pool</span>
          </div>
          <Badge className={`text-xs border ${statusBg[pool.status] ?? ''}`} variant="outline">
            {pool.status.replace(/_/g, ' ')}
          </Badge>
          {userContribution && (
            <Badge variant="success" className="text-xs">
              <ShieldCheck className="size-3 mr-1" />
              You've joined
            </Badge>
          )}
        </div>
        <h1 className="text-2xl font-extrabold tracking-tight">{pool.title}</h1>
        {pool.image_url && (
          <div className="rounded-2xl overflow-hidden aspect-[16/9] shadow-lg shadow-black/5">
            <img src={pool.image_url} alt={pool.title} className="w-full h-full object-cover" />
          </div>
        )}
      </div>

      <div className="flex items-center gap-3 flex-wrap">
        <LikeButton poolId={pool.id} initialLikes={likeCount} initialLiked={liked} />
        {profile && pool.organizer_id !== profile.id && (
          <FollowButton userId={pool.organizer_id} />
        )}
        {profile && (
          <Button variant="ghost" size="sm" onClick={() => setShowChat(!showChat)}>
            <MessageCircle className="size-4 mr-1" />
            {showChat ? 'Hide Chat' : 'Chat'}
          </Button>
        )}
        <Button variant="ghost" size="sm" onClick={() => setShareOpen(true)}>
          <Share2 className="size-4 mr-1" />
          Share
        </Button>
      </div>

      <Card>
        <CardContent className="pt-6 space-y-4">
          <div className="space-y-2">
            <div className="flex justify-between text-sm font-medium">
              <span>{prog.label}</span>
              <span className="text-primary font-bold">{Math.round(prog.pct)}% filled</span>
            </div>
            <Progress value={prog.pct} className="h-3" />
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <div className="bg-muted/60 rounded-lg p-3 text-center">
              <div className="text-lg font-bold text-primary">{pool.participant_count ?? 0}</div>
              <div className="text-xs text-muted-foreground">Participants</div>
            </div>
            <div className="bg-muted/60 rounded-lg p-3 text-center">
              <div className="text-lg font-bold text-primary">
                {deadlinePast ? 'Closed' : formatDistanceToNow(new Date(pool.deadline), { addSuffix: false })}
              </div>
              <div className="text-xs text-muted-foreground flex items-center justify-center gap-1">
                <Clock className="size-3" />
                {deadlinePast ? 'Deadline passed' : 'Remaining'}
              </div>
            </div>
            <div className="bg-muted/60 rounded-lg p-3 text-center sm:block hidden">
              <div className="text-lg font-bold text-primary">
                GHS {(pool.total_raised ?? 0).toLocaleString()}
              </div>
              <div className="text-xs text-muted-foreground">Total Raised</div>
            </div>
          </div>

          <div className="text-xs text-muted-foreground flex items-center gap-1">
            <Clock className="size-3" />
            Deadline: {format(new Date(pool.deadline), 'PPP p')}
          </div>

          {(isOrganizer || isAdmin) && pool.status === 'open' && (
            <div className="border-t pt-3">
              {prog.pct >= 100 ? (
                <div className="flex items-center justify-between gap-3 flex-wrap bg-success/10 border border-success/20 rounded-lg p-3">
                  <div className="text-sm text-success">
                    <strong>Target met!</strong> You can close this pool now and start the purchase.
                  </div>
                  <Button size="sm" variant="success" disabled={closing} onClick={() => setCloseOpen(true)}>
                    <ShoppingBag className="size-4" />
                    Close Pool Now
                  </Button>
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">
                  You'll be able to close this pool once it reaches its target (
                  {prog.filled.toLocaleString()} of {prog.total.toLocaleString()}).
                </p>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Pool Details</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {parsedDesc.media.length > 0 && (
            <div className="space-y-3">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground uppercase tracking-wide">
                {parsedDesc.media.some(m => m.type === 'video') ? 'Photos & Video' : 'Photos'}
                <span className="text-muted-foreground/70 normal-case">({parsedDesc.media.length})</span>
              </div>
              <MediaSlider items={parsedDesc.media} />
            </div>
          )}

          {parsedDesc.text && (
            <p className="text-sm text-muted-foreground leading-relaxed whitespace-pre-wrap break-words">
              {linkify(parsedDesc.text)}
            </p>
          )}

          {pool.pool_type === 'product' && (
            <div className="grid grid-cols-2 gap-3 text-sm">
              <div>
                <div className="text-muted-foreground text-xs">Unit bulk price</div>
                <div className="font-medium">GHS {pool.unit_bulk_price?.toLocaleString()}</div>
              </div>
              <div>
                <div className="text-muted-foreground text-xs">MOQ (units)</div>
                <div className="font-medium">{pool.moq_units?.toLocaleString()}</div>
              </div>
              <div>
                <div className="text-muted-foreground text-xs">Per-participant cost</div>
                <div className="font-bold text-primary text-base">GHS {pool.price_per_participant?.toLocaleString()}</div>
              </div>
              {pool.supplier_link && (
                <div>
                  <a href={pool.supplier_link} target="_blank" rel="noopener noreferrer"
                    className="text-primary underline flex items-center gap-1 text-xs">
                    View supplier <ExternalLink className="size-3" />
                  </a>
                </div>
              )}
            </div>
          )}

          {pool.pool_type === 'service' && (
            <div className="grid grid-cols-2 gap-3 text-sm">
              <div>
                <div className="text-muted-foreground text-xs">Provider</div>
                <div className="font-medium">{pool.provider_name}</div>
              </div>
              <div>
                <div className="text-muted-foreground text-xs">Normal price</div>
                <div className="line-through text-muted-foreground">GHS {pool.normal_price?.toLocaleString()}</div>
              </div>
              <div>
                <div className="text-muted-foreground text-xs">Group discount price</div>
                <div className="font-bold text-primary text-base">GHS {pool.discounted_price?.toLocaleString()}</div>
              </div>
              <div>
                <div className="text-muted-foreground text-xs">Participants needed</div>
                <div className="font-medium">{pool.required_participants}</div>
              </div>
            </div>
          )}

          {pool.pool_type === 'investment' && (
            <>
              <div className="grid grid-cols-2 gap-3 text-sm">
                <div>
                  <div className="text-muted-foreground text-xs">Instrument</div>
                  <div className="font-medium">{pool.instrument_name}</div>
                </div>
                <div>
                  <div className="text-muted-foreground text-xs">Price per unit/share</div>
                  <div className="font-medium">GHS {pool.price_per_unit?.toLocaleString()}</div>
                </div>
                <div>
                  <div className="text-muted-foreground text-xs">Minimum units required</div>
                  <div className="font-medium">{pool.min_units_required?.toLocaleString()}</div>
                </div>
                <div>
                  <div className="text-muted-foreground text-xs">Total amount needed</div>
                  <div className="font-bold text-primary text-base">GHS {pool.total_amount_needed?.toLocaleString()}</div>
                </div>
              </div>
              <div className="bg-warning/10 border border-warning/30 rounded-lg p-3">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="size-4 text-warning-foreground shrink-0 mt-0.5" />
                  <p className="text-xs text-warning-foreground">
                    <strong>Disclaimer:</strong> Investment returns and shares/units are allocated proportionally to your contribution.
                    Past performance does not guarantee future returns. Investments carry risk of loss.
                  </p>
                </div>
              </div>
            </>
          )}
        </CardContent>
      </Card>

      <Card className="border-muted">
        <CardHeader className="pb-2">
          <CardTitle className="text-sm font-semibold text-muted-foreground">Platform Terms — What happens if</CardTitle>
        </CardHeader>
        <CardContent className="text-xs text-muted-foreground space-y-2">
          <div className="flex gap-2">
            <span className="text-success font-bold shrink-0">✓</span>
            <span><strong>Pool fills:</strong> Funds are released to the organizer to execute the purchase. Organizer is responsible for delivery/fulfilment.</span>
          </div>
          <div className="flex gap-2">
            <span className="text-destructive font-bold shrink-0">✗</span>
            <span><strong>Pool fails (deadline passes without filling):</strong> All contributions are automatically refunded to participants via Paystack.</span>
          </div>
          <div className="flex gap-2">
            <span className="text-warning-foreground font-bold shrink-0">!</span>
            <span><strong>Supplier doesn't deliver:</strong> File a dispute. Admin will investigate. Platform facilitates but organizer carries primary responsibility for delivery.</span>
          </div>
        </CardContent>
      </Card>

      {pool.organizer && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2">
              <Users className="size-4" />
              Pool Organizer
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="flex items-center gap-3">
              <UserAvatar
                avatar_url={pool.organizer.avatar_url}
                display_name={pool.organizer.display_name}
                verification_level={pool.organizer.verification_level}
                is_verified={pool.organizer.is_verified}
                className="size-10"
              />
              <div className="flex-1 min-w-0">
                <div className="font-semibold text-sm">
                  <DisplayName
                    name={pool.organizer.display_name}
                    level={pool.organizer.verification_level}
                    isVerified={pool.organizer.is_verified}
                  />
                </div>
                <div className="flex items-center gap-1 text-xs text-muted-foreground">
                  <Star className="size-3 text-accent-foreground" />
                  <span>Trust score: {pool.organizer.trust_score?.toFixed(1) ?? 'New'}</span>
                </div>
              </div>
              {isOrganizer && (
                <Badge variant="accent" className="text-xs shrink-0">You</Badge>
              )}
            </div>
            <div className="mt-3 bg-warning/10 border border-warning/20 rounded-lg p-3">
              <p className="text-xs text-warning-foreground">
                <strong>Note:</strong> Pool organizers carry real responsibility. They negotiate with suppliers, confirm purchases, and update participants on delivery/fulfillment.
                Always check organizer trust scores before joining.
              </p>
            </div>
          </CardContent>
        </Card>
      )}

      {contributions.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Current Participants ({contributions.length})</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="flex flex-wrap gap-2">
              {contributions.map(c => (
                <div key={c.id} className="flex items-center gap-1.5 bg-muted rounded-full px-3 py-1 text-xs">
                  <div className="size-5 rounded-full bg-primary text-primary-foreground flex items-center justify-center text-[10px] font-bold">
                    {(c.user as { display_name?: string })?.display_name?.charAt(0)?.toUpperCase() ?? '?'}
                  </div>
                  <span>
                    {(c.user as { display_name?: string })?.display_name?.split(' ')[0] ?? 'Member'}
                    {' '}
                    <span className="text-muted-foreground">
                      {(c.user as { display_name?: string })?.display_name?.split(' ').slice(1).map(n => n.charAt(0)).join('').toUpperCase()}
                    </span>
                  </span>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {showChat && (
        <PoolChatRoom poolId={pool.id} onClose={() => setShowChat(false)} />
      )}

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base flex items-center gap-2">
            <MessageCircle className="size-4" />
            Discussion
          </CardTitle>
          <p className="text-xs text-muted-foreground -mt-1">
            Open to everyone — read and join the conversation before you decide to join this pool.
          </p>
        </CardHeader>
        <CardContent>
          <CommentSection
            poolId={pool.id}
            currentUserId={profile?.id ?? null}
            currentProfile={profile}
          />
        </CardContent>
      </Card>

      {(isOrganizer || isAdmin) && (
        <Card className="border-destructive/20">
          <CardContent className="pt-5 pb-4 space-y-3">
            <div className="flex items-start justify-between gap-3 flex-wrap">
              <div>
                <p className="text-sm font-bold text-destructive flex items-center gap-1.5">
                  <AlertTriangle className="size-4" />Danger Zone
                </p>
                <p className="text-xs text-muted-foreground mt-0.5">
                  {isAdmin
                    ? 'Admins can delete any pool. This permanently removes it and all its contribution records.'
                    : activeContributionCount > 0
                      ? 'This pool has active contributions, so you can\u2019t delete it. Ask an admin for help.'
                      : 'Delete this pool permanently. This cannot be undone.'}
                </p>
              </div>
              <Button
                size="sm"
                variant="destructive"
                onClick={() => setDeleteOpen(true)}
                disabled={!canDelete}
              >
                <Trash2 className="size-4" />
                Delete Pool
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2">
              <Trash2 className="size-5 text-destructive" />Delete this pool?
            </AlertDialogTitle>
            <AlertDialogDescription>
              <span className="font-semibold text-foreground">{pool.title}</span> will be permanently deleted.
              {isAdmin && activeContributionCount > 0
                ? ' There are active contributions on this pool — deleting will also remove those escrow records. This cannot be undone.'
                : ' This cannot be undone.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={deletePool}
              disabled={deleting}
              className="bg-destructive hover:bg-destructive/90"
            >
              {deleting ? 'Deleting…' : 'Delete Pool'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={closeOpen} onOpenChange={setCloseOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2">
              <ShoppingBag className="size-5 text-primary" />Close this pool now?
            </AlertDialogTitle>
            <AlertDialogDescription>
              <span className="font-semibold text-foreground">{pool.title}</span> has met its target. Closing it
              ends the opt-in phase — no new members can join — and starts the purchase. You can't undo this.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={closing}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={closePoolNow}
              disabled={closing}
              className="bg-success hover:bg-success/90"
            >
              {closing ? 'Closing…' : 'Close Pool & Start Purchase'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <div className="sticky bottom-4 space-y-2">
        {canJoin && (
          <Button size="lg" className="w-full shadow-lg" asChild>
            <Link to={`/pools/${pool.id}/join`}>
              Join Pool
              {pool.price_per_participant && (
                <span className="ml-1 opacity-80">— GHS {pool.price_per_participant.toLocaleString()}</span>
              )}
              {pool.discounted_price && (
                <span className="ml-1 opacity-80">— GHS {pool.discounted_price.toLocaleString()}</span>
              )}
              <ChevronRight className="size-4" />
            </Link>
          </Button>
        )}
        {!profile && pool.status === 'open' && (
          <Button size="lg" variant="outline" className="w-full shadow-lg" asChild>
            <Link to="/auth">Sign in to Join</Link>
          </Button>
        )}
        {userContribution && (
          <div className="bg-success/10 border border-success/20 rounded-xl p-3 text-sm text-center text-success font-medium">
            <ShieldCheck className="inline size-4 mr-1" />
            You're in! Contribution confirmed.
          </div>
        )}
        {pool.status === 'failed_refunded' && (
          <div className="bg-destructive/10 border border-destructive/20 rounded-xl p-3 text-sm text-center text-destructive">
            This pool didn't fill — all contributions have been refunded.
          </div>
        )}
        {pool.status === 'confirmed_purchasing' && (
          <div className="bg-accent/10 border border-accent/20 rounded-xl p-3 text-sm text-center text-accent-foreground">
            <ShoppingBag className="inline size-4 mr-1" />
            This pool is closed — the purchase is being arranged. Fulfilment updates will appear here.
            {(isOrganizer || isAdmin) && (
              <div className="mt-2">
                <Button size="sm" variant="success" disabled={markingPurchased} onClick={markPurchasedNow}>
                  {markingPurchased ? 'Marking…' : 'Mark as Purchased'}
                </Button>
              </div>
            )}
          </div>
        )}
        {(isOrganizer || isAdmin) && ['confirmed_purchasing', 'purchased', 'fulfilled'].includes(pool.status) && (
          <Button size="lg" variant="outline" className="w-full shadow-lg" asChild>
            <Link to={`/pools/new?repool=${pool.id}`}>
              <RotateCcw className="size-4" />
              Relaunch as New Pool
            </Link>
          </Button>
        )}
        {profile && pool.status === 'open' && (
          <Button variant="ghost" size="sm" className="w-full text-muted-foreground" onClick={flagDispute}>
            <Flag className="size-3" />
            Flag an issue with this pool
          </Button>
        )}

        {pool.status === 'fulfilled' && userContribution && pool.organizer && (
          <OrganizerRating
            organizerId={pool.organizer_id}
            poolId={pool.id}
          />
        )}

        {userContribution && (
          <FulfillmentStatusCard contribution={userContribution as PoolContribution} poolId={pool.id} />
        )}
      </div>

      <ShareSheet open={shareOpen} onOpenChange={setShareOpen} poolId={pool.id} />
    </div>
  )
}

const FULFILLMENT_LABELS: Record<string, string> = {
  pending: 'Order pending',
  ready_pickup: 'Ready for pickup',
  out_for_delivery: 'Out for delivery',
  delivered: 'Delivered',
}

function FulfillmentStatusCard({ contribution, poolId }: { contribution: PoolContribution; poolId: string }) {
  const [verifying, setVerifying] = useState(false)
  const status = contribution.fulfillment_status
  if (!status || status === 'pending') return null

  const method = contribution.fulfillment_method
  const isDelivered = status === 'delivered'
  const isPickupReady = status === 'ready_pickup' && method === 'pickup'

  async function verifyPickup() {
    setVerifying(true)
    try {
      await fulfillmentAction({ action: 'verify_pickup', pool_id: poolId, pickup_code: contribution.pickup_code ?? undefined })
      toast.success('Pickup verified — enjoy your item!')
      setTimeout(() => window.location.reload(), 800)
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Verification failed')
    } finally {
      setVerifying(false)
    }
  }

  return (
    <div className="bg-accent/10 border border-accent/20 rounded-xl p-3 text-sm text-accent-foreground">
      <div className="text-center">
        Your item status: <strong className="capitalize">{FULFILLMENT_LABELS[status] ?? status.replace(/_/g, ' ')}</strong>
      </div>
      {method && (
        <div className="text-center text-xs mt-1 capitalize">
          {method === 'pickup' ? 'Pickup' : 'Delivery'} order
        </div>
      )}
      {status === 'out_for_delivery' && method === 'delivery' && (contribution.delivery_partner || contribution.delivery_tracking_ref) && (
        <div className="text-center text-xs mt-1">
          {contribution.delivery_partner}
          {contribution.delivery_tracking_ref ? ` · ${contribution.delivery_tracking_ref}` : ''}
        </div>
      )}
      {isPickupReady && contribution.pickup_code && (
        <div className="mt-2 text-center">
          <div className="text-xs text-accent-foreground/70 mb-1">Show this code to collect your item:</div>
          <div className="inline-block font-mono text-2xl font-bold tracking-[0.3em] bg-accent/20 border border-accent/30 rounded-lg px-4 py-2">
            {contribution.pickup_code}
          </div>
          <div className="mt-2">
            <Button size="sm" variant="outline" disabled={verifying} onClick={verifyPickup}>
              {verifying ? 'Verifying…' : 'I\'ve collected my item'}
            </Button>
          </div>
        </div>
      )}
      {isDelivered && (
        <div className="text-center text-xs mt-1">Enjoy your purchase!</div>
      )}
    </div>
  )
}