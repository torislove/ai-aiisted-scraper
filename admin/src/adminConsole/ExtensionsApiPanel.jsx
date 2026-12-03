import React, { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { Puzzle, KeyRound, Save, Plus, Trash2, Copy, CheckCircle2, XCircle } from 'lucide-react';
import { adminFetch } from '../apiConfig';

const SCOPE_LABELS = {
  client: 'Client Only',
  master: 'Master Only',
  both: 'Client + Master'
};

export default function ExtensionsApiPanel() {
  const [extensions, setExtensions] = useState(null);
  const [apiProgram, setApiProgram] = useState({ interestRequests: [], apiKeys: [] });
  const [newKeyForm, setNewKeyForm] = useState({ label: '', ownerEmail: '', editionScope: 'both', rateLimitPerMin: 30 });
  const [issuedSecret, setIssuedSecret] = useState('');
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await adminFetch('/api/admin/site-config');
      const data = await res.json();
      if (data?.ok && data.config) {
        setExtensions(data.config.extensions || {});
        setApiProgram(data.config.apiProgram || { interestRequests: [], apiKeys: [] });
      }
    } catch (_) {}
  }, []);

  useEffect(() => { load(); }, [load]);

  const saveExtensions = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await adminFetch('/api/admin/extensions', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(extensions)
      });
      const data = await res.json();
      if (!data?.ok) throw new Error(data?.error || 'Update failed');
      toast.success('Extension store links updated live across Client & Master!');
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  const issueKey = async (e) => {
    e.preventDefault();
    try {
      const res = await adminFetch('/api/admin/api-keys', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(newKeyForm)
      });
      const data = await res.json();
      if (!data?.ok) throw new Error(data?.error || 'Key issue failed');
      setIssuedSecret(data.rawKey || '');
      setNewKeyForm({ label: '', ownerEmail: '', editionScope: 'both', rateLimitPerMin: 30 });
      toast.success('Developer API key issued! Copy it now — shown once.');
      load();
    } catch (err) {
      toast.error(err.message);
    }
  };

  const approveRequest = async (reqItem) => {
    try {
      const res = await adminFetch(`/api/admin/api-interest/${encodeURIComponent(reqItem.id)}/approve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ editionScope: reqItem.editionScope || 'both' })
      });
      const data = await res.json();
      if (!data?.ok) throw new Error(data?.error || 'Approval failed');
      setIssuedSecret(data.rawKey || '');
      toast.success(`Approved ${reqItem.name}! Live API key generated — copy below.`);
      load();
    } catch (err) {
      toast.error(err.message);
    }
  };

  const rejectRequest = async (reqId) => {
    try {
      await adminFetch(`/api/admin/api-interest/${encodeURIComponent(reqId)}/reject`, { method: 'POST' });
      toast.success('Request dismissed.');
      load();
    } catch (err) {
      toast.error(err.message);
    }
  };

  const revokeKey = async (id) => {
    await adminFetch(`/api/admin/api-keys/${id}`, { method: 'DELETE' });
    toast.success('API key revoked');
    load();
  };

  if (!extensions) return <div style={{ padding: 24, color: '#64748b' }}>Loading extensions &amp; API settings...</div>;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      {/* Store Links Manager */}
      <form onSubmit={saveExtensions} style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: 16, padding: 18, display: 'flex', flexDirection: 'column', gap: 11 }}>
        <strong style={{ fontSize: 15, display: 'inline-flex', alignItems: 'center', gap: 7, color: '#0f172a' }}>
          <Puzzle size={16} color="#0284c7" /> Browser Extension Store Links (Edge &amp; Firefox)
        </strong>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 10 }}>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 11.5, fontWeight: 750, color: '#475569' }}>
            Microsoft Edge Store URL (ID: {extensions.edgeStoreId || '0RDCKFNCZHD2'})
            <input value={extensions.edgeUrl || ''} onChange={(e) => setExtensions({ ...extensions, edgeUrl: e.target.value })} style={{ padding: '8px 10px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 12.5 }} />
          </label>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 11.5, fontWeight: 750, color: '#475569' }}>
            Mozilla Firefox AMO Store URL
            <input value={extensions.firefoxUrl || ''} onChange={(e) => setExtensions({ ...extensions, firefoxUrl: e.target.value })} placeholder="https://addons.mozilla.org/en-US/firefox/addon/..." style={{ padding: '8px 10px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 12.5 }} />
          </label>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 11.5, fontWeight: 750, color: '#475569' }}>
            Latest Package Version
            <input value={extensions.latestVersion || '3.3.1'} onChange={(e) => setExtensions({ ...extensions, latestVersion: e.target.value })} style={{ padding: '8px 10px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 12.5 }} />
          </label>
        </div>
        <input value={extensions.releaseNotes || ''} onChange={(e) => setExtensions({ ...extensions, releaseNotes: e.target.value })} placeholder="Release notes shown on /extensions" style={{ padding: '8px 10px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 12.5 }} />
        <div>
          <button type="submit" disabled={saving} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '9px 16px', borderRadius: 9, border: 'none', background: '#0284c7', color: '#ffffff', fontWeight: 800, fontSize: 12.5, cursor: 'pointer' }}>
            <Save size={14} /> {saving ? 'Saving...' : 'Save Extension Store Links'}
          </button>
        </div>
      </form>

      {/* Developer API Keys & Requests */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: 18 }}>
        <form onSubmit={issueKey} style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: 16, padding: 18, display: 'flex', flexDirection: 'column', gap: 10 }}>
          <strong style={{ fontSize: 15, display: 'inline-flex', alignItems: 'center', gap: 7, color: '#0f172a' }}>
            <KeyRound size={16} color="#059669" /> Issue Developer API Key (/api/v1/*)
          </strong>
          <p style={{ margin: 0, fontSize: 12, color: '#64748b', lineHeight: 1.45 }}>
            Issue live API keys for external developers, CRM pipelines, Client workspaces, or Master territory sweeps.
          </p>
          <input required value={newKeyForm.label} onChange={(e) => setNewKeyForm({ ...newKeyForm, label: e.target.value })} placeholder="Client / App Label (e.g. Acme CRM)" style={{ padding: '8px 10px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 12.5 }} />
          <div style={{ display: 'grid', gridTemplateColumns: '1.5fr 1fr 0.8fr', gap: 8 }}>
            <input value={newKeyForm.ownerEmail} onChange={(e) => setNewKeyForm({ ...newKeyForm, ownerEmail: e.target.value })} placeholder="Owner Email" style={{ padding: '8px 10px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 12.5 }} />
            <select value={newKeyForm.editionScope} onChange={(e) => setNewKeyForm({ ...newKeyForm, editionScope: e.target.value })} style={{ padding: '8px 8px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 12, background: '#ffffff' }}>
              <option value="both">Client + Master</option>
              <option value="client">Client Only</option>
              <option value="master">Master Only</option>
            </select>
            <input type="number" min={5} max={600} value={newKeyForm.rateLimitPerMin} onChange={(e) => setNewKeyForm({ ...newKeyForm, rateLimitPerMin: Number(e.target.value) })} placeholder="Req/min" style={{ padding: '8px 10px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 12.5 }} />
          </div>
          <button type="submit" style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6, padding: '9px 14px', borderRadius: 9, border: 'none', background: '#059669', color: '#ffffff', fontWeight: 800, fontSize: 12.5, cursor: 'pointer' }}>
            <Plus size={14} /> Generate API Key
          </button>

          {issuedSecret && (
            <div style={{ padding: 10, borderRadius: 9, background: '#ecfdf5', border: '1px solid #6ee7b7', fontSize: 11.5 }}>
              <div style={{ fontWeight: 800, color: '#047857', marginBottom: 4 }}>New API Key (copy now — shown once):</div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <code style={{ wordBreak: 'break-all', flex: 1 }}>{issuedSecret}</code>
                <button type="button" onClick={() => { navigator.clipboard?.writeText(issuedSecret); toast.success('API Key Copied'); }} style={{ padding: '4px 8px', borderRadius: 6, border: 'none', background: '#059669', color: '#fff', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11, fontWeight: 700 }}>
                  <Copy size={12} /> Copy
                </button>
              </div>
            </div>
          )}

          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 6 }}>
            {(apiProgram.apiKeys || []).map((k) => (
              <div key={k.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '7px 10px', borderRadius: 9, background: '#f8fafc', border: '1px solid #e2e8f0', fontSize: 12 }}>
                <div>
                  <strong>{k.label}</strong>{' '}
                  <span style={{ fontSize: 10, fontWeight: 800, padding: '1px 6px', borderRadius: 5, background: '#e0f2fe', color: '#0369a1' }}>
                    {SCOPE_LABELS[k.editionScope] || 'Client + Master'}
                  </span>{' '}
                  <code style={{ color: '#64748b' }}>{k.keyPrefix}…</code>
                  <div style={{ fontSize: 11, color: '#64748b' }}>
                    {k.ownerEmail || '—'} · {k.usageCount || 0} calls · {k.rateLimitPerMin}/min · {k.active ? 'Active' : 'Revoked'}
                  </div>
                </div>
                {k.active && (
                  <button type="button" onClick={() => revokeKey(k.id)} title="Revoke key" style={{ padding: '4px 8px', borderRadius: 7, border: '1px solid #fecdd3', background: '#fff1f2', color: '#be123c', cursor: 'pointer' }}>
                    <Trash2 size={12} />
                  </button>
                )}
              </div>
            ))}
          </div>
        </form>

        <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: 16, padding: 18 }}>
          <strong style={{ fontSize: 15, color: '#0f172a', display: 'block', marginBottom: 4 }}>
            Developer API Requests ({(apiProgram.interestRequests || []).length})
          </strong>
          <p style={{ margin: '0 0 12px', fontSize: 12, color: '#64748b' }}>
            Requests from <code>/api-docs</code> appear here. Click <strong>Approve &amp; Generate Key</strong> to issue a live <code>sk_live_...</code> token instantly.
          </p>
          {(apiProgram.interestRequests || []).length === 0 ? (
            <div style={{ color: '#64748b', fontSize: 13 }}>No developer API requests yet.</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {(apiProgram.interestRequests || []).map((req) => (
                <div key={req.id} style={{ padding: '10px 12px', borderRadius: 10, background: req.status === 'approved' ? '#f0fdf4' : '#f8fafc', border: '1px solid #e2e8f0', fontSize: 12 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <div style={{ fontWeight: 800, color: '#0f172a' }}>
                      {req.name} · <span style={{ color: '#0284c7' }}>{req.email}</span>
                    </div>
                    <span style={{ fontSize: 10.5, fontWeight: 800, padding: '2px 7px', borderRadius: 999, background: req.status === 'approved' ? '#ecfdf5' : (req.status === 'rejected' ? '#fef2f2' : '#fffbeb'), color: req.status === 'approved' ? '#047857' : (req.status === 'rejected' ? '#be123c' : '#b45309') }}>
                      {req.status === 'approved' ? `Approved (${req.keyPrefix || 'Issued'})` : (req.status === 'rejected' ? 'Dismissed' : 'Pending Approval')}
                    </span>
                  </div>
                  <div style={{ color: '#475569', marginTop: 3 }}>
                    {req.company || 'Independent'} · {req.expectedVolume || 'Standard'} · Scope: <strong>{SCOPE_LABELS[req.editionScope] || 'Client + Master'}</strong>
                  </div>
                  {req.useCase && <div style={{ color: '#64748b', marginTop: 3 }}>{req.useCase}</div>}
                  {req.status !== 'approved' && req.status !== 'rejected' && (
                    <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                      <button
                        type="button"
                        onClick={() => approveRequest(req)}
                        style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '5px 10px', borderRadius: 7, border: 'none', background: '#059669', color: '#ffffff', fontSize: 11.5, fontWeight: 750, cursor: 'pointer' }}
                      >
                        <CheckCircle2 size={13} /> Approve &amp; Generate Key
                      </button>
                      <button
                        type="button"
                        onClick={() => rejectRequest(req.id)}
                        style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '5px 9px', borderRadius: 7, border: '1px solid #fecdd3', background: '#fff1f2', color: '#be123c', fontSize: 11.5, fontWeight: 700, cursor: 'pointer' }}
                      >
                        <XCircle size={12} /> Dismiss
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
