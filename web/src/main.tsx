import { QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { Toaster } from 'sonner';
import { TooltipProvider } from '@/components/ui/tooltip';
import { queryClient } from '@/lib/query';
import { startGlint, startRipple } from '@/lib/glint';
import { App } from './App';
import './index.css';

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

startGlint();
startRipple();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {/* The slowly moving aurora behind every glass surface (index.css). */}
    <div className="aurora-bg" aria-hidden>
      <i />
      <i />
      <i />
      <i />
    </div>
    <QueryClientProvider client={queryClient}>
      <TooltipProvider delayDuration={300}>
        <BrowserRouter>
          <App />
        </BrowserRouter>
        <Toaster
          theme="dark"
          position="top-center"
          toastOptions={{
            classNames: {
              toast: 'floating! !text-foreground !rounded-2xl',
              description: '!text-muted-foreground',
            },
          }}
        />
      </TooltipProvider>
    </QueryClientProvider>
  </StrictMode>,
);
