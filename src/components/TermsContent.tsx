import { TERMS_SECTIONS } from '@/content/terms'
import { cn } from '@/lib/utils'

export function TermsContent({ className }: { className?: string }) {
  return (
    <div className={cn('space-y-6', className)}>
      {TERMS_SECTIONS.map(section => (
        <section key={section.id}>
          <h3 className="mb-2 text-sm font-bold text-foreground sm:text-base">{section.title}</h3>
          <div className="space-y-2.5">
            {section.body.map((paragraph, i) => (
              <p key={i} className="text-[13px] leading-relaxed text-muted-foreground sm:text-sm">
                {paragraph}
              </p>
            ))}
          </div>
        </section>
      ))}
    </div>
  )
}
