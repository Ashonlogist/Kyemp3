import React, { useEffect, useState } from 'react'
import { useNavigate, Link, useSearchParams } from 'react-router-dom'
import { ArrowLeft, Package, Stethoscope, BarChart3, AlertTriangle, Info, ShieldCheck, RotateCcw, Users } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/contexts/AuthContext'
import { notifyPoolSubmitted, siteUrl } from '@/lib/api'
import type { Pool, PoolType } from '@/types'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Separator } from '@/components/ui/separator'
import { toast } from 'sonner'
import { addDays, format } from 'date-fns'

const POOL_TYPES = [
  {
    type: 'product' as PoolType,
    icon: Package,
    title: 'Product Pool',
    desc: 'Bypass retail markup by splitting a bulk/wholesale order. You set the MOQ and unit price.',
    color: 'border-primary bg-primary/5',
    selectedColor: 'border-primary bg-primary text-primary-foreground',
  },
  {
    type: 'service' as PoolType,
    icon: Stethoscope,
    title: 'Service Pool',
    desc: 'Get a group discount from a service provider (clinic, gym, etc.) by committing enough participants.',
    color: 'border-border bg-muted/30',
    selectedColor: 'border-primary bg-primary text-primary-foreground',
  },
  {
    type: 'investment' as PoolType,
    icon: BarChart3,
    title: 'Investment Pool',
    desc: 'Pool together to meet minimum investment thresholds for IPOs, T-bills, or other instruments.',
    color: 'border-border bg-muted/30',
    selectedColor: 'border-primary bg-primary text-primary-foreground',
  },
]

