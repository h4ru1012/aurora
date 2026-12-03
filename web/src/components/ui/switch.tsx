import { Switch as SwitchPrimitive } from 'radix-ui';
import type * as React from 'react';
import { cn } from '@/lib/utils';

export function Switch({ className, ...props }: React.ComponentProps<typeof SwitchPrimitive.Root>) {
  return (
    <SwitchPrimitive.Root
      className={cn(
        'group inline-flex h-6 w-10 shrink-0 items-center rounded-full border border-border-strong bg-white/10 p-0.5 shadow-[inset_0_1px_3px_rgba(0,0,0,0.35)] outline-none transition-[background,border,box-shadow] duration-300 focus-visible:ring-2 focus-visible:ring-ring data-[state=checked]:border-primary-light/60 data-[state=checked]:gloss',
        className,
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb className="block h-[18px] w-[18px] rounded-full bg-gradient-to-b from-white to-[#e6e6f0] shadow-[0_2px_6px_rgba(0,0,0,0.35)] transition-[translate,width] duration-400 ease-[var(--ease-spring)] group-active:w-[24px] data-[state=checked]:translate-x-4 group-active:data-[state=checked]:translate-x-[10px]" />
    </SwitchPrimitive.Root>
  );
}
