import type { Detail } from '../../shared/details'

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

export interface MediaItem {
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

export default function PoolDescription({ text, details }: { text: string; details: Detail[] }) {
  if (!text && details.length === 0) return null
  return (
    <div className="space-y-5">
      <h2 className="text-xl font-medium">About this product</h2>
      {text && <p className="whitespace-pre-wrap break-words text-[17px] text-muted-foreground">{linkify(text)}</p>}
      {details.length > 0 && (
        <div>
          <dl className="border-t">
            {details.map(d => (
              <div key={d.name} className="grid grid-cols-[2fr_3fr] gap-4 border-b py-3"><dt className="text-muted-foreground wrap-anywhere">{d.name}</dt><dd className="wrap-anywhere">{d.value}</dd></div>
            ))}
          </dl>
          <p className="mt-3 text-[15px] text-muted-foreground">These details come from the supplier or organizer. Not sure about something? Ask below before you join.</p>
        </div>
      )}
    </div>
  )
}
