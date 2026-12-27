// Words for text messages. One text is 160 characters, but a single special
// letter, like the ɛ in our name, cuts that to 70. So only plain ones are used.

const MAX = 160

const PLAIN: Record<string, string> = {
  ɛ: 'e', Ɛ: 'E', ɔ: 'o', Ɔ: 'O', ŋ: 'n', Ŋ: 'N', '₵': 'GHS ',
  '‘': "'", '’': "'", '“': "'", '”': "'", '"': "'", '–': '-', '—': '-', '…': '...', '[': '(', ']': ')', '{': '(', '}': ')',
}

const plain = (text: string) => text
  .replace(/[ɛƐɔƆŋŊ₵‘’“”"–—…[\]{}]/g, c => PLAIN[c])
  .normalize('NFKD').replace(/\s/g, ' ')
  // These count twice, or aren't in the basic set at all.
  .replace(/[^\x20-\x7e]|[\\^`|~]/g, '')
  .replace(/ +/g, ' ').trim()

/** A text naming a pool or market. A long title is shortened, never the message. */
export function smsAbout(title: string | null | undefined, write: (title: string) => string): string {
  const name = plain(title ?? '') || 'your order'
  const over = write(name).length - MAX
  return write(over > 0 ? `${name.slice(0, Math.max(0, name.length - over - 3)).trim()}...` : name)
}

export const cedis = (n: number) => `GHS ${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

// ── Texts admins write ──

export type SendKind = 'news' | 'promo' | 'confirm'
export type Audience = 'everyone' | 'organizers' | 'pool' | 'people'

/** Three texts' worth. */
export const MAX_SEND = 459

/** What a text costs. Longer ones are joined up, which takes 7 characters from each. */
export const smsParts = (text: string) => text.length <= MAX ? 1 : Math.ceil(text.length / 153)

/** The whole text, as it arrives. Empty if there's nothing to say yet. */
export function sendText(kind: SendKind, body: string, host: string): string {
  // Unconfirmed numbers may belong to a stranger, so these words are fixed.
  if (kind === 'confirm') return `Kyemp3: Please confirm your number to get order updates by text: ${host}/confirm Not you? Ignore this.`
  const words = plain(body).replace(/^kyemp3:\s*/i, '')
  if (!words) return ''
  return `Kyemp3: ${words}${kind === 'promo' ? ` Opt out: ${host}/profile` : ''}`
}
