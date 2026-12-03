import { cva, type VariantProps } from 'class-variance-authority';
import { Slot } from 'radix-ui';
import type * as React from 'react';
import { cn } from '@/lib/utils';

export const buttonVariants = cva(
  'inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-lg text-sm font-semibold transition-[background,color,box-shadow,transform,opacity] outline-none select-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 active:scale-[0.98] [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*="size-"])]:size-[18px]',
  {
    variants: {
      variant: {
        primary: 'bg-primary-gradient text-primary-foreground shadow-glow hover:brightness-110',
        glass: 'glass text-foreground hover:bg-hover hover:border-border-strong',
        ghost: 'text-text-2 hover:bg-hover hover:text-foreground',
        outline: 'border border-border-strong text-foreground hover:bg-hover',
        danger: 'bg-danger/90 text-white hover:bg-danger',
        'danger-ghost': 'text-danger-soft hover:bg-danger/12',
        ok: 'bg-ok/90 text-[#05261a] hover:bg-ok',
        link: 'text-link underline-offset-4 hover:underline px-0 h-auto',
      },
      size: {
        sm: 'h-9 px-3 text-[13px]',
        md: 'h-11 px-4',
        lg: 'h-[50px] px-5 text-[15px] rounded-xl',
        icon: 'size-11',
        'icon-sm': 'size-9 rounded-md',
      },
    },
    defaultVariants: { variant: 'glass', size: 'md' },
  },
);

export function Button({
  className,
  variant,
  size,
  asChild = false,
  ...props
}: React.ComponentProps<'button'> & VariantProps<typeof buttonVariants> & { asChild?: boolean }) {
  const Comp = asChild ? Slot.Root : 'button';
  return <Comp data-slot="button" className={cn(buttonVariants({ variant, size, className }))} {...props} />;
}
