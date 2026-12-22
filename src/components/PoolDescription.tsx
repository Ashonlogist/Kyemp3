import { useRef, useState } from 'react'
import { RoundButton } from '@/components/kit'

function linkify(text: string) {
  return text.split(/(\s+)/).map((part, i) =>
    /^https?:\/\/\S+$/i.test(part) ? (
      <a key={i} href={part} target="_blank" rel="noopener noreferrer"
        className="underline underline-offset-2 break-all">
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

export function parseDescription(desc: string): { text: string; media: MediaItem[] } {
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
    <div className="space-y-3">
      <div
        ref={ref}
        onScroll={onScroll}
        className="flex overflow-x-auto snap-x snap-mandatory no-scrollbar rounded-[28px]"
      >
        {items.map((item, i) => (
          <div
            key={i}
            className="shrink-0 w-full snap-center aspect-[4/3] rounded-[28px] overflow-hidden bg-black"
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
        <div className="flex items-center justify-between">
          <RoundButton icon="back" label="Previous photo" disabled={active === 0} onClick={() => scrollTo(active - 1)} />
          <span className="text-[15px] text-muted-foreground tabular-nums">{active + 1} of {items.length}</span>
          <RoundButton icon="back" label="Next photo" className="rotate-180" disabled={active === items.length - 1} onClick={() => scrollTo(active + 1)} />
        </div>
      )}
    </div>
  )
}

export default function PoolDescription({ text, media }: { text: string; media: MediaItem[] }) {
  if (!text && media.length === 0) return null
  return (
    <div className="space-y-5">
      {text && <p className="whitespace-pre-wrap break-words text-[17px] text-muted-foreground">{linkify(text)}</p>}
      <MediaSlider items={media} />
    </div>
  )
}
