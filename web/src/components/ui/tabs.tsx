import { Tabs as T } from 'radix-ui';
import type * as React from 'react';
import { cn } from '@/lib/utils';

export const Tabs = T.Root;
export const TabsContent = T.Content;

export function TabsList({ className, ...props }: React.ComponentProps<typeof T.List>) {
  return <T.List className={cn('grid auto-cols-fr grid-flow-col gap-1 rounded-2xl border border-border bg-black/20 p-1 shadow-[inset_0_1px_3px_rgba(0,0,0,0.35)]', className)} {...props} />;
}

export function TabsTrigger({ className, ...props }: React.ComponentProps<typeof T.Trigger>) {
  return (
    <T.Trigger
      className={cn(
        'h-10 rounded-xl text-sm font-semibold text-muted-foreground outline-none transition-[background,color,box-shadow,scale] duration-300 ease-[var(--ease-spring)] hover:text-foreground active:scale-95 focus-visible:ring-2 focus-visible:ring-ring data-[state=active]:bg-white/[0.11] data-[state=active]:text-foreground data-[state=active]:shadow-[inset_0_1px_0_rgba(255,255,255,0.18),0_4px_14px_rgba(0,0,0,0.3)]',
        className,
      )}
      {...props}
    />
  );
}
