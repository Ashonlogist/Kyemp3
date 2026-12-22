import { cn } from '@/lib/utils'

/** Why something didn't work, right above the button that was pressed. */
export function FormProblem({ children, className }: { children?: string | null; className?: string }) {
  if (!children) return null
  return <p role="alert" className={cn('animate-slide-up rounded-[18px] bg-brand/10 px-4 py-3 text-[15px] leading-snug text-brand-text', className)}>{children}</p>
}
