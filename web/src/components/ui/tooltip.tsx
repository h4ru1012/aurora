import { Tooltip as T } from 'radix-ui';
import type * as React from 'react';

export const TooltipProvider = T.Provider;

export function Tooltip({
  label,
  children,
  side = 'top',
}: {
  label: React.ReactNode;
  children: React.ReactNode;
  side?: 'top' | 'bottom' | 'left' | 'right';
}) {
  return (
    <T.Root>
      <T.Trigger asChild>{children}</T.Trigger>
      <T.Portal>
        <T.Content side={side} sideOffset={6} className="floating anim-drop z-[60] rounded-lg px-2.5 py-1.5 text-xs font-medium text-text-2 [transform-origin:var(--radix-tooltip-content-transform-origin)]">
          {label}
        </T.Content>
      </T.Portal>
    </T.Root>
  );
}
