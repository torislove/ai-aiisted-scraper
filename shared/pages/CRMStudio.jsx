import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import { Activity, ArrowRight, Check, CircleHelp, Clock3, Cloud, Eye, EyeOff, History, Layers3, Link2, Plug, Plus, RefreshCw, Send, Settings2, ShieldCheck, Trash2, X } from 'lucide-react';
import SingleScreenShell from '../ui/SingleScreenShell';
import LiquidButton from '../ui/LiquidButton';
import { CrmBrandLogo, CRM_VISUAL_META } from '../ui/CrmLogos';
import HeroBrandLockup from '../ui/HeroBrandLockup';
import { workspaceRequest } from '../utils/workspaceApi';

const NAV = [
  { id: 'connect', label: 'Connect', icon: Plug, help: 'Choose a destination and save its credentials. Saving does not send existing leads.' },
  { id: 'send', label: 'Send leads', icon: Send, help: 'Select a saved connection and folder. Review the contact count before sending.' },
  { id: 'history', label: 'Delivery history', icon: History, help: 'See recent delivery outcomes, response codes, and timing.' }
];

function Explain({ title, children }) {
  const [open, setOpen] = useState(false);
  return <span className="crm-studio-explain"><button type="button" className="crm-studio-help" aria-label={`Explain ${title}`} aria-expanded={open} title={`What does ${title} do?`} onClick={() => setOpen((value) => !value)}>{open ? <X size={14} /> : <CircleHelp size={15} />}</button>{open && <span className="crm-studio-popover" role="status"><b>{title}</b><span>{children}</span></span>}</span>;
}

