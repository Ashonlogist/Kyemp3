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
