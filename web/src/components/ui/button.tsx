import { cva, type VariantProps } from 'class-variance-authority';
import { Slot } from 'radix-ui';
import type * as React from 'react';
import { cn } from '@/lib/utils';

export const buttonVariants = cva(
  'inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg text-[13.5px] font-semibold outline-none select-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*="size-"])]:size-4',
  {
    variants: {
      variant: {
        primary: 'bg-primary text-primary-foreground shadow-glow hover:bg-primary-2',
        glass: 'border border-border-strong bg-background text-foreground hover:bg-hover',
        ghost: 'text-text-2 hover:bg-hover hover:text-foreground',
        outline: 'border border-border-strong text-foreground hover:bg-hover',
        danger: 'bg-danger text-white hover:brightness-110',
        'danger-ghost': 'text-danger-soft hover:bg-danger/12',
        ok: 'bg-ok text-white hover:brightness-110',
        link: 'text-link underline-offset-4 hover:underline px-0 h-auto',
      },
      size: {
        sm: 'h-8 px-2.5 text-[12.5px]',
        md: 'h-9 px-3.5',
        lg: 'h-11 px-5 text-[14.5px] rounded-[10px]',
        icon: 'size-10',
        'icon-sm': 'size-8 rounded-md',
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
  // data-variant lets the stylesheet give filled buttons their hover sheen (index.css).
  return <Comp data-slot="button" data-variant={variant ?? 'glass'} className={cn(buttonVariants({ variant, size, className }))} {...props} />;
}
