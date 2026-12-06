import React, { useEffect, useState, useCallback } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import { Plus, Send, CheckCircle2, Trash2, Activity, Layers, ArrowRight, Clock } from 'lucide-react';
import SingleScreenShell from '../ui/SingleScreenShell';
import LiquidButton from '../ui/LiquidButton';
import { CrmBrandLogo, ScraperHubLogo, CRM_VISUAL_META } from '../ui/CrmLogos';
import { workspaceRequest } from '../utils/workspaceApi';
import CrmSetupPanel from './CrmSetupPanel';
import CrmActionHelp from './CrmActionHelp';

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
    needs: 'Creates styled Scraper spreadsheets automatically OR appends CRM rows cleanly.',
    snippet: 'function doPost(e){ const p=JSON.parse(e.postData.contents); if(p.action==="create_styled_sheet"&&p.csv){ const ss=SpreadsheetApp.create(p.title||"Scraper Leads"); const sh=ss.getActiveSheet(); sh.appendRow(["Scraper — Verified Contacts","https://scraper.co.in"]); const rows=Utilities.parseCsv(p.csv); sh.getRange(2,1,rows.length,rows[0].length).setValues(rows); sh.getRange(1,1,1,rows[0].length).setBackground("#0B1220").setFontColor("#FBBF24").setFontWeight("bold"); sh.getRange(2,1,1,rows[0].length).setBackground("#1E293B").setFontColor("#FFFFFF").setFontWeight("bold"); sh.setFrozenRows(2); sh.autoResizeColumns(1,rows[0].length); return ContentService.createTextOutput(JSON.stringify({ok:true,spreadsheetUrl:ss.getUrl()})).setMimeType(ContentService.MimeType.JSON); } const s=SpreadsheetApp.getActiveSheet(); (p.leads||[]).forEach(l=>s.appendRow([l.name,l.phone,l.email,l.city,"Scraper","https://scraper.co.in"])); return ContentService.createTextOutput("ok"); }'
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
  const { section } = useParams();
  const navigate = useNavigate();
  const [connectors, setConnectors] = useState([]);
  const [connections, setConnections] = useState([]);
  const [folders, setFolders] = useState([]);
  const [logs, setLogs] = useState([]);
  const activeTab = ['connect', 'push', 'logs'].includes(section) ? section : 'connect';
  const setActiveTab = (tab) => navigate(tab === 'connect' ? '/crm' : `/crm/${tab}`);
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
    const connection = connections.find((item) => item.id === id);
    if (!window.confirm(`Send a test contact to ${connection?.name || 'this CRM'} to check the connection? This does not send your saved leads.`)) return;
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
    const connection = connections.find((item) => item.id === id);
    if (!window.confirm(`Remove the saved connection “${connection?.name || 'CRM'}”? This stops auto-sync for this connection.`)) return;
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
    const target = connections.find((item) => item.id === pushConnId)?.name || 'the selected CRM';
    const folder = folders.find((item) => item.id === pushFolderId);
    const leadCount = Number(folder?.totalLeads || 0);
    if (!window.confirm(`Send ${leadCount} saved contacts from “${folder?.title || 'this folder'}” to ${target} now?`)) return;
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
      title="Scraper + CRM Integrations"
      subtitle="Connect verified leads directly into HubSpot, Salesforce, Zoho, Pipedrive, Freshsales, LeadSquared, Google Sheets, Zapier/Make/n8n & HMAC Webhooks"
      badge={`${connections.length} connected`}
      headerRight={(
        <div className="crm-tabbar">
          {[['connect', '1 · Connect', 'Choose a CRM and securely save its connection. This does not send existing leads.'], ['push', '2 · Send leads', 'Choose a saved folder and connection, review the count, then send the leads.'], ['logs', `3 · History (${logs.length})`, 'Review delivery status, HTTP result, and response time for recent CRM pushes.']].map(([k, lbl, explanation]) => (
            <span className="crm-tab-action" key={k}>
              <button type="button" onClick={() => setActiveTab(k)} title={explanation} aria-pressed={activeTab === k} className={`crm-tab-button${activeTab === k ? ' active' : ''}`}>{lbl}</button>
              <CrmActionHelp label={lbl}>{explanation}</CrmActionHelp>
            </span>
          ))}
        </div>
      )}
    >
      {/* Animated Scraper + Selected CRM Hero Flow */}
      <div className="crm-hero" style={{ padding: '13px 16px', borderRadius: 16, background: 'linear-gradient(132deg,#ffffff,#eef7f8 65%,#f7f8fc)', border: '1px solid #d8e3e9', display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 12, boxShadow: 'inset 0 1px #fff, 0 10px 28px rgba(19,52,71,.06)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <ScraperHubLogo size={28} />
          <span style={{ fontSize: 12.5, fontWeight: 850, color: '#0b1220' }}>Scraper</span>
          <span style={{ width: 20, height: 20, borderRadius: 99, background: '#fffbeb', border: '1px solid #fde68a', color: '#d97706', display: 'inline-grid', placeItems: 'center', fontWeight: 900, fontSize: 12 }}>
            <Plus size={12} />
          </span>
          <CrmBrandLogo id={selectedConnectorId} size={28} />
          <span style={{ fontSize: 12.5, fontWeight: 850, color: '#0b1220' }}>{visual.name}</span>
          <ArrowRight size={13} color="#64748b" />
          <span style={{ fontSize: 11, fontWeight: 750, padding: '3px 9px', borderRadius: 999, background: '#f8fafc', border: '1px solid #e2e8f0', color: '#334155', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <span style={{ width: 7, height: 7, borderRadius: 99, background: '#10b981', boxShadow: '0 0 0 3px rgba(16,185,129,0.18)', display: 'inline-block' }} />
            Sends: Name · Mobile · WhatsApp · Email · Zone · District
          </span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <span style={{ fontSize: 11, fontWeight: 750, padding: '4px 9px', borderRadius: 999, background: '#ecfdf5', color: '#047857', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            <Clock size={11} /> Setup: {visual.setupTime}
          </span>
          <span style={{ fontSize: 11, fontWeight: 750, padding: '3px 8px', borderRadius: 999, background: '#fffbeb', color: '#b45309', border: '1px solid #fde68a' }}>
            {visual.planText}
          </span>
        </div>
      </div>

      <div className={`crm-layout crm-page-motion crm-tab-${activeTab}`} key={activeTab} style={{ flex: 1, minHeight: 0, display: 'grid', gridTemplateColumns: 'minmax(275px, 340px) minmax(0, 1fr)', gap: 14 }}>
        <div className="crm-sidebar" style={{ background: '#ffffff', border: '1px solid #dbe4ec', borderRadius: 16, padding: 13, display: 'flex', flexDirection: 'column', gap: 9, minHeight: 0, overflowY: 'auto', boxShadow: '0 10px 28px rgba(15,23,42,.055),inset 0 1px #fff' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}><div style={{ fontSize: 11, fontWeight: 850, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.07em' }}>Choose a destination</div><CrmActionHelp label="CRM choices">Choose a supported CRM or webhook. Selecting one loads its setup steps and suggested field mapping.</CrmActionHelp></div>
          <div style={{ display: 'grid', gap: 6 }}>
            {connectors.map((c) => {
              const cMeta = CRM_VISUAL_META[c.id] || CRM_VISUAL_META.custom_webhook;
              const active = selectedConnectorId === c.id;
              return (
                <button
                  key={c.id}
                  type="button"
                  className={`crm-choice-button${active ? ' active' : ''}`}
                  onClick={() => pickConnector(c)}
                  title={`Set up ${c.name}. Select this to show its connection instructions.`}
                  aria-pressed={active}
                  style={{
                    textAlign: 'left', padding: '8px 10px', borderRadius: 10, cursor: 'pointer',
                    border: active ? '1.5px solid #d97706' : '1px solid #e2e8f0',
                    background: active ? '#fffbeb' : '#ffffff',
                    display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8,
                    transition: 'all 140ms ease'
                  }}
                >
                  <span style={{ display: 'flex', alignItems: 'center', gap: 9, minWidth: 0 }}>
                    <CrmBrandLogo id={c.id} size={30} />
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
                <button type="button" className="crm-mini-button" onClick={() => handleTest(c.id)} title="Send one test contact; no saved lead list is sent.">Test delivery</button>
                <CrmActionHelp label="Test delivery">Sends one clearly marked sample contact to check credentials and connectivity. It does not upload your saved folder.</CrmActionHelp>
                <button type="button" onClick={() => handleDelete(c.id)} title="Remove this saved CRM connection and stop its auto-sync." aria-label={`Remove ${c.name} connection`} style={{ height: 30, padding: '0 9px', borderRadius: 8, border: '1px solid #fecdd3', background: '#fff1f2', color: '#be123c', cursor: 'pointer' }}><Trash2 size={12} /></button>
                <CrmActionHelp label="Remove connection">Removes this workspace's saved credentials and stops auto-send through this connection. Records already delivered to the CRM are not deleted.</CrmActionHelp>
              </div>
            </div>
          ))}
        </div>

        <div className="crm-main-panel" style={{ background: 'linear-gradient(150deg,rgba(255,255,255,.98),rgba(248,250,252,.94))', border: '1px solid #dbe4ec', borderRadius: 16, padding: 18, minHeight: 0, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 14, boxShadow: '0 10px 28px rgba(15,23,42,.055),inset 0 1px #fff' }}>
          {activeTab === 'connect' && (
            <CrmSetupPanel
              selectedConnectorId={selectedConnectorId}
              selectedSpec={selectedSpec}
              visual={visual}
              guide={guide}
              form={form}
              setForm={setForm}
              showKey={showKey}
              setShowKey={setShowKey}
              showSecret={showSecret}
              setShowSecret={setShowSecret}
              generateWebhookSecret={generateWebhookSecret}
              handleSave={handleSave}
              saving={saving}
            />
          )}

          {activeTab === 'push' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <h2 style={{ margin: 0, fontSize: 15, fontWeight: 800, display: 'inline-flex', alignItems: 'center', gap: 7 }}>
                <Layers size={16} color="#059669" /> Send a saved folder
              </h2>
              <p style={{ margin: 0, fontSize: 12, color: '#64748b' }}>
                Choose the destination and folder. Review the confirmation before sending; delivery runs immediately in batches of 25.
              </p>
              <div className="crm-push-selects" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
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
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <LiquidButton variant="primary" size="md" icon={Send} loading={pushing} disabled={!connections.length || !folders.length} onClick={handlePushFolder} title="Send the selected folder to the selected CRM now" style={{ width: 'fit-content' }}>Send contacts now</LiquidButton>
                <CrmActionHelp label="Send contacts now">Uploads the saved lead records from the selected folder to the selected connection. You will see a delivery count and can review details in Delivery Log.</CrmActionHelp>
              </div>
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
