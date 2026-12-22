import { QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { Toaster } from 'sonner';
import { TooltipProvider } from '@/components/ui/tooltip';
import { queryClient } from '@/lib/query';
import { App } from './App';
import './index.css';
import { startRipple } from '@/lib/motion';
import { startShareTarget } from '@/lib/incoming';
import { startSmoothScroll } from '@/lib/smoothScroll';
import { applyTheme, useTheme } from '@/lib/theme';

// Renamed from "alpha": keep this browser's saved view, sort and unfinished uploads.
try {
  for (const k of ['view', 'sort', 'sortDir', 'uploads']) {
    const old = localStorage.getItem(`alpha:${k}`);
    if (old !== null && localStorage.getItem(`aurora:${k}`) === null) localStorage.setItem(`aurora:${k}`, old);
    localStorage.removeItem(`alpha:${k}`);
  }
} catch {
  // storage blocked
}

// Before the first paint of the app: a picked theme shows right away.
applyTheme();
startRipple();

/** Pop-up notices in the same light or dark as the page. */
function Toasts() {
  const t = useTheme();
  return (
    <Toaster
      theme={t}
      position="top-center"
      toastOptions={{
        classNames: {
          toast: '!bg-[var(--floating)] !border-[var(--border-strong)] !text-foreground !rounded-xl !shadow-float',
          description: '!text-muted-foreground',
        },
      }}
    />
  );
}
startSmoothScroll();
startShareTarget();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <TooltipProvider delayDuration={300}>
        <BrowserRouter>
          <App />
        </BrowserRouter>
        <Toasts />
      </TooltipProvider>
    </QueryClientProvider>
  </StrictMode>,
);
