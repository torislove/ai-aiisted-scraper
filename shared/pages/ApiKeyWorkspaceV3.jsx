import React, { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { Check, Copy, KeyRound, Plus, RotateCcw, ShieldCheck, Trash2 } from 'lucide-react';
import LiquidButton from '../ui/LiquidButton';
import { workspaceRequest } from '../utils/workspaceApi';

const SCOPE = { both: 'Client + Master', client: 'Client only', master: 'Master only' };

export default function ApiKeyWorkspaceV3({ onBack, onLoadKey }) {
  const [keys, setKeys] = useState([]);
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState({ label: 'Full access key', editionScope: 'both', rateLimitPerMin: 30 });
  const [rawKey, setRawKey] = useState('');
  const [busy, setBusy] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [keyResult, requestResult] = await Promise.all([workspaceRequest('/workspace/api-keys'), workspaceRequest('/workspace/api-interest')]);
      setKeys(Array.isArray(keyResult.keys) ? keyResult.keys : []);
      setRequests(Array.isArray(requestResult.requests) ? requestResult.requests : []);
    } catch (error) {
      if (error.statusCode === 401) toast.error('Sign in to manage workspace API keys.');
      else toast.error(error.message || 'Could not load API keys.');
    } finally { setLoading(false); }
  }, []);

  useEffect(() => { load(); }, [load]);

  const createKey = async (event) => {
    event.preventDefault(); setBusy('create');
    try {
      const result = await workspaceRequest('/workspace/api-keys', { method: 'POST', body: JSON.stringify(form) });
      setRawKey(result.rawKey || '');
      if (result.rawKey) onLoadKey(result.rawKey);
      toast.success('API key created. Copy it now; the full secret is shown once.'); await load();
    } catch (error) { toast.error(error.message || 'Could not create API key.'); }
    finally { setBusy(''); }
  };

  const claim = async (requestId) => {
    setBusy(requestId);
    try {
      const result = await workspaceRequest(`/workspace/api-interest/${encodeURIComponent(requestId)}/claim`, { method: 'POST' });
      setRawKey(result.rawKey || ''); if (result.rawKey) onLoadKey(result.rawKey);
      toast.success('Approved key claimed. Copy the secret before leaving this screen.'); await load();
    } catch (error) { toast.error(error.message || 'This approved key could not be claimed.'); }
    finally { setBusy(''); }
  };

  const revoke = async (key) => {
    if (!window.confirm(`Revoke “${key.label}”? Apps using it will stop authenticating.`)) return;
    try { await workspaceRequest(`/workspace/api-keys/${encodeURIComponent(key.id)}`, { method: 'DELETE' }); toast.success('API key revoked.'); await load(); }
    catch (error) { toast.error(error.message || 'Could not revoke key.'); }
  };

  const copyKey = async () => {
    try { await navigator.clipboard.writeText(rawKey); toast.success('Secret copied to clipboard.'); }
    catch (_) { toast.error('Clipboard access failed. Select and copy the secret manually.'); }
  };

  return <main className="api-v3-screen api-v3-keys-screen">
    <header className="api-v3-page-heading"><div><span className="api-v3-eyebrow">WORKSPACE SECURITY</span><h2>Your API keys</h2><p>Create one key for Client and Master routes when your plan allows both, or choose a narrower scope.</p></div><button type="button" className="api-v3-secondary" onClick={onBack} title="Return to the API operation directory"><RotateCcw size={14}/> API reference</button></header>
    <div className="api-v3-key-columns">
      <section className="api-v3-card api-v3-key-create"><div className="api-v3-card-title"><span className="api-v3-icon"><KeyRound size={18}/></span><div><h3>Create workspace key</h3><p>Choose the scope your app needs. Your plan controls available routes.</p></div></div>
        <div className="api-v3-callout"><ShieldCheck size={15}/><span><b>One key can cover both APIs</b><br/>Choose “Client + Master” once if your plan includes both. Keep the secret private; it is shown only at creation.</span></div>
        <form onSubmit={createKey} className="api-v3-form"><label>Key label<input value={form.label} onChange={(event) => setForm((old) => ({ ...old, label: event.target.value }))} required placeholder="e.g. CRM integration"/></label><label>Access scope<select value={form.editionScope} onChange={(event) => setForm((old) => ({ ...old, editionScope: event.target.value }))}><option value="both">Client + Master · Full Access</option><option value="client">Client city searches only</option><option value="master">Master territory searches only</option></select></label><label>Requests per minute<input type="number" min="5" max="60" value={form.rateLimitPerMin} onChange={(event) => setForm((old) => ({ ...old, rateLimitPerMin: Number(event.target.value) }))}/></label><LiquidButton type="submit" variant="primary" size="md" icon={Plus} loading={busy === 'create'} title="Create the selected workspace API key with server-enforced limits">Create API key</LiquidButton></form>
        {rawKey && <div className="api-v3-secret-panel"><span><Check size={14}/> New secret — save this now</span><code>{rawKey}</code><div><button type="button" className="api-v3-secondary" onClick={copyKey} title="Copy this one-time API key"><Copy size={13}/>Copy secret</button><button type="button" className="api-v3-secondary" onClick={() => onBack()} title="Return to API docs with this key loaded">Open Playground</button></div></div>}
      </section>

      <section className="api-v3-card api-v3-key-list"><div className="api-v3-card-title"><span className="api-v3-icon"><ShieldCheck size={18}/></span><div><h3>Keys and approvals</h3><p>Secrets are not listed here. Only the prefix and current access state are shown.</p></div><button type="button" className="api-v3-icon-button" onClick={load} title="Refresh keys and approval status"><RotateCcw size={14}/></button></div>
        {loading ? <div className="api-v3-empty">Loading workspace access…</div> : <div className="api-v3-key-list-scroll">
          {requests.filter((request) => request.status === 'approved').map((request) => <article className="api-v3-approval" key={request.id}><div><b>{request.company || 'Approved API request'}</b><small>{SCOPE[request.editionScope] || SCOPE.both} · ready to claim</small></div><button type="button" className="api-v3-primary-small" disabled={Boolean(busy)} onClick={() => claim(request.id)} title="Claim the approved secret for this signed-in email">{busy === request.id ? 'Claiming…' : 'Claim key'}</button></article>)}
          {requests.filter((request) => ['new', 'pending'].includes(request.status)).map((request) => <article className="api-v3-pending" key={request.id}><span><Clock3Fallback/> {request.company || 'API request'} is waiting for Admin review</span></article>)}
          {keys.map((key) => <article className="api-v3-key-row" key={key.id}><div className="api-v3-key-row-icon"><KeyRound size={15}/></div><div className="api-v3-key-info"><b>{key.label}</b><small>{key.keyPrefix}… · {SCOPE[key.editionScope] || SCOPE.both} · {key.active ? 'Active' : 'Revoked'}</small><small>{key.scrapeCreditsRemaining == null ? 'No credit balance returned' : `${key.scrapeCreditsRemaining} credits left`} · {key.rateLimitPerMin}/min · {key.usageCount || 0} requests</small></div>{key.active && <button type="button" className="api-v3-icon-button danger" onClick={() => revoke(key)} title="Revoke this key so it can no longer authenticate"><Trash2 size={14}/></button>}</article>)}
          {!keys.length && !requests.length && <div className="api-v3-empty"><KeyRound size={20}/><b>No API access yet</b><span>Create a workspace key or request developer access for an Admin-approved plan.</span></div>}
        </div>}
      </section>
    </div>
  </main>;
}

function Clock3Fallback() { return <span className="api-v3-clock">•</span>; }
