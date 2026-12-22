import * as React from 'react'
import { Slot } from '@radix-ui/react-slot'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '@/lib/utils'

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-full text-[15px] font-medium tracking-[-0.004em] transition-[color,background-color,border-color,opacity,scale] duration-200 active:scale-[.96] cursor-pointer disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg:not([class*=\'size-\'])]:size-4 shrink-0',
  {
    variants: {
      variant: {
        default: 'bg-primary text-primary-foreground hover:bg-primary/85',
        destructive: 'bg-destructive text-destructive-foreground hover:bg-destructive/90',
        outline: 'bg-secondary text-secondary-foreground hover:bg-accent',
        secondary: 'bg-secondary text-secondary-foreground hover:bg-accent',
        ghost: 'hover:bg-secondary',
        white: 'bg-white text-ink hover:bg-white/90',
        glass: 'glass-photo hover:bg-black/55',
        link: 'text-primary underline-offset-4 hover:underline',
        success: 'bg-primary text-primary-foreground hover:bg-primary/85',
        warning: 'bg-primary text-primary-foreground hover:bg-primary/85',
      },
      size: {
        default: 'h-11 px-5',
        sm: 'h-10 px-4 text-sm',
        lg: 'h-[58px] px-8 text-[17px]',
        xl: 'h-[62px] px-8 text-[17px]',
        icon: 'size-[46px]',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  }
)

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : 'button'
    return (
      <Comp
        className={cn(buttonVariants({ variant, size, className }))}
        ref={ref}
        {...props}
      />
    )
  }
)
Button.displayName = 'Button'

export { Button, buttonVariants }
