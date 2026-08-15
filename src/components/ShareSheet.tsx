import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Check, Copy, Link as LinkIcon, MessageCircle, Send, Users } from 'lucide-react'
import { recordShareEvent, siteUrl } from '@/lib/api'
import { useAuth } from '@/contexts/AuthContext'
import { toast } from 'sonner'

interface ShareSheetProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  poolId?: string | null
  marketId?: string | null
  groups?: Array<{ id: string; name: string }>
}

export default function ShareSheet({ open, onOpenChange, poolId = null, marketId = null, groups = [] }: ShareSheetProps) {
  const { profile } = useAuth()
  const navigate = useNavigate()
  const [copied, setCopied] = useState(false)

  const targetPath = marketId ? `/markets/${marketId}` : poolId ? `/pools/${poolId}` : '/'
  const url = siteUrl(targetPath)
  const label = marketId ? 'market' : 'pool'

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(url)
    } catch {
      const ta = document.createElement('textarea')
      ta.value = url
      document.body.appendChild(ta)
      ta.select()
      document.execCommand('copy')
      document.body.removeChild(ta)
    }
    setCopied(true)
    setTimeout(() => setCopied(false), 1600)
    await logShare('external_social', null, 'copy')
    toast.success('Link copied to clipboard')
  }

  async function logShare(destination_type: 'dm' | 'group' | 'external_social', destination_id: string | null, platform: string | null) {
    try {
      await recordShareEvent({ pool_id: poolId, market_id: marketId, destination_type, destination_id, platform })
    } catch {
      // audit-log failure is non-fatal
    }
  }

  async function shareToGroup(groupId: string) {
    const { sendGroupMessage } = await import('@/lib/api')
    await sendGroupMessage({
      group_id: groupId,
      content: `${label === 'market' ? 'Check out this market' : 'Check out this pool'} — ${url}`,
      message_type: marketId ? 'market_share' : 'pool_share',
      reference_id: marketId ?? poolId,
    })
    await logShare('group', groupId, null)
    onOpenChange(false)
    navigate(`/groups/${groupId}`)
  }

  async function shareToDM(recipientId: string) {
    const { sendDM } = await import('@/lib/api')
    await sendDM(recipientId, `${label === 'market' ? 'Check out this market' : 'Check out this pool'} — ${url}`)
    await logShare('dm', recipientId, null)
    onOpenChange(false)
    navigate(`/messages?user=${recipientId}`)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Share this {label}</DialogTitle>
          <DialogDescription>
            Invite others to join, group up, and unlock better deals together.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-5">
          <div className="space-y-2">
            <Label>Link</Label>
            <div className="flex gap-2">
              <Input readOnly value={url} className="flex-1 font-mono text-xs" />
              <Button size="icon" variant="outline" onClick={() => void copyLink()} aria-label="Copy link">
                {copied ? <Check className="size-4 text-success" /> : <Copy className="size-4" />}
              </Button>
            </div>
          </div>

          <div className="space-y-2">
            <Label>Share with your groups</Label>
            {groups.length === 0 ? (
              <p className="text-sm text-muted-foreground">You aren't in any groups yet.</p>
            ) : (
              <div className="space-y-1.5 max-h-48 overflow-y-auto">
                {groups.map(g => (
                  <button
                    key={g.id}
                    onClick={() => void shareToGroup(g.id)}
                    className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl border border-border/70 hover:border-primary/40 hover:bg-primary/5 transition-colors text-left"
                  >
                    <div className="size-9 rounded-lg bg-primary/10 flex items-center justify-center shrink-0">
                      <Users className="size-4 text-primary" />
                    </div>
                    <span className="text-sm font-semibold truncate flex-1">{g.name}</span>
                    <Send className="size-4 text-muted-foreground/50 shrink-0" />
                  </button>
                ))}
              </div>
            )}
          </div>

          {profile && (
            <div className="space-y-2">
              <Label>Send to a person</Label>
              <div className="flex gap-2">
                <Input
                  placeholder="User ID (from profile URL)"
                  id="share-recipient"
                  onKeyDown={e => {
                    if (e.key === 'Enter') {
                      const id = (e.target as HTMLInputElement).value.trim()
                      if (id) void shareToDM(id)
                    }
                  }}
                />
                <Button variant="outline" onClick={() => {
                  const input = document.getElementById('share-recipient') as HTMLInputElement
                  if (input?.value.trim()) void shareToDM(input.value.trim())
                }}>
                  <MessageCircle className="size-4" />
                </Button>
              </div>
            </div>
          )}

          <a
            href={`https://wa.me/?text=${encodeURIComponent(`${label === 'market' ? 'Join this market on Kyemp3' : 'Join this pool on Kyemp3'}: ${url}`)}`}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => void logShare('external_social', null, 'whatsapp')}
            className="w-full flex items-center justify-center gap-2 rounded-xl border-2 border-emerald-500/40 p-3 text-sm font-semibold text-emerald-600 hover:bg-emerald-500/10 transition-colors"
          >
            <LinkIcon className="size-4" />
            Share on WhatsApp
          </a>
        </div>
      </DialogContent>
    </Dialog>
  )
}
