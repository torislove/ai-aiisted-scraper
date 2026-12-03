import React, { useEffect, useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
import toast from 'react-hot-toast';
import {
  Code2, Copy, Check, KeyRound, Send, Play, Terminal, ShieldCheck, Eye, EyeOff, Plus, Trash2, Laptop, Server, ArrowRight, Coins
} from 'lucide-react';
import SingleScreenShell from '../ui/SingleScreenShell';
import LiquidButton from '../ui/LiquidButton';
import { API_URL, BACKEND_URL } from '../utils/apiConfig';
import { workspaceRequest } from '../utils/workspaceApi';
import SeoHead from '../seo/SeoHead';
import { API_ENDPOINTS, API_PRICING_TIERS, API_ERRORS, buildApiSnippet } from './apiDocsData';

const PLAYGROUND_KEY_STORE = 'locintel_playground_apikey';
const SCOPE_BADGE = { client: 'Client Only', master: 'Master Only', both: 'Client + Master' };

export default function ApiDocsPage() {
  const [selectedId, setSelectedId] = useState(API_ENDPOINTS[0].id);
  const [lang, setLang] = useState('curl');
  const [copied, setCopied] = useState(false);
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

  const handleCopy = () => {
    navigator.clipboard?.writeText(snippet);
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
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
      title="Developer API (v1)"
      subtitle="API for Client city sweeps, Master territory grids, CSV exports, Share links & CRM sync"
      badge="Client + Master"
      headerRight={(
        <div style={{ display: 'inline-flex', padding: 3, borderRadius: 9, background: '#f8fafc', border: '1px solid #e2e8f0', gap: 3 }}>
          {[
            ['reference', 'Docs & Playground'],
            ['my-keys', 'My API Keys'],
            ['request-key', 'Request Custom Key']
          ].map(([mode, label]) => (
            <button
              key={mode}
              type="button"
              onClick={() => setViewMode(mode)}
              style={{
                height: 28,
                padding: '0 10px',
                borderRadius: 7,
                border: viewMode === mode ? '1px solid #cbd5e1' : 'none',
                background: viewMode === mode ? '#ffffff' : 'transparent',
                color: '#0b1220',
                fontSize: 11.5,
                fontWeight: 700,
                cursor: 'pointer'
              }}
            >
              {label}
            </button>
          ))}
        </div>
      )}
    >
      <SeoHead
        title="Developer API & Keys Console | Scraper.co.in"
        description="REST & SSE Developer API for Client and Master workspaces."
        path="/api-docs"
      />

      {viewMode === 'my-keys' ? (
        <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', display: 'grid', gridTemplateColumns: 'minmax(300px, 430px) minmax(0, 1fr)', gap: 14, alignItems: 'start' }}>
          <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: 14, padding: 18, display: 'flex', flexDirection: 'column', gap: 10 }}>
            <h2 style={{ margin: 0, fontSize: 15.5, fontWeight: 800, display: 'flex', alignItems: 'center', gap: 7 }}>
              <KeyRound size={16} color="#059669" /> Generate Client or Master API Key
            </h2>
            <p style={{ margin: 0, fontSize: 12, color: '#475569', lineHeight: 1.5 }}>
              Signed-in Client and Master users can create API keys immediately, view keys approved for them by Admin, and test them live in the Playground.
            </p>
            {!signedIn && !keysLoading ? (
              <div style={{ padding: 14, borderRadius: 10, background: '#fffbeb', border: '1px solid #fde68a', fontSize: 12.5, color: '#92400e', display: 'flex', flexDirection: 'column', gap: 10 }}>
                <span>Sign in first to create and view your workspace API keys, or use <strong>Request Custom Key</strong> if you do not have an account yet.</span>
                <Link to="/login" style={{ width: 'fit-content', padding: '7px 14px', borderRadius: 8, background: '#0b1220', color: '#ffffff', textDecoration: 'none', fontWeight: 750, fontSize: 12 }}>
                  Sign In to Workspace
                </Link>
              </div>
            ) : (
              <form onSubmit={createWorkspaceKey} style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
                <div>
                  <label htmlFor="ws-key-label" style={{ display: 'block', fontSize: 11, fontWeight: 700, marginBottom: 4 }}>Key Label</label>
                  <input id="ws-key-label" name="label" required value={newKeyForm.label} onChange={(e) => setNewKeyForm({ ...newKeyForm, label: e.target.value })} style={{ width: '100%', height: 34, padding: '0 10px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 12 }} />
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 110px', gap: 8 }}>
                  <div>
                    <label htmlFor="ws-key-scope" style={{ display: 'block', fontSize: 11, fontWeight: 700, marginBottom: 4 }}>Edition Scope</label>
                    <select id="ws-key-scope" name="editionScope" value={newKeyForm.editionScope} onChange={(e) => setNewKeyForm({ ...newKeyForm, editionScope: e.target.value })} style={{ width: '100%', height: 34, padding: '0 8px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 12, background: '#ffffff' }}>
                      <option value="both">Client + Master (Full Access)</option>
                      <option value="client">Client Only (City Sweeps)</option>
                      <option value="master">Master Only (Territory Sweeps)</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="ws-key-rate" style={{ display: 'block', fontSize: 11, fontWeight: 700, marginBottom: 4 }}>Req / min</label>
                    <input id="ws-key-rate" name="rateLimitPerMin" type="number" min={5} max={60} value={newKeyForm.rateLimitPerMin} onChange={(e) => setNewKeyForm({ ...newKeyForm, rateLimitPerMin: Number(e.target.value) })} style={{ width: '100%', height: 34, padding: '0 8px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 12 }} />
                  </div>
                </div>
                <LiquidButton type="submit" variant="primary" size="md" icon={Plus} loading={creatingKey}>
                  Generate API Key Now
                </LiquidButton>
              </form>
            )}
            {issuedRawKey && (
              <div style={{ padding: 10, borderRadius: 10, background: '#ecfdf5', border: '1px solid #6ee7b7', fontSize: 11.5 }}>
                <div style={{ fontWeight: 800, color: '#047857', marginBottom: 4 }}>Your New API Key (copy now — shown once):</div>
                <code style={{ display: 'block', wordBreak: 'break-all', marginBottom: 8 }}>{issuedRawKey}</code>
                <div style={{ display: 'flex', gap: 6 }}>
                  <button type="button" onClick={() => { navigator.clipboard?.writeText(issuedRawKey); toast.success('Key copied'); }} style={{ padding: '4px 10px', borderRadius: 6, border: 'none', background: '#059669', color: '#fff', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}>Copy Key</button>
                  <button type="button" onClick={() => { updateKeyInput(issuedRawKey); setViewMode('reference'); }} style={{ padding: '4px 10px', borderRadius: 6, border: '1px solid #059669', background: '#ffffff', color: '#047857', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}>Test in Playground</button>
                </div>
              </div>
            )}
          </div>

          <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: 14, padding: 18, display: 'flex', flexDirection: 'column', gap: 10 }}>
            <h3 style={{ margin: 0, fontSize: 14.5, fontWeight: 800 }}>Your Active &amp; Admin-Approved Keys ({myKeys.length})</h3>
            <p style={{ margin: 0, fontSize: 12, color: '#64748b' }}>
              Pass your key cleanly via header <code>x-api-key: sk_live_...</code> or <code>Authorization: Bearer sk_live_...</code>.
            </p>
            {keysLoading ? (
              <div style={{ fontSize: 12.5, color: '#64748b' }}>Loading your API keys...</div>
            ) : myKeys.length === 0 ? (
              <div style={{ padding: 18, borderRadius: 10, background: '#f8fafc', border: '1px dashed #cbd5e1', fontSize: 12.5, color: '#64748b' }}>
                No keys on this workspace yet. Generate one on the left or ask Admin to approve your access request.
              </div>
            ) : myKeys.map((k) => (
              <div key={k.id} style={{ padding: 10, borderRadius: 10, border: '1px solid #e2e8f0', background: '#f8fafc', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <div>
                  <strong style={{ fontSize: 12.5 }}>{k.label}</strong>{' '}
                  <span style={{ fontSize: 10, fontWeight: 800, padding: '1px 6px', borderRadius: 5, background: '#f0f9ff', color: '#0369a1' }}>{SCOPE_BADGE[k.editionScope] || 'Client + Master'}</span>{' '}
                  <span style={{ fontSize: 10, fontWeight: 800, padding: '1px 6px', borderRadius: 5, background: '#ecfdf5', color: '#047857' }}>
                    {k.scrapeCreditsRemaining == null ? 'Unlimited scrapes' : `${k.scrapeCreditsRemaining} scrapes left`}
                  </span>{' '}
                  <code style={{ fontSize: 11, color: '#64748b' }}>{k.keyPrefix}…</code>
                  <div style={{ fontSize: 11, color: '#64748b' }}>
                    Tier: {(k.apiTier || 'sandbox').toUpperCase()} · {k.usageCount || 0} requests · {k.rateLimitPerMin}/min · {k.active ? 'Active' : 'Revoked'}
                  </div>
                </div>
                {k.active && (
                  <button type="button" onClick={() => revokeWorkspaceKey(k.id)} title="Revoke API key" style={{ padding: '5px 9px', borderRadius: 7, border: '1px solid #fecdd3', background: '#fff1f2', color: '#be123c', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11, fontWeight: 700 }}>
                    <Trash2 size={12} /> Revoke
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      ) : viewMode === 'request-key' ? (
        <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', display: 'grid', gridTemplateColumns: 'minmax(300px, 500px) minmax(260px, 1fr)', gap: 14, alignItems: 'start' }}>
          <form onSubmit={submitKeyRequest} style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: 14, padding: 18, display: 'flex', flexDirection: 'column', gap: 10 }}>
            <h2 style={{ margin: 0, fontSize: 16, fontWeight: 800 }}>Request Developer API Access</h2>
            <p style={{ margin: 0, fontSize: 12, color: '#64748b' }}>
              Submitted requests go straight to Admin for instant 1-click key generation. Once approved, your key works under both Client and Master endpoints you choose below.
            </p>
            <input id="api-req-name" name="name" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Your name" style={{ height: 36, padding: '0 10px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 12.5 }} />
            <input id="api-req-email" name="email" required type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="you@company.com" style={{ height: 36, padding: '0 10px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 12.5 }} />
            <input id="api-req-company" name="company" value={form.company} onChange={(e) => setForm({ ...form, company: e.target.value })} placeholder="Company / App name" style={{ height: 36, padding: '0 10px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 12.5 }} />
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              <select id="api-req-edition" name="editionScope" value={form.editionScope} onChange={(e) => setForm({ ...form, editionScope: e.target.value })} style={{ height: 36, padding: '0 8px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 12, background: '#ffffff' }}>
                <option value="both">Client + Master (Full)</option>
                <option value="client">Client Only</option>
                <option value="master">Master Territory Only</option>
              </select>
              <select id="api-req-volume" name="expectedVolume" value={form.expectedVolume} onChange={(e) => setForm({ ...form, expectedVolume: e.target.value })} style={{ height: 36, padding: '0 8px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 12, background: '#ffffff' }}>
                <option value="10k - 50k leads/mo">10k - 50k leads/mo</option>
                <option value="50k - 250k leads/mo">50k - 250k leads/mo</option>
                <option value="250k+ leads/mo">250k+ leads/mo</option>
              </select>
            </div>
            <textarea id="api-req-usecase" name="useCase" rows={3} value={form.useCase} onChange={(e) => setForm({ ...form, useCase: e.target.value })} placeholder="Describe what you want to automate (e.g. sync leads to Zoho / CSV portal)" style={{ padding: 10, borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 12.5 }} />
            <LiquidButton type="submit" variant="primary" size="md" icon={Send}>Submit Key Request</LiquidButton>
            {reqMsg && <div style={{ fontSize: 12, fontWeight: 700, color: '#047857' }}>{reqMsg}</div>}
          </form>

          <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: 14, padding: 18, display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <h3 style={{ margin: 0, fontSize: 14, fontWeight: 800 }}>Developer API Plans &amp; Quotas</h3>
              <Link to="/pricing?tab=api" style={{ fontSize: 11.5, fontWeight: 800, color: '#b45309', textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                View API Pricing <ArrowRight size={12} />
              </Link>
            </div>
            {API_PRICING_TIERS.map((t) => (
              <div key={t.name} style={{ padding: 10, borderRadius: 10, border: '1px solid #e2e8f0', background: '#f8fafc' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <b style={{ fontSize: 12.5 }}>{t.name}</b>
                  {t.price && <span style={{ fontSize: 11.5, fontWeight: 800, color: '#0b1220' }}>{t.price}</span>}
                </div>
                <div style={{ fontSize: 11.5, color: '#047857', fontWeight: 700, marginTop: 2 }}>{t.quota}</div>
                <div style={{ fontSize: 11.5, color: '#64748b' }}>{t.concurrency} · {t.note}</div>
              </div>
            ))}
            <h4 style={{ margin: '6px 0 0', fontSize: 12.5, fontWeight: 800 }}>Common Status Codes</h4>
            {API_ERRORS.map((e) => (
              <div key={e.code} style={{ fontSize: 12, color: '#475569' }}><code>{e.code}</code> — {e.meaning}</div>
            ))}
          </div>
        </div>
      ) : (
        <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ padding: '9px 12px', borderRadius: 12, background: '#ffffff', border: '1px solid #e2e8f0', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, flexShrink: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', fontSize: 11.5, color: '#334155' }}>
              <span style={{ fontWeight: 800, color: '#0b1220' }}>How API Billing Works:</span>
              <span style={{ padding: '2px 8px', borderRadius: 999, background: '#ecfdf5', color: '#047857', fontWeight: 750 }}>1 API Scrape Credit = 1 Full City or District/State Sweep (unlimited leads inside)</span>
              <span>· Included: <strong>2 Free Sandbox Test Scrapes</strong> for developers</span>
            </div>
            <Link to="/pricing?tab=api" style={{ padding: '5px 11px', borderRadius: 8, background: '#0b1220', color: '#ffffff', fontSize: 11.5, fontWeight: 750, textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <Coins size={12} color="#fbbf24" /> Buy API Plan / Credits
            </Link>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, flexShrink: 0 }}>
            <div style={{ padding: '8px 12px', borderRadius: 11, background: '#ffffff', border: '1px solid #e2e8f0', display: 'flex', alignItems: 'center', gap: 9, fontSize: 12 }}>
              <Laptop size={15} color="#0284c7" style={{ flexShrink: 0 }} />
              <span><strong>Client API (<code>/api/v1/search</code>):</strong> Single-city micro-zones, CSV/vCard exports, Share links &amp; CRM push.</span>
            </div>
            <div style={{ padding: '8px 12px', borderRadius: 11, background: '#ffffff', border: '1px solid #e2e8f0', display: 'flex', alignItems: 'center', gap: 9, fontSize: 12 }}>
              <Server size={15} color="#059669" style={{ flexShrink: 0 }} />
              <span><strong>Master API (<code>/api/v1/master/search</code>):</strong> Strict District/County/LGA/Emirate &amp; State fleet sweeps only.</span>
            </div>
          </div>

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
                      display: 'flex', flexDirection: 'column', gap: 2
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <span style={{ fontSize: 10, fontWeight: 800, padding: '1px 6px', borderRadius: 5, background: ep.method === 'POST' ? '#ecfdf5' : ep.method === 'DELETE' ? '#fff1f2' : '#f0f9ff', color: ep.method === 'POST' ? '#047857' : ep.method === 'DELETE' ? '#be123c' : '#0369a1' }}>
                        {ep.method}
                      </span>
                      <span style={{ fontSize: 11.5, fontWeight: 700, color: '#0b1220', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{ep.path.split('?')[0]}</span>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span style={{ fontSize: 10.5, color: '#64748b' }}>{ep.group}</span>
                      {ep.scope === 'master' && <span style={{ fontSize: 9.5, fontWeight: 800, color: '#b45309' }}>Master</span>}
                    </div>
                  </button>
                );
              })}
            </div>

            <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: 14, padding: 14, minHeight: 0, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ borderBottom: '1px solid #e2e8f0', paddingBottom: 8 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <span style={{ fontSize: 11, fontWeight: 800, padding: '2px 8px', borderRadius: 6, background: '#0b1220', color: '#ffffff' }}>{active.method}</span>
                  <code style={{ fontSize: 13.5, fontWeight: 800, color: '#0b1220' }}>{active.path}</code>
                </div>
                <p style={{ margin: '5px 0 3px', fontSize: 12.5, color: '#334155' }}>{active.desc}</p>
                <div style={{ fontSize: 11.5, color: '#64748b' }}>{active.params}</div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 5 }}>
                    <span style={{ fontSize: 11.5, fontWeight: 800, display: 'inline-flex', alignItems: 'center', gap: 5 }}><Code2 size={13} /> Code Sample</span>
                    <div style={{ display: 'flex', gap: 4 }}>
                      {['curl', 'node', 'python'].map((l) => (
                        <button key={l} type="button" onClick={() => setLang(l)} style={{ padding: '2px 7px', borderRadius: 6, border: '1px solid #cbd5e1', background: lang === l ? '#0b1220' : '#ffffff', color: lang === l ? '#ffffff' : '#334155', fontSize: 10.5, fontWeight: 700, cursor: 'pointer' }}>{l}</button>
                      ))}
                      <button type="button" onClick={handleCopy} style={{ padding: '2px 7px', borderRadius: 6, border: '1px solid #cbd5e1', background: '#f8fafc', fontSize: 10.5, fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                        {copied ? <Check size={11} /> : <Copy size={11} />}
                      </button>
                    </div>
                  </div>
                  <pre style={{ margin: 0, padding: 10, borderRadius: 10, background: '#f8fafc', border: '1px solid #e2e8f0', color: '#0b1220', fontSize: 11, overflowX: 'auto', maxHeight: 165 }}>{snippet}</pre>
                </div>

                <div>
                  <div style={{ fontSize: 11.5, fontWeight: 800, marginBottom: 5, display: 'flex', alignItems: 'center', gap: 5 }}>
                    <Terminal size={13} color="#059669" /> Response JSON
                  </div>
                  <pre style={{ margin: 0, padding: 10, borderRadius: 10, background: '#f8fafc', border: '1px solid #e2e8f0', color: '#0b1220', fontSize: 11, overflowX: 'auto', maxHeight: 165 }}>{active.response}</pre>
                </div>
              </div>

              <div style={{ padding: 12, borderRadius: 12, background: '#f8fafc', border: '1px solid #e2e8f0', display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                  <span style={{ fontSize: 12, fontWeight: 800, display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                    <ShieldCheck size={14} color="#059669" /> Interactive API Playground
                  </span>
                  <span style={{ fontSize: 11, color: '#64748b' }}>Header: <code>x-api-key</code> · Webhooks signed via <code>X-Scraper-Signature</code></span>
                </div>
                <div style={{ display: 'flex', gap: 7, flexWrap: 'wrap' }}>
                  <div style={{ position: 'relative', display: 'flex', width: 205 }}>
                    <input id="api-try-key" name="apiKey" type={showKey ? 'text' : 'password'} value={apiKey} onChange={(e) => updateKeyInput(e.target.value)} placeholder="x-api-key (sk_live_...)" style={{ width: '100%', height: 32, padding: '0 28px 0 9px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 11.5, background: '#ffffff' }} />
                    <button type="button" onClick={() => setShowKey((v) => !v)} aria-label="Toggle API key" style={{ position: 'absolute', right: 6, top: 7, border: 'none', background: 'transparent', color: '#64748b', cursor: 'pointer' }}>
                      {showKey ? <EyeOff size={13} /> : <Eye size={13} />}
                    </button>
                  </div>
                  <select id="api-try-method" name="tryMethod" value={tryMethod} onChange={(e) => setTryMethod(e.target.value)} style={{ width: 82, height: 32, padding: '0 6px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 11.5, fontWeight: 700, background: '#ffffff' }}>
                    <option value="GET">GET</option>
                    <option value="POST">POST</option>
                    <option value="DELETE">DELETE</option>
                  </select>
                  <input id="api-try-path" name="tryPath" value={tryPath} onChange={(e) => setTryPath(e.target.value)} style={{ flex: 1, minWidth: 160, height: 32, padding: '0 9px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 11.5, fontFamily: 'monospace', background: '#ffffff' }} />
                  <LiquidButton variant="primary" size="sm" icon={Play} loading={runningTry} onClick={runLiveTest} style={{ height: 32, padding: '0 12px' }}>Run</LiquidButton>
                </div>
                {tryMethod === 'POST' && (
                  <textarea id="api-try-body" name="tryBody" rows={3} value={tryBody} onChange={(e) => setTryBody(e.target.value)} style={{ width: '100%', padding: 8, borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 11, fontFamily: 'monospace', background: '#ffffff' }} />
                )}
                {tryOutput && (
                  <pre style={{ margin: 0, padding: 8, borderRadius: 8, background: '#ffffff', border: '1px solid #cbd5e1', color: '#047857', fontSize: 11, maxHeight: 110, overflow: 'auto' }}>{tryOutput}</pre>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </SingleScreenShell>
  );
}
