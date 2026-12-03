import { Switch as SwitchPrimitive } from 'radix-ui';
import type * as React from 'react';
import { cn } from '@/lib/utils';

export function Switch({ className, ...props }: React.ComponentProps<typeof SwitchPrimitive.Root>) {
  return (
    <SwitchPrimitive.Root
      className={cn(
        'inline-flex h-[22px] w-[38px] shrink-0 items-center rounded-full bg-border-strong p-0.5 outline-none transition-colors duration-300 active:[&>span]:w-[22px] data-[state=checked]:active:[&>span]:translate-x-3 focus-visible:ring-2 focus-visible:ring-ring data-[state=checked]:bg-primary',
        className,
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb className="block size-[18px] rounded-full bg-white shadow-[0_1px_2px_rgba(0,0,0,0.3)] transition-[translate,width] duration-300 ease-[var(--ease-spring)] data-[state=checked]:translate-x-4" />
    </SwitchPrimitive.Root>
  );
}
