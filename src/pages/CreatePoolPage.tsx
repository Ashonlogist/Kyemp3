import React, { useEffect, useState } from 'react'
import { useNavigate, Link, useSearchParams } from 'react-router-dom'
import { ArrowLeft, Package, AlertTriangle, ShieldCheck, RotateCcw, Users } from 'lucide-react'
import { db } from '@/lib/db'
import { useAuth } from '@/contexts/AuthContext'
import { notifyPoolSubmitted, siteUrl, uploadToStorage, type LinkedProduct } from '@/lib/api'
import type { Pool, ProductRequest } from '@/types'
import { Photo, RoundButton, Segmented } from '@/components/kit'
import OptionsEditor, { optionsFrom, type OptionForm } from '@/components/OptionsEditor'
import PasteLink from '@/components/PasteLink'
import PriceCalculator, { NO_COSTS, costFormOf, costsFrom, tierFor } from '@/components/PriceCalculator'
import { landed } from '../../shared/landed'
import { MAX_IMAGES, detailsFrom, detailsText } from '../../shared/details'
import { Button } from '@/components/ui/button'
import { FormProblem } from '@/components/ui/form-problem'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Separator } from '@/components/ui/separator'
import { toast } from 'sonner'
import { addDays, format } from 'date-fns'

export default function CreatePoolPage() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const repoolId = searchParams.get('repool')
  const groupId = searchParams.get('group')
  const requestId = searchParams.get('request')
  const { profile } = useAuth()
  const [loading, setLoading] = useState(false)
  const [problem, setProblem] = useState('')
  const [agreedToTerms, setAgreedToTerms] = useState(false)
  const [repoolTitle, setRepoolTitle] = useState<string | null>(null)
  const [groupName, setGroupName] = useState<string | null>(null)
  // Working the price out from costs, or typing one that's already known.
  const [pricing, setPricing] = useState<'costs' | 'final'>('costs')
  const [costs, setCosts] = useState(NO_COSTS)
  const [tiers, setTiers] = useState<LinkedProduct['tiers']>([])
  const [minOrder, setMinOrder] = useState<number | null>(null)
  const [uploading, setUploading] = useState(false)
  const [options, setOptions] = useState<OptionForm[]>([])
  const [details, setDetails] = useState('')
  const [images, setImages] = useState<string[]>([])

  const [form, setForm] = useState({
    title: '',
    description: '',
    image_url: '',
    deadline: format(addDays(new Date(), 14), 'yyyy-MM-dd'),
    supplier_link: '',
    unit_bulk_price: '',
    moq_units: '',
  })

  useEffect(() => {
    if (!groupId) return
    void (async () => {
      const { data, error } = await db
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
      const { data, error } = await db
        .from('pools')
        .select('*')
        .eq('id', repoolId)
        .maybeSingle()
      if (error || !data) {
        toast.error('Could not load the original pool for relaunch')
        return
      }
      const src = data as Pool
      setOptions((src.options ?? []).map(o => ({ name: o.name, values: o.values.join(', ') })))
      setDetails(detailsText(src.details))
      setImages(src.images ?? [])
      if (src.costs) setCosts(costFormOf(src.costs))
      else setPricing('final')
      setRepoolTitle(src.title ?? null)
      setForm(f => ({
        ...f,
        title: src.title ?? '',
        description: src.description ?? '',
        image_url: src.image_url ?? '',
        supplier_link: src.supplier_link ?? '',
        unit_bulk_price: src.unit_bulk_price != null ? String(src.unit_bulk_price) : '',
        moq_units: src.moq_units != null ? String(src.moq_units) : '',
      }))
    })()
  }, [repoolId])

  function set(field: string, value: string) {
    setForm(f => ({ ...f, [field]: value }))
  }

  // Somebody asked for this one on the requests page.
  useEffect(() => {
    if (!requestId) return
    void db.from('product_requests').select('*').eq('id', requestId).maybeSingle().then(({ data }) => {
      if (!data) return
      const r = data as unknown as ProductRequest
      setForm(f => ({ ...f, title: r.title, supplier_link: r.link, image_url: r.image_url ?? '' }))
    })
  }, [requestId])

  async function uploadPhoto(file: File | undefined) {
    if (!file) return
    setUploading(true)
    try {
      set('image_url', await uploadToStorage(file))
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Could not upload that photo')
    } finally {
      setUploading(false)
    }
  }

  async function addPhotos(files: File[]) {
    setUploading(true)
    try {
      for (const file of files.slice(0, MAX_IMAGES - images.length)) {
        const src = await uploadToStorage(file)
        setImages(list => [...list, src])
      }
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Could not upload that photo')
    } finally {
      setUploading(false)
    }
  }

  function fillFrom(p: LinkedProduct) {
    setForm(f => ({
      ...f, supplier_link: p.link, title: p.title || f.title, image_url: p.image ?? f.image_url,
      moq_units: p.min_order ? String(Math.max(2, p.min_order)) : f.moq_units,
    }))
    // Another product's details mustn't stay behind, even if this page has none.
    setDetails(detailsText(p.details))
    setImages(p.images)
    setTiers(p.tiers)
    setMinOrder(p.min_order)
    // An old price must not stay beside a new product.
    setCosts(c => ({ ...c, unit_price: p.price ? String(p.price) : '', currency: p.currency ?? c.currency }))
  }

  /** Suppliers charge less for more, so the price follows unless it was typed in. */
  function setUnits(value: string) {
    set('moq_units', value)
    if (tiers.length && Number(value) > 0 && tiers.some(t => String(t.price) === costs.unit_price)) {
      setCosts(c => ({ ...c, unit_price: String(tierFor(tiers, Number(value)).price) }))
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!profile) return
    if (!agreedToTerms) {
      toast.error('Please agree to the organizer responsibilities')
      return
    }

    setLoading(true)
    setProblem('')
    try {
      const base = {
        organizer_id: profile.id,
        pool_type: 'product',
        title: form.title.trim(),
        description: form.description.trim(),
        image_url: form.image_url.trim() || null,
        deadline: new Date(form.deadline).toISOString(),
        status: 'pending_approval',
      }

      const breakdown = pricing === 'costs' ? costsFrom(costs, form.moq_units) : null
      if (pricing === 'costs' && !breakdown) throw new Error('Check the costs. One of the numbers is missing.')
      const unitPrice = breakdown ? landed(breakdown).each : parseFloat(form.unit_bulk_price)
      const moq = parseInt(form.moq_units)
      if (isNaN(unitPrice) || isNaN(moq)) throw new Error('Enter valid unit price and MOQ')
      const extras = {
        supplier_link: form.supplier_link.trim() || null,
        unit_bulk_price: unitPrice,
        moq_units: moq,
        price_per_participant: parseFloat((unitPrice).toFixed(2)),
        costs: breakdown,
        options: optionsFrom(options),
        details: detailsFrom(details),
        images,
        request_id: requestId,
      }

      const { data, error } = await db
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
          await db.from('share_events').insert({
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
      setProblem(err instanceof Error ? err.message : 'Failed to create pool')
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
    <div className="mx-auto w-full max-w-[1920px] px-4 py-6 space-y-6 lg:px-7">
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
            As pool organizer, you are responsible for negotiating with the supplier, confirming the purchase once the pool fills, and updating participants on delivery/fulfillment.
            Organizers who fail to fulfill pools will have their trust score reduced and may be suspended.
          </p>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="space-y-6 lg:grid lg:grid-cols-2 lg:items-start lg:gap-5 lg:space-y-0 min-[100rem]:grid-cols-3">
        <div className="space-y-2 lg:col-span-full lg:max-w-[760px]">
          <Label htmlFor="supplier_link" className="text-base font-semibold">Start from a link</Label>
          <PasteLink id="supplier_link" value={form.supplier_link} onChange={v => set('supplier_link', v)} onRead={fillFrom} />
        </div>

        <div className="min-w-0 space-y-5 min-[100rem]:contents">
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
                placeholder="Describe the item, why this is a good deal, how delivery will work..."
                value={form.description}
                onChange={e => set('description', e.target.value)}
                rows={4}
                required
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

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Photos and details</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="image_url">Picture (optional)</Label>
              <div className="flex gap-2">
                <Input id="image_url" placeholder="Paste a picture's address" value={form.image_url} onChange={e => set('image_url', e.target.value)} />
                <Button asChild variant="secondary" className="shrink-0">
                  <label className="cursor-pointer has-focus-visible:outline-3 has-focus-visible:outline-ring">
                    {uploading ? 'Uploading…' : 'Upload a photo'}
                    <input type="file" accept="image/*" className="sr-only" disabled={uploading} onChange={e => { void uploadPhoto(e.target.files?.[0]); e.target.value = '' }} />
                  </label>
                </Button>
              </div>
              {/^(https:\/\/|\/api\/files\/)\S+$/.test(form.image_url) && <span className="relative block h-44 overflow-hidden rounded-[20px]"><Photo src={form.image_url} alt="Pool picture" /></span>}
            </div>
            <div className="space-y-1.5">
              <p className="text-sm font-medium">More photos (optional)</p>
              {images.length > 0 && (
                <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                  {images.map((src, i) => (
                    <li key={src} className="relative aspect-square overflow-hidden rounded-[20px] bg-muted">
                      <img src={src} alt={`Extra photo ${i + 1}`} className="size-full object-cover" />
                      <RoundButton icon="close" label={`Remove photo ${i + 1}`} tone="glass" className="absolute top-1.5 right-1.5" onClick={() => setImages(list => list.filter(s => s !== src))} />
                    </li>
                  ))}
                </ul>
              )}
              {images.length < MAX_IMAGES && (
                <Button asChild variant="secondary">
                  <label className="cursor-pointer has-focus-visible:outline-3 has-focus-visible:outline-ring">
                    {uploading ? 'Uploading…' : 'Add photos'}
                    <input type="file" accept="image/*" multiple className="sr-only" disabled={uploading} onChange={e => { void addPhotos(Array.from(e.target.files ?? [])); e.target.value = '' }} />
                  </label>
                </Button>
              )}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="details">Size, material and other details (optional)</Label>
              <Textarea id="details" rows={6} placeholder={'Material: Stainless steel\nCapacity: 40oz\nSize: 34 × 16 cm'} value={details} onChange={e => setDetails(e.target.value)} />
              <p className="text-xs text-muted-foreground">One on each line. A supplier's link fills these in, so remove anything that isn't right.</p>
            </div>
          </CardContent>
        </Card>
        </div>

        <div className="min-w-0 space-y-5">
        {/* Product details */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2">
              <Package className="size-4 text-primary" />
              Order and price
            </CardTitle>
            <CardDescription>
              How many you need to order, and what one costs once it's in Ghana.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="moq_units">Units to order (the pool fills at this number) *</Label>
              <Input id="moq_units" type="number" min="2" placeholder="e.g. 50" value={form.moq_units} onChange={e => setUnits(e.target.value)} required />
              {minOrder !== null && Number(form.moq_units) > 0 && Number(form.moq_units) < minOrder && (
                <p className="text-[15px] font-medium">The supplier's page says at least {minOrder}.</p>
              )}
            </div>
            <Segmented
              label="How to set the price" value={pricing} onChange={setPricing}
              options={[{ value: 'costs', label: 'Work out the price' }, { value: 'final', label: 'I know the price' }]}
            />
            {pricing === 'costs' ? <PriceCalculator form={costs} onChange={setCosts} units={form.moq_units} tiers={tiers} /> : (
              <div className="space-y-1.5">
                <Label htmlFor="unit_bulk_price">Price for one (GHS) *</Label>
                <Input id="unit_bulk_price" type="number" min="0" step="0.01" placeholder="0.00" value={form.unit_bulk_price} onChange={e => set('unit_bulk_price', e.target.value)} required />
                <p className="text-[13px] text-muted-foreground">Include freight, duty and delivery to Ghana. You can't ask for more later.</p>
              </div>
            )}
            <Separator />
            <div className="space-y-2">
              <p className="text-sm font-medium">Colours and sizes (optional)</p>
              <OptionsEditor rows={options} onChange={setOptions} />
            </div>
          </CardContent>
        </Card>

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

        <FormProblem>{problem}</FormProblem>
        <Button type="submit" size="lg" className="w-full" disabled={loading || !agreedToTerms}>
          {loading ? 'Submitting...' : 'Submit Pool for Review'}
        </Button>
        </div>
      </form>
    </div>
  )
}
