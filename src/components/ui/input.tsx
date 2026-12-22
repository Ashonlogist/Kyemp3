import * as React from 'react'
import { useFieldProblem } from '@/components/ui/field-problem'
import { cn } from '@/lib/utils'

type InputProps = React.ComponentProps<'input'> & { check?: (value: string) => string | null; problem?: string }

const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, type, check, problem, ...props }, ref) => {
    const { field, message } = useFieldProblem<HTMLInputElement>({ ...props, check, problem }, ref)
    return (
      <>
        <input
          type={type}
          className={cn(
            'flex h-12 w-full rounded-[18px] border border-transparent bg-muted px-4 py-1 text-base transition-colors file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-50',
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
Input.displayName = 'Input'

export { Input }
