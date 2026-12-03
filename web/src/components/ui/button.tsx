import { cva, type VariantProps } from 'class-variance-authority';
import { Slot } from 'radix-ui';
import type * as React from 'react';
import { cn } from '@/lib/utils';

export const buttonVariants = cva(
  'relative inline-flex shrink-0 items-center justify-center gap-2 overflow-hidden whitespace-nowrap rounded-lg text-sm font-semibold outline-none select-none transition-[background,color,box-shadow,scale,translate,opacity,filter] duration-300 ease-[var(--ease-spring)] focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 active:scale-[0.94] active:duration-100 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg]:transition-transform [&_svg]:duration-300 [&_svg:not([class*="size-"])]:size-[18px]',
  {
    variants: {
      variant: {
        primary: 'gloss shine text-primary-foreground hover:-translate-y-px hover:brightness-115 hover:[&_svg]:scale-110',
        glass: 'glass shine text-foreground hover:brightness-130 hover:[&_svg]:scale-110',
        ghost: 'text-text-2 hover:bg-white/[0.07] hover:text-foreground hover:shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] hover:[&_svg]:scale-110',
        outline: 'border border-border-strong text-foreground hover:bg-white/[0.06] hover:border-white/25',
        danger: 'shine bg-gradient-to-b from-[#fb6680] to-[#e11d48] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.35),0_8px_24px_rgba(244,63,94,0.35)] hover:brightness-110',
        'danger-ghost': 'text-danger-soft hover:bg-danger/12',
        ok: 'shine bg-gradient-to-b from-[#5eead4] to-[#10b981] text-[#05261a] shadow-[inset_0_1px_0_rgba(255,255,255,0.45),0_8px_24px_rgba(52,211,153,0.3)] hover:brightness-110',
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
