import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '@/contexts/AuthContext'
import { firstName } from '@/lib/pools'
import { Icon, Photo } from '@/components/kit'
import { PoolFills, PriceDrops } from '@/components/WelcomeScenes'
import { Wordmark } from '@/components/Logo'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

const TITLE = 'mt-[min(40px,4.5dvh)] text-[clamp(32px,min(11vw,6.4dvh),56px)] leading-[.96] font-medium tracking-[-0.026em] text-balance'
const BODY = 'mt-3.5 text-[19px] leading-snug text-white/90 text-pretty [@media(max-height:660px)]:text-[17px]'

/**
 * What new members see once, right after joining. The scenes play by
 * themselves: all anyone has to do is swipe, or skip.
 */
export default function WelcomePage() {
  const { profile } = useAuth()
  const track = useRef<HTMLDivElement>(null)
  const [at, setAt] = useState(0)
  const canStart = profile?.role === 'admin' || profile?.kyc_status === 'verified'

  const screens: { name: string; look: string; img?: string; focus?: string; content: ReactNode }[] = [
    {
      name: 'price', look: 'bg-ink',
      content: (
        <>
          <PriceDrops playing={at === 0} />
          <h1 className={TITLE}>{profile ? `Welcome to Kyempɛ, ${firstName(profile.display_name, 'friend')}.` : 'Welcome to Kyempɛ.'}</h1>
          <p className={BODY}>Order together, and everyone pays the bulk price.</p>
        </>
      ),
    },
    {
      name: 'pool', look: 'bg-[#0C3F83]',
      content: (
        <>
          <PoolFills playing={at === 1} />
          <h2 className={TITLE}>No full pool, no order.</h2>
          <p className={BODY}>If it doesn't fill, you get the price and our fee back. Only Paystack's charge is kept.</p>
        </>
      ),
    },
    {
      name: 'start', look: 'bg-ink', img: '/img/chair.jpg', focus: 'object-[center_40%]',
      content: (
        <>
          <h2 className={cn(TITLE, 'mt-0')}>What first?</h2>
          <div className="mt-7 space-y-2.5">
            <Choice to="/pools" title="See what's open" body="Find something and join in." />
            <Choice to="/requests" title="Ask for a product" body="Paste a link to what you want." />
            <Choice to={!profile ? '/auth' : canStart ? '/pools/new' : '/verify'} title="Start a pool" body={canStart ? 'Bring a deal and fill it.' : 'We check your ID first.'} />
          </div>
        </>
      ),
    },
  ]
  const last = at === screens.length - 1

  function go(to: number) {
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    track.current?.scrollTo({ left: to * track.current.clientWidth, behavior: calm ? 'instant' : 'smooth' })
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') go(Math.min(at + 1, screens.length - 1))
      if (e.key === 'ArrowLeft') go(Math.max(at - 1, 0))
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [at, screens.length])

  return (
    <div className="fixed inset-0 z-50 bg-ink text-white">
      <div
        ref={track} onScroll={e => setAt(Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth))}
        className="no-scrollbar flex h-full snap-x snap-mandatory overflow-x-auto overflow-y-hidden overscroll-x-contain"
      >
        {screens.map((s, i) => (
          <section key={s.name} aria-label={`${i + 1} of ${screens.length}`} inert={i !== at} className={cn('relative h-full w-full shrink-0 snap-center snap-always overflow-hidden', s.look)}>
            {s.img && <><Photo src={s.img} className={s.focus} /><span className="absolute inset-0 bg-gradient-to-t from-black from-5% via-black/60 via-45% to-transparent to-85%" /></>}
            <div className="relative mx-auto flex h-full max-w-[520px] flex-col overflow-y-auto px-6 pt-20 pb-[calc(112px+env(safe-area-inset-bottom))]">
              <div className="mt-auto">{s.content}</div>
            </div>
          </section>
        ))}
      </div>

      <div className="pointer-events-none absolute inset-x-0 top-0 mx-auto flex max-w-[520px] items-center justify-between px-6 pt-[calc(18px+env(safe-area-inset-top))] *:pointer-events-auto">
        <Wordmark className="h-[24px]" />
        <Link to="/" className="flex min-h-11 items-center px-2 font-medium">{last ? 'Go to home' : 'Skip'}</Link>
      </div>

      <div className="pointer-events-none absolute inset-x-0 bottom-0 mx-auto flex min-h-[62px] max-w-[520px] items-center justify-between px-6 pb-[calc(28px+env(safe-area-inset-bottom))] *:pointer-events-auto">
        <div className="-ml-2 flex">
          {screens.map((s, i) => (
            <button key={s.name} type="button" aria-label={`Screen ${i + 1}`} aria-current={i === at ? 'step' : undefined} onClick={() => go(i)} className="flex h-11 items-center px-1">
              <span className={cn('h-2 rounded-full transition-[width,background-color] duration-300', i === at ? 'w-7 bg-white' : 'w-2 bg-white/45')} />
            </button>
          ))}
        </div>
        {!last && <Button size="xl" variant="white" className="min-w-36" onClick={() => go(at + 1)}>Next</Button>}
      </div>
    </div>
  )
}

function Choice({ to, title, body }: { to: string; title: string; body: string }) {
  return (
    <Link to={to} className="glass-photo flex min-h-[78px] items-center justify-between gap-4 rounded-[26px] px-5 py-3.5 transition-[background-color,scale] duration-200 hover:bg-black/55 active:scale-[.98]">
      <span><span className="block text-xl font-medium">{title}</span><span className="text-white/85">{body}</span></span>
      <Icon name="arrow" className="size-6" />
    </Link>
  )
}
