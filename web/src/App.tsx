import { lazy, Suspense, type ReactNode } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { AppShell } from '@/components/AppShell';
import { Spinner } from '@/components/ui/misc';
import { SkyTestPanel } from '@/components/SkyTestPanel';
import type { Screen } from '@/lib/api';
import { afterLogin, seesScreen, useMe } from '@/lib/query';
import { FilesPage, RecentPage, SearchPage } from '@/pages/Files';
import { PhotosPage } from '@/pages/Photos';
import { StoragePage } from '@/pages/Storage';
import { IncomingPage } from '@/pages/Incoming';
import { LoginPage } from '@/pages/Login';
import { MePage, SharesPage, TrashPage } from '@/pages/Other';
import { ShareViewPage } from '@/pages/ShareView';
import { ConsentGate, LegalPage } from '@/components/Legal';
import { EmailGate } from '@/components/EmailCode';
import { DiscordGate } from '@/components/Discord';

// Only admins open 관리, and setup runs once: they load on first use, so everyone else's first page is smaller.
const ManagePage = lazy(() => import('@/pages/Manage').then((m) => ({ default: m.ManagePage })));
const SetupPage = lazy(() => import('@/pages/Setup').then((m) => ({ default: m.SetupPage })));

function Loading() {
  return (
    <div className="grid min-h-dvh place-items-center">
      <Spinner />
    </div>
  );
}

function RequireUser({ admin, screen, children }: { admin?: boolean; screen?: Screen; children: ReactNode }) {
  const { data, isLoading, error } = useMe();
  const location = useLocation();
  if (isLoading) return <Loading />;
  // Only when nothing is known yet: a server away for a moment (an update) must not take the open page down.
  if (error && !data) {
    return (
      <div className="grid min-h-dvh place-items-center px-6 text-center text-sm text-muted-foreground">
        서버에 연결할 수 없어요. 연결되면 저절로 열려요.
      </div>
    );
  }
  if (data?.setupRequired) return <Navigate to="/setup" replace />;
  if (!data?.user) return <Navigate to={`/login?next=${encodeURIComponent(location.pathname + location.search)}`} replace />;
  if (admin && data.user.role !== 'admin') return <Navigate to="/files" replace />;
  if (screen && !seesScreen(data.user, screen)) return <Navigate to="/files" replace />;
  if (data.user.needsConsent) return <ConsentGate user={data.user} />;
  if (data.user.needsEmail) return <EmailGate user={data.user} />;
  if (data.user.needsDiscord) return <DiscordGate user={data.user} />;
  return (
    <AppShell>
      <Suspense fallback={<div className="grid h-60 place-items-center"><Spinner /></div>}>{children}</Suspense>
    </AppShell>
  );
}

/** The 관리 page used to live at /manage. */
function OldManageRoute() {
  return <Navigate to={`/admin${useLocation().search}`} replace />;
}

function LoginRoute() {
  const { data, isLoading } = useMe();
  const { search } = useLocation();
  if (isLoading) return <Loading />;
  if (data?.setupRequired) return <Navigate to="/setup" replace />;
  if (data?.user) return <Navigate to={afterLogin(search)} replace />;
  return <LoginPage />;
}

export function App() {
  return (
    <>
      {/* Test servers only (SKY_TEST=1). */}
      <SkyTestPanel />
      <Routes>
        <Route path="/login" element={<LoginRoute />} />
        <Route path="/setup" element={<Suspense fallback={<Loading />}><SetupPage /></Suspense>} />
        <Route path="/terms" element={<LegalPage which="terms" />} />
        <Route path="/privacy" element={<LegalPage which="privacy" />} />
        <Route path="/s/:id" element={<ShareViewPage />} />
        <Route path="/files/*" element={<RequireUser><FilesPage /></RequireUser>} />
        <Route path="/container/*" element={<RequireUser screen="container"><FilesPage box /></RequireUser>} />
        <Route path="/search" element={<RequireUser screen="search"><SearchPage /></RequireUser>} />
        <Route path="/recent" element={<RequireUser screen="recent"><RecentPage /></RequireUser>} />
        <Route path="/incoming" element={<RequireUser><IncomingPage /></RequireUser>} />
        <Route path="/photos" element={<RequireUser screen="photos"><PhotosPage /></RequireUser>} />
        <Route path="/storage" element={<RequireUser admin><StoragePage /></RequireUser>} />
        <Route path="/me" element={<RequireUser><MePage /></RequireUser>} />
        <Route path="/shares" element={<RequireUser screen="shares"><SharesPage /></RequireUser>} />
        <Route path="/trash" element={<RequireUser screen="trash"><TrashPage /></RequireUser>} />
        <Route path="/admin" element={<RequireUser admin><ManagePage /></RequireUser>} />
        <Route path="/manage" element={<OldManageRoute />} />
        <Route path="*" element={<Navigate to="/files" replace />} />
      </Routes>
    </>
  );
}
