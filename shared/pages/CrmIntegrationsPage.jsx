import React, { useEffect, useState, useCallback } from 'react';
import toast from 'react-hot-toast';
import { Webhook, Plus, Send, CheckCircle2, Trash2, Activity, Zap, Layers, Eye, EyeOff, RefreshCw, Copy, ArrowRight, ShieldCheck, Clock } from 'lucide-react';
import SingleScreenShell from '../ui/SingleScreenShell';
import LiquidButton from '../ui/LiquidButton';
import { CrmBrandLogo, ScraperHubLogo, CRM_VISUAL_META } from '../ui/CrmLogos';
import { workspaceRequest } from '../utils/workspaceApi';

const KEY_GUIDES = {
  hubspot: {
    where: 'HubSpot -> Settings -> Integrations -> Private Apps -> Create app -> copy Token (starts with pat-).',
    needs: 'Requires crm.objects.contacts.write scope. No endpoint change needed.'
  },
  salesforce: {
    where: 'Setup -> Apps -> App Manager -> Connected App OAuth Token + your My Domain URL.',
    needs: 'Paste Bearer Access Token into API Key and replace your-instance in URL.'
  },
  zoho: {
    where: 'Zoho API Console -> Self Client -> Generate token with scope ZohoCRM.modules.leads.CREATE.',
    needs: 'Use zohoapis.in (India), zohoapis.com (US), or zohoapis.eu matching your account.'
  },
  pipedrive: {
    where: 'Pipedrive -> Settings -> Personal Preferences -> API -> copy Personal API Token.',
    needs: 'Appended cleanly as api_token when pushing Persons.'
  },
  freshsales: {
    where: 'Freshsales -> Profile Settings -> API Settings -> copy API Key + your .freshsales.io URL.',
    needs: 'Contacts are pushed immediately as Freshsales contact records.'
  },
  leadsquared: {
    where: 'LeadSquared -> Settings -> API and Webhooks -> API Access Keys.',
    needs: 'Paste AccessKey in API Key box and SecretKey in Secret box.'
  },
  google_sheets: {
    where: 'In Google Sheet: Extensions -> Apps Script -> Deploy as Web App (Anyone access).',
    needs: 'Creates styled Scraper.co.in spreadsheets automatically OR appends CRM rows cleanly.',
    snippet: 'function doPost(e){ const p=JSON.parse(e.postData.contents); if(p.action==="create_styled_sheet"&&p.csv){ const ss=SpreadsheetApp.create(p.title||"Scraper.co.in Leads"); const sh=ss.getActiveSheet(); sh.appendRow(["Scraper.co.in — Verified Contacts","https://scraper.co.in"]); const rows=Utilities.parseCsv(p.csv); sh.getRange(2,1,rows.length,rows[0].length).setValues(rows); sh.getRange(1,1,1,rows[0].length).setBackground("#0B1220").setFontColor("#FBBF24").setFontWeight("bold"); sh.getRange(2,1,1,rows[0].length).setBackground("#1E293B").setFontColor("#FFFFFF").setFontWeight("bold"); sh.setFrozenRows(2); sh.autoResizeColumns(1,rows[0].length); return ContentService.createTextOutput(JSON.stringify({ok:true,spreadsheetUrl:ss.getUrl()})).setMimeType(ContentService.MimeType.JSON); } const s=SpreadsheetApp.getActiveSheet(); (p.leads||[]).forEach(l=>s.appendRow([l.name,l.phone,l.email,l.city,"Scraper.co.in","https://scraper.co.in"])); return ContentService.createTextOutput("ok"); }'
  },
  automation: {
    where: 'Create a Catch Hook / Webhook trigger in Zapier, Make.com, or n8n and copy the URL.',
    needs: 'Optionally add a Signing Secret to verify incoming requests.'
  },
  custom_webhook: {
    where: 'Enter any HTTPS endpoint on your server accepting JSON POST payloads.',
    needs: 'If you set a Secret, every POST includes X-Scraper-Signature: sha256=<hmac>.'
  }
};

