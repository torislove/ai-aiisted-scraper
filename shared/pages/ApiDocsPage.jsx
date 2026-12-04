import React, { useEffect, useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
import toast from 'react-hot-toast';
import { Copy, Check, KeyRound, Laptop, Server, Coins, Globe, ArrowRight } from 'lucide-react';
import SingleScreenShell from '../ui/SingleScreenShell';
import LiquidButton from '../ui/LiquidButton';
import { API_URL, BACKEND_URL } from '../utils/apiConfig';
import { workspaceRequest } from '../utils/workspaceApi';
import SeoHead from '../seo/SeoHead';
import { API_ENDPOINTS, API_WORKFLOW_STEPS, buildApiSnippet } from './apiDocsData';
import { ApiMyKeysPanel, ApiRequestKeyPanel } from './ApiKeysPanel';
import ApiPlaygroundPanel from './ApiPlaygroundPanel';

const PLAYGROUND_KEY_STORE = 'locintel_playground_apikey';

export default function ApiDocsPage() {
  const [selectedId, setSelectedId] = useState(API_ENDPOINTS[0].id);
  const [lang, setLang] = useState('curl');
  const [copied, setCopied] = useState(false);
  const [copiedBase, setCopiedBase] = useState(false);
  const [apiKey, setApiKey] = useState(() => sessionStorage.getItem(PLAYGROUND_KEY_STORE) || '');
  const [showKey, setShowKey] = useState(false);
  const [tryMethod, setTryMethod] = useState('GET');
  const [tryPath, setTryPath] = useState('/api/v1/health');
  const [tryBody, setTryBody] = useState('{\n  "query": "paint store",\n  "city": "Chilakaluripet",\n  "country": "IN",\n  "edition": "client",\n  "maxLeads": 100\n}');
  const [tryOutput, setTryOutput] = useState('');
  const [runningTry, setRunningTry] = useState(false);
  const [viewMode, setViewMode] = useState('reference'); // 'reference' | 'my-keys' | 'request-key'

  const [myKeys, setMyKeys] = useState([]);
  const [keysLoading, setKeysLoading] = useState(false);
  const [signedIn, setSignedIn] = useState(false);
  const [newKeyForm, setNewKeyForm] = useState({ label: 'My App Key', editionScope: 'both', rateLimitPerMin: 30 });
  const [issuedRawKey, setIssuedRawKey] = useState('');
  const [creatingKey, setCreatingKey] = useState(false);

  const [form, setForm] = useState({ name: '', email: '', company: '', editionScope: 'both', expectedVolume: '10k - 50k leads/mo', useCase: '' });
  const [reqMsg, setReqMsg] = useState('');

  const active = API_ENDPOINTS.find((e) => e.id === selectedId) || API_ENDPOINTS[0];
  const apiOrigin = String(BACKEND_URL || 'https://api.scraper.co.in').replace(/\/+$/, '');
  const snippet = buildApiSnippet(lang, apiOrigin, active.id);

  const loadWorkspaceKeys = useCallback(async () => {
    setKeysLoading(true);
    try {
      const res = await workspaceRequest('/workspace/api-keys');
      setSignedIn(true);
      setMyKeys(Array.isArray(res.keys) ? res.keys : []);
    } catch (err) {
      if (err.statusCode === 401) setSignedIn(false);
    } finally {
      setKeysLoading(false);
    }
  }, []);

  useEffect(() => {
    if (viewMode === 'my-keys') loadWorkspaceKeys();
  }, [viewMode, loadWorkspaceKeys]);

  const updateKeyInput = (val) => {
    setApiKey(val);
    try {
      if (val) sessionStorage.setItem(PLAYGROUND_KEY_STORE, val);
      else sessionStorage.removeItem(PLAYGROUND_KEY_STORE);
    } catch (_) {}
  };

  const selectEndpoint = (ep) => {
    setSelectedId(ep.id);
    setTryMethod(ep.method === 'POST' ? 'POST' : ep.method === 'DELETE' ? 'DELETE' : 'GET');
    setTryPath(ep.path);
    setViewMode('reference');
  };

  const handleStepClick = (s) => {
    if (s.targetTab) {
      setViewMode(s.targetTab);
    } else if (s.targetEndpoint) {
      const ep = API_ENDPOINTS.find((x) => x.id === s.targetEndpoint);
      if (ep) selectEndpoint(ep);
    }
  };

  const handleCopy = () => {
    navigator.clipboard?.writeText(snippet);
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };

  const handleCopyBase = () => {
    navigator.clipboard?.writeText('https://api.scraper.co.in/api/v1');
    setCopiedBase(true);
    toast.success('Base URL copied!');
    setTimeout(() => setCopiedBase(false), 1600);
  };

  const runLiveTest = async () => {
    setRunningTry(true);
    setTryOutput('Sending request...');
    try {
      const target = `${apiOrigin}${tryPath}`;
      const opts = {
        method: tryMethod,
        headers: {
          ...(apiKey ? { 'x-api-key': apiKey } : {}),
          ...(tryMethod === 'POST' ? { 'Content-Type': 'application/json' } : {})
        }
      };
      if (tryMethod === 'POST') opts.body = tryBody;
      const res = await fetch(target, opts);
      const text = await res.text();
      setTryOutput(`HTTP ${res.status} ${res.statusText || ''}\n${text}`);
    } catch (err) {
      setTryOutput(`Error: ${err.message}`);
    } finally {
      setRunningTry(false);
    }
  };

  const createWorkspaceKey = async (e) => {
    e.preventDefault();
    setCreatingKey(true);
    try {
      const res = await workspaceRequest('/workspace/api-keys', {
        method: 'POST',
        body: JSON.stringify(newKeyForm)
      });
      setIssuedRawKey(res.rawKey || '');
      if (res.rawKey) updateKeyInput(res.rawKey);
      toast.success('Workspace API key generated & loaded into Playground!');
      loadWorkspaceKeys();
    } catch (err) {
      toast.error(err.message || 'Could not generate API key.');
    } finally {
      setCreatingKey(false);
    }
  };

  const revokeWorkspaceKey = async (id) => {
    try {
      await workspaceRequest(`/workspace/api-keys/${encodeURIComponent(id)}`, { method: 'DELETE' });
      toast.success('API key revoked.');
      loadWorkspaceKeys();
    } catch (err) {
      toast.error(err.message);
    }
  };

  const submitKeyRequest = async (e) => {
    e.preventDefault();
    setReqMsg('Submitting request...');
    try {
      const res = await fetch(`${API_URL}/public/api-interest`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form)
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) throw new Error(data?.error || 'Request failed');
      setReqMsg('Request sent to Admin! Once Admin clicks Approve, your key becomes active for your email.');
      setForm({ name: '', email: '', company: '', editionScope: 'both', expectedVolume: '10k - 50k leads/mo', useCase: '' });
    } catch (err) {
      setReqMsg(`Error: ${err.message}`);
    }
  };

  return (
    <SingleScreenShell
      title="Scraper.co.in Developer API (v1)"
      subtitle="Plain-English REST & Live Streaming API for Client city sweeps, Master district/state sweeps, CSV/vCard exports, Share links & CRM sync"
      badge="api.scraper.co.in"
      headerRight={(
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <div style={{ display: 'inline-flex', padding: 3, borderRadius: 9, background: '#f8fafc', border: '1px solid #e2e8f0', gap: 3 }}>
            {[
              ['reference', 'Docs & Playground'],
              ['my-keys', 'My API Keys'],
              ['request-key', 'Ask for Key']
            ].map(([mode, label]) => (
              <button
                key={mode}
                type="button"
                onClick={() => setViewMode(mode)}
                style={{
                  height: 28, padding: '0 10px', borderRadius: 7,
                  border: viewMode === mode ? '1px solid #cbd5e1' : 'none',
                  background: viewMode === mode ? '#ffffff' : 'transparent',
                  color: '#0b1220', fontSize: 11.5, fontWeight: 700, cursor: 'pointer',
                  transition: 'all 150ms ease'
                }}
              >
                {label}
              </button>
            ))}
          </div>
          <LiquidButton variant="primary" size="sm" icon={KeyRound} onClick={() => setViewMode('request-key')} style={{ height: 32, padding: '0 12px' }}>
            Ask for API Key
          </LiquidButton>
        </div>
      )}
    >
      <SeoHead
        title="Developer API v1 & Playground (Client, Master, Zones, SSE, CRM) | Scraper.co.in"
        description="Made in India Zero-Chromium B2B Scraper API v1: POST /api/v1/search (City), POST /api/v1/master/search (District/State), live SSE streams, CSV/vCard exports, and CRM webhooks across IN, US, GB, AU & AE."
        path="/api-docs"
      />

      {viewMode === 'my-keys' ? (
        <ApiMyKeysPanel
          signedIn={signedIn}
          keysLoading={keysLoading}
          myKeys={myKeys}
          newKeyForm={newKeyForm}
          setNewKeyForm={setNewKeyForm}
          creatingKey={creatingKey}
          createWorkspaceKey={createWorkspaceKey}
          issuedRawKey={issuedRawKey}
          updateKeyInput={updateKeyInput}
          setViewMode={setViewMode}
          revokeWorkspaceKey={revokeWorkspaceKey}
        />
      ) : viewMode === 'request-key' ? (
        <ApiRequestKeyPanel
          form={form}
          setForm={setForm}
          submitKeyRequest={submitKeyRequest}
          reqMsg={reqMsg}
        />
      ) : (
        <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', gap: 10 }}>
          {/* Hero Base URL + Billing Strip */}
          <div style={{ padding: '10px 14px', borderRadius: 12, background: '#ffffff', border: '1px solid #e2e8f0', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10, flexShrink: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', fontSize: 12 }}>
              <span style={{ width: 8, height: 8, borderRadius: 99, background: '#10b981', boxShadow: '0 0 0 4px rgba(16,185,129,0.18)', display: 'inline-block' }} />
              <Globe size={14} color="#0b1220" />
              <strong style={{ color: '#0b1220' }}>Base URL:</strong>
              <code style={{ padding: '3px 8px', borderRadius: 7, background: '#f8fafc', border: '1px solid #cbd5e1', fontWeight: 800, color: '#0b1220' }}>https://api.scraper.co.in/api/v1</code>
              <button type="button" onClick={handleCopyBase} style={{ padding: '3px 8px', borderRadius: 7, border: '1px solid #cbd5e1', background: '#ffffff', fontSize: 11, fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                {copiedBase ? <Check size={11} color="#059669" /> : <Copy size={11} />} Copy
              </button>
              <span style={{ padding: '2px 8px', borderRadius: 999, background: '#ecfdf5', color: '#047857', fontWeight: 750, fontSize: 11 }}>
                Made in India · 2 Free Sandbox Credits · Paid API Tiers Coming Soon
              </span>
            </div>
            <Link to="/pricing?tab=api" style={{ padding: '6px 12px', borderRadius: 8, background: '#0b1220', color: '#ffffff', fontSize: 11.5, fontWeight: 750, textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <Coins size={12} color="#fbbf24" /> Buy API Plan / Credits
            </Link>
          </div>

          {/* 4-Step Animated Visual Flow */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 8, flexShrink: 0 }}>
            {API_WORKFLOW_STEPS.map((s) => (
              <button
                key={s.step}
                type="button"
                onClick={() => handleStepClick(s)}
                style={{
                  textAlign: 'left', padding: '9px 11px', borderRadius: 11,
                  background: '#ffffff', border: '1px solid #e2e8f0', cursor: 'pointer',
                  display: 'flex', flexDirection: 'column', gap: 3, transition: 'transform 160ms ease, border-color 160ms ease'
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%' }}>
                  <span style={{ fontSize: 10.5, fontWeight: 850, color: '#d97706' }}>STEP {s.step}</span>
                  <ArrowRight size={11} color="#94a3b8" />
                </div>
                <div style={{ fontSize: 12, fontWeight: 800, color: '#0b1220' }}>{s.title}</div>
                <div style={{ fontSize: 11, color: '#64748b', lineHeight: 1.35 }}>{s.desc}</div>
              </button>
            ))}
          </div>

          {/* Client vs Master Strip */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, flexShrink: 0 }}>
            <div style={{ padding: '8px 12px', borderRadius: 11, background: '#ffffff', border: '1px solid #e2e8f0', display: 'flex', alignItems: 'center', gap: 9, fontSize: 12 }}>
              <Laptop size={15} color="#0284c7" style={{ flexShrink: 0 }} />
              <span><strong>Client API (<code>/api/v1/search</code>):</strong> Single cities, towns &amp; mandals, CSV/vCard exports &amp; CRM push.</span>
            </div>
            <div style={{ padding: '8px 12px', borderRadius: 11, background: '#ffffff', border: '1px solid #e2e8f0', display: 'flex', alignItems: 'center', gap: 9, fontSize: 12 }}>
              <Server size={15} color="#059669" style={{ flexShrink: 0 }} />
              <span><strong>Master API (<code>/api/v1/master/search</code>):</strong> Full District/County/LGA/Emirate &amp; State sweeps only.</span>
            </div>
          </div>

          {/* Endpoint List + Plain-English Guide & Playground */}
          <div style={{ flex: 1, minHeight: 0, display: 'grid', gridTemplateColumns: 'minmax(240px, 305px) minmax(0, 1fr)', gap: 14 }}>
            <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: 14, padding: 10, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 5 }}>
              {API_ENDPOINTS.map((ep) => {
                const isAct = ep.id === active.id;
                return (
                  <button
                    key={ep.id}
                    type="button"
                    onClick={() => selectEndpoint(ep)}
                    style={{
                      textAlign: 'left', padding: '8px 10px', borderRadius: 9, cursor: 'pointer',
                      border: isAct ? '1.5px solid #d97706' : '1px solid #f1f5f9',
                      background: isAct ? '#fffbeb' : '#ffffff',
                      display: 'flex', flexDirection: 'column', gap: 2, transition: 'all 140ms ease'
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <span style={{ fontSize: 10, fontWeight: 800, padding: '1px 6px', borderRadius: 5, background: ep.method === 'POST' ? '#ecfdf5' : ep.method === 'DELETE' ? '#fff1f2' : '#f0f9ff', color: ep.method === 'POST' ? '#047857' : ep.method === 'DELETE' ? '#be123c' : '#0369a1' }}>
                        {ep.method}
                      </span>
                      <span style={{ fontSize: 11.5, fontWeight: 700, color: '#0b1220', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{ep.path.split('?')[0]}</span>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span style={{ fontSize: 10.5, color: '#64748b' }}>{ep.plainTitle || ep.group}</span>
                      {ep.scope === 'master' && <span style={{ fontSize: 9.5, fontWeight: 800, color: '#b45309' }}>Master</span>}
                    </div>
                  </button>
                );
              })}
            </div>

            <ApiPlaygroundPanel
              active={active}
              lang={lang}
              setLang={setLang}
              snippet={snippet}
              copied={copied}
              handleCopy={handleCopy}
              apiKey={apiKey}
              updateKeyInput={updateKeyInput}
              showKey={showKey}
              setShowKey={setShowKey}
              tryMethod={tryMethod}
              setTryMethod={setTryMethod}
              tryPath={tryPath}
              setTryPath={setTryPath}
              tryBody={tryBody}
              setTryBody={setTryBody}
              tryOutput={tryOutput}
              runningTry={runningTry}
              runLiveTest={runLiveTest}
            />
          </div>
        </div>
      )}
    </SingleScreenShell>
  );
}