export default function CreatePoolPage() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const repoolId = searchParams.get('repool')
  const groupId = searchParams.get('group')
  const { profile } = useAuth()
  const [poolType, setPoolType] = useState<PoolType>('product')
  const [loading, setLoading] = useState(false)
  const [agreedToTerms, setAgreedToTerms] = useState(false)
  const [repoolTitle, setRepoolTitle] = useState<string | null>(null)
  const [groupName, setGroupName] = useState<string | null>(null)

  const [form, setForm] = useState({
    title: '',
    description: '',
    image_url: '',
    deadline: format(addDays(new Date(), 14), 'yyyy-MM-dd'),
    // product
    supplier_link: '',
    unit_bulk_price: '',
    moq_units: '',
    // service
    provider_name: '',
    normal_price: '',
    discounted_price: '',
    required_participants: '',
    // investment
    instrument_name: '',
    price_per_unit: '',
    min_units_required: '',
    total_amount_needed: '',
  })

  useEffect(() => {
    if (!groupId) return
    void (async () => {
      const { data, error } = await supabase
        .from('groups')
        .select('name')
        .eq('id', groupId)
        .maybeSingle()
      if (!error && data) setGroupName((data as { name: string }).name)
    })()
  }, [groupId])

  useEffect(() => {
    if (!repoolId) return
    ;(async () => {
      const { data, error } = await supabase
        .from('pools')
        .select('*')
        .eq('id', repoolId)
        .maybeSingle()
      if (error || !data) {
        toast.error('Could not load the original pool for relaunch')
        return
      }
      const src = data as Pool
      setPoolType(src.pool_type)
      setRepoolTitle(src.title ?? null)
      setForm(f => ({
        ...f,
        title: src.title ?? '',
        description: src.description ?? '',
        image_url: src.image_url ?? '',
        supplier_link: src.supplier_link ?? '',
        unit_bulk_price: src.unit_bulk_price != null ? String(src.unit_bulk_price) : '',
        moq_units: src.moq_units != null ? String(src.moq_units) : '',
        provider_name: src.provider_name ?? '',
        normal_price: src.normal_price != null ? String(src.normal_price) : '',
        discounted_price: src.discounted_price != null ? String(src.discounted_price) : '',
        required_participants: src.required_participants != null ? String(src.required_participants) : '',
        instrument_name: src.instrument_name ?? '',
        price_per_unit: src.price_per_unit != null ? String(src.price_per_unit) : '',
        min_units_required: src.min_units_required != null ? String(src.min_units_required) : '',
        total_amount_needed: src.total_amount_needed != null ? String(src.total_amount_needed) : '',
      }))
    })()
  }, [repoolId])

  function set(field: string, value: string) {
    setForm(f => ({ ...f, [field]: value }))
  }

  function pricePerParticipant(): number | null {
    const unitPrice = parseFloat(form.unit_bulk_price)
    const moq = parseInt(form.moq_units)
    if (!isNaN(unitPrice) && !isNaN(moq) && moq > 0) return unitPrice * moq / moq
    return null
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!profile) return
    if (!agreedToTerms) {
      toast.error('Please agree to the organizer responsibilities')
      return
    }

    setLoading(true)
    try {
      const base = {
        organizer_id: profile.id,
        pool_type: poolType,
        title: form.title.trim(),
        description: form.description.trim(),
        image_url: form.image_url.trim() || null,
        deadline: new Date(form.deadline).toISOString(),
        status: 'pending_approval',
      }

      let extras: Record<string, unknown> = {}

      if (poolType === 'product') {
        const unitPrice = parseFloat(form.unit_bulk_price)
        const moq = parseInt(form.moq_units)
        if (isNaN(unitPrice) || isNaN(moq)) throw new Error('Enter valid unit price and MOQ')
        extras = {
          supplier_link: form.supplier_link.trim() || null,
          unit_bulk_price: unitPrice,
          moq_units: moq,
          price_per_participant: parseFloat((unitPrice).toFixed(2)),
        }
      } else if (poolType === 'service') {
        const normal = parseFloat(form.normal_price)
        const discounted = parseFloat(form.discounted_price)
        const participants = parseInt(form.required_participants)
        if (isNaN(discounted) || isNaN(participants)) throw new Error('Enter valid prices and participant count')
        extras = {
          provider_name: form.provider_name.trim() || null,
          normal_price: isNaN(normal) ? null : normal,
          discounted_price: discounted,
          required_participants: participants,
        }
      } else {
        const pricePerUnit = parseFloat(form.price_per_unit)
        const minUnits = parseInt(form.min_units_required)
        const totalNeeded = parseFloat(form.total_amount_needed)
        if (isNaN(pricePerUnit) || isNaN(minUnits) || isNaN(totalNeeded)) throw new Error('Enter valid investment details')
        extras = {
          instrument_name: form.instrument_name.trim() || null,
          price_per_unit: pricePerUnit,
          min_units_required: minUnits,
          total_amount_needed: totalNeeded,
        }
      }

      const { data, error } = await supabase
        .from('pools')
        .insert({ ...base, ...extras })
        .select('id')
        .single()

      if (error) throw error

      // Notify admins that a pool is awaiting approval (non-fatal on failure).
      try {
        await notifyPoolSubmitted(data.id)
      } catch (err) {
        console.warn('Failed to notify admins of pool submission:', err)
      }

      // If created from a group context, record the share + notify members.
      if (groupId) {
        try {
          await supabase.from('share_events').insert({
            pool_id: data.id,
            shared_by_user_id: profile.id,
            destination_type: 'group',
            destination_id: groupId,
          })
          const { sendGroupMessage } = await import('@/lib/api')
          await sendGroupMessage({
            group_id: groupId,
            content: `New pool posted: ${form.title.trim()} — ${siteUrl(`/pools/${data.id}`)}`,
            message_type: 'pool_share',
            reference_id: data.id,
          })
        } catch (err) {
          console.warn('Failed to share pool to group:', err)
        }
      }

      toast.success('Pool submitted for review! Admin will approve shortly.')
      if (groupId) navigate(`/groups/${groupId}`)
      else navigate(`/pools/${data.id}`)
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to create pool')
    } finally {
      setLoading(false)
    }
  }

  if (!profile) {
    return (
      <div className="max-w-xl mx-auto px-4 py-16 text-center space-y-4">
        <h2 className="text-xl font-bold">Sign in to create a pool</h2>
        <Button asChild><Link to="/auth">Sign In</Link></Button>
      </div>
    )
  }

  if (profile.role !== 'admin' && profile.kyc_status !== 'verified') {
    return (
      <div className="max-w-xl mx-auto px-4 py-16 text-center space-y-4">
        <ShieldCheck className="size-16 text-warning mx-auto" />
        <h2 className="text-xl font-extrabold">Verification Required</h2>
        <p className="text-muted-foreground">
          Only verified accounts can create and manage pools.
          Complete KYC verification to unlock this feature.
        </p>
        <Button asChild>
          <Link to="/verify">Verify Your Account</Link>
        </Button>
        <Button variant="outline" asChild>
          <Link to="/pools">Browse Pools</Link>
        </Button>
      </div>
    )
  }

  return (
    <div className="max-w-2xl mx-auto px-4 py-6 space-y-6">
      <Button variant="ghost" size="sm" asChild>
        <Link to="/pools"><ArrowLeft className="size-4" />Back to Pools</Link>
      </Button>

      <div>
        <h1 className="text-2xl font-extrabold tracking-tight">{repoolTitle ? 'Relaunch a Pool' : 'Create a Pool'}</h1>
        <p className="text-muted-foreground text-sm mt-1">
          Propose a group buying opportunity. Your pool will be reviewed by admin before going public.
        </p>
      </div>

      {repoolTitle && (
        <div className="bg-primary/10 border border-primary/20 rounded-xl p-4 flex gap-3 items-start">
          <RotateCcw className="size-5 text-primary shrink-0 mt-0.5" />
          <div className="text-sm space-y-1.5">
            <p className="font-semibold">Relaunching from &ldquo;{repoolTitle}&rdquo;</p>
            <p className="text-xs text-muted-foreground">
              We&rsquo;ve prefilled the details from the original pool for you to review and adjust, then set a fresh
              deadline. The relaunched pool goes through the same admin review as any new pool.
            </p>
            <Link to={`/pools/${repoolId}`} className="text-xs text-primary underline inline-flex items-center gap-1">
              View original pool <ArrowLeft className="size-3" />
            </Link>
          </div>
        </div>
      )}

      {groupName && (
        <div className="bg-primary/10 border border-primary/20 rounded-xl p-4 flex gap-3 items-start">
          <Users className="size-5 text-primary shrink-0 mt-0.5" />
          <div className="text-sm space-y-1.5">
            <p className="font-semibold">Posting to {groupName}</p>
            <p className="text-xs text-muted-foreground">
              Once approved, this pool will be shared with your group and posted in the group chat so members can join.
            </p>
          </div>
        </div>
      )}

      {/* Organizer responsibility notice */}
      <div className="bg-warning/10 border border-warning/30 rounded-xl p-4 flex gap-3">
        <AlertTriangle className="size-5 text-warning-foreground shrink-0 mt-0.5" />
        <div className="text-sm space-y-1">
          <p className="font-semibold text-warning-foreground">Organizer Responsibility</p>
          <p className="text-muted-foreground text-xs">
            As pool organizer, you are responsible for negotiating with the supplier/provider, confirming the purchase once the pool fills, and updating participants on delivery/fulfillment.
            Organizers who fail to fulfill pools will have their trust score reduced and may be suspended.
          </p>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="space-y-6">
        {/* Pool Type */}
        <div className="space-y-3">
          <Label className="text-base font-semibold">Pool Type</Label>
          <div className="grid sm:grid-cols-3 gap-3">
            {POOL_TYPES.map(pt => {
              const Icon = pt.icon
              const selected = poolType === pt.type
              return (
                <button
                  key={pt.type}
                  type="button"
                  onClick={() => setPoolType(pt.type)}
                  className={`rounded-xl border-2 p-4 text-left transition-all cursor-pointer ${selected ? pt.selectedColor : pt.color + ' hover:border-primary/50'}`}
                >
                  <Icon className={`size-5 mb-2 ${selected ? 'opacity-90' : 'text-primary'}`} />
                  <div className="font-semibold text-sm">{pt.title}</div>
                  <div className={`text-xs mt-1 leading-relaxed ${selected ? 'opacity-80' : 'text-muted-foreground'}`}>
                    {pt.desc}
                  </div>
                </button>
              )
            })}
          </div>
        </div>

        <Separator />

        {/* Basic Info */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Basic Information</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="title">Pool Title *</Label>
              <Input
                id="title"
                placeholder="e.g. Bulk order of Ankara fabric from Togo"
                value={form.title}
                onChange={e => set('title', e.target.value)}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="description">Description *</Label>
              <Textarea
                id="description"
                placeholder="Describe the item/service/investment, why this is a good deal, how distribution/delivery will work..."
                value={form.description}
                onChange={e => set('description', e.target.value)}
                rows={4}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="image_url">Image URL (optional)</Label>
              <Input
                id="image_url"
                type="url"
                placeholder="https://..."
                value={form.image_url}
                onChange={e => set('image_url', e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="deadline">Deadline to Fill *</Label>
              <Input
                id="deadline"
                type="date"
                value={form.deadline}
                min={format(addDays(new Date(), 3), 'yyyy-MM-dd')}
                onChange={e => set('deadline', e.target.value)}
                required
              />
              <p className="text-xs text-muted-foreground">
                If the pool doesn't fill by this date, all contributions will be automatically refunded.
              </p>
            </div>
          </CardContent>
        </Card>

        {/* Type-specific fields */}
        {poolType === 'product' && (
          <Card>
            <CardHeader>
              <CardTitle className="text-base flex items-center gap-2">
                <Package className="size-4 text-primary" />
                Product Details
              </CardTitle>
              <CardDescription>
                Set the bulk unit price and minimum order quantity (MOQ) you've negotiated or found.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="supplier_link">Supplier Link / Source (optional)</Label>
                <Input
                  id="supplier_link"
                  type="url"
                  placeholder="https://..."
                  value={form.supplier_link}
                  onChange={e => set('supplier_link', e.target.value)}
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="unit_bulk_price">Unit Bulk Price (GHS) *</Label>
                  <Input
                    id="unit_bulk_price"
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="0.00"
                    value={form.unit_bulk_price}
                    onChange={e => set('unit_bulk_price', e.target.value)}
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="moq_units">MOQ (units) *</Label>
                  <Input
                    id="moq_units"
                    type="number"
                    min="2"
                    placeholder="e.g. 50"
                    value={form.moq_units}
                    onChange={e => set('moq_units', e.target.value)}
                    required
                  />
                </div>
              </div>
              {pricePerParticipant() !== null && (
                <div className="bg-primary/5 border border-primary/20 rounded-lg p-3 flex items-center gap-2">
                  <Info className="size-4 text-primary shrink-0" />
                  <span className="text-sm">
                    Each participant pays <strong className="text-primary">GHS {pricePerParticipant()?.toLocaleString()}</strong> per unit
                  </span>
                </div>
              )}
            </CardContent>
          </Card>
        )}

        {poolType === 'service' && (
          <Card>
            <CardHeader>
              <CardTitle className="text-base flex items-center gap-2">
                <Stethoscope className="size-4 text-primary" />
                Service Details
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="provider_name">Provider Name *</Label>
                <Input
                  id="provider_name"
                  placeholder="e.g. Dental Smiles Clinic, Accra"
                  value={form.provider_name}
                  onChange={e => set('provider_name', e.target.value)}
                  required
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="normal_price">Normal Price (GHS)</Label>
                  <Input
                    id="normal_price"
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="0.00"
                    value={form.normal_price}
                    onChange={e => set('normal_price', e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="discounted_price">Group Price (GHS) *</Label>
                  <Input
                    id="discounted_price"
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="0.00"
                    value={form.discounted_price}
                    onChange={e => set('discounted_price', e.target.value)}
                    required
                  />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="required_participants">Participants Needed to Unlock Discount *</Label>
                <Input
                  id="required_participants"
                  type="number"
                  min="2"
                  placeholder="e.g. 20"
                  value={form.required_participants}
                  onChange={e => set('required_participants', e.target.value)}
                  required
                />
              </div>
            </CardContent>
          </Card>
        )}

        {poolType === 'investment' && (
          <Card>
            <CardHeader>
              <CardTitle className="text-base flex items-center gap-2">
                <BarChart3 className="size-4 text-primary" />
                Investment Details
              </CardTitle>
              <CardDescription>
                Set the minimum participation requirements for this investment instrument.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="instrument_name">Instrument Name *</Label>
                <Input
                  id="instrument_name"
                  placeholder="e.g. Accra Brewery IPO, 91-day T-bill"
                  value={form.instrument_name}
                  onChange={e => set('instrument_name', e.target.value)}
                  required
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="price_per_unit">Price per Unit/Share (GHS) *</Label>
                  <Input
                    id="price_per_unit"
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="0.00"
                    value={form.price_per_unit}
                    onChange={e => set('price_per_unit', e.target.value)}
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="min_units_required">Min Units Required *</Label>
                  <Input
                    id="min_units_required"
                    type="number"
                    min="1"
                    placeholder="e.g. 1000"
                    value={form.min_units_required}
                    onChange={e => set('min_units_required', e.target.value)}
                    required
                  />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="total_amount_needed">Total Amount Needed (GHS) *</Label>
                <Input
                  id="total_amount_needed"
                  type="number"
                  min="0"
                  step="0.01"
                  placeholder="0.00"
                  value={form.total_amount_needed}
                  onChange={e => set('total_amount_needed', e.target.value)}
                  required
                />
              </div>
              <div className="bg-warning/10 border border-warning/30 rounded-lg p-3">
                <p className="text-xs text-warning-foreground">
                  <strong>Returns and allocations</strong> are distributed proportionally to each participant's contribution.
                  All investments carry risk. This platform is not a licensed investment advisor.
                </p>
              </div>
            </CardContent>
          </Card>
        )}

        {/* Terms agreement */}
        <div className="flex items-start gap-3 bg-muted/50 rounded-xl p-4">
          <input
            type="checkbox"
            id="terms"
            checked={agreedToTerms}
            onChange={e => setAgreedToTerms(e.target.checked)}
            className="mt-0.5 size-4 accent-primary"
          />
          <label htmlFor="terms" className="text-xs text-muted-foreground cursor-pointer">
            I understand that as pool organizer I carry real responsibility to execute the purchase once the pool fills
            and to communicate promptly with participants. I have read the organizer guidelines and agree to the platform terms.
          </label>
        </div>

        <Button type="submit" size="lg" className="w-full" disabled={loading || !agreedToTerms}>
          {loading ? 'Submitting...' : 'Submit Pool for Review'}
        </Button>
      </form>
    </div>
  )
}
