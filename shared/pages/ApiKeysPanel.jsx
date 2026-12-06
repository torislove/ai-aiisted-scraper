import React from 'react';
import { Link } from 'react-router-dom';
import toast from 'react-hot-toast';
import { KeyRound, Plus, Trash2, Send, ArrowRight, CheckCircle2 } from 'lucide-react';
import LiquidButton from '../ui/LiquidButton';
import { API_ERRORS } from './apiDocsData';

const SCOPE_BADGE = { client: 'Client Only', master: 'Master Only', both: 'Client + Master' };

export function ApiMyKeysPanel({
  signedIn, keysLoading, myKeys, newKeyForm, setNewKeyForm,
  creatingKey, createWorkspaceKey, issuedRawKey, updateKeyInput,
  setViewMode, revokeWorkspaceKey, approvedRequests = [], onClaimRequest = () => {}, claimingRequestId = ''
}) {
  return (
    <div className="api-key-layout">
      <div className="api-page-card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <h2 style={{ margin: 0, fontSize: 15.5, fontWeight: 800, display: 'flex', alignItems: 'center', gap: 7 }}>
          <KeyRound size={16} color="#059669" /> Generate Scraper API Key
        </h2>
        <p style={{ margin: 0, fontSize: 12, color: '#475569', lineHeight: 1.5 }}>
          Signed-in Client and Master users can generate keys immediately, view Admin-approved keys, and test them live in the Playground.
        </p>
        <div className="api-overview-next"><strong>One key can work across Client and Master</strong><span>Choose <b>Client + Master (Full Access)</b> when creating a key, then use the same <code>x-api-key</code> value on both <code>/api/v1/search</code> and <code>/api/v1/master/search</code>. A Client-only or Master-only key stays limited to its assigned scope.</span></div>
        {!signedIn && !keysLoading ? (
          <div style={{ padding: 14, borderRadius: 10, background: '#fffbeb', border: '1px solid #fde68a', fontSize: 12.5, color: '#92400e', display: 'flex', flexDirection: 'column', gap: 10 }}>
            <span>Sign in first to create workspace API keys, or click <strong>Ask for API Key</strong> if you want Admin to issue one for your team.</span>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <Link to="/login" style={{ width: 'fit-content', padding: '7px 14px', borderRadius: 8, background: '#0b1220', color: '#ffffff', textDecoration: 'none', fontWeight: 750, fontSize: 12 }}>
                Sign In to Workspace
              </Link>
              <button type="button" onClick={() => setViewMode('request-key')} title="Open the API access request form for Admin review." style={{ padding: '7px 12px', borderRadius: 8, border: '1px solid #d97706', background: '#ffffff', color: '#b45309', fontWeight: 750, fontSize: 12, cursor: 'pointer' }}>
                Ask for API Key
              </button>
            </div>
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
            <LiquidButton type="submit" variant="primary" size="md" icon={Plus} loading={creatingKey} title="Create a workspace API key using the selected Client/Master scope and request limit.">
              Generate API Key Now
            </LiquidButton>
          </form>
        )}
        {issuedRawKey && (
          <div style={{ padding: 11, borderRadius: 10, background: '#ecfdf5', border: '1px solid #6ee7b7', fontSize: 11.5 }}>
            <div style={{ fontWeight: 800, color: '#047857', marginBottom: 4, display: 'flex', alignItems: 'center', gap: 5 }}>
              <CheckCircle2 size={13} /> New Key Ready (copy now — shown once):
            </div>
            <code style={{ display: 'block', wordBreak: 'break-all', marginBottom: 8 }}>{issuedRawKey}</code>
            <div style={{ display: 'flex', gap: 6 }}>
              <button type="button" onClick={() => { navigator.clipboard?.writeText(issuedRawKey); toast.success('Key copied'); }} title="Copy the new secret. Save it somewhere private; it is shown once." style={{ padding: '5px 10px', borderRadius: 6, border: 'none', background: '#059669', color: '#fff', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}>Copy Key</button>
              <button type="button" onClick={() => { updateKeyInput(issuedRawKey); setViewMode('reference'); }} title="Open the API reference and put this key into its live playground." style={{ padding: '5px 10px', borderRadius: 6, border: '1px solid #059669', background: '#ffffff', color: '#047857', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}>Load in Playground</button>
            </div>
          </div>
        )}
      </div>

      <div className="api-page-card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <h3 style={{ margin: 0, fontSize: 14.5, fontWeight: 800 }}>Your Active &amp; Admin-Approved Keys ({myKeys.length})</h3>
        <p style={{ margin: 0, fontSize: 12, color: '#64748b' }}>
          Authenticate any request to <code>https://api.scraper.co.in</code> using header <code>x-api-key: sk_live_...</code> or <code>Authorization: Bearer sk_live_...</code>.
        </p>
        {signedIn && approvedRequests.some((r) => r.status === 'approved') && (
          <section aria-label="Approved API access" style={{ padding: 12, borderRadius: 12, background: 'linear-gradient(140deg,#f0fdf4,#ffffff 62%)', border: '1px solid #bbf7d0', display: 'grid', gap: 8 }}>
            <strong style={{ fontSize: 13, color: '#14532d' }}>Admin-approved access</strong>
            {approvedRequests.filter((r) => r.status === 'approved').map((request) => (
              <div key={request.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                <span style={{ fontSize: 12, color: '#334155' }}>{request.company || 'Developer request'} · {SCOPE_BADGE[request.editionScope] || 'Client + Master'}</span>
                <LiquidButton size="sm" variant="primary" icon={KeyRound} loading={claimingRequestId === request.id} disabled={Boolean(claimingRequestId)} onClick={() => onClaimRequest(request.id)}>Claim API key</LiquidButton>
              </div>
            ))}
            <span style={{ fontSize: 11, color: '#64748b' }}>Claim with this signed-in email. The secret is shown once here and never displayed to Admin.</span>
          </section>
        )}
        {signedIn && approvedRequests.filter((r) => r.status === 'new' || r.status === 'pending').map((request) => (
          <div key={request.id} style={{ padding: '8px 10px', borderRadius: 9, background: '#fffbeb', color: '#92400e', fontSize: 11.5 }}>API request {request.company ? `for ${request.company}` : ''} is awaiting Admin review.</div>
        ))}
        {keysLoading ? (
          <div style={{ fontSize: 12.5, color: '#64748b' }}>Loading your API keys...</div>
        ) : myKeys.length === 0 ? (
          <div style={{ padding: 18, borderRadius: 10, background: '#f8fafc', border: '1px dashed #cbd5e1', fontSize: 12.5, color: '#64748b' }}>
            No keys on this workspace yet. Generate one on the left or click <strong>Ask for API Key</strong>.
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
              <button type="button" onClick={() => revokeWorkspaceKey(k.id)} title="Revoke this API key immediately. Apps using it will no longer authenticate." style={{ padding: '5px 9px', borderRadius: 7, border: '1px solid #fecdd3', background: '#fff1f2', color: '#be123c', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11, fontWeight: 700 }}>
                <Trash2 size={12} /> Revoke
              </button>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

export function ApiRequestKeyPanel({ form, setForm, submitKeyRequest, reqMsg }) {
  return (
    <div className="api-key-layout">
      <form onSubmit={submitKeyRequest} className="api-page-card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <h2 style={{ margin: 0, fontSize: 16, fontWeight: 800 }}>Ask for a Scraper Developer API Key</h2>
        <p style={{ margin: 0, fontSize: 12, color: '#64748b', lineHeight: 1.5 }}>
          Tell us what you are building. Admin reviews access requests here. Once approved, sign in with this email and claim the key in My API Keys.
        </p>
        <input id="api-req-name" name="name" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Your name" style={{ height: 36, padding: '0 10px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 12.5 }} />
        <input id="api-req-email" name="email" required type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="you@company.com" style={{ height: 36, padding: '0 10px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 12.5 }} />
        <input id="api-req-company" name="company" value={form.company} onChange={(e) => setForm({ ...form, company: e.target.value })} placeholder="Company / App name" style={{ height: 36, padding: '0 10px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 12.5 }} />
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
          <select id="api-req-edition" name="editionScope" value={form.editionScope} onChange={(e) => setForm({ ...form, editionScope: e.target.value })} style={{ height: 36, padding: '0 8px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 12, background: '#ffffff' }}>
            <option value="both">Client + Master (Full)</option>
            <option value="client">Client Only (Cities/Mandals)</option>
            <option value="master">Master Only (Districts/States)</option>
          </select>
          <select id="api-req-volume" name="expectedVolume" value={form.expectedVolume} onChange={(e) => setForm({ ...form, expectedVolume: e.target.value })} style={{ height: 36, padding: '0 8px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 12, background: '#ffffff' }}>
            <option value="10k - 50k leads/mo">10k - 50k leads/mo</option>
            <option value="50k - 250k leads/mo">50k - 250k leads/mo</option>
            <option value="250k+ leads/mo">250k+ leads/mo</option>
          </select>
        </div>
        <textarea id="api-req-usecase" name="useCase" rows={3} value={form.useCase} onChange={(e) => setForm({ ...form, useCase: e.target.value })} placeholder="Describe what you want to automate (e.g. sync district leads to Zoho CRM or Google Sheets)" style={{ padding: 10, borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 12.5 }} />
        <LiquidButton type="submit" variant="primary" size="md" icon={Send}>Submit Key Request</LiquidButton>
        {reqMsg && <div style={{ fontSize: 12, fontWeight: 700, color: '#047857' }}>{reqMsg}</div>}
      </form>

      <div className="api-page-card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
          <h3 style={{ margin: 0, fontSize: 14, fontWeight: 800 }}>Developer API Plans &amp; Quotas</h3>
          <Link to="/pricing?tab=api" style={{ fontSize: 11.5, fontWeight: 800, color: '#b45309', textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            View API Pricing <ArrowRight size={12} />
          </Link>
        </div>
        <div style={{ padding: 12, borderRadius: 10, border: '1px solid #d7e6e9', background: 'linear-gradient(145deg,#f0fdfa,#ffffff)', fontSize: 12, color: '#475569', lineHeight: 1.5 }}>
          Your key's scrape credits and request rate are assigned by your workspace plan or Admin approval. The API playground shows live limits returned by your key; pricing is managed on the Pricing page.
        </div>
        <h4 style={{ margin: '6px 0 0', fontSize: 12.5, fontWeight: 800 }}>Common Status Codes</h4>
        {API_ERRORS.map((e) => (
          <div key={e.code} style={{ fontSize: 12, color: '#475569' }}><code>{e.code}</code> — {e.meaning}</div>
        ))}
      </div>
    </div>
  );
}
