import { useState } from 'react'
import { readLink, type LinkedProduct } from '@/lib/api'
import { Button } from '@/components/ui/button'
import { findLink } from '../../shared/link'

/** A box for a product link. Whatever can be read from it goes to `onRead`. */
export default function PasteLink({ id, value, onChange, onRead }: {
  id: string; value: string; onChange: (v: string) => void; onRead: (p: LinkedProduct) => void
}) {
  const [reading, setReading] = useState(false)
  const [result, setResult] = useState<{ text: string; bad?: boolean } | null>(null)

  async function read(link = value) {
    if (reading) return
    if (!findLink(link)) { setResult({ text: "That doesn't look like a product link.", bad: true }); return }
    setReading(true)
    setResult(null)
    try {
      const found = await readLink(link)
      onRead(found)
      const shop = new URL(found.link).hostname.replace(/^www\./, '')
      setResult({
        text: !found.blocked ? 'Filled in from the page. Check it before you go on.'
          : found.title ? `${shop} doesn't let us read its pages, so we only got the name. Add the rest yourself.`
          : `${shop} doesn't let us read its pages. The link is saved; add the details yourself.`,
      })
    } catch (err: unknown) {
      setResult({ text: err instanceof Error ? err.message : "Couldn't read that link", bad: true })
    } finally {
      setReading(false)
    }
  }

  return (
    <div>
      <div className="flex gap-2">
        <input
          id={id} type="text" inputMode="url" autoComplete="off" placeholder="Paste a link from Alibaba, 1688, Made-in-China…" value={value}
          onChange={e => onChange(e.target.value)}
          onPaste={e => {
            const text = e.clipboardData.getData('text')
            const link = findLink(text)
            if (!link) return
            e.preventDefault()
            onChange(link.toString())
            void read(link.toString())
          }}
          onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); void read() } }}
          className="min-h-12 min-w-0 flex-1 rounded-full bg-muted px-[18px] text-base placeholder:text-muted-foreground"
        />
        <Button type="button" size="lg" disabled={reading || !value.trim()} onClick={() => void read()}>{reading ? 'Reading…' : 'Fill in'}</Button>
      </div>
      <p role="status" className={result ? `mt-2 text-[15px] ${result.bad ? 'text-destructive' : 'text-muted-foreground'}` : 'sr-only'}>{result?.text}</p>
    </div>
  )
}
