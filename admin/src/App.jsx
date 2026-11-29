import React, { Suspense, lazy, useState, useEffect } from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import AdminLayout from './components/AdminLayout';
import AdminLogin from './views/AdminLogin';
import { adminFetch, getAuthToken } from './apiConfig';

const AdminOverview = lazy(() => import('./views/AdminOverview'));
const AdminDataVault = lazy(() => import('./views/AdminDataVault'));
const AdminCountries = lazy(() => import('./views/AdminCountries'));
const AdminClients = lazy(() => import('./views/AdminClients'));

function PageLoader() {
  return (
    <div style={{ minHeight: '60vh', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 12 }}>
      <div
        style={{
          width: 36,
          height: 36,
          borderRadius: '50%',
          border: '3px solid rgba(217, 119, 6, 0.2)',
          borderTopColor: '#d97706',
          animation: 'v2-spin 0.8s linear infinite'
        }}
      />
      <span style={{ fontSize: 11, fontWeight: 800, color: '#64748b', letterSpacing: '0.14em' }}>
        LOADING COMMAND CONSOLE
      </span>
    </div>
  );
}

export default function App() {
  const [isAuthenticated, setIsAuthenticated] = useState(() => Boolean(getAuthToken()));

  const handleLoginSuccess = () => {
    setIsAuthenticated(true);
  };

  const handleLogout = async () => {
    try {
      if (getAuthToken()) {
        await adminFetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
      }
      localStorage.removeItem('scraper_auth_token');
      localStorage.removeItem('token');
      localStorage.removeItem('admin_user');
    } catch (_) {}
    setIsAuthenticated(false);
  };

  useEffect(() => {
    let active = true;
    const verifySession = async () => {
      if (!getAuthToken()) return;
      try {
        const res = await adminFetch('/api/auth/me');
        const json = await res.json().catch(() => ({}));
        if (!res.ok || json?.user?.role !== 'admin') {
          if (active) handleLogout();
        }
      } catch (_) {}
    };
    verifySession();
    const onUnauthorized = () => handleLogout();
    window.addEventListener('scraper:admin_unauthorized', onUnauthorized);
    return () => {
      active = false;
      window.removeEventListener('scraper:admin_unauthorized', onUnauthorized);
    };
  }, []);

  if (!isAuthenticated) {
    return <AdminLogin onLoginSuccess={handleLoginSuccess} />;
  }

  return (
    <Suspense fallback={<PageLoader />}>
      <Routes>
        <Route path="/" element={<AdminLayout onLogout={handleLogout} />}>
          <Route index element={<AdminOverview />} />
          <Route path="data-vault" element={<AdminDataVault />} />
          <Route path="countries" element={<AdminCountries />} />
          <Route path="clients" element={<AdminClients />} />
          {/* Backward compatibility redirects */}
          <Route path="customers" element={<Navigate to="/clients" replace />} />
          <Route path="trending" element={<Navigate to="/countries" replace />} />
          <Route path="popups" element={<Navigate to="/" replace />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
  );
}
