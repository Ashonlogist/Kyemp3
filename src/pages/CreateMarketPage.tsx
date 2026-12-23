import React, { useEffect, useState } from 'react'
import { useNavigate, Link, useSearchParams } from 'react-router-dom'
import { ArrowLeft, Plus, Trash2, ShieldCheck, Store, Image as ImageIcon, Link2, Users } from 'lucide-react'
import { db } from '@/lib/db'
import { useAuth } from '@/contexts/AuthContext'
import type { Group } from '@/types'
import { Button } from '@/components/ui/button'
import { FormProblem } from '@/components/ui/form-problem'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Separator } from '@/components/ui/separator'
import { addDays, format } from 'date-fns'
import { toast } from 'sonner'

interface ProductRow {
  name: string
  unit_price: string
  image_url: string
  supplier: string
  source_url: string
  min_quantity: string
  max_quantity: string
}

const EMPTY_PRODUCT: ProductRow = { name: '', unit_price: '', image_url: '', supplier: '', source_url: '', min_quantity: '', max_quantity: '' }

export default function CreateMarketPage() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const groupParam = searchParams.get('group')
  const { profile } = useAuth()
  const [groups, setGroups] = useState<Group[]>([])
  const [loading, setLoading] = useState(false)
  const [problem, setProblem] = useState('')
  const [form, setForm] = useState({
    title: '',
    description: '',
    cover_image_url: '',
    close_at: format(addDays(new Date(), 14), 'yyyy-MM-dd'),
    shipping_fee_ghs: '0',
    visibility: 'public' as 'public' | 'private',
    group_id: groupParam ?? '',
  })
  const [products, setProducts] = useState<ProductRow[]>([{ ...EMPTY_PRODUCT }])

  useEffect(() => {
    if (!profile) return
    db
      .from('group_members')
      .select('group:groups(id, name)')
      .eq('user_id', profile.id)
      .then(({ data }) => {
        const list = ((data ?? []) as unknown as { group: Group | null }[])
          .map(r => r.group).filter((g): g is Group => !!g)
        setGroups(list)
        if (groupParam && list.some(g => g.id === groupParam)) {
          setForm(f => ({ ...f, group_id: groupParam }))
        }
      })
  }, [profile, groupParam])

  function set(field: string, value: string) {
    setForm(f => ({ ...f, [field]: value }))
  }

  function setProduct(idx: number, field: keyof ProductRow, value: string) {
    setProducts(prev => prev.map((p, i) => i === idx ? { ...p, [field]: value } : p))
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!profile) return
    setLoading(true)
    setProblem('')
    try {
      const title = form.title.trim()
      const description = form.description.trim()
      if (!title) throw new Error('Enter a market title')
      if (!description) throw new Error('Enter a description')

      const parsed = products.map(p => ({
        name: p.name.trim(),
        unit_price: parseFloat(p.unit_price),
        supplier: p.supplier.trim(),
        source_url: p.source_url.trim() || null,
        image_url: p.image_url.trim() || null,
        min_quantity: p.min_quantity ? parseInt(p.min_quantity) : null,
        max_quantity: p.max_quantity ? parseInt(p.max_quantity) : null,
      }))
      const valid = parsed.filter(p => p.name && !isNaN(p.unit_price) && p.unit_price > 0)
      if (valid.length === 0) throw new Error('Add at least one product with a valid name and unit price')
      for (const p of valid) {
        if (p.min_quantity && p.max_quantity && p.min_quantity > p.max_quantity) {
          throw new Error(`Min quantity exceeds max for "${p.name}"`)
        }
      }

      const { data, error } = await db
        .from('markets')
        .insert({
          creator_id: profile.id,
          title,
          description,
          cover_image_url: form.cover_image_url.trim() || null,
          status: 'open',
          visibility: form.visibility,
          group_id: form.group_id || null,
          close_at: form.close_at ? new Date(form.close_at).toISOString() : null,
          shipping_fee_ghs: isNaN(parseFloat(form.shipping_fee_ghs)) ? 0 : parseFloat(form.shipping_fee_ghs),
        })
        .select('id')
        .single()
      if (error) throw error

      if (valid.length > 0) {
        const { error: prodErr } = await db
          .from('market_products')
          .insert(valid.map(p => ({ market_id: data.id, ...p })))
        if (prodErr) throw prodErr
      }

      toast.success('Market created and opened!')
      navigate(`/markets/${data.id}`)
    } catch (err: unknown) {
      setProblem(err instanceof Error ? err.message : 'Failed to create market')
    } finally {
      setLoading(false)
    }
  }

  if (!profile) {
    return (
      <div className="max-w-xl mx-auto px-4 py-16 text-center space-y-4">
        <h2 className="text-xl font-bold">Sign in to create a market</h2>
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
          Only verified accounts can open group-buy markets.
          Complete KYC verification to unlock this feature.
        </p>
        <Button asChild><Link to="/verify">Verify Your Account</Link></Button>
        <Button variant="outline" asChild><Link to="/markets">Browse Markets</Link></Button>
      </div>
    )
  }

  return (
    <div className="mx-auto w-full max-w-[1920px] px-4 py-6 space-y-6 lg:px-7">
      <Button variant="ghost" size="sm" asChild>
        <Link to="/markets"><ArrowLeft className="size-4" />Back to Markets</Link>
      </Button>

      <div>
        <h1 className="text-2xl font-extrabold tracking-tight flex items-center gap-2">
          <Store className="size-6 text-primary" />Create a Market
        </h1>
        <p className="text-muted-foreground text-sm mt-1">
          List products you want to bulk-buy. Members place orders and pay; you distribute at close.
        </p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-6 lg:grid lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] lg:items-start lg:gap-5 lg:space-y-0">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Market Details</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="title">Market Title *</Label>
              <Input id="title" placeholder="e.g. Bulk bakery supplies — bread flour, sugar" value={form.title} onChange={e => set('title', e.target.value)} required />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="description">Description *</Label>
              <Textarea id="description" placeholder="Describe the market, the deals, and how distribution will work…" rows={4} value={form.description} onChange={e => set('description', e.target.value)} required />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="cover">Cover Image URL (optional)</Label>
              <Input id="cover" type="url" placeholder="https://…" value={form.cover_image_url} onChange={e => set('cover_image_url', e.target.value)} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="close_at">Close Date (optional)</Label>
                <Input id="close_at" type="date" min={format(addDays(new Date(), 1), 'yyyy-MM-dd')} value={form.close_at} onChange={e => set('close_at', e.target.value)} />
                <p className="text-xs text-muted-foreground">Orders auto-close and allocations are computed at this date.</p>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="shipping">Shipping Pool (GHS)</Label>
                <Input id="shipping" type="number" min="0" step="0.01" placeholder="0.00" value={form.shipping_fee_ghs} onChange={e => set('shipping_fee_ghs', e.target.value)} />
                <p className="text-xs text-muted-foreground">Split proportionally across all buyers at close.</p>
              </div>
            </div>

            <Separator />

            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <Label className="text-sm font-semibold">Visibility</Label>
                <div className="flex rounded-lg border border-border overflow-hidden">
                  {(['public', 'private'] as const).map(v => (
                    <button
                      key={v}
                      type="button"
                      onClick={() => setForm(f => ({ ...f, visibility: v }))}
                      className={`px-4 py-1.5 text-xs font-semibold transition-colors ${
                        form.visibility === v ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-muted'
                      }`}
                    >
                      {v === 'public' ? 'Public' : 'Private'}
                    </button>
                  ))}
                </div>
              </div>
              {form.visibility === 'private' && (
                <div className="space-y-1.5">
                  <Label>Restrict to a group (optional)</Label>
                  <select
                    value={form.group_id}
                    onChange={e => set('group_id', e.target.value)}
                    className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                  >
                    <option value="">No group — visible only to you</option>
                    {groups.map(g => (
                      <option key={g.id} value={g.id}>{g.name}</option>
                    ))}
                  </select>
                  <p className="text-xs text-muted-foreground flex items-center gap-1">
                    <Users className="size-3" /> Only group members and you can see a private market.
                  </p>
                </div>
              )}
            </div>
          </CardContent>
        </Card>

        <div className="min-w-0 space-y-5">
        <Card>
          <CardHeader className="flex-row items-center justify-between space-y-0">
            <div>
              <CardTitle className="text-base flex items-center gap-2"><ImageIcon className="size-4 text-primary" />Products</CardTitle>
              <CardDescription className="mt-1">Add the items you're bulk-buying. Members can order any quantity between min and max.</CardDescription>
            </div>
            <Button type="button" size="sm" variant="outline" onClick={() => setProducts(prev => [...prev, { ...EMPTY_PRODUCT }])}>
              <Plus className="size-4" />Add product
            </Button>
          </CardHeader>
          <CardContent className="space-y-4 min-[94rem]:grid min-[94rem]:grid-cols-2 min-[94rem]:gap-4 min-[94rem]:space-y-0">
            {products.map((p, idx) => (
              <div key={idx} className="rounded-xl border border-border/70 p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="font-medium">Product {idx + 1}</span>
                  {products.length > 1 && (
                    <Button type="button" size="icon" variant="ghost" className="size-7 text-muted-foreground hover:text-destructive" onClick={() => setProducts(prev => prev.filter((_, i) => i !== idx))}>
                      <Trash2 className="size-4" />
                    </Button>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5 col-span-2">
                    <Label>Name *</Label>
                    <Input placeholder="e.g. 25kg Baker's flour" value={p.name} onChange={e => setProduct(idx, 'name', e.target.value)} />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Unit price (GHS) *</Label>
                    <Input type="number" min="0" step="0.01" placeholder="0.00" value={p.unit_price} onChange={e => setProduct(idx, 'unit_price', e.target.value)} />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Min quantity</Label>
                    <Input type="number" min="1" placeholder="1" value={p.min_quantity} onChange={e => setProduct(idx, 'min_quantity', e.target.value)} />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Max quantity</Label>
                    <Input type="number" min="1" placeholder="No max" value={p.max_quantity} onChange={e => setProduct(idx, 'max_quantity', e.target.value)} />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Supplier</Label>
                    <Input placeholder="e.g. Allied Foods, Accra" value={p.supplier} onChange={e => setProduct(idx, 'supplier', e.target.value)} />
                  </div>
                  <div className="space-y-1.5 col-span-2">
                    <Label className="flex items-center gap-1"><Link2 className="size-3" />Image URL</Label>
                    <Input type="url" placeholder="https://…" value={p.image_url} onChange={e => setProduct(idx, 'image_url', e.target.value)} />
                  </div>
                  <div className="space-y-1.5 col-span-2">
                    <Label>Source URL (optional)</Label>
                    <Input type="url" placeholder="https://…" value={p.source_url} onChange={e => setProduct(idx, 'source_url', e.target.value)} />
                  </div>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>

        <FormProblem>{problem}</FormProblem>
        <Button type="submit" size="lg" className="w-full" disabled={loading}>
          {loading ? 'Creating…' : 'Open Market'}
        </Button>
        </div>
      </form>
    </div>
  )
}
