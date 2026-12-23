import { useRef, useState, type ReactNode } from 'react'
import { Photo, RoundButton } from '@/components/kit'
import type { MediaItem } from '@/components/PoolDescription'
import { cn } from '@/lib/utils'

/** All of a pool's pictures in one place: swipe on a phone, or pick one below on a computer. */
export default function PoolGallery({ title, items: all, children }: { title: string; items: MediaItem[]; children: ReactNode }) {
  const strip = useRef<HTMLDivElement>(null)
  const [active, setActive] = useState(0)
  // Suppliers' pictures sometimes disappear.
  const [broken, setBroken] = useState<string[]>([])
  const items = all.filter(m => !broken.includes(m.src))
  const at = Math.min(active, Math.max(0, items.length - 1))
  const go = (i: number) => strip.current?.scrollTo({ left: i * strip.current.clientWidth, behavior: 'smooth' })

  return (
    <div>
      <div className="relative aspect-square max-h-[62dvh] w-full overflow-hidden bg-muted lg:max-h-none lg:rounded-[32px]">
        {items.length === 0 ? <Photo src={null} /> : (
          <div ref={strip} onScroll={e => setActive(Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth))} className="no-scrollbar flex size-full snap-x snap-mandatory overflow-x-auto">
            {items.map((m, i) => m.type === 'video'
              ? <video key={m.src} src={m.src} controls preload="metadata" className="size-full shrink-0 snap-center bg-black object-contain" />
              : <img key={m.src} src={m.src} alt={i === 0 ? title : `${title}, photo ${i + 1}`} loading={i === 0 ? 'eager' : 'lazy'} onError={() => setBroken(b => [...b, m.src])} className={cn('size-full shrink-0 snap-center', i === 0 ? 'object-cover' : 'object-contain')} />)}
          </div>
        )}
        <div className="pointer-events-none absolute inset-x-[18px] top-[18px] flex justify-between *:pointer-events-auto">{children}</div>
        {items.length > 1 && (
          <>
            <span className="glass-photo absolute right-[18px] bottom-[50px] rounded-full px-3 py-1.5 text-sm font-medium text-white tabular-nums lg:bottom-[18px]">{at + 1} of {items.length}</span>
            <div className="absolute bottom-[18px] left-[18px] hidden gap-2 lg:flex">
              <RoundButton icon="back" label="Previous photo" tone="glass" disabled={at === 0} onClick={() => go(at - 1)} />
              <RoundButton icon="back" label="Next photo" tone="glass" className="rotate-180" disabled={at === items.length - 1} onClick={() => go(at + 1)} />
            </div>
          </>
        )}
      </div>
      {items.length > 1 && (
        <div className="mt-2.5 hidden gap-2 lg:flex">
          {items.map((m, i) => (
            <button key={m.src} type="button" aria-label={`Show photo ${i + 1}`} aria-current={i === at} onClick={() => go(i)} className={cn('relative aspect-square min-w-0 max-w-[84px] flex-1 overflow-hidden rounded-[16px] bg-muted transition-opacity', i === at ? 'ring-2 ring-primary ring-offset-2 ring-offset-background' : 'opacity-65 hover:opacity-100')}>
              {m.type === 'video' ? <span className="text-sm">Video</span> : <img src={m.src} alt="" className="size-full object-cover" />}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
