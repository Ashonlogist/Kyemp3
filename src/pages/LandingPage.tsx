import { useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { db } from '@/lib/db'
import type { Pool } from '@/types'
import { ghs, isJoinable, poolFill, poolPrice, usualPrice, withPoolStats } from '@/lib/pools'
import { Wordmark } from '@/components/Logo'
import { Icon, Money, Photo, PoolTile, Ring } from '@/components/kit'
import { JoinedScreen, PickupScreen } from '@/components/checkout'
import UserAvatar, { AvatarStack } from '@/components/UserAvatar'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

const WRAP = 'mx-auto w-full max-w-[1360px] px-4 lg:px-10'
const H2 = 'text-[clamp(38px,4.8vw,66px)] leading-none font-medium tracking-[-0.023em] text-balance'

const EXAMPLES = [
  { name: 'Lounge chair', own: 1680, pool: 1150, size: 50, img: '/img/chair.jpg' },
  { name: 'Knit runners', own: 620, pool: 380, size: 20, img: '/img/runners.jpg' },
  { name: 'Chronograph', own: 980, pool: 640, size: 25, img: '/img/chronograph.jpg' },
  { name: 'Drinks fridge', own: 8750, pool: 6900, size: 8, img: '/img/fridge.jpg' },
  { name: 'Velvet sofa', own: 6100, pool: 4200, size: 10, img: '/img/sofa.jpg' },
]

const KINDS = [
  { title: 'Products', body: 'Anything with a minimum order, from sneakers to a shop fridge.', note: 'You pay per unit and collect yours when it lands.' },
  { title: 'Services', body: 'A clinic, a driving school or a course that lowers its price for a full group.', note: 'You see the normal price next to the group price.' },
  { title: 'Investments', body: 'Reach the minimum on something like a treasury bill together.', note: "Returns aren't guaranteed, and this isn't financial advice." },
]

const MONEY = [
  { title: 'You join', body: "Paystack takes the payment and holds it in escrow. The organizer can see your spot is paid, and can't touch the money." },
  { title: 'It fills', body: 'The order goes to the supplier. Only then is the money released.' },
  { title: "It doesn't", body: 'The price and our fee go back to the MoMo or card you paid with. Paystack keeps its 1.95% charge.' },
]

const TRUST = [
  { title: 'Every pool is checked first', body: 'An admin approves it before anyone can pay.' },
  { title: 'Badges mean ID was checked', body: 'Verified people have sent us an ID and a selfie.' },
  { title: 'No hidden mark-ups', body: 'If an organizer takes a commission, it has to be on the pool page.' },
  { title: '48 hours to report damage', body: 'Send photos. If the claim holds up, you get a replacement, a repair or a refund.' },
]

const QUESTIONS = [
  { q: 'What does it cost?', a: "The pool price, our 3% fee and Paystack's 1.95% charge. You see all three before you pay. Delivery is extra if you want it. Imported goods can carry customs charges, and those are itemised on your record." },
  { q: 'When do refunds arrive?', a: 'We start them within 10 business days of a pool closing. Your bank or network can take up to 14 more days to show the money.' },
  { q: 'Can I change my mind?', a: "Once a pool fills and the order goes in, you're committed. You can still cancel if the product, price or delivery terms change without your agreement." },
  { q: 'How do I get my order?', a: "Collect it with the code in your app, or pay for delivery when it's ready." },
  { q: 'Who can use Kyempɛ?', a: "Anyone 18 or over. It's built for people living in Ghana, and prices are in cedis." },
]

const START = [
  { title: 'List the deal', body: 'Price, minimum order, photos and a deadline.' },
  { title: 'Get approved', body: 'We check it before it goes live.' },
  { title: 'Fill it', body: 'Share the link in your chats and groups.' },
  { title: 'Get paid', body: 'To your bank or MoMo, once the order is placed.' },
]

export default function LandingPage() {
  const [pools, setPools] = useState<Pool[] | null>(null)

  useEffect(() => {
    let cancelled = false
    void db.from('pools').select('*').eq('status', 'open').gt('deadline', new Date().toISOString())
      .order('deadline').limit(30)
      .then(async ({ data }) => {
        const open = (await withPoolStats((data ?? []) as Pool[])).filter(p => isJoinable(p) && poolFill(p).left > 0)
        // Pools with a photo lead, then whichever is closest to filling.
        open.sort((a, b) => Number(!!b.image_url) - Number(!!a.image_url) || poolFill(b).pct - poolFill(a).pct)
        if (!cancelled) setPools(open)
      })
    return () => { cancelled = true }
  }, [])

  const featured = pools?.[0]

  return (
    <div className="bg-white text-ink">
      <Hero featured={featured} />
      <HowItWorks />
      <div className={WRAP}>
        <Savings />

        <section id="open" className="reveal scroll-mt-6 pt-24">
          <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
            <h2 className={H2}>Open right now</h2>
            <Link to="/pools" className="rounded-full bg-[#F3F3F1] px-[22px] py-[13px] font-medium hover:bg-[#ECECE9]">All pools</Link>
          </div>
          {pools?.length === 0 ? (
            <div className="rounded-[36px] bg-[#F3F3F1] px-6 py-16 text-center">
              <p className="text-2xl font-medium tracking-[-0.015em]">No pools are open today</p>
              <p className="mt-2 mb-6 text-[17px] text-[#55555A]">Have a supplier with a minimum order? Yours could be the first.</p>
              <Button asChild size="lg" className="bg-ink text-white hover:bg-ink/85"><Link to="/auth">Start a pool</Link></Button>
            </div>
          ) : (
            <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-12">
              {(pools?.slice(0, 5) ?? [null, null, null]).map((pool, i) => {
                const size = cn('h-[400px] rounded-[32px]', i < 3 ? 'lg:h-[500px] lg:col-span-4' : i === 3 ? 'lg:col-span-7' : 'lg:col-span-5')
                return pool
                  ? <PoolTile key={pool.id} pool={pool} layout="row" className={size} />
                  : <div key={i} className={cn('animate-pulse bg-[#F3F3F1]', size)} />
              })}
            </div>
          )}
        </section>

        <section className="reveal pt-24">
          <h2 className={cn(H2, 'mb-[52px] max-w-[760px]')}>Pool for more than products</h2>
          <div className="grid gap-x-8 gap-y-10 md:grid-cols-3">
            {KINDS.map(k => (
              <div key={k.title} className="flex flex-col gap-3.5 border-t border-ink pt-[22px]">
                <h3 className="text-[34px] leading-[1.05] font-medium tracking-[-0.019em]">{k.title}</h3>
                <p className="text-[17px] text-[#4A4A4E]">{k.body}</p>
                <p className="text-[15px] text-[#66666A]">{k.note}</p>
              </div>
            ))}
          </div>
        </section>

        <section id="money" className="reveal grid scroll-mt-6 items-center gap-x-[72px] gap-y-12 pt-24 lg:grid-cols-2">
          <div>
            <h2 className={H2}>Your money waits until everyone's in.</h2>
            <Points items={MONEY} />
          </div>
          <div className="relative h-[540px] overflow-hidden rounded-[36px]">
            <Photo src="/img/chair.jpg" className="object-[center_40%]" />
            <div className="glass-photo absolute inset-x-5 bottom-5 rounded-[26px] p-[22px]">
              <div className="flex justify-between gap-3 text-[15px]"><span>Held in escrow</span><span>41 of 50</span></div>
              <div className="mt-3.5 mb-[18px]"><Money amount={47150} className="text-[clamp(40px,10vw,54px)]" /></div>
              <div className="h-1.5 rounded-full bg-white/28"><div className="h-full w-[82%] rounded-full bg-white" /></div>
            </div>
          </div>
        </section>

        <section className="reveal grid items-center gap-x-[72px] gap-y-12 pt-24 lg:grid-cols-2">
          <div className="relative flex min-h-[540px] items-end overflow-hidden rounded-[36px] max-lg:order-last">
            <Photo src="/img/shades.jpg" className="object-bottom" />
            <div className="relative m-5 flex-1 rounded-[28px] bg-white p-[22px]">
              <div className="flex items-center gap-3.5">
                <UserAvatar display_name="Ama Boateng" className="size-14" />
                <div className="flex-1">
                  <div className="text-[19px] font-semibold tracking-[-0.008em]">Ama Boateng</div>
                  <div className="text-[#66666A]">Example organizer</div>
                </div>
                <div className="text-[46px] leading-none tracking-[-0.017em]">4.8</div>
              </div>
              <p className="mt-[18px] border-t border-[#E6E6E2] pt-4 text-[#4A4A4E]">Trust score, averaged from the ratings buyers leave after each pool.</p>
            </div>
          </div>
          <div>
            <h2 className={H2}>Know who you're buying with.</h2>
            <Points items={TRUST} />
          </div>
        </section>

        <section id="markets" className="reveal relative mt-24 flex min-h-[500px] scroll-mt-6 overflow-hidden rounded-[36px]">
          <Photo src="/img/market-radio.jpg" className="object-[78%_center]" />
          <div className="relative flex flex-col justify-between gap-10 p-7 lg:p-14">
            <h2 className={cn(H2, 'max-w-[460px]')}>Get in on the next shipment.</h2>
            <div>
              <p className="mb-[22px] max-w-[340px] text-lg">In a market, one person is bringing in a list of things. Add yours before it closes, and freight is split by the size of each order.</p>
              <Button asChild size="lg" className="bg-ink text-white hover:bg-ink/85"><Link to="/markets">Browse markets</Link></Button>
            </div>
          </div>
        </section>

        <section id="questions" className="reveal grid scroll-mt-6 gap-x-[72px] gap-y-10 py-24 lg:grid-cols-[1fr_2fr]">
          <h2 className={H2}>Before you join</h2>
          <div className="border-b border-[#DEDEDA]">
            {QUESTIONS.map((x, i) => (
              <details key={x.q} open={i === 0} className="group border-t border-[#DEDEDA]">
                <summary className="flex list-none items-center justify-between gap-5 py-[22px] text-[21px] font-medium tracking-[-0.011em]">
                  {x.q}<Icon name="plus" className="size-[22px] transition-transform group-open:rotate-45" />
                </summary>
                <p className="max-w-[668px] pr-12 pb-[26px] text-[17px] text-[#55555A]">{x.a}</p>
              </details>
            ))}
          </div>
        </section>
      </div>

      <section id="start" className="bg-brand">
        <div className={cn(WRAP, 'pt-20 pb-[60px]')}>
          <div className="flex flex-wrap items-end justify-between gap-8">
            <h2 className="text-[clamp(48px,8.2vw,118px)] leading-[.94] font-medium tracking-[-0.025em]">Got a supplier?<br />Start a pool.</h2>
            <Button asChild size="lg" className="bg-ink text-white hover:bg-ink/85"><Link to="/auth">Start a pool</Link></Button>
          </div>
          <ol className="mt-14 grid gap-x-6 gap-y-7 sm:grid-cols-2 lg:grid-cols-4">
            {START.map(s => (
              <li key={s.title} className="border-t border-ink/35 pt-4">
                <span className="text-[19px] font-medium tracking-[-0.008em]">{s.title}</span>
                <p className="mt-1">{s.body}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <footer className="bg-ink text-white">
        <div className={cn(WRAP, 'pt-14 pb-10')}>
          <div className="mb-10 flex flex-wrap justify-between gap-x-12 gap-y-5 text-[#B4B4BA]">
            <span>Group buying for Ghana</span>
            <nav aria-label="Footer" className="flex flex-wrap gap-x-7 gap-y-2 text-white">
              <Link to="/pools">Pools</Link>
              <Link to="/markets">Markets</Link>
              <a href="#questions">Questions</a>
              <Link to="/terms">Terms</Link>
            </nav>
          </div>
          <Wordmark className="w-full" />
        </div>
      </footer>
    </div>
  )
}

function Hero({ featured }: { featured?: Pool }) {
  const nav = [['#how', 'How it works'], ['#open', 'Pools'], ['#markets', 'Markets'], ['#questions', 'Questions']]
  const usual = featured && usualPrice(featured)
  const fill = featured && poolFill(featured)
  return (
    <section className="relative flex min-h-[max(720px,100svh)] flex-col overflow-hidden bg-black text-white lg:min-h-[960px]">
      <img src="/img/hero-chairs.jpg" alt="Rows of dark chairs with a single orange chair lit up" className="absolute inset-x-0 bottom-0 h-[90%] w-full object-cover object-[88%_100%]" />
      <div className="absolute inset-y-0 left-0 w-3/5 bg-linear-to-r from-black/62 to-transparent" />
      <div className="absolute inset-x-0 top-0 h-[560px] bg-[linear-gradient(#000_18%,rgba(0,0,0,.7)_55%,rgba(0,0,0,0))]" />
      <div className={cn(WRAP, 'relative flex flex-1 flex-col px-5 pt-[26px]')}>
        <header className="flex items-center justify-between gap-4">
          <Wordmark className="h-[25px]" />
          <nav aria-label="Main" className="glass-photo hidden gap-1 rounded-full p-[5px] lg:flex">
            {nav.map(([href, label]) => <a key={href} href={href} className="rounded-full px-[18px] py-[9px] text-[15px] font-medium hover:bg-white/12">{label}</a>)}
          </nav>
          <div className="flex items-center gap-1 sm:gap-2">
            <Link to="/auth" className="rounded-full px-3 py-3 text-[15px] font-medium sm:px-4">Sign in</Link>
            <a href="#start" className="flex min-h-[46px] items-center rounded-full bg-white px-[22px] text-[15px] font-medium text-ink hover:bg-white/90">Start a pool</a>
          </div>
        </header>
        <h1 className="mt-[76px] text-[clamp(52px,8.2vw,118px)] leading-[.94] font-medium tracking-[-0.025em]">Buy one at the<br />price of fifty.</h1>
        <p className="mt-[30px] max-w-[430px] text-[19px] text-[#D4D5DA]">Kyempɛ fills group orders for people in Ghana. Join one, pay with MoMo or card, and get the bulk price on a single item.</p>
        <div className="mt-auto flex flex-wrap items-end justify-between gap-5 pt-12 pb-7">
          <Link to="/pools" className="group flex gap-1.5 text-[17px] font-medium text-ink">
            <span className="flex min-h-[58px] items-center rounded-full bg-white px-[34px] transition-colors group-hover:bg-white/90">See open pools</span>
            <span className="flex size-[58px] items-center justify-center rounded-full bg-white transition-colors group-hover:bg-white/90"><Icon name="arrow" /></span>
          </Link>
          {featured && fill && (
            <Link to={`/pools/${featured.id}`} className="glass-photo flex max-w-full items-end justify-between gap-6 rounded-[28px] px-5 py-[18px] hover:bg-black/55">
              <span className="flex min-w-0 flex-col gap-2">
                <span className="max-w-[230px] truncate text-[15px] text-[#E4E4E8]">{featured.title}</span>
                <Money amount={poolPrice(featured)} className="text-[34px]" />
              </span>
              <span className="flex flex-col items-end gap-2">
                {usual && <s className="text-[15px] text-[#E4E4E8]">{ghs(usual)}</s>}
                <span className="flex items-center gap-2 font-medium whitespace-nowrap">
                  <Ring pct={fill.pct} className="size-[22px]" />
                  {fill.money ? `${Math.round(fill.pct)}% raised` : `${fill.filled} of ${fill.total} in`}
                </span>
              </span>
            </Link>
          )}
        </div>
        <ul className="flex flex-wrap justify-between gap-x-8 gap-y-2 border-t border-white/20 pt-5 pb-6 text-[#E4E4E8]">
          <li>Money held in escrow</li>
          <li>Refunds if a pool doesn't fill</li>
          <li>MTN, Telecel, AirtelTigo and cards</li>
          <li>Pick up, or have it delivered</li>
        </ul>
      </div>
    </section>
  )
}

function Points({ items }: { items: { title: string; body: string }[] }) {
  return (
    <div className="mt-10">
      {items.map(x => (
        <div key={x.title} className="border-t border-[#DEDEDA] py-5">
          <h3 className="mb-1 text-[19px] font-medium tracking-[-0.008em]">{x.title}</h3>
          <p className="text-[17px] text-[#55555A]">{x.body}</p>
        </div>
      ))}
    </div>
  )
}

function Savings() {
  const [k, setK] = useState(0)
  const x = EXAMPLES[k]
  return (
    <section className="reveal pt-24">
      <h2 className={cn(H2, 'mb-11')}>See what a group saves you</h2>
      <div className="grid gap-3.5 lg:grid-cols-[1fr_1.15fr]">
        <div className="relative h-[340px] overflow-hidden rounded-[36px] lg:h-[540px]">
          <Photo src={x.img} alt={x.name} className="object-[center_58%]" />
        </div>
        <div className="flex min-w-0 flex-col justify-between gap-9 rounded-[36px] bg-[#F3F3F1] p-[22px] lg:p-10">
          <div role="group" aria-label="Choose an example" className="flex flex-wrap gap-1.5">
            {EXAMPLES.map((e, i) => (
              <button key={e.name} type="button" aria-pressed={i === k} onClick={() => setK(i)} className={cn('min-h-[46px] rounded-full px-[19px] font-medium transition-colors', i === k ? 'bg-ink text-white' : 'bg-white hover:bg-[#ECECE9]')}>
                {e.name}
              </button>
            ))}
          </div>
          <div aria-live="polite">
            <div className="text-lg text-[#55555A]">You keep</div>
            <div className="mt-2 text-[clamp(64px,8vw,116px)] leading-none tracking-[-0.021em] whitespace-nowrap">
              <span className="mr-[.25em] text-[.36em] font-medium tracking-[-0.004em]">GHS</span>{(x.own - x.pool).toLocaleString('en-US')}
            </div>
          </div>
          <div className="flex flex-col gap-5">
            <div>
              <div className="mb-2 flex justify-between text-[17px]"><span>On your own</span><span>{ghs(x.own)}</span></div>
              <div className="hatch h-[18px] rounded-[9px]" />
            </div>
            <div>
              <div className="mb-2 flex justify-between text-[17px] font-medium"><span>With {x.size - 1} others</span><span>{ghs(x.pool)}</span></div>
              <div className="h-[18px] rounded-[9px] bg-linear-to-r from-brand to-[#FF8A63] transition-[width] duration-500" style={{ width: `${(x.pool / x.own) * 100}%` }} />
            </div>
            <p className="text-[15px] text-[#66666A]">Example prices. Every pool shows its own.</p>
          </div>
        </div>
      </div>
    </section>
  )
}

const CHAIR = { src: '/img/chair.jpg', kind: 'product' as const }

function HowItWorks() {
  const steps: { title: string; body: string; screen: ReactNode }[] = [
    { title: 'Find a pool', body: "See the price, who's organizing, how many spots are left and when it closes.", screen: <PoolPreview /> },
    { title: 'Pay for your spot', body: 'Mobile money or card. Your spot is locked once the payment clears.', screen: <PayPreview /> },
    { title: 'Watch it fill', body: 'Share it with people who want the same thing. The faster it fills, the sooner it ships.', screen: <JoinedScreen embedded picture={CHAIR} filled="42" total="50" after="8 spots to go" pct={84} doneTo="/" /> },
    {
      title: 'Collect it', body: 'Show your six-character code at the pickup point, or pay for delivery to your door.',
      screen: <PickupScreen embedded picture={CHAIR} code="K7M4XR" title="Velvet lounge chair" units="1 unit" backTo="/" action={<Button size="xl" variant="glass" className="mt-2.5 w-full">Ask about delivery instead</Button>} />,
    },
  ]
  return (
    <section id="how" className="bg-ink text-white">
      <div className={cn(WRAP, 'pt-24 pb-20')}>
        <div className="mb-16 flex flex-wrap items-end justify-between gap-x-12 gap-y-5">
          <h2 className={cn(H2, 'max-w-[720px]')}>Suppliers discount fifty. So fifty people order together.</h2>
          <p className="max-w-[380px] text-lg text-[#C6C6CB]">Most suppliers set a minimum order for their best price. A pool gets you there without buying the whole carton.</p>
        </div>
        <ol className="grid gap-x-6 gap-y-14 sm:grid-cols-2 xl:grid-cols-4">
          {steps.map(s => (
            <li key={s.title} className="flex min-w-0 flex-col gap-6">
              <div aria-hidden="true" inert className="h-[599px] w-[277px] self-center overflow-hidden rounded-[42px] bg-white text-ink ring-[7px] ring-[#26262A]">
                <div className="h-[844px] w-[390px] origin-top-left scale-[.71]">{s.screen}</div>
              </div>
              <div className="px-1">
                <h3 className="mb-1.5 text-[22px] font-medium tracking-[-0.013em]">{s.title}</h3>
                <p className="text-[#B4B4BA]">{s.body}</p>
              </div>
            </li>
          ))}
        </ol>
      </div>
    </section>
  )
}

const BUYERS = ['Kofi Mensah', 'Efua Owusu', 'Yaw Darko', 'Adwoa Sarpong'].map(n => ({ id: n, display_name: n }))

function PoolPreview() {
  return (
    <div className="relative h-full bg-white">
      <div className="relative h-[440px]"><Photo src={CHAIR.src} /></div>
      <div className="relative -mt-[38px] rounded-t-[38px] bg-white px-5 pt-[26px]">
        <div className="text-2xl font-medium tracking-[-0.015em]">Velvet lounge chair</div>
        <div className="mt-3 flex items-baseline gap-3"><Money amount={1150} className="text-[60px]" /></div>
        <div className="mt-6 rounded-[30px] bg-[#F3F3F1] p-5">
          <div className="flex items-end justify-between"><span className="text-[52px] leading-[.9] tracking-[-0.021em]">41<span className="text-[#66666A]">/50</span></span><span className="text-[15px]">9 spots left</span></div>
          <div className="my-[18px] h-2 rounded-full bg-[#DDDDD9]"><div className="h-full w-[82%] rounded-full bg-ink" /></div>
          <AvatarStack people={BUYERS} total={41} ring="ring-[#F3F3F1]" />
        </div>
      </div>
      <div className="absolute inset-x-5 bottom-[22px] flex gap-1.5">
        <span className="flex min-h-[62px] flex-1 items-center justify-center rounded-full bg-ink text-[17px] font-medium text-white">Join for GHS 1,150</span>
        <span className="flex size-[62px] items-center justify-center rounded-full bg-brand"><Icon name="arrow" /></span>
      </div>
    </div>
  )
}

function PayPreview() {
  const row = 'flex min-h-[72px] items-center rounded-3xl bg-[#F3F3F1] px-[18px]'
  return (
    <div className="flex h-full flex-col bg-white px-4 pt-[18px] pb-5">
      <div className="flex items-center justify-between font-medium">
        <span className="flex size-[46px] items-center justify-center rounded-full bg-[#F3F3F1]"><Icon name="back" /></span>
        Velvet lounge chair
        <span className="relative size-[46px] overflow-hidden rounded-full"><Photo src={CHAIR.src} /></span>
      </div>
      <div className="pt-[46px] pb-[30px] text-center">
        <div className="mb-3.5 text-[#66666A]">You pay</div>
        <div className="text-[76px] leading-none tracking-[-0.023em]"><span className="mr-2 text-[28px] font-medium">GHS</span>1,208<span className="text-[#66666A]">.06</span></div>
        <div className="mt-7 inline-flex items-center gap-1.5 rounded-full bg-[#F3F3F1] p-1 font-medium">
          <span className="flex size-[46px] items-center justify-center rounded-full bg-white"><Icon name="minus" /></span>
          <span className="min-w-[76px]">1 unit</span>
          <span className="flex size-[46px] items-center justify-center rounded-full bg-white"><Icon name="plus" /></span>
        </div>
      </div>
      <div className="flex flex-col gap-2">
        <div className={cn(row, 'justify-between shadow-[inset_0_0_0_1.5px_#0C0C0D]')}>
          <span><span className="block text-[17px] font-medium">Mobile money</span><span className="text-[15px] text-[#66666A]">MTN, Telecel, AirtelTigo</span></span>
          <span className="size-[22px] rounded-full border-[7px] border-ink" />
        </div>
        <div className={cn(row, 'gap-3 text-2xl')}><Icon name="phone" className="size-[22px]" />0244 000 000</div>
        <div className={cn(row, 'justify-between')}>
          <span><span className="block text-[17px] font-medium">Card</span><span className="text-[15px] text-[#66666A]">Visa or Mastercard</span></span>
          <span className="size-[22px] rounded-full border-[1.5px] border-[#8A8A8E]" />
        </div>
      </div>
      <span className="mt-auto flex min-h-[62px] items-center justify-center rounded-full bg-ink text-[17px] font-medium text-white">Pay GHS 1,208.06</span>
    </div>
  )
}
