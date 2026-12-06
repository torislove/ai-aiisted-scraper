import React, { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { Puzzle, KeyRound, Save, Trash2, CheckCircle2, XCircle, ShieldCheck } from 'lucide-react';
import { adminFetch } from '../apiConfig';

const SCOPE_LABELS = {
  client: 'Client Only',
  master: 'Master Only',
  both: 'Client + Master'
};

export default function ExtensionsApiPanel() {
  const [extensions, setExtensions] = useState(null);
  const [apiProgram, setApiProgram] = useState({ interestRequests: [], apiKeys: [] });
  const [apiPlans, setApiPlans] = useState([]);
  const [planByRequest, setPlanByRequest] = useState({});
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await adminFetch('/api/admin/site-config');
      const data = await res.json();
      if (data?.ok && data.config) {
        setExtensions(data.config.extensions || {});
        setApiProgram(data.config.apiProgram || { interestRequests: [], apiKeys: [] });
        const plans = Array.isArray(data.config.pricing?.apiPlans) ? data.config.pricing.apiPlans : [];
        setApiPlans(plans);
        setPlanByRequest((prev) => {
          const next = { ...prev };
          for (const item of data.config.apiProgram?.interestRequests || []) {
            if (!next[item.id]) next[item.id] = item.approvedApiPlanId || plans[0]?.id || '';
          }
          return next;
        });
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

  const approveRequest = async (reqItem) => {
    try {
      const apiPlanId = planByRequest[reqItem.id] || reqItem.approvedApiPlanId || apiPlans[0]?.id;
      if (!apiPlanId) throw new Error('Add an API plan in Pricing settings before approving requests.');
      const res = await adminFetch(`/api/admin/api-interest/${encodeURIComponent(reqItem.id)}/approve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ apiPlanId, editionScope: reqItem.editionScope || 'both' })
      });
      const data = await res.json();
      if (!data?.ok) throw new Error(data?.error || 'Approval failed');
      toast.success(`Approved ${reqItem.name} with ${apiPlans.find((plan) => plan.id === apiPlanId)?.name || 'the selected plan'}. They can now claim the key from their workspace.`);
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

      <section style={{ display: 'grid', gap: 16 }}>
        <div style={{ background: 'linear-gradient(145deg,#f0fdfa,#ffffff)', border: '1px solid #b7dcd6', borderRadius: 16, padding: 16, display: 'flex', alignItems: 'flex-start', gap: 10 }}>
          <ShieldCheck size={18} color="#047857" />
          <div><strong style={{ fontSize: 14, color: '#123b38' }}>Developer API access</strong><p style={{ margin: '4px 0 0', fontSize: 12, color: '#526176', lineHeight: 1.5 }}>Approve a configured plan and scope. The requester claims the secret while signed in with the requested email; Admin sees only its prefix and status.</p></div>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(330px,1fr))', gap: 16 }}>
          <div style={{ background: '#fff', border: '1px solid #dbe4ec', borderRadius: 16, padding: 16 }}>
            <strong style={{ fontSize: 14, color: '#102238' }}>Requests · {(apiProgram.interestRequests || []).length}</strong>
            <p style={{ margin: '5px 0 12px', fontSize: 11.5, color: '#66758a' }}>Set the plan and access scope for each request. Credit and rate limits come from the selected plan.</p>
            {(apiProgram.interestRequests || []).length === 0 ? <div style={{ padding: 18, color: '#738196', background: '#f8fafc', borderRadius: 10, fontSize: 12 }}>No developer API requests yet.</div> : (
              <div style={{ display: 'grid', gap: 9 }}>
                {(apiProgram.interestRequests || []).map((req) => (
                  <article key={req.id} style={{ padding: 12, borderRadius: 12, border: '1px solid #dbe4ec', background: req.status === 'approved' ? '#f0fdf8' : '#fbfdff', display: 'grid', gap: 8 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
                      <div><strong style={{ fontSize: 12.5, color: '#14283d' }}>{req.name}</strong><div style={{ color: '#05729a', fontSize: 11.5 }}>{req.email}</div></div>
                      <span style={{ padding: '3px 8px', borderRadius: 99, background: req.status === 'claimed' ? '#dcfce7' : req.status === 'approved' ? '#ecfdf5' : req.status === 'rejected' ? '#fff1f2' : '#fff7db', color: req.status === 'rejected' ? '#be123c' : req.status === 'new' ? '#a16207' : '#047857', fontSize: 10, fontWeight: 850 }}>{req.status === 'claimed' ? `Claimed · ${req.keyPrefix || 'key active'}` : req.status === 'approved' ? 'Approved · awaiting claim' : req.status === 'rejected' ? 'Rejected' : 'Pending review'}</span>
                    </div>
                    <div style={{ color: '#536277', fontSize: 11.5 }}>{req.company || 'Independent'} · {req.expectedVolume || 'Volume unspecified'} · Requested: {SCOPE_LABELS[req.editionScope] || 'Client + Master'}</div>
                    {req.useCase && <p style={{ margin: 0, color: '#68778c', fontSize: 11.5, lineHeight: 1.45 }}>{req.useCase}</p>}
                    {!['claimed', 'rejected'].includes(req.status) && (
                      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(150px,1fr) minmax(115px,.7fr) auto', gap: 7, alignItems: 'center' }}>
                        <select aria-label={`API plan for ${req.email}`} value={planByRequest[req.id] || req.approvedApiPlanId || apiPlans[0]?.id || ''} onChange={(e) => setPlanByRequest({ ...planByRequest, [req.id]: e.target.value })} style={{ minWidth: 0, height: 34, padding: '0 8px', border: '1px solid #cbd5e1', borderRadius: 9, background: '#fff', color: '#14283d', fontSize: 11 }}>
                          {apiPlans.map((plan) => <option key={plan.id} value={plan.id}>{plan.name} · {plan.scrapes} credits</option>)}
                        </select>
                        <select aria-label={`API scope for ${req.email}`} value={req.editionScope || 'both'} onChange={(e) => setApiProgram({ ...apiProgram, interestRequests: apiProgram.interestRequests.map((item) => item.id === req.id ? { ...item, editionScope: e.target.value } : item) })} style={{ minWidth: 0, height: 34, padding: '0 8px', border: '1px solid #cbd5e1', borderRadius: 9, background: '#fff', color: '#14283d', fontSize: 11 }}><option value="client">Client</option><option value="both">Client + Master</option><option value="master">Master</option></select>
                        <div style={{ display: 'flex', gap: 5 }}>
                          <button type="button" onClick={() => approveRequest(req)} style={{ minHeight: 34, padding: '0 10px', border: 0, borderRadius: 9, background: 'linear-gradient(180deg,#10b981,#047857)', color: 'white', fontWeight: 800, fontSize: 10.5, cursor: 'pointer', boxShadow: 'inset 0 1px #ffffff66,0 4px 8px #04785733' }}><CheckCircle2 size={13} /> Approve</button>
                          {req.status !== 'approved' && <button type="button" onClick={() => rejectRequest(req.id)} title="Reject request" style={{ width: 34, border: '1px solid #fecdd3', borderRadius: 9, background: '#fff1f2', color: '#be123c', cursor: 'pointer' }}><XCircle size={14} /></button>}
                        </div>
                      </div>
                    )}
                    {req.status === 'approved' && <small style={{ color: '#047857' }}>Assigned: {req.approvedApiPlanName || 'API plan'} · {SCOPE_LABELS[req.editionScope]} · {req.approvedScrapeCredits} credits · {req.approvedRateLimitPerMin}/min</small>}
                  </article>
                ))}
              </div>
            )}
          </div>
          <div style={{ background: '#fff', border: '1px solid #dbe4ec', borderRadius: 16, padding: 16 }}>
            <strong style={{ fontSize: 14, color: '#102238' }}>Issued API keys · {(apiProgram.apiKeys || []).length}</strong>
            <p style={{ margin: '5px 0 12px', fontSize: 11.5, color: '#66758a' }}>Secrets are never shown in this list. Revoke immediately if a key is compromised.</p>
            <div style={{ display: 'grid', gap: 8, maxHeight: 610, overflow: 'auto' }}>
              {(apiProgram.apiKeys || []).map((key) => (
                <div key={key.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, padding: 10, border: '1px solid #e0e7ee', borderRadius: 11, background: '#fbfdff' }}>
                  <div style={{ minWidth: 0 }}><strong style={{ fontSize: 12, color: '#1a2d42' }}>{key.label}</strong><div style={{ marginTop: 3, fontSize: 10.5, color: '#66758a', overflowWrap: 'anywhere' }}>{key.ownerEmail || 'Workspace'} · {SCOPE_LABELS[key.editionScope] || 'Client + Master'} · {key.apiTier || 'sandbox'}</div><div style={{ marginTop: 2, fontSize: 10.5, color: '#66758a' }}><code>{key.keyPrefix}…</code> · {key.scrapeCreditsRemaining == null ? 'unlimited legacy credits' : `${key.scrapeCreditsRemaining}/${key.scrapeCreditsTotal} credits`} · {key.rateLimitPerMin}/min · {key.usageCount || 0} calls</div></div>
                  {key.active ? <button type="button" onClick={() => revokeKey(key.id)} title="Revoke API key" style={{ width: 34, height: 34, flex: '0 0 auto', border: '1px solid #fecdd3', borderRadius: 9, background: '#fff1f2', color: '#be123c', cursor: 'pointer' }}><Trash2 size={14} /></button> : <span style={{ color: '#be123c', fontSize: 10.5, fontWeight: 800 }}>Revoked</span>}
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
