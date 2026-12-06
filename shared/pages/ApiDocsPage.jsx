import React, { useEffect, useState, useCallback, useRef } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import { Copy, Check, KeyRound, Laptop, Server, Globe, ArrowRight, ShieldCheck, Search } from 'lucide-react';
import SingleScreenShell from '../ui/SingleScreenShell';
import LiquidButton from '../ui/LiquidButton';
import { API_URL } from '../utils/apiConfig';
import { workspaceRequest } from '../utils/workspaceApi';
import SeoHead from '../seo/SeoHead';
import { API_ENDPOINTS, API_WORKFLOW_STEPS, buildApiSnippet } from './apiDocsData';
import { ApiMyKeysPanel, ApiRequestKeyPanel } from './ApiKeysPanel';
import ApiPlaygroundPanel from './ApiPlaygroundPanel';

const PLAYGROUND_KEY_STORE = 'locintel_playground_apikey';

export default function ApiDocsPage() {
  const { section } = useParams();
  const navigate = useNavigate();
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
  const [environment, setEnvironment] = useState(() => ['localhost', '127.0.0.1'].includes(window.location.hostname) ? 'local' : 'production');
  const [approvedRequests, setApprovedRequests] = useState([]);
  const [claimingRequestId, setClaimingRequestId] = useState('');
  const [endpointFilter, setEndpointFilter] = useState('');
  const playgroundAbortRef = useRef(null);

  const [myKeys, setMyKeys] = useState([]);
  const [keysLoading, setKeysLoading] = useState(false);
  const [signedIn, setSignedIn] = useState(false);
  const [newKeyForm, setNewKeyForm] = useState({ label: 'My App Key', editionScope: 'both', rateLimitPerMin: 30 });
  const [issuedRawKey, setIssuedRawKey] = useState('');
  const [creatingKey, setCreatingKey] = useState(false);

  const [form, setForm] = useState({ name: '', email: '', company: '', editionScope: 'both', expectedVolume: '10k - 50k leads/mo', useCase: '' });
  const [reqMsg, setReqMsg] = useState('');

  const endpointSection = API_ENDPOINTS.some((e) => e.id === section);
  const active = API_ENDPOINTS.find((e) => e.id === (endpointSection ? section : selectedId)) || API_ENDPOINTS[0];
  const pageMode = section === 'keys' ? 'my-keys' : section === 'request-key' ? 'request-key' : 'reference';
  const viewMode = pageMode === 'my-keys' ? 'my-keys' : pageMode === 'request-key' ? 'request-key' : 'reference';
  const apiOrigin = environment === 'local' ? 'http://localhost:5002' : 'https://api.scraper.co.in';
  const baseUrl = `${apiOrigin}/api/v1`;
  const snippet = buildApiSnippet(lang, apiOrigin, active.id);

  useEffect(() => {
    if (!endpointSection) return;
    const samplePaths = {
      job: '/api/v1/jobs/YOUR_JOB_ID?limit=100&offset=0', stop: '/api/v1/jobs/YOUR_JOB_ID/stop',
      resume: '/api/v1/jobs/YOUR_JOB_ID/resume', export: '/api/v1/jobs/YOUR_JOB_ID/export?format=csv',
      'share-revoke': '/api/v1/shares/YOUR_SHARE_TOKEN', stream: '/api/v1/stream/YOUR_JOB_ID'
    };
    const templates = {
      search: { query: 'paint store', city: 'Chilakaluripet', country: 'IN', maxLeads: 100 },
      'master-search': { query: 'roofing contractors', location: 'Harris County, Texas', country: 'US', maxLeads: 500 },
      shares: { jobId: 'YOUR_JOB_ID', title: 'Client leads', recipientEmails: ['client@example.com'] },
      'crm-push': { connectionId: 'YOUR_CRM_CONNECTION_ID', jobId: 'YOUR_JOB_ID' }
    };
    setTryMethod(active.method === 'POST' ? 'POST' : active.method === 'DELETE' ? 'DELETE' : 'GET');
    setTryPath(samplePaths[active.id] || active.path);
    setTryBody(JSON.stringify(templates[active.id] || {}, null, 2));
  }, [section]);

  const loadWorkspaceKeys = useCallback(async () => {
    setKeysLoading(true);
    try {
      const res = await workspaceRequest('/workspace/api-keys');
      setSignedIn(true);
      setMyKeys(Array.isArray(res.keys) ? res.keys : []);
      const requestRes = await workspaceRequest('/workspace/api-interest');
      setApprovedRequests(Array.isArray(requestRes.requests) ? requestRes.requests : []);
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
    navigate(`/api-docs/${encodeURIComponent(ep.id)}`);
  };

  const switchApiView = (mode) => {
    navigate(mode === 'my-keys' ? '/api-docs/keys' : mode === 'request-key' ? '/api-docs/request-key' : '/api-docs');
  };

  const handleStepClick = (s) => {
    if (s.targetTab) {
      switchApiView(s.targetTab);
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
    navigator.clipboard?.writeText(baseUrl);
    setCopiedBase(true);
    toast.success('Base URL copied!');
    setTimeout(() => setCopiedBase(false), 1600);
  };

  const runLiveTest = async () => {
    const isMeteredSearch = /\/api\/v1\/(?:master\/)?search(?:\?|$)/i.test(String(tryPath || '').trim());
    if (isMeteredSearch && !window.confirm('This sends a real scrape request and can use one API scrape credit. Continue?')) return;
    if (tryMethod === 'POST') {
      try { JSON.parse(tryBody || '{}'); } catch (_) { setTryOutput('Request body is not valid JSON. Fix the JSON, then try again.'); return; }
    }
    setRunningTry(true);
    setTryOutput('Connecting to the selected API environment…');
    const controller = new AbortController();
    playgroundAbortRef.current = controller;
    try {
      const cleanPath = String(tryPath || '').trim();
      if (!cleanPath.startsWith('/api/')) throw new Error('Use a full API path beginning with /api/.');
      const target = `${apiOrigin}${cleanPath}`;
      const opts = {
        method: tryMethod,
        headers: {
          ...(apiKey ? { 'x-api-key': apiKey } : {}),
          ...(tryMethod !== 'GET' ? { 'Content-Type': 'application/json' } : {})
        }
      };
      if (tryMethod !== 'GET' && tryBody.trim()) opts.body = tryBody;
      opts.signal = controller.signal;
      const res = await fetch(target, opts);
      if (/^\/api\/v1\/stream\//i.test(cleanPath) && res.ok && res.body) {
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let streamText = `HTTP ${res.status} ${res.statusText || ''}\n`;
        setTryOutput(`${streamText}Connected. Waiting for live events…`);
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          streamText += decoder.decode(value, { stream: true });
          if (streamText.length > 90000) streamText = `${streamText.slice(0, 90000)}\n…output capped…`;
          setTryOutput(streamText);
          if (streamText.includes('event: done')) break;
        }
        await reader.cancel().catch(() => {});
        setTryOutput(streamText);
        return;
      }
      const text = await res.text();
      let formatted = text;
      try { formatted = JSON.stringify(JSON.parse(text), null, 2); } catch (_) {}
      setTryOutput(`HTTP ${res.status} ${res.statusText || ''}\n${formatted}`);
    } catch (err) {
      setTryOutput(controller.signal.aborted ? 'Request cancelled.' : `Error: ${err.message}`);
    } finally {
      playgroundAbortRef.current = null;
      setRunningTry(false);
    }
  };

  const cancelLiveTest = () => playgroundAbortRef.current?.abort();

  const claimApprovedRequest = async (requestId) => {
    setClaimingRequestId(requestId);
    try {
      const res = await workspaceRequest(`/workspace/api-interest/${encodeURIComponent(requestId)}/claim`, { method: 'POST' });
      setIssuedRawKey(res.rawKey || '');
      if (res.rawKey) updateKeyInput(res.rawKey);
      toast.success('API key claimed. Copy and save it now; it is shown once.');
      await loadWorkspaceKeys();
    } catch (err) { toast.error(err.message || 'Could not claim this API key.'); }
    finally { setClaimingRequestId(''); }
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
      setReqMsg('Request sent. After Admin approves it, sign in with this email under My API Keys to claim your secret key.');
      setForm({ name: '', email: '', company: '', editionScope: 'both', expectedVolume: '10k - 50k leads/mo', useCase: '' });
    } catch (err) {
      setReqMsg(`Error: ${err.message}`);
    }
  };

  return (
    <SingleScreenShell
      title="Scraper Developer API (v1)"
      subtitle="Plain-English REST & Live Streaming API for Client city sweeps, Master district/state sweeps, CSV/vCard exports, Share links & CRM sync"
      badge="api.scraper.co.in"
      headerRight={(
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <div className="api-docs-tabs">
            {[
              ['reference', 'Docs & Playground'],
              ['my-keys', 'My API Keys'],
              ['request-key', 'Ask for Key']
            ].map(([mode, label]) => (
              <button
                key={mode}
                type="button"
                onClick={() => switchApiView(mode)}
                className={`api-glass-button api-tab${viewMode === mode ? ' active' : ''}`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      )}
    >
      <SeoHead
        title="Developer API v1 & Playground (Client, Master, Zones, SSE, CRM) | Scraper"
        description="Made in India Zero-Chromium B2B Scraper API v1: POST /api/v1/search (City), POST /api/v1/master/search (District/State), live SSE streams, CSV/vCard exports, and CRM webhooks across IN, US, GB, AU & AE."
        path="/api-docs"
      />

      {pageMode === 'my-keys' ? (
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
          setViewMode={switchApiView}
          revokeWorkspaceKey={revokeWorkspaceKey}
          approvedRequests={approvedRequests}
          onClaimRequest={claimApprovedRequest}
          claimingRequestId={claimingRequestId}
        />
      ) : pageMode === 'request-key' ? (
        <ApiRequestKeyPanel
          form={form}
          setForm={setForm}
          submitKeyRequest={submitKeyRequest}
          reqMsg={reqMsg}
        />
      ) : (
        <div className={`api-docs-page${endpointSection ? ' api-docs-detail-page' : ' api-docs-home-page'}`}>
          {/* Hero Base URL + Billing Strip */}
          <div className="api-glass-card api-basebar">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', fontSize: 12 }}>
              <span className={`api-env-dot ${environment}`} />
              <Globe size={14} color="#0b1220" />
              <strong style={{ color: '#0b1220' }}>Base URL:</strong>
              <code className="api-base-code">{baseUrl}</code>
              <button type="button" className="api-glass-button api-small-button" onClick={handleCopyBase} title="Copy the base URL for the selected environment.">
                {copiedBase ? <Check size={11} color="#059669" /> : <Copy size={11} />} Copy
              </button>
              <label className="api-environment">Environment
                <select value={environment} onChange={(e) => setEnvironment(e.target.value)} aria-label="API environment">
                  <option value="production">Production</option><option value="local">Local development</option>
                </select>
              </label>
            </div>
            {endpointSection ? <button type="button" className="api-glass-button api-small-button" onClick={() => switchApiView('reference')} title="Return to the API overview and endpoint directory.">← API overview</button> : <Link to="/pricing?tab=api" className="api-glass-button api-dark-button" title="View the current API plan and account limits."><ShieldCheck size={13} /> View account limits</Link>}
          </div>

          {!endpointSection && <div className="api-workflow-grid">
            {API_WORKFLOW_STEPS.map((s) => (
              <button
                key={s.step}
                type="button"
                onClick={() => handleStepClick(s)}
                title={`Open ${s.title}: ${s.desc}`}
                className="api-glass-button api-step-card"
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%' }}>
                  <span style={{ fontSize: 10.5, fontWeight: 850, color: '#d97706' }}>STEP {s.step}</span>
                  <ArrowRight size={11} color="#94a3b8" />
                </div>
                <div style={{ fontSize: 12, fontWeight: 800, color: '#0b1220' }}>{s.title}</div>
                <div style={{ fontSize: 11, color: '#64748b', lineHeight: 1.35 }}>{s.desc}</div>
              </button>
            ))}
          </div>}

          {!endpointSection && <div className="api-edition-grid">
            <div className="api-glass-card api-edition-card">
              <Laptop size={15} color="#0284c7" style={{ flexShrink: 0 }} />
              <span><strong>Client API (<code>/api/v1/search</code>):</strong> Single cities, towns &amp; mandals, CSV/vCard exports &amp; CRM push.</span>
            </div>
            <div className="api-glass-card api-edition-card">
              <Server size={15} color="#059669" style={{ flexShrink: 0 }} />
              <span><strong>Master API (<code>/api/v1/master/search</code>):</strong> Full District/County/LGA/Emirate &amp; State sweeps only.</span>
            </div>
          </div>}

          {/* Endpoint List + Plain-English Guide & Playground */}
          <div className={`api-reference-layout${endpointSection ? ' is-detail' : ' is-catalog'}`}>
            {endpointSection ? <label className="api-detail-switcher">
              <span><strong>API operation</strong><small>Choose what you want to do. Each option has its own explanation and live example.</small></span>
              <select value={active.id} onChange={(event) => selectEndpoint(API_ENDPOINTS.find((ep) => ep.id === event.target.value) || API_ENDPOINTS[0])} aria-label="Choose API operation">
                {Object.entries(API_ENDPOINTS.reduce((groups, endpoint) => {
                  (groups[endpoint.group] ||= []).push(endpoint);
                  return groups;
                }, {})).map(([group, endpoints]) => <optgroup key={group} label={group}>{endpoints.map((endpoint) => <option key={endpoint.id} value={endpoint.id}>{endpoint.method}  {endpoint.path.split('?')[0]} — {endpoint.plainTitle}</option>)}</optgroup>)}
              </select>
            </label> : <div className="api-endpoint-list" aria-label="API endpoints">
              <div className="api-catalog-heading">
                <div><span className="api-eyebrow">API REFERENCE</span><h2>What do you want to do?</h2></div>
                <p>Choose an operation. Its own page explains the inputs, shows examples, and lets you send a live request.</p>
              </div>
              <label className="api-endpoint-search">
                <Search size={14} aria-hidden="true" />
                <input value={endpointFilter} onChange={(e) => setEndpointFilter(e.target.value)} placeholder="Search API actions" aria-label="Find API endpoint" />
              </label>
              {Object.entries(API_ENDPOINTS.reduce((groups, endpoint) => {
                const searchText = `${endpoint.path} ${endpoint.group} ${endpoint.plainTitle || ''}`.toLowerCase();
                if (endpointFilter && !searchText.includes(endpointFilter.toLowerCase())) return groups;
                (groups[endpoint.group] ||= []).push(endpoint);
                return groups;
              }, {})).map(([group, endpoints]) => (
                <React.Fragment key={group}>
                  <div className="api-endpoint-group">{group}</div>
                  {endpoints.map((ep) => (
                    <button key={ep.id} type="button" onClick={() => selectEndpoint(ep)} className="api-endpoint-button api-glass-button" title={`Open ${ep.plainTitle || ep.path} endpoint details`}>
                      <div className="api-endpoint-topline">
                        <span className={`api-method-pill ${ep.method.toLowerCase()}`}>{ep.method}</span>
                        <span className="api-endpoint-path">{ep.path.split('?')[0]}</span>
                        {ep.scope === 'master' && <span className="api-master-pill">Master</span>}
                      </div>
                      <span className="api-endpoint-description">{ep.plainTitle || ep.group}</span>
                    </button>
                  ))}
                </React.Fragment>
              ))}
              {endpointFilter && !API_ENDPOINTS.some((ep) => `${ep.path} ${ep.group} ${ep.plainTitle || ''}`.toLowerCase().includes(endpointFilter.toLowerCase())) && <p className="api-no-endpoints">No API actions match “{endpointFilter}”. Try a route name or task.</p>}
            </div>}

            {endpointSection && <ApiPlaygroundPanel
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
              cancelLiveTest={cancelLiveTest}
              environment={environment}
              apiOrigin={apiOrigin}
            />}
          </div>
        </div>
      )}
    </SingleScreenShell>
  );
}