export default function CrmIntegrationsPage() {
  const [connectors, setConnectors] = useState([]);
  const [connections, setConnections] = useState([]);
  const [folders, setFolders] = useState([]);
  const [logs, setLogs] = useState([]);
  const [activeTab, setActiveTab] = useState('connect');
  const [selectedConnectorId, setSelectedConnectorId] = useState('hubspot');
  const [pushFolderId, setPushFolderId] = useState('');
  const [pushConnId, setPushConnId] = useState('');
  const [saving, setSaving] = useState(false);
  const [pushing, setPushing] = useState(false);
  const [showKey, setShowKey] = useState(false);
  const [showSecret, setShowSecret] = useState(false);
  const [form, setForm] = useState({ name: 'HubSpot CRM', endpointUrl: '', apiKey: '', apiSecret: '', autoSync: false, fieldMapJson: '{}' });

  const loadAll = useCallback(async () => {
    try {
      const [catRes, connRes, fldRes, logRes] = await Promise.all([
        workspaceRequest('/crm/connectors'),
        workspaceRequest('/crm/connections'),
        workspaceRequest('/folders'),
        workspaceRequest('/crm/logs')
      ]);
      const cat = Array.isArray(catRes.connectors) ? catRes.connectors : [];
      setConnectors(cat);
      const conns = Array.isArray(connRes.connections) ? connRes.connections : [];
      setConnections(conns);
      if (conns.length && !pushConnId) setPushConnId(conns[0].id);
      const fls = Array.isArray(fldRes.folders) ? fldRes.folders : [];
      setFolders(fls);
      if (fls.length && !pushFolderId) setPushFolderId(fls[0].id);
      setLogs(Array.isArray(logRes.logs) ? logRes.logs : []);
      if (cat.length > 0 && !form.endpointUrl) {
        const first = cat[0];
        setSelectedConnectorId(first.id);
        setForm((p) => ({
          ...p,
          name: first.name,
          endpointUrl: first.defaultEndpoint || '',
          fieldMapJson: JSON.stringify(first.defaultMap || {}, null, 2)
        }));
      }
    } catch (err) {
      toast.error(err.message || 'Could not load CRM connections.');
    }
  }, [pushConnId, pushFolderId, form.endpointUrl]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const pickConnector = (c) => {
    setSelectedConnectorId(c.id);
    setForm((p) => ({
      ...p,
      name: c.name,
      endpointUrl: c.defaultEndpoint || '',
      apiKey: '',
      apiSecret: '',
      fieldMapJson: JSON.stringify(c.defaultMap || {}, null, 2)
    }));
    setActiveTab('connect');
  };

  const generateWebhookSecret = () => {
    const rnd = `whsec_${Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('')}`;
    setForm((p) => ({ ...p, apiSecret: rnd }));
    setShowSecret(true);
    toast.success('Random signing secret generated.');
  };

  const handleSave = async (e) => {
    e.preventDefault();
    let parsedMap = {};
    try {
      parsedMap = JSON.parse(form.fieldMapJson || '{}');
    } catch (_) {
      return toast.error('Field mapping must be valid JSON.');
    }
    setSaving(true);
    try {
      const res = await workspaceRequest('/crm/connections', {
        method: 'POST',
        body: JSON.stringify({
          connectorId: selectedConnectorId,
          name: form.name,
          endpointUrl: form.endpointUrl,
          apiKey: form.apiKey,
          apiSecret: form.apiSecret,
          autoSync: form.autoSync,
          fieldMap: parsedMap
        })
      });
      toast.success(`Saved ${res.connection.name}. Click "Test Ping" on the left to verify!`);
      setPushConnId(res.connection.id);
      loadAll();
    } catch (err) {
      toast.error(err.message || 'Failed to save CRM connection.');
    } finally {
      setSaving(false);
    }
  };

  const handleTest = async (id) => {
    try {
      const res = await workspaceRequest(`/crm/connections/${encodeURIComponent(id)}/test`, { method: 'POST' });
      toast.success(`Test contact received (${res.httpStatus} · ${res.latencyMs}ms)`);
      loadAll();
    } catch (err) {
      toast.error(err.message || 'Test delivery failed — check URL & API key.');
      loadAll();
    }
  };

  const handleDelete = async (id) => {
    try {
      await workspaceRequest(`/crm/connections/${encodeURIComponent(id)}`, { method: 'DELETE' });
      toast.success('CRM connection removed.');
      loadAll();
    } catch (err) {
      toast.error(err.message);
    }
  };

  const handlePushFolder = async () => {
    if (!pushConnId || !pushFolderId) return toast.error('Choose both a CRM connection and a scraped folder.');
    setPushing(true);
    try {
      const res = await workspaceRequest('/crm/push', {
        method: 'POST',
        body: JSON.stringify({ connectionId: pushConnId, folderId: pushFolderId })
      });
      toast.success(`Synced ${res.totalDelivered}/${res.totalRequested} contacts (${res.latencyMs}ms)!`);
      loadAll();
    } catch (err) {
      toast.error(err.message || 'CRM sync failed.');
      loadAll();
    } finally {
      setPushing(false);
    }
  };

  const selectedSpec = connectors.find((c) => c.id === selectedConnectorId) || {};
  const guide = KEY_GUIDES[selectedConnectorId] || KEY_GUIDES.custom_webhook;
  const visual = CRM_VISUAL_META[selectedConnectorId] || CRM_VISUAL_META.custom_webhook;

  return (
    <SingleScreenShell
      title="CRM & Webhook Integrations"
      subtitle="Connect Scraper.co.in leads directly into HubSpot, Salesforce, Zoho, Pipedrive, Freshsales, LeadSquared, Google Sheets, Zapier/Make/n8n & HMAC Webhooks"
      badge={`${connections.length} connected`}
      headerRight={(
        <div style={{ display: 'inline-flex', padding: 3, borderRadius: 9, background: '#f8fafc', border: '1px solid #e2e8f0', gap: 3 }}>
          {[['connect', '1. Easy Setup'], ['push', '2. Push Folder'], ['logs', `Delivery Logs (${logs.length})`]].map(([k, lbl]) => (
            <button
              key={k}
              type="button"
              onClick={() => setActiveTab(k)}
              style={{
                height: 28, padding: '0 10px', borderRadius: 7, border: activeTab === k ? '1px solid #cbd5e1' : 'none',
                background: activeTab === k ? '#ffffff' : 'transparent', fontSize: 11.5, fontWeight: 700, cursor: 'pointer', color: '#0b1220'
              }}
            >
              {lbl}
            </button>
          ))}
        </div>
      )}
    >
      {/* Visual Storytelling Flow: How Scraper.co.in connects to your CRM */}
      <div style={{ padding: '10px 14px', borderRadius: 14, background: '#ffffff', border: '1px solid #e2e8f0', display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 10 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <ScraperHubLogo size={26} />
          <span style={{ fontSize: 12, fontWeight: 800, color: '#0b1220' }}>Scraper.co.in Engine</span>
          <ArrowRight size={13} color="#64748b" />
          <span style={{ fontSize: 11, fontWeight: 750, padding: '3px 8px', borderRadius: 999, background: '#f8fafc', border: '1px solid #e2e8f0', color: '#334155' }}>
            Normalized Phone · WhatsApp · Email · Source Tag
          </span>
          <ArrowRight size={13} color="#64748b" />
          <CrmBrandLogo id={selectedConnectorId} size={26} />
          <span style={{ fontSize: 12, fontWeight: 800, color: '#0b1220' }}>{visual.name}</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <span style={{ fontSize: 11, fontWeight: 750, padding: '3px 8px', borderRadius: 999, background: '#ecfdf5', color: '#047857', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            <Clock size={11} /> Setup: {visual.setupTime}
          </span>
          <span style={{ fontSize: 11, fontWeight: 750, padding: '3px 8px', borderRadius: 999, background: '#fffbeb', color: '#b45309', border: '1px solid #fde68a' }}>
            {visual.planText}
          </span>
        </div>
      </div>

      <div style={{ flex: 1, minHeight: 0, display: 'grid', gridTemplateColumns: 'minmax(275px, 340px) minmax(0, 1fr)', gap: 14 }}>
        <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: 14, padding: 12, display: 'flex', flexDirection: 'column', gap: 9, minHeight: 0, overflowY: 'auto' }}>
          <div style={{ fontSize: 11, fontWeight: 800, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Pick Your CRM or Webhook</div>
          <div style={{ display: 'grid', gap: 6 }}>
            {connectors.map((c) => {
              const cMeta = CRM_VISUAL_META[c.id] || CRM_VISUAL_META.custom_webhook;
              const active = selectedConnectorId === c.id;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => pickConnector(c)}
                  style={{
                    textAlign: 'left', padding: '8px 10px', borderRadius: 10, cursor: 'pointer',
                    border: active ? '1.5px solid #d97706' : '1px solid #e2e8f0',
                    background: active ? '#fffbeb' : '#ffffff',
                    display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8
                  }}
                >
                  <span style={{ display: 'flex', alignItems: 'center', gap: 9, minWidth: 0 }}>
                    <CrmBrandLogo id={c.id} size={28} />
                    <span style={{ minWidth: 0 }}>
                      <span style={{ display: 'block', fontSize: 12.5, fontWeight: 800, color: '#0b1220' }}>{c.name}</span>
                      <span style={{ display: 'block', fontSize: 10.5, color: '#64748b' }}>{cMeta.authBadge} · {cMeta.setupTime}</span>
                    </span>
                  </span>
                  <span style={{ fontSize: 10, fontWeight: 700, padding: '2px 6px', borderRadius: 999, background: '#f1f5f9', color: '#475569', flexShrink: 0 }}>{c.category}</span>
                </button>
              );
            })}
          </div>

          <div style={{ fontSize: 11, fontWeight: 800, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.05em', marginTop: 4 }}>Saved Connections ({connections.length})</div>
          {connections.length === 0 ? (
            <div style={{ fontSize: 11.5, color: '#64748b', padding: 10, background: '#f8fafc', borderRadius: 9, border: '1px dashed #cbd5e1' }}>
              No CRM connected yet — follow the 3 quick steps on the right.
            </div>
          ) : connections.map((c) => (
            <div key={c.id} style={{ padding: '9px 10px', borderRadius: 10, border: '1px solid #e2e8f0', background: '#f8fafc', display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                <span style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                  <CrmBrandLogo id={c.connectorId || 'custom_webhook'} size={22} />
                  <b style={{ fontSize: 12 }}>{c.name}</b>
                </span>
                <span style={{ fontSize: 10, fontWeight: 750, color: '#047857' }}>{c.totalPushed || 0} synced</span>
              </div>
              <div style={{ display: 'flex', gap: 6 }}>
                <button type="button" onClick={() => handleTest(c.id)} style={{ flex: 1, height: 26, borderRadius: 7, border: '1px solid #cbd5e1', background: '#ffffff', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}>Test Ping</button>
                <button type="button" onClick={() => handleDelete(c.id)} title="Delete connection" style={{ height: 26, padding: '0 8px', borderRadius: 7, border: '1px solid #fecdd3', background: '#fff1f2', color: '#be123c', cursor: 'pointer' }}><Trash2 size={11} /></button>
              </div>
            </div>
          ))}
        </div>

        <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: 14, padding: 16, minHeight: 0, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 12 }}>
          {activeTab === 'connect' && (
            <form onSubmit={handleSave} style={{ display: 'flex', flexDirection: 'column', gap: 11 }}>
              <div style={{ padding: '12px 14px', borderRadius: 12, background: '#f8fafc', border: '1px solid #e2e8f0', fontSize: 12, color: '#334155', lineHeight: 1.5 }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 8, flexWrap: 'wrap' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
                    <CrmBrandLogo id={selectedConnectorId} size={32} />
                    <div>
                      <div style={{ fontWeight: 850, fontSize: 14, color: '#0b1220' }}>Connect {selectedSpec.name || visual.name} to Scraper.co.in</div>
                      <div style={{ fontSize: 11.5, color: '#64748b' }}>{visual.tagline}</div>
                    </div>
                  </div>
                  <span style={{ fontSize: 10.5, fontWeight: 800, padding: '3px 8px', borderRadius: 999, background: '#ffffff', border: '1px solid #cbd5e1', color: '#0b1220', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                    <ShieldCheck size={11} color="#059669" /> Tags source: Scraper.co.in
                  </span>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8, marginBottom: 8 }}>
                  {(visual.steps || []).map((stepText, idx) => (
                    <div key={stepText} style={{ padding: '8px 9px', borderRadius: 9, background: '#ffffff', border: '1px solid #e2e8f0', fontSize: 11, lineHeight: 1.4 }}>
                      <strong style={{ color: '#d97706', display: 'block', marginBottom: 2 }}>Step {idx + 1}</strong>
                      <span>{stepText}</span>
                    </div>
                  ))}
                </div>
                <div style={{ fontSize: 11.5, color: '#475569' }}>
                  <strong>Quick Tip:</strong> {guide.where} · <em>{guide.needs}</em>
                </div>
                {guide.snippet && (
                  <div style={{ marginTop: 7, display: 'flex', alignItems: 'center', gap: 6 }}>
                    <code style={{ flex: 1, fontSize: 10.5, padding: '6px 9px', borderRadius: 7, background: '#ffffff', border: '1px solid #cbd5e1', color: '#0b1220', overflowX: 'auto', whiteSpace: 'nowrap' }}>{guide.snippet}</code>
                    <button type="button" onClick={() => { navigator.clipboard?.writeText(guide.snippet); toast.success('Apps Script copied.'); }} style={{ height: 28, padding: '0 9px', borderRadius: 7, border: '1px solid #cbd5e1', background: '#0b1220', color: '#ffffff', fontSize: 11, fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                      <Copy size={11} /> Copy Script
                    </button>
                  </div>
                )}
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                <div>
                  <label htmlFor="crm-conn-name" style={{ display: 'block', fontSize: 11, fontWeight: 700, marginBottom: 4 }}>Label for This Connection</label>
                  <input id="crm-conn-name" name="name" value={form.name} onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))} style={{ width: '100%', height: 34, padding: '0 10px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 12 }} />
                </div>
                <div>
                  <label htmlFor="crm-endpoint-url" style={{ display: 'block', fontSize: 11, fontWeight: 700, marginBottom: 4 }}>CRM API or Webhook URL</label>
                  <input id="crm-endpoint-url" name="endpointUrl" value={form.endpointUrl} onChange={(e) => setForm((p) => ({ ...p, endpointUrl: e.target.value }))} placeholder="https://..." style={{ width: '100%', height: 34, padding: '0 10px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 12 }} required />
                </div>
                <div>
                  <label htmlFor="crm-api-key" style={{ display: 'block', fontSize: 11, fontWeight: 700, marginBottom: 4 }}>API Key / OAuth Token (kept secret)</label>
                  <div style={{ position: 'relative', display: 'flex' }}>
                    <input id="crm-api-key" name="apiKey" type={showKey ? 'text' : 'password'} value={form.apiKey} onChange={(e) => setForm((p) => ({ ...p, apiKey: e.target.value }))} placeholder="Paste CRM token (optional for open webhooks)" style={{ width: '100%', height: 34, padding: '0 30px 0 10px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 12 }} />
                    <button type="button" onClick={() => setShowKey((v) => !v)} aria-label="Toggle API key visibility" style={{ position: 'absolute', right: 6, top: 8, border: 'none', background: 'transparent', color: '#64748b', cursor: 'pointer' }}>
                      {showKey ? <EyeOff size={14} /> : <Eye size={14} />}
                    </button>
                  </div>
                </div>
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                    <label htmlFor="crm-api-secret" style={{ fontSize: 11, fontWeight: 700 }}>Signing Secret / SecretKey</label>
                    <button type="button" onClick={generateWebhookSecret} style={{ border: 'none', background: 'transparent', color: '#b45309', fontSize: 10.5, fontWeight: 750, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                      <RefreshCw size={10} /> Generate
                    </button>
                  </div>
                  <div style={{ position: 'relative', display: 'flex' }}>
                    <input id="crm-api-secret" name="apiSecret" type={showSecret ? 'text' : 'password'} value={form.apiSecret} onChange={(e) => setForm((p) => ({ ...p, apiSecret: e.target.value }))} placeholder="Signs X-Scraper-Signature header" style={{ width: '100%', height: 34, padding: '0 30px 0 10px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 12 }} />
                    <button type="button" onClick={() => setShowSecret((v) => !v)} aria-label="Toggle secret visibility" style={{ position: 'absolute', right: 6, top: 8, border: 'none', background: 'transparent', color: '#64748b', cursor: 'pointer' }}>
                      {showSecret ? <EyeOff size={14} /> : <Eye size={14} />}
                    </button>
                  </div>
                </div>
              </div>

              <div>
                <label htmlFor="crm-field-map" style={{ display: 'block', fontSize: 11, fontWeight: 700, marginBottom: 4 }}>
                  Column Mapping (<code>"YourCrmField": "ourLeadField"</code>)
                </label>
                <textarea id="crm-field-map" name="fieldMap" rows={6} value={form.fieldMapJson} onChange={(e) => setForm((p) => ({ ...p, fieldMapJson: e.target.value }))} style={{ width: '100%', padding: 10, borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 11.5, fontFamily: 'monospace' }} />
              </div>

              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 650, cursor: 'pointer' }}>
                  <input id="crm-auto-sync" name="autoSync" type="checkbox" checked={form.autoSync} onChange={(e) => setForm((p) => ({ ...p, autoSync: e.target.checked }))} />
                  <Zap size={13} color="#059669" /> Auto-send leads when any search completes
                </label>
                <LiquidButton type="submit" variant="primary" size="md" icon={Plus} loading={saving}>Save Connection</LiquidButton>
              </div>
            </form>
          )}

          {activeTab === 'push' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <h2 style={{ margin: 0, fontSize: 15, fontWeight: 800, display: 'inline-flex', alignItems: 'center', gap: 7 }}>
                <Layers size={16} color="#059669" /> Send Saved Folder Contacts to Your CRM
              </h2>
              <p style={{ margin: 0, fontSize: 12, color: '#64748b' }}>
                Pick a saved CRM connection and any scraped folder below to upload contacts in batches of 25 immediately.
              </p>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                <div>
                  <label htmlFor="crm-push-conn" style={{ display: 'block', fontSize: 11, fontWeight: 700, marginBottom: 4 }}>Target CRM</label>
                  <select id="crm-push-conn" name="pushConnId" value={pushConnId} onChange={(e) => setPushConnId(e.target.value)} style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 8, border: '1px solid #cbd5e1', background: '#ffffff' }}>
                    {connections.length === 0 && <option value="">Save a CRM connection first</option>}
                    {connections.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                </div>
                <div>
                  <label htmlFor="crm-push-folder" style={{ display: 'block', fontSize: 11, fontWeight: 700, marginBottom: 4 }}>Scraped Folder</label>
                  <select id="crm-push-folder" name="pushFolderId" value={pushFolderId} onChange={(e) => setPushFolderId(e.target.value)} style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 8, border: '1px solid #cbd5e1', background: '#ffffff' }}>
                    {folders.length === 0 && <option value="">No scraped folders yet</option>}
                    {folders.map((f) => <option key={f.id} value={f.id}>{f.title} ({f.totalLeads || 0} leads)</option>)}
                  </select>
                </div>
              </div>
              <LiquidButton variant="primary" size="md" icon={Send} loading={pushing} onClick={handlePushFolder} style={{ width: 'fit-content' }}>
                Push Contacts Now
              </LiquidButton>
            </div>
          )}

          {activeTab === 'logs' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <h2 style={{ margin: 0, fontSize: 15, fontWeight: 800, display: 'inline-flex', alignItems: 'center', gap: 7 }}>
                <Activity size={16} color="#0369a1" /> Delivery History ({logs.length})
              </h2>
              {logs.length === 0 ? (
                <div style={{ color: '#64748b', fontSize: 12.5 }}>No CRM deliveries recorded yet.</div>
              ) : (
                logs.map((l) => (
                  <div key={l.id} style={{ padding: 10, borderRadius: 10, border: '1px solid #e2e8f0', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                    <div>
                      <b style={{ fontSize: 12.5 }}>{l.connectionName}</b>
                      <div style={{ fontSize: 11, color: '#64748b' }}>{l.leadsCount} leads · HTTP {l.httpStatus || 'ERR'} · {l.latencyMs}ms</div>
                    </div>
                    <span style={{ fontSize: 11, fontWeight: 750, padding: '2px 8px', borderRadius: 999, background: l.status === 'delivered' ? '#ecfdf5' : '#fff1f2', color: l.status === 'delivered' ? '#047857' : '#be123c' }}>
                      {l.status === 'delivered' ? <><CheckCircle2 size={11} style={{ display: 'inline' }} /> Delivered</> : 'Failed'}
                    </span>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      </div>
    </SingleScreenShell>
  );
}
