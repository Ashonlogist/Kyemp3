import * as React from 'react'
import { useFieldProblem } from '@/components/ui/field-problem'
import { cn } from '@/lib/utils'

const Textarea = React.forwardRef<HTMLTextAreaElement, React.ComponentProps<'textarea'>>(
  ({ className, ...props }, ref) => {
    const { field, message } = useFieldProblem<HTMLTextAreaElement>(props, ref)
    return (
      <>
        <textarea
          className={cn(
            'flex min-h-[60px] w-full rounded-[18px] border border-transparent bg-muted px-4 py-3 text-base placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-50',
            className,
            'aria-invalid:border-brand-text'
          )}
          {...props}
          {...field}
        />
        {message}
      </>
    )
  }
)
Textarea.displayName = 'Textarea'

export { Textarea }
