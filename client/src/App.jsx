import React, { Suspense, useEffect, useState } from 'react';
import { Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { Toaster } from 'react-hot-toast';
import Terms from './pages/Terms';
import Privacy from './pages/Privacy';
import { IS_DESKTOP } from './desktop';
import { safeReturnPath } from '@shared/auth/safeReturnPath';
import { lazyRetry, isChunkLoadError } from './v2/lazyRetry';
import {
  AUTH_REQUIRED, fetchAuthConfig, getCachedAuthConfig, isLocalDev, logout, useAuthReady, useAuthSession
} from './v2/auth';
import { ExtensionProvider } from './v2/context/ExtensionContext';
// Root edition-compare host: every Client/Master switch explains itself first.
import EditionSwitchHost from '@shared/ui/EditionSwitchHost';
import { clearDevAuthSkip, devAuthSkipped } from './v2/devAuth';
import './v2/v2.css';
import './v2/whiteTheme.css';
import './v2/designSystem.css';
import './v2/console3d.css';

import LandingLayout from './v2/landing/LandingLayout';
import LandingHome from './v2/landing/LandingHome';
const PricingPage = lazyRetry(() => import('@shared/pages/PricingPage'));
const WhyUsPage = lazyRetry(() => import('@shared/pages/WhyUsPage'));
const ExtensionsPage = lazyRetry(() => import('@shared/pages/ExtensionsPage'));
const ApiDocsPage = lazyRetry(() => import('@shared/pages/DeveloperApiPortal'));
const CommandCenter = lazyRetry(() => import('./v2/CommandCenter'));
const SwarmCommandPage = import.meta.env.VITE_CLUSTER_SWARM_UI === '1'
  ? lazyRetry(() => import('./v2/swarm/SwarmCommandPage'))
  : null;
const FoldersVaultPage = lazyRetry(() => import('@shared/pages/FoldersVaultPage'));
const ShareHubPage = lazyRetry(() => import('@shared/pages/ShareHubPage'));
const CrmIntegrationsPage = lazyRetry(() => import('@shared/pages/CRMStudio'));
const PublicShareView = lazyRetry(() => import('@shared/pages/PublicShareView'));
const ContactsPortalHome = lazyRetry(() => import('@shared/pages/ContactsPortalHome'));
const CsvQuickViewerPage = lazyRetry(() => import('@shared/pages/CsvQuickViewerPage'));
const GoogleSheetsToastHost = lazyRetry(() => import('@shared/ui/GoogleSheetsToastHost'));
const PublishContactsModal = lazyRetry(() => import('@shared/ui/PublishContactsModal'));
const LoginV2 = lazyRetry(() => import('./v2/LoginV2'));
const CommandPalette = lazyRetry(() => import('./v2/components/CommandPalette'));
const SeoLandingPage = lazyRetry(() => import('./pages/SeoLandingPage'));
const DirectoryPage = lazyRetry(() => import('./pages/DirectoryPage'));
const AcceptableUse = lazyRetry(() => import('./pages/AcceptableUse'));
const Dpa = lazyRetry(() => import('./pages/Dpa'));
const RefundPolicy = lazyRetry(() => import('./pages/RefundPolicy'));
const OptOut = lazyRetry(() => import('./pages/OptOut'));
const Contact = lazyRetry(() => import('./pages/Contact'));

const IS_CONTACTS_PORTAL = typeof window !== 'undefined' && (
  window.location.hostname.toLowerCase().startsWith('contacts.')
  || window.location.hostname.toLowerCase().includes('-contacts.')
  || new URLSearchParams(window.location.search || '').get('portal') === 'contacts'
);

function GlobalPaletteHost() {
  const location = useLocation();
  if (IS_CONTACTS_PORTAL || location.pathname === '/command' || location.pathname.startsWith('/l/') || location.pathname.startsWith('/s/') || location.pathname === '/contacts') return null;
  return <CommandPalette />;
}

function PageLoader() {
  return (
    <div
      style={{
        minHeight: '100dvh',
        display: 'grid',
        placeItems: 'center',
        background: '#ffffff'
      }}
      aria-busy="true"
      aria-label="Loading"
    >
      <div
        style={{
          width: 34,
          height: 34,
          borderRadius: '50%',
          border: '2.5px solid rgba(52, 211, 153, 0.16)',
          borderTopColor: '#34d399',
          borderRightColor: '#fbbf24',
          animation: 'v2-spin 0.75s linear infinite'
        }}
      />
    </div>
  );
}

class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }
  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }
  componentDidCatch(error, errorInfo) {
    try {
      const errStr = error?.message ? String(error.message) : (typeof error === 'string' ? error : 'Render error');
      console.error('App Uncaught Error:', errStr);
    } catch (_) {}
    if (isChunkLoadError(error)) {
      try {
        const last = Number(sessionStorage.getItem('chunkReloadAt') || 0);
        if (Date.now() - last > 15000) {
          sessionStorage.setItem('chunkReloadAt', String(Date.now()));
          window.location.reload();
        }
      } catch (e) {}
    }
  }
  render() {
    if (this.state.hasError) {
      return (
        <div style={{
          minHeight: '100vh',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: '#f5f7fb',
          color: '#0f172a',
          padding: '24px',
          fontFamily: 'Inter, -apple-system, BlinkMacSystemFont, "SF Pro Display", sans-serif'
        }}>
          <div style={{
            maxWidth: '520px',
            background: 'rgba(255, 255, 255, 0.86)',
            backdropFilter: 'blur(20px)',
            border: '1.5px solid rgba(255,255,255,0.95)',
            borderRadius: '22px',
            padding: '30px',
            boxShadow: '0 24px 56px -14px rgba(15, 23, 42, 0.16)',
            textAlign: 'center'
          }}>
            <div style={{ fontSize: '32px', marginBottom: '12px' }}>⚠️</div>
            <h2 style={{ fontSize: '18px', fontWeight: 800, color: '#be123c', marginBottom: '8px' }}>
              Workspace Encountered a Problem
            </h2>
            <p style={{ fontSize: '13.5px', color: '#475569', marginBottom: '20px', lineHeight: 1.55 }}>
              {this.state.error?.message || 'An unexpected rendering error occurred.'}
            </p>
            <button
              onClick={() => { this.setState({ hasError: false, error: null }); window.location.reload(); }}
              style={{
                background: 'linear-gradient(135deg, #059669, #10b981)',
                color: '#ffffff',
                fontWeight: 800,
                fontSize: '13.5px',
                border: 'none',
                padding: '11px 24px',
                borderRadius: '12px',
                boxShadow: 'inset 0 1.5px 0 rgba(255,255,255,0.4), 0 4px 0 #047857',
                cursor: 'pointer'
              }}
            >
              Reload Workspace
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function RequireAuth({ children }) {
  const location = useLocation();
  const session = useAuthSession();
  const authReady = useAuthReady();
  const [authRequired, setAuthRequired] = useState(
    () => Boolean(AUTH_REQUIRED || getCachedAuthConfig().authRequired)
  );
  const [configReady, setConfigReady] = useState(() => IS_DESKTOP);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    setNowMs(Date.now());
  }, [session?.token, session?.user?.trialExpiresAt]);

  useEffect(() => {
    if (IS_DESKTOP) {
      setConfigReady(true);
      return undefined;
    }
    let alive = true;
    fetchAuthConfig()
      .then(cfg => {
        if (alive) {
          setAuthRequired(Boolean(AUTH_REQUIRED || cfg?.authRequired));
          setConfigReady(true);
        }
      })
      .catch(() => { if (alive) setConfigReady(true); });
    return () => { alive = false; };
  }, []);

  if (IS_DESKTOP || (import.meta.env.DEV && isLocalDev())) return children;
  if (!authReady || !configReady) return <PageLoader />;
  if (!authRequired) return children;
  if (session?.token) {
    const u = session.user;
    const isAdminUser = u?.role === 'admin' || u?.role === 'superadmin';
    if (!isAdminUser && u?.planSelected === false) {
      return <Navigate to="/pricing?onboarding=1" replace />;
    }
    return children;
  }
  if (devAuthSkipped()) return children;
  const next = encodeURIComponent(safeReturnPath(`${location.pathname}${location.search}`));
  return (
    <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', padding: 24, background: '#f8fafc', color: '#0f172a' }}>
      <div style={{ maxWidth: 420, width: '100%', background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: 16, padding: 24, textAlign: 'center', boxShadow: '0 18px 40px -18px rgba(15,23,42,0.25)' }}>
        <h1 style={{ margin: '0 0 8px', fontSize: 20, fontWeight: 800 }}>Sign in required</h1>
        <p style={{ margin: '0 0 18px', color: '#475569', lineHeight: 1.5 }}>Your session is not active. Sign in to continue to this workspace.</p>
        <a href={`/login?next=${next}`} style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', minHeight: 42, padding: '0 16px', borderRadius: 10, background: '#0f172a', color: '#ffffff', fontWeight: 700, textDecoration: 'none' }}>
          Sign in
        </a>
      </div>
    </div>
  );
}

function LogoutRoute() {
  useEffect(() => { clearDevAuthSkip(); logout(); }, []);
  return <Navigate to="/login" replace />;
}

function AdminRedirect() {
  useEffect(() => {
    const isDev = window.location.port === '5173' || window.location.port === '5174';
    if (isDev) {
      const subpath = window.location.pathname.replace(/^\/admin/, '') || '';
      window.location.href = `http://${window.location.hostname}:5175${subpath}${window.location.search}`;
    } else {
      window.location.href = `/admin/${window.location.search}`;
    }
  }, []);

  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 14, background: '#f8fafc', color: '#0f172a' }}>
      <div style={{ width: 44, height: 44, borderRadius: '50%', border: '3px solid rgba(5, 150, 105, 0.2)', borderTopColor: '#059669', animation: 'v2-spin 0.8s linear infinite' }} />
      <span style={{ fontSize: 12, fontWeight: 800, color: '#0f172a', letterSpacing: '0.1em' }}>LAUNCHING ADMIN CONSOLE</span>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <Toaster
        position="top-right"
        toastOptions={{
          style: {
            background: 'rgba(255, 255, 255, 0.92)',
            backdropFilter: 'blur(18px)',
            color: '#0f172a',
            border: '1.5px solid rgba(255, 255, 255, 0.95)',
            fontFamily: 'Inter, -apple-system, BlinkMacSystemFont, "SF Pro Display", sans-serif',
            fontSize: '13px',
            fontWeight: 650,
            borderRadius: '14px',
            boxShadow: '0 14px 36px -8px rgba(15, 23, 42, 0.18)',
          },
          success: { iconTheme: { primary: '#10b981', secondary: '#ffffff' } },
          error: { iconTheme: { primary: '#e11d48', secondary: '#ffffff' } },
        }}
      />

      <ExtensionProvider>
        <EditionSwitchHost />
        <Suspense fallback={<PageLoader />}>
          <GlobalPaletteHost />
          <GoogleSheetsToastHost />
          <PublishContactsModal />
          <Routes>
            {SwarmCommandPage ? (
              <Route path="/" element={<SwarmCommandPage />} />
            ) : (
              <Route path="/" element={IS_CONTACTS_PORTAL ? <ContactsPortalHome /> : <LandingLayout />}>
                {!IS_CONTACTS_PORTAL && <Route index element={<LandingHome />} />}
                <Route path="solutions" element={<Navigate to="/#how-it-works" replace />} />
                <Route path="architecture" element={<Navigate to="/#how-it-works" replace />} />
                <Route path="global-coverage" element={<Navigate to="/#markets" replace />} />
                <Route path="hardware" element={<Navigate to="/#how-it-works" replace />} />
                <Route path="story" element={<Navigate to="/#compliance" replace />} />
              </Route>
            )}
            <Route path="/why-us" element={<WhyUsPage />} />
            <Route path="/pricing" element={<PricingPage />} />
            <Route path="/extensions" element={<ExtensionsPage />} />
            <Route path="/api-docs" element={<ApiDocsPage />} />
            <Route path="/api-docs/:section" element={<ApiDocsPage />} />
            <Route path="/s/:token" element={<PublicShareView />} />
            <Route path="/l/:slug" element={<PublicShareView />} />
            <Route path="/contacts" element={<ContactsPortalHome />} />
            <Route path="/open-csv" element={<CsvQuickViewerPage />} />
            <Route path="/command" element={<RequireAuth><CommandCenter /></RequireAuth>} />
            <Route path="/folders" element={<RequireAuth><FoldersVaultPage /></RequireAuth>} />
            <Route path="/share" element={<RequireAuth><ShareHubPage /></RequireAuth>} />
            <Route path="/crm" element={<RequireAuth><CrmIntegrationsPage /></RequireAuth>} />
            <Route path="/crm/:section" element={<RequireAuth><CrmIntegrationsPage /></RequireAuth>} />
            <Route path="/login" element={<LoginV2 initialMode="signin" />} />
            <Route path="/signup" element={<LoginV2 initialMode="signup" />} />
            <Route path="/forgot-password" element={<LoginV2 initialMode="reset" />} />
            <Route path="/logout" element={<LogoutRoute />} />

            <Route path="/terms" element={<Terms />} />
            <Route path="/privacy" element={<Privacy />} />
            <Route path="/acceptable-use" element={<AcceptableUse />} />
            <Route path="/dpa" element={<Dpa />} />
            <Route path="/refund-policy" element={<RefundPolicy />} />
            <Route path="/opt-out" element={<OptOut />} />
            <Route path="/contact" element={<Contact />} />
            <Route path="/directory" element={<DirectoryPage />} />
            <Route path="/categories" element={<DirectoryPage />} />

            {/* Dynamic Programmatic SEO Engine Hubs */}
            <Route path="/leads/:countryCode" element={<SeoLandingPage />} />
            <Route path="/leads/:countryCode/:stateSlug" element={<SeoLandingPage />} />
            <Route path="/leads/:countryCode/:stateSlug/:citySlug" element={<SeoLandingPage />} />
            <Route path="/leads/:countryCode/:stateSlug/:citySlug/:subvectorSlug" element={<SeoLandingPage />} />

            <Route path="/admin" element={<AdminRedirect />} />
            <Route path="/admin/*" element={<AdminRedirect />} />

            <Route path="/app/*" element={<Navigate to="/command" replace />} />
            <Route path="/marketplace/*" element={<Navigate to="/command" replace />} />
            <Route path="/landing-legacy" element={<Navigate to={IS_DESKTOP ? '/command' : '/'} replace />} />
            <Route path="*" element={IS_CONTACTS_PORTAL ? <PublicShareView /> : <Navigate to={IS_DESKTOP ? '/command' : '/'} replace />} />
          </Routes>
        </Suspense>
      </ExtensionProvider>
    </ErrorBoundary>
  );
}