export default function CRMStudio() {
  const { section = 'connect' } = useParams();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const requestedFolder = searchParams.get('folderId') || '';
  const activePage = ['connect', 'send', 'history'].includes(section) ? section : 'connect';
  const [connectors, setConnectors] = useState([]);
  const [connections, setConnections] = useState([]);
  const [folders, setFolders] = useState([]);
  const [logs, setLogs] = useState([]);
  const [connectorId, setConnectorId] = useState('hubspot');
  const [editId, setEditId] = useState('');
  const [form, setForm] = useState({ name: '', endpointUrl: '', apiKey: '', apiSecret: '', autoSync: false, fieldMap: '{}' });
  const [showKey, setShowKey] = useState(false);
  const [showSecret, setShowSecret] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [selectedConnection, setSelectedConnection] = useState('');
  const [selectedFolder, setSelectedFolder] = useState('');
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState('');
  const [loading, setLoading] = useState(true);
  const [delivery, setDelivery] = useState(null);
  const initializedRef = useRef(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [catalog, saved, folderResult, logResult] = await Promise.all([
        workspaceRequest('/crm/connectors'), workspaceRequest('/crm/connections'),
        workspaceRequest('/folders'), workspaceRequest('/crm/logs')
      ]);
      const list = Array.isArray(catalog.connectors) ? catalog.connectors : [];
      const savedConnections = Array.isArray(saved.connections) ? saved.connections : [];
      const savedFolders = Array.isArray(folderResult.folders) ? folderResult.folders : [];
      setConnectors(list); setConnections(savedConnections); setFolders(savedFolders);
      setLogs(Array.isArray(logResult.logs) ? logResult.logs : []);
      setSelectedConnection((current) => savedConnections.some((item) => item.id === current) ? current : savedConnections[0]?.id || '');
      setSelectedFolder((current) => savedFolders.some((item) => item.id === (current || requestedFolder)) ? current || requestedFolder : requestedFolder ? '' : savedFolders[0]?.id || '');
      if (!initializedRef.current && list.length) {
        initializedRef.current = true;
        const first = list.find((item) => item.id === 'hubspot') || list[0];
        setConnectorId(first.id);
        setForm((old) => ({ ...old, name: first.name, endpointUrl: first.defaultEndpoint || '', fieldMap: JSON.stringify(first.defaultMap || {}, null, 2) }));
      }
    } catch (error) { toast.error(error.message || 'Could not load CRM workspace.'); }
    finally { setLoading(false); }
  }, [requestedFolder]);

  useEffect(() => { load(); }, [load]);

  const chooseConnector = (item) => {
    setConnectorId(item.id); setEditId(''); setShowAdvanced(false);
    setForm({ name: item.name, endpointUrl: item.defaultEndpoint || '', apiKey: '', apiSecret: '', autoSync: false, fieldMap: JSON.stringify(item.defaultMap || {}, null, 2) });
  };

  const editConnection = (connection) => {
    const spec = connectors.find((item) => item.id === connection.connectorId) || {};
    setConnectorId(connection.connectorId); setEditId(connection.id); setActivePage('connect');
    setForm({ name: connection.name, endpointUrl: connection.endpointUrl || spec.defaultEndpoint || '', apiKey: '', apiSecret: '', autoSync: Boolean(connection.autoSync), fieldMap: JSON.stringify(connection.fieldMap || spec.defaultMap || {}, null, 2) });
    setShowAdvanced(false);
  };

  const setActivePage = (page) => navigate(page === 'connect' ? '/crm' : `/crm/${page}`);

  const saveConnection = async (event) => {
    event.preventDefault();
    let fieldMap;
    try { fieldMap = JSON.parse(form.fieldMap || '{}'); }
    catch (_) { toast.error('Field mapping must be valid JSON.'); return; }
    setSaving(true);
    try {
      const response = await workspaceRequest('/crm/connections', { method: 'POST', body: JSON.stringify({ id: editId, connectorId, ...form, fieldMap }) });
      toast.success(editId ? 'Connection updated.' : 'Connection saved.');
      setSelectedConnection(response.connection.id); setEditId(''); await load();
    } catch (error) { toast.error(error.message || 'Could not save this connection.'); }
    finally { setSaving(false); }
  };

  const testConnection = async (connection) => {
    if (!window.confirm(`Send one labeled test contact to ${connection.name}? This does not upload a saved folder.`)) return;
    setBusyId(`test:${connection.id}`);
    try {
      const result = await workspaceRequest(`/crm/connections/${encodeURIComponent(connection.id)}/test`, { method: 'POST' });
      toast.success(`Test sent · HTTP ${result.httpStatus || 'OK'} · ${result.latencyMs || 0} ms`); await load();
    } catch (error) { toast.error(error.message || 'Test delivery failed.'); await load(); }
    finally { setBusyId(''); }
  };

  const removeConnection = async (connection) => {
    if (!window.confirm(`Remove ${connection.name}? This stops auto-send; records already in the CRM stay there.`)) return;
    try { await workspaceRequest(`/crm/connections/${encodeURIComponent(connection.id)}`, { method: 'DELETE' }); toast.success('Connection removed.'); await load(); }
    catch (error) { toast.error(error.message || 'Could not remove connection.'); }
  };

  const sendFolder = async () => {
    const folder = folders.find((item) => item.id === selectedFolder);
    const connection = connections.find((item) => item.id === selectedConnection);
    if (!folder || !connection) return toast.error('Choose a connection and a folder first.');
    const count = Number(folder.totalLeads ?? folder.leadCount ?? 0);
    if (!count) return toast.error('This folder has no saved contacts to send.');
    if (!window.confirm(`Send ${count} saved contacts from “${folder.title}” to ${connection.name}?`)) return;
    setBusyId('send');
    setDelivery(null);
    try {
      const result = await workspaceRequest('/crm/push', { method: 'POST', body: JSON.stringify({ connectionId: connection.id, folderId: folder.id }) });
      const delivered = Number(result.totalDelivered || 0);
      const requested = Number(result.totalRequested ?? count);
      setDelivery({ message: `${delivered} of ${requested} contacts delivered to ${connection.name}.`, success: delivered === requested });
      await load();
    } catch (error) { setDelivery({ message: error.message || 'CRM delivery failed.', success: false }); await load(); }
    finally { setBusyId(''); }
  };

  const selectedSpec = connectors.find((item) => item.id === connectorId) || {};
  const visual = CRM_VISUAL_META[connectorId] || CRM_VISUAL_META.custom_webhook || {};

  return <SingleScreenShell title="CRM Studio" subtitle="Connect, deliver, and review from one workspace" badge={`${connections.length} connected`} showQuickNav={false} headerRight={<nav className="crm-studio-nav" aria-label="CRM workflow">{NAV.map(({ id, label, icon: Icon, help }) => <span className="crm-studio-navitem" key={id}><button type="button" className={`crm-studio-navbutton${activePage === id ? ' active' : ''}`} aria-current={activePage === id ? 'page' : undefined} title={help} onClick={() => setActivePage(id)}><Icon size={14} />{label}</button><Explain title={label}>{help}</Explain></span>)}</nav>}>
    <main className="crm-studio-page">
      <header className="crm-studio-hero">
        <div className="crm-studio-title"><span className="crm-studio-mark"><HeroBrandLockup iconOnly /></span><div><span className="crm-studio-kicker">WORKSPACE INTEGRATIONS</span><h2>{activePage === 'connect' ? 'Connect your CRM' : activePage === 'send' ? 'Send saved leads' : 'Delivery history'}</h2><p>{activePage === 'connect' ? 'Pick a destination, add its credentials, then test the connection.' : activePage === 'send' ? 'Send a saved folder to a CRM connection you control.' : 'Check whether each delivery reached its destination.'}</p></div></div>
        <div className="crm-studio-flow"><span className={activePage === 'connect' ? 'current' : 'done'}><i>1</i>Connect</span><ArrowRight size={13}/><span className={activePage === 'send' ? 'current' : activePage === 'history' ? 'done' : ''}><i>2</i>Send</span><ArrowRight size={13}/><span className={activePage === 'history' ? 'current' : ''}><i>3</i>Review</span></div>
      </header>

      {activePage === 'connect' && <section className="crm-studio-workspace">
        <aside className="crm-studio-saved"><div className="crm-studio-section-title"><div><span className="crm-studio-kicker">YOUR DESTINATIONS</span><h3>Saved connections</h3></div><span className="crm-studio-count">{connections.length}</span></div>
          <div className="crm-studio-saved-list">{connections.length ? connections.map((connection) => <article key={connection.id} className="crm-studio-saved-card"><div className="crm-studio-saved-head"><CrmBrandLogo id={connection.connectorId} size={27}/><div><b>{connection.name}</b><small>{connection.autoSync ? 'Auto-send on' : 'Manual sending'} · {connection.totalPushed || 0} delivered</small></div></div><div className="crm-studio-saved-actions"><button type="button" className="crm-studio-secondary" onClick={() => editConnection(connection)} title="Load this connection into the editor">Edit settings</button><button type="button" className="crm-studio-secondary" disabled={busyId === `test:${connection.id}`} onClick={() => testConnection(connection)} title="Send one sample record to check this destination">{busyId === `test:${connection.id}` ? 'Testing…' : 'Test'}</button><Explain title="Test connection">Sends one sample record named “Test Business Verification” through the existing CRM test endpoint. Saved folders are not sent.</Explain><button type="button" className="crm-studio-iconbutton danger" aria-label={`Remove ${connection.name}`} title="Remove saved credentials and turn off future auto-send" onClick={() => removeConnection(connection)}><Trash2 size={14}/></button><Explain title="Remove connection">Removes this destination from your workspace. It does not delete contacts already delivered to that CRM.</Explain></div></article>) : <div className="crm-studio-empty"><Cloud size={22}/><b>No saved destinations yet</b><span>Choose a CRM below and save your first connection.</span></div>}</div>
          <div className="crm-studio-private-note"><ShieldCheck size={14}/><span>Credentials are kept with your workspace connection and are not shown in this list.</span></div>
        </aside>

        <section className="crm-studio-editor">
          <div className="crm-studio-section-title"><div><span className="crm-studio-kicker">STEP 1 · CHOOSE A DESTINATION</span><h3>{editId ? 'Update a connection' : 'Add a CRM connection'}</h3></div><Explain title="Connect a CRM">Choose a provider to load its starter endpoint and field map. Credentials are sent only to your Scraper server when you save, then used for delivery to the destination you configured.</Explain></div>
          <div className="crm-studio-provider-row">{connectors.map((item) => <button key={item.id} type="button" className={`crm-studio-provider${connectorId === item.id ? ' active' : ''}`} aria-pressed={connectorId === item.id} title={`Choose ${item.name} and load its connection fields`} onClick={() => chooseConnector(item)}><CrmBrandLogo id={item.id} size={25}/><span>{item.name}</span><small>{item.authLabel || item.authType || CRM_VISUAL_META[item.id]?.authBadge || 'Credentials'}</small></button>)}</div>
          <div className="crm-studio-provider-summary"><div className="crm-studio-provider-logo"><CrmBrandLogo id={connectorId} size={32}/></div><div><b>{selectedSpec.name || visual.name || 'Custom CRM'}</b><span>{visual.tagline || 'Send contacts to a destination you control.'}</span></div><div className="crm-studio-steps">{(visual.steps || []).slice(0, 3).map((step, index) => <span key={step}><i>{index + 1}</i>{step}</span>)}</div></div>
          <form className="crm-studio-form" onSubmit={saveConnection}>
            <label>Connection name<input value={form.name} onChange={(event) => setForm((old) => ({ ...old, name: event.target.value }))} placeholder={`${selectedSpec.name || 'CRM'} workspace`} required title="A private label that helps distinguish saved connections"/></label>
            <label>Destination URL<input type="url" value={form.endpointUrl} onChange={(event) => setForm((old) => ({ ...old, endpointUrl: event.target.value }))} placeholder="https://..." required title="The HTTPS API endpoint or webhook receiving CRM leads"/></label>
            <label>API token <span className="crm-studio-muted">(hidden)</span><span className="crm-studio-secret"><input type={showKey ? 'text' : 'password'} value={form.apiKey} onChange={(event) => setForm((old) => ({ ...old, apiKey: event.target.value }))} placeholder={editId ? 'Leave blank to keep the saved token' : 'Paste CRM token'} autoComplete="new-password"/><button type="button" aria-label={showKey ? 'Hide API token' : 'Show API token'} title={showKey ? 'Hide API token' : 'Show API token'} onClick={() => setShowKey((value) => !value)}>{showKey ? <EyeOff size={14}/> : <Eye size={14}/>}</button></span></label>
            <label>Signing secret <span className="crm-studio-muted">(optional)</span><span className="crm-studio-secret"><input type={showSecret ? 'text' : 'password'} value={form.apiSecret} onChange={(event) => setForm((old) => ({ ...old, apiSecret: event.target.value }))} placeholder={editId ? 'Leave blank to keep saved secret' : 'For signed webhooks / provider secrets'} autoComplete="new-password"/><button type="button" aria-label="Generate a signing secret" title="Create a random signing secret" onClick={() => { const bytes = crypto.getRandomValues(new Uint8Array(24)); setForm((old) => ({ ...old, apiSecret: `whsec_${Array.from(bytes, (value) => value.toString(16).padStart(2, '0')).join('')}` })); setShowSecret(true); }}><RefreshCw size={14}/></button><button type="button" aria-label={showSecret ? 'Hide signing secret' : 'Show signing secret'} title={showSecret ? 'Hide signing secret' : 'Show signing secret'} onClick={() => setShowSecret((value) => !value)}>{showSecret ? <EyeOff size={14}/> : <Eye size={14}/>}</button></span></label>
            <div className="crm-studio-form-footer"><label className="crm-studio-toggle"><input type="checkbox" checked={form.autoSync} onChange={(event) => setForm((old) => ({ ...old, autoSync: event.target.checked }))}/><span><b>Auto-send future searches</b><small>Send new completed search leads through this connection.</small></span></label><Explain title="Auto-send">When enabled, completed searches send their leads through this connection. It does not send old saved folders.</Explain><div className="crm-studio-form-actions"><button type="button" className="crm-studio-secondary" onClick={() => setShowAdvanced((value) => !value)} aria-expanded={showAdvanced} title="Show optional destination field mapping"><Settings2 size={14}/>{showAdvanced ? 'Hide mapping' : 'Advanced mapping'}</button><Explain title="Advanced mapping">Use this only when your destination expects custom field names. The value must be a JSON object.</Explain><LiquidButton type="submit" variant="primary" size="md" icon={editId ? Check : Plus} loading={saving} title="Save these credentials and settings to your workspace. This alone does not send leads.">{editId ? 'Save changes' : 'Save connection'}</LiquidButton><Explain title="Save connection">Stores the connection in this workspace. To send existing leads, go to Send leads. Auto-send applies only if enabled.</Explain></div></div>
            {showAdvanced && <label className="crm-studio-mapping">Destination field names → Scraper fields<textarea rows={3} value={form.fieldMap} onChange={(event) => setForm((old) => ({ ...old, fieldMap: event.target.value }))} spellCheck="false"/></label>}
          </form>
        </section>
      </section>}

      {activePage === 'send' && <section className="crm-studio-send">
        <div className="crm-studio-send-card"><div className="crm-studio-send-icon"><Layers3 size={22}/></div><span className="crm-studio-kicker">STEP 2 · SEND LEADS</span><h3>Choose where your saved leads go</h3><p>Pick a workspace connection and a saved folder. Review the count before you approve delivery.</p>
          <div className="crm-studio-send-grid">
            <label>CRM connection<select value={selectedConnection} onChange={(event) => setSelectedConnection(event.target.value)}>
              <option value="" disabled>{connections.length ? 'Choose a destination' : 'Save a CRM connection first'}</option>
              {connections.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select></label>
            <label>Saved folder<select value={selectedFolder} onChange={(event) => setSelectedFolder(event.target.value)}>
              <option value="" disabled>{folders.length ? 'Choose a folder' : 'No saved folders yet'}</option>
              {folders.map((item) => <option key={item.id} value={item.id}>{item.title} · {item.totalLeads ?? item.leadCount ?? 0} contacts</option>)}
            </select></label>
          </div>
          {requestedFolder && !selectedFolder && <p role="status">This folder is unavailable. Choose another saved folder to continue.</p>}
          {(() => { const folder = folders.find((item) => item.id === selectedFolder); return <div className="crm-studio-send-preview"><div><small>CONTACTS IN SELECTED FOLDER</small><b>{Number(folder?.totalLeads ?? folder?.leadCount ?? 0).toLocaleString()}</b></div><div><small>DELIVERY BEHAVIOR</small><span>Starts after you confirm the destination and count.</span></div></div>; })()}
          <div className="crm-studio-send-actions"><LiquidButton type="button" variant="primary" size="md" icon={Send} loading={busyId === 'send'} disabled={!connections.length || !folders.length} onClick={sendFolder} title="Send the selected saved folder to the selected CRM now">{busyId === 'send' ? 'Sending contacts…' : 'Review and send contacts'}</LiquidButton><Explain title="Send contacts">Sends contacts from the selected saved folder to your selected CRM now. A confirmation shows the folder name and count before delivery begins.</Explain><button type="button" className="crm-studio-secondary" onClick={() => setActivePage('connect')} title="Return to Connect and manage workspace destinations">Manage connections</button></div>
          {delivery && <p role="status" className={delivery.success ? 'crm-studio-delivery-success' : 'crm-studio-delivery-error'}>{delivery.message}</p>}
        </div>
        <aside className="crm-studio-how"><span className="crm-studio-kicker">WHAT HAPPENS NEXT</span><h3>Delivery stays visible</h3><div><i><Check size={13}/></i><span><b>Confirm the exact folder</b><small>The app asks before sending and shows the selected contact count.</small></span></div><div><i><Send size={13}/></i><span><b>Deliver to your destination</b><small>The CRM receives the folder through your saved connection.</small></span></div><div><i><Activity size={13}/></i><span><b>Review the result</b><small>Delivered count, HTTP response, and timing appear in Delivery History.</small></span></div><button type="button" className="crm-studio-link" onClick={() => setActivePage('history')}>Open delivery history <ArrowRight size={14}/></button></aside>
      </section>}

      {activePage === 'history' && <section className="crm-studio-history"><div className="crm-studio-section-title"><div><span className="crm-studio-kicker">STEP 3 · REVIEW DELIVERIES</span><h3>Recent delivery history</h3></div><button type="button" className="crm-studio-secondary" onClick={load} title="Reload connection status and recent delivery history"><RefreshCw size={14}/>Refresh</button></div>{loading ? <div className="crm-studio-empty">Loading recent activity…</div> : logs.length ? <div className="crm-studio-log-list">{logs.slice(0, 30).map((log) => <article key={log.id} className="crm-studio-log"><span className={`crm-studio-status ${log.status === 'delivered' ? 'success' : 'failed'}`}>{log.status === 'delivered' ? <Check size={13}/> : <X size={13}/>}</span><div className="crm-studio-log-main"><b>{log.connectionName || 'CRM connection'}</b><span>{log.leadsCount || 0} contacts · HTTP {log.httpStatus || 'ERR'} · {log.latencyMs || 0} ms</span></div><time><Clock3 size={12}/>{log.createdAt ? new Date(log.createdAt).toLocaleString() : 'Recent'}</time><strong className={log.status === 'delivered' ? 'success' : 'failed'}>{log.status === 'delivered' ? 'Delivered' : 'Failed'}</strong></article>)}</div> : <div className="crm-studio-empty"><Activity size={22}/><b>No deliveries recorded yet</b><span>Save a connection, send a folder, or test a destination to see its result here.</span></div>}</section>}
    </main>
  </SingleScreenShell>;
}
