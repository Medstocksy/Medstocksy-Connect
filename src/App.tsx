import { Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { lazy, Suspense } from 'react';
import { AuthProvider, useAuth } from '@/contexts/AuthContext';
import { PharmacyProvider, usePharmacy } from '@/contexts/PharmacyContext';
import { useT } from '@/contexts/LanguageContext';
import { Layout } from '@/components/layout/Layout';
import { Skeleton } from '@/components/ui/skeleton';
import { AppErrorScreen } from '@/components/layout/AppErrorScreen';
import { isSupabaseConfigured } from '@/lib/supabase';

import Dashboard from '@/pages/Dashboard';
import Login from '@/pages/Login';
import AuthCallback from '@/pages/AuthCallback';
const Customers = lazy(() => import('@/pages/Customers'));
const CustomerProfile = lazy(() => import('@/pages/CustomerProfile'));
const Segments = lazy(() => import('@/pages/Segments'));
const Campaigns = lazy(() => import('@/pages/Campaigns'));
const Reminders = lazy(() => import('@/pages/Reminders'));
const Templates = lazy(() => import('@/pages/Templates'));
const Activity = lazy(() => import('@/pages/Activity'));
const Settings = lazy(() => import('@/pages/Settings'));
const NotFound = lazy(() => import('@/pages/NotFound'));
const Onboarding = lazy(() => import('@/pages/Onboarding'));
const PrescriptionWorkflow = lazy(() => import('@/pages/PrescriptionWorkflow'));

function PageLoader() {
  return (
    <div className="space-y-4 p-4">
      <Skeleton className="h-8 w-48" />
      <Skeleton className="h-4 w-72" />
      <div className="grid grid-cols-3 gap-4 pt-4">
        <Skeleton className="h-28" />
        <Skeleton className="h-28" />
        <Skeleton className="h-28" />
      </div>
    </div>
  );
}

function FullScreenLoader({ label }: { label?: string }) {
  const t = useT();
  return (
    <div className="flex min-h-screen items-center justify-center bg-background">
      <div className="text-sm text-muted-foreground">{label ?? t('common.loading')}</div>
    </div>
  );
}

function RequireAuth({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <FullScreenLoader />;
  if (!user) return <Navigate to="/login" state={{ from: location }} replace />;
  return <>{children}</>;
}

function PharmacyLoadError({ error }: { error: Error }) {
  const t = useT();
  return (
    <AppErrorScreen
      title={t('error.no_pharmacy.title')}
      description={t('error.no_pharmacy.desc')}
      // The raw message used to render for everyone. It is a Postgres/PostgREST
      // error - meaningless to pharmacy staff, essential to whoever debugs it.
      devDetail={
        `${error.message}\n\n` +
        'Usually means the SQL migrations have not been applied to this Supabase\n' +
        'project, or the schema cache is stale.'
      }
    />
  );
}

function RequirePharmacy({ children }: { children: React.ReactNode }) {
  const { loading, error, activePharmacyId, activeRole, needsPharmacy } = usePharmacy();
  if (loading) return <FullScreenLoader label="Loading your pharmacy…" />;
  if (error) return <PharmacyLoadError error={error} />;
  if (needsPharmacy) return <Navigate to="/onboarding" replace />;
  // Both id AND role must resolve before children render — otherwise
  // useActivePharmacy() throws. activeRole = null while the reconcile-effect
  // is still running (e.g. when stored activePharmacyId points to a deleted row).
  if (!activePharmacyId || !activeRole) return <FullScreenLoader label="Loading…" />;
  return <>{children}</>;
}

/**
 * Inverse of RequirePharmacy: keep users OUT of /onboarding once they
 * already have a pharmacy. Bouncing them to dashboard prevents accidental
 * second-pharmacy attempts and weird empty-form re-entries.
 */
function RedirectIfPharmacy({ children }: { children: React.ReactNode }) {
  const { loading, error, memberships } = usePharmacy();
  if (loading) return <FullScreenLoader label="Loading…" />;
  if (error) return <PharmacyLoadError error={error} />;
  if (memberships.length > 0) return <Navigate to="/" replace />;
  return <>{children}</>;
}

function AppShell() {
  return (
    <Suspense fallback={<PageLoader />}>
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="/auth/callback" element={<AuthCallback />} />
        <Route
          path="/onboarding"
          element={
            <RequireAuth>
              <RedirectIfPharmacy>
                <Onboarding />
              </RedirectIfPharmacy>
            </RequireAuth>
          }
        />
        <Route
          element={
            <RequireAuth>
              <RequirePharmacy>
                <Layout />
              </RequirePharmacy>
            </RequireAuth>
          }
        >
          <Route index element={<Dashboard />} />
          <Route path="customers" element={<Customers />} />
          <Route path="customers/:id" element={<CustomerProfile />} />
          <Route path="segments" element={<Segments />} />
          <Route path="campaigns" element={<Campaigns />} />
          <Route path="reminders" element={<Reminders />} />
          <Route path="templates" element={<Templates />} />
          <Route path="activity" element={<Activity />} />
          <Route path="settings" element={<Settings />} />
          <Route path="rx" element={<PrescriptionWorkflow />} />
        </Route>
        <Route path="*" element={<NotFound />} />
      </Routes>
    </Suspense>
  );
}

/** Shown when the app cannot reach its backend at all. The user gets a plain
 *  "we can't connect" message; the .env specifics are dev-only detail. */
function ConnectionErrorScreen() {
  const t = useT();
  return (
    <AppErrorScreen
      title={t('error.no_connection.title')}
      description={t('error.no_connection.desc')}
      devDetail={
        'Supabase environment variables are missing.\n\n' +
        'Create a .env file in the project root:\n' +
        '  VITE_SUPABASE_URL=https://<your-project>.supabase.co\n' +
        '  VITE_SUPABASE_PUBLISHABLE_KEY=<anon / publishable key>\n\n' +
        'Both are in Supabase → Project Settings → API. Use the same project as\n' +
        'the inventory app so the login session is shared. Restart the dev server\n' +
        'afterwards — Vite only reads .env at startup.'
      }
    />
  );
}

export default function App() {
  // Checked before the providers mount: AuthProvider immediately calls
  // Supabase, so without config it would spin on a loader forever.
  if (!isSupabaseConfigured) return <ConnectionErrorScreen />;

  return (
    <AuthProvider>
      <PharmacyProvider>
        <AppShell />
      </PharmacyProvider>
    </AuthProvider>
  );
}
