import React, { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Code2, Copy, Globe, KeyRound, Search, ShieldCheck } from 'lucide-react';
import toast from 'react-hot-toast';
import SingleScreenShell from '../ui/SingleScreenShell';
import SeoHead from '../seo/SeoHead';
import { API_ENDPOINTS, buildApiSnippet } from './apiDocsData';
import ApiKeyWorkspaceV3 from './ApiKeyWorkspaceV3';
import ApiRequestAccessV3 from './ApiRequestAccessV3';
import DeveloperApiPlaygroundV3 from './DeveloperApiPlaygroundV3';

const KEY_STORE = 'locintel_playground_apikey';
const GROUPS = [...new Set(API_ENDPOINTS.map((endpoint) => endpoint.group))];

export default function DeveloperApiPortal() {
  const { section = '' } = useParams();
  const navigate = useNavigate();
  const detail = API_ENDPOINTS.some((endpoint) => endpoint.id === section);
  const mode = section === 'keys' ? 'keys' : section === 'request-key' ? 'request-key' : 'docs';
  const active = API_ENDPOINTS.find((endpoint) => endpoint.id === section) || API_ENDPOINTS.find((endpoint) => endpoint.id === 'health') || API_ENDPOINTS[0];
  const [environment, setEnvironment] = useState(() => ['localhost', '127.0.0.1'].includes(window.location.hostname) ? 'local' : 'production');
  const origin = environment === 'local' ? 'http://localhost:5002' : 'https://api.scraper.co.in';
  const baseUrl = `${origin}/api/v1`;
  const [filter, setFilter] = useState('');
  const [lang, setLang] = useState('curl');
  const [apiKey, setApiKey] = useState(() => { try { return sessionStorage.getItem(KEY_STORE) || ''; } catch (_) { return ''; } });
  const [showKey, setShowKey] = useState(false);
  const [method, setMethod] = useState(active.method);
  const [path, setPath] = useState(active.path);
  const [body, setBody] = useState('');
  const [output, setOutput] = useState('');
  const [running, setRunning] = useState(false);
  const [copied, setCopied] = useState(false);
  const abortRef = useRef(null);
  const snippet = buildApiSnippet(lang, origin, active.id);

  useEffect(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setRunning(false);
    setOutput('');
    if (!detail) return;
    const samples = {
      job: '/api/v1/jobs/YOUR_JOB_ID?limit=100&offset=0', stop: '/api/v1/jobs/YOUR_JOB_ID/stop',
      resume: '/api/v1/jobs/YOUR_JOB_ID/resume', export: '/api/v1/jobs/YOUR_JOB_ID/export?format=csv',
      'share-revoke': '/api/v1/shares/YOUR_SHARE_TOKEN', stream: '/api/v1/stream/YOUR_JOB_ID'
    };
    const bodies = {
      search: { query: 'paint store', city: 'Chilakaluripet', country: 'IN', maxLeads: 100 },
      'master-search': { query: 'roofing contractors', location: 'Harris County, Texas', country: 'US', maxLeads: 500 },
      shares: { jobId: 'YOUR_JOB_ID', title: 'Client leads', recipientEmails: ['client@example.com'] },
      'crm-push': { connectionId: 'YOUR_CRM_CONNECTION_ID', jobId: 'YOUR_JOB_ID' }
    };
    setMethod(active.method); setPath(samples[active.id] || active.path); setBody(JSON.stringify(bodies[active.id] || {}, null, 2)); setOutput('');
  }, [section, environment]);

  useEffect(() => () => abortRef.current?.abort(), []);

  const go = (next) => navigate(next ? `/api-docs/${encodeURIComponent(next)}` : '/api-docs');
  const setKey = (value) => {
    setApiKey(value);
    try { if (value) sessionStorage.setItem(KEY_STORE, value); else sessionStorage.removeItem(KEY_STORE); } catch (_) {}
  };
  const copyBase = async () => {
    try { await navigator.clipboard.writeText(baseUrl); toast.success('Base URL copied.'); }
    catch (_) { toast.error('Could not copy base URL.'); }
  };
  const copyExample = async () => {
    try { await navigator.clipboard.writeText(snippet); setCopied(true); toast.success('Request example copied.'); setTimeout(() => setCopied(false), 1300); }
    catch (_) { toast.error('Could not copy request example.'); }
  };

  const runRequest = async () => {
    if (abortRef.current) return;
    const requestPath = path.trim();
    if (!requestPath.startsWith('/api/v1/')) { setOutput('Enter a path starting with /api/v1/.'); return; }
    const target = new URL(requestPath, origin);
    const pathname = target.pathname.replace(/\/+$/, '');
    if (target.origin !== origin || !pathname.startsWith('/api/v1/')) {
      setOutput('Enter a path starting with /api/v1/ on the selected server.');
      return;
    }
    if (!apiKey.trim()) { setOutput('Enter a workspace API key from My API keys.'); return; }
    const metered = method === 'POST' && /^\/api\/v1\/(?:master\/)?search$/i.test(pathname);
    if (metered && !window.confirm('This is a real scrape request. It may consume one API scrape credit and create a live job. Continue?')) return;
    if (method === 'POST') { try { JSON.parse(body || '{}'); } catch (_) { setOutput('Request body is not valid JSON.'); return; } }
    const controller = new AbortController(); abortRef.current = controller; setRunning(true); setOutput('Sending request…');
    try {
      const response = await fetch(target, { method, headers: { 'x-api-key': apiKey.trim(), ...(method === 'POST' ? { 'Content-Type': 'application/json' } : {}) }, ...(method === 'POST' ? { body: body.trim() || '{}' } : {}), signal: controller.signal });
      if (abortRef.current !== controller) return;
      if (/^\/api\/v1\/stream\//i.test(path.trim()) && response.ok && response.body) {
        const reader = response.body.getReader(); const decoder = new TextDecoder(); let text = `HTTP ${response.status} ${response.statusText}\n`;
        while (true) { const { value, done } = await reader.read(); if (done || abortRef.current !== controller) break; text += decoder.decode(value, { stream: true }); if (text.length > 50000) text = `${text.slice(0, 50000)}\n…live output limit reached`; setOutput(text); if (text.includes('event: done') || text.length >= 50000) break; }
        await reader.cancel().catch(() => {}); return;
      }
      const responseText = await response.text(); let formatted = responseText;
      try { formatted = JSON.stringify(JSON.parse(responseText), null, 2); } catch (_) {}
      const guidance = { 401: 'Check the key in My API keys.', 402: 'Check your remaining API credits in Pricing.', 403: 'Check the key scope and ownership of the resource.', 429: 'The request limit was reached. Wait before retrying.' }[response.status];
      if (abortRef.current === controller) setOutput(`HTTP ${response.status} ${response.statusText}\n${formatted}${guidance ? `\n\n${guidance}` : ''}`);
    } catch (error) {
      if (abortRef.current === controller) setOutput(controller.signal.aborted ? 'Request cancelled.' : `Could not reach ${origin}. Check that this API server is running and that the selected environment is correct. (${error.message})`);
    } finally {
      if (abortRef.current === controller) { abortRef.current = null; setRunning(false); }
    }
  };
  const cancel = () => abortRef.current?.abort();

  const headerTabs = <nav className="api-v3-nav" aria-label="Developer API screens">{[['docs', 'API actions', Code2], ['keys', 'My API keys', KeyRound], ['request-key', 'Request access', ShieldCheck]].map(([id, label, Icon]) => <button key={id} type="button" className={mode === id ? 'active' : ''} aria-current={mode === id ? 'page' : undefined} onClick={() => go(id === 'docs' ? '' : id)} title={id === 'docs' ? 'Browse and open API operations' : id === 'keys' ? 'Create or manage workspace API keys' : 'Request higher-volume API access from Admin'}><Icon size={14}/>{label}</button>)}</nav>;

  return <SingleScreenShell title="Developer API" subtitle="Clear API actions, live examples, and workspace keys" badge="v1" showQuickNav={false} headerRight={headerTabs}>
    <SeoHead title="Developer API & Live Playground | Scraper" description="Build with the Scraper API using clear endpoint guides, copy-ready examples, workspace keys, and a live request playground." path="/api-docs"/>
    <div className={`api-v3-app${detail ? ' detail' : ''}`}>
      <div className="api-v3-topbar"><div className="api-v3-base"><span className={`api-v3-env-dot ${environment}`}/><Globe size={14}/><b>Base URL</b><code>{baseUrl}</code><button type="button" className="api-v3-secondary" onClick={copyBase} title="Copy the currently selected API base URL"><Copy size={13}/>Copy</button><label>Environment<select value={environment} onChange={(event) => setEnvironment(event.target.value)} aria-label="API environment"><option value="local">Local development</option><option value="production">Production</option></select></label></div><span className="api-v3-context">One Full Access key covers Client and Master routes when your plan permits both.</span></div>

      {mode === 'keys' ? <ApiKeyWorkspaceV3 onBack={() => go('')} onLoadKey={setKey}/> : mode === 'request-key' ? <ApiRequestAccessV3 onBack={() => go('')}/> : !detail ? <section className="api-v3-directory">
        <header className="api-v3-directory-head"><div><span className="api-v3-eyebrow">ONE WORKSPACE KEY · ALL YOUR ROUTES</span><h2>What do you want to do?</h2><p>Choose an API action. Each one opens its guide, request example, response shape, and live playground on one screen.</p></div><label className="api-v3-search"><Search size={15}/><input value={filter} onChange={(event) => setFilter(event.target.value)} placeholder="Find an API action" aria-label="Search API actions"/></label></header>
        <div className="api-v3-directory-groups">{GROUPS.map((group) => {
          const items = API_ENDPOINTS.filter((endpoint) => endpoint.group === group && (!filter || `${endpoint.path} ${endpoint.plainTitle} ${group}`.toLowerCase().includes(filter.toLowerCase())));
          if (!items.length) return null;
          return <section className="api-v3-endpoint-group" key={group}><h3>{group}</h3><div>{items.map((endpoint) => <button type="button" className="api-v3-action-card" key={endpoint.id} onClick={() => go(endpoint.id)} title={`Open explanation and live playground for ${endpoint.path}`}><span className={`api-v3-method ${endpoint.method.toLowerCase()}`}>{endpoint.method}</span><strong>{endpoint.plainTitle}</strong><code>{endpoint.path.split('?')[0]}</code><small>{endpoint.scope === 'master' ? 'Master access' : endpoint.scope === 'client' ? 'Client access' : 'Client + Master'}</small><ArrowRight size={14}/></button>)}</div></section>;
        })}</div>
      </section> : <section className="api-v3-detail-screen"><div className="api-v3-detail-toolbar"><button type="button" className="api-v3-secondary" onClick={() => go('')} title="Return to the API action directory"><ArrowLeft size={14}/>All API actions</button><label>Current action<select aria-label="Choose API operation" value={active.id} onChange={(event) => go(event.target.value)}>{GROUPS.map((group) => <optgroup label={group} key={group}>{API_ENDPOINTS.filter((endpoint) => endpoint.group === group).map((endpoint) => <option key={endpoint.id} value={endpoint.id}>{endpoint.method} · {endpoint.plainTitle}</option>)}</optgroup>)}</select></label></div>
        <DeveloperApiPlaygroundV3 active={active} origin={origin} apiKey={apiKey} setApiKey={setKey} showKey={showKey} setShowKey={setShowKey} lang={lang} setLang={setLang} snippet={snippet} copied={copied} copySnippet={copyExample} method={method} setMethod={setMethod} path={path} setPath={setPath} body={body} setBody={setBody} output={output} running={running} run={runRequest} cancel={cancel}/>
      </section>}
    </div>
  </SingleScreenShell>;
}
