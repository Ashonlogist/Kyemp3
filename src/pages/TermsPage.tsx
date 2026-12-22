import { Link } from 'react-router-dom'
import { ArrowLeft, FileText, ScrollText } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { TermsContent } from '@/components/TermsContent'
import { TERMS_META } from '@/content/terms'

export default function TermsPage() {
  return (
    <div className="min-h-screen bg-background">
      <div className="sticky top-0 z-30 border-b bg-background/85 backdrop-blur-md">
        <div className="mx-auto flex max-w-3xl items-center gap-4 px-4 py-4">
          <Button asChild variant="ghost" size="icon" className="size-9 shrink-0" aria-label="Go back">
            <Link to="/auth">
              <ArrowLeft className="size-4" />
            </Link>
          </Button>
          <div className="flex items-center gap-2 min-w-0">
            <ScrollText className="size-5 text-primary shrink-0" />
            <div className="min-w-0">
              <h1 className="truncate text-base font-bold text-foreground">{TERMS_META.title}</h1>
              <p className="text-xs text-muted-foreground">
                Version {TERMS_META.version} · Last updated {TERMS_META.lastUpdated}
              </p>
            </div>
          </div>
        </div>
      </div>

      <div className="mx-auto max-w-3xl px-4 pb-20">
        <div className="mt-6 rounded-2xl border bg-card p-5 text-sm leading-relaxed text-muted-foreground">
          <div className="mb-2 flex items-center gap-2 font-semibold text-foreground">
            <FileText className="size-4 text-primary" />
            Operator
          </div>
          <p>{TERMS_META.operator}</p>
          <p className="mt-1">Contact: support@kyemp3.store</p>
          <p className="mt-1">Please read these Terms carefully before using Kyemp3. By creating an account, making a contribution, or using the Platform, you agree to be bound by them.</p>
        </div>

        <TermsContent className="mt-8" />
      </div>
    </div>
  )
}
