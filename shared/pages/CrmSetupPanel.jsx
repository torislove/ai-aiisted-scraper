import React, { useState } from 'react';
import toast from 'react-hot-toast';
import { Plus, Zap, Eye, EyeOff, RefreshCw, Copy, ShieldCheck, Code2 } from 'lucide-react';
import LiquidButton from '../ui/LiquidButton';
import { CrmBrandLogo } from '../ui/CrmLogos';
import CrmActionHelp from './CrmActionHelp';

export default function CrmSetupPanel({
  selectedConnectorId, selectedSpec, visual, guide,
  form, setForm, showKey, setShowKey, showSecret, setShowSecret,
  generateWebhookSecret, handleSave, saving
}) {
  const [showFieldMap, setShowFieldMap] = useState(false);
  return (
    <form onSubmit={handleSave} style={{ display: 'flex', flexDirection: 'column', gap: 11 }}>
      <div style={{ padding: '12px 14px', borderRadius: 12, background: '#f8fafc', border: '1px solid #e2e8f0', fontSize: 12, color: '#334155', lineHeight: 1.5 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 8, flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
            <CrmBrandLogo id={selectedConnectorId} size={34} />
            <div>
              <div style={{ fontWeight: 850, fontSize: 14.5, color: '#0b1220' }}>Connect {selectedSpec.name || visual.name} to Scraper</div>
              <div style={{ fontSize: 11.5, color: '#64748b' }}>{visual.tagline}</div>
            </div>
          </div>
          <span style={{ fontSize: 10.5, fontWeight: 800, padding: '3px 9px', borderRadius: 999, background: '#ffffff', border: '1px solid #cbd5e1', color: '#0b1220', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            <ShieldCheck size={11} color="#059669" /> Tags source: Scraper
          </span>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8, marginBottom: 8 }}>
          {(visual.steps || []).map((stepText, idx) => (
            <div key={stepText} style={{ padding: '8px 10px', borderRadius: 9, background: '#ffffff', border: '1px solid #e2e8f0', fontSize: 11, lineHeight: 1.4 }}>
              <strong style={{ color: '#d97706', display: 'block', marginBottom: 2 }}>Step {idx + 1}</strong>
              <span>{stepText}</span>
            </div>
          ))}
        </div>

        <div style={{ fontSize: 11.5, color: '#475569' }}>
          <strong>Where to find your key:</strong> {guide.where} · <em>{guide.needs}</em>
        </div>

        {guide.snippet && (
          <div style={{ marginTop: 7, display: 'flex', alignItems: 'center', gap: 6 }}>
            <code style={{ flex: 1, fontSize: 10.5, padding: '6px 9px', borderRadius: 7, background: '#ffffff', border: '1px solid #cbd5e1', color: '#0b1220', overflowX: 'auto', whiteSpace: 'nowrap' }}>{guide.snippet}</code>
            <button type="button" title="Copy the Google Apps Script example to your clipboard." onClick={() => { navigator.clipboard?.writeText(guide.snippet); toast.success('Apps Script copied.'); }} style={{ height: 32, padding: '0 11px', borderRadius: 9, border: '1px solid #10263a', background: 'linear-gradient(180deg,#203b53,#0b1727)', color: '#ffffff', fontSize: 11, fontWeight: 800, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 5, boxShadow: 'inset 0 1px #ffffff35,0 4px 8px #0f172a26' }}>
              <Copy size={11} /> Copy Script
            </button>
            <CrmActionHelp label="Copy Script">Copies the displayed sample code. Add it in Google Apps Script and deploy it as a web app before using its URL as a destination.</CrmActionHelp>
          </div>
        )}
      </div>

      {/* Direct API + CRM Combo Tip */}
      <div style={{ padding: '9px 12px', borderRadius: 10, background: '#fffbeb', border: '1px solid #fde68a', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, fontSize: 11.5 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 7, color: '#78350f' }}>
          <Code2 size={14} color="#d97706" style={{ flexShrink: 0 }} />
          <span><strong>Using the Developer API?</strong> Connect here, then call <code>POST /api/v1/crm/push</code> with your connection and a saved job or folder to deliver leads. Direct <code>crmConnectionId</code> on search is supported by Client search.</span>
        </div>
        <CrmActionHelp label="CRM with the API">This connection belongs to your signed-in workspace. API keys can push owned saved jobs or folders through POST /api/v1/crm/push. The optional crmConnectionId field is documented only for Client city searches.</CrmActionHelp>
      </div>

      <div className="crm-form-grid" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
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
            <button type="button" onClick={() => setShowKey((v) => !v)} aria-label="Toggle API key visibility" title={showKey ? 'Hide the API key' : 'Show the API key'} style={{ position: 'absolute', right: 6, top: 8, border: 'none', background: 'transparent', color: '#64748b', cursor: 'pointer' }}>
              {showKey ? <EyeOff size={14} /> : <Eye size={14} />}
            </button>
          </div>
        </div>
        <div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
            <label htmlFor="crm-api-secret" style={{ fontSize: 11, fontWeight: 700 }}>Signing Secret / SecretKey</label>
            <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
            <button type="button" onClick={generateWebhookSecret} title="Create a random secret for verifying signed webhook requests." style={{ border: '1px solid #efd69c', background: 'linear-gradient(180deg,#fffdf5,#fff7db)', color: '#9a5707', fontSize: 10.5, fontWeight: 800, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 4, padding: '4px 8px', borderRadius: 8 }}>
              <RefreshCw size={11} /> Generate secret
            </button>
            <CrmActionHelp label="Generate signing secret">Creates a random signing secret for custom webhook signatures. Save it securely on your receiving server too; this does not create a CRM access token.</CrmActionHelp>
            </div>
          </div>
          <div style={{ position: 'relative', display: 'flex' }}>
            <input id="crm-api-secret" name="apiSecret" type={showSecret ? 'text' : 'password'} value={form.apiSecret} onChange={(e) => setForm((p) => ({ ...p, apiSecret: e.target.value }))} placeholder="Signs X-Scraper-Signature header" style={{ width: '100%', height: 34, padding: '0 30px 0 10px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 12 }} />
            <button type="button" onClick={() => setShowSecret((v) => !v)} aria-label="Toggle secret visibility" title={showSecret ? 'Hide the secret' : 'Show the secret'} style={{ position: 'absolute', right: 6, top: 8, border: 'none', background: 'transparent', color: '#64748b', cursor: 'pointer' }}>
              {showSecret ? <EyeOff size={14} /> : <Eye size={14} />}
            </button>
          </div>
        </div>
      </div>

      <div className="crm-field-map">
        <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
          <button type="button" className="crm-secondary-button" aria-expanded={showFieldMap} onClick={() => setShowFieldMap((value) => !value)} title="Open or close advanced field mapping">{showFieldMap ? 'Hide field mapping' : 'Edit field mapping'}</button>
          <CrmActionHelp label="Field mapping">The suggested mapping is ready for common CRM fields. Open this editor only if your destination uses different field names; values must be valid JSON.</CrmActionHelp>
          <span style={{ fontSize: 11, color: '#718096' }}>Advanced · optional</span>
        </div>
        {showFieldMap && <div style={{ marginTop: 9 }}><label htmlFor="crm-field-map" style={{ display: 'block', fontSize: 11, fontWeight: 750, marginBottom: 5 }}>Destination field → Scraper field</label><textarea id="crm-field-map" name="fieldMap" rows={5} value={form.fieldMapJson} onChange={(e) => setForm((p) => ({ ...p, fieldMapJson: e.target.value }))} style={{ width: '100%', padding: 10, borderRadius: 10, border: '1px solid #cbd5e1', fontSize: 11.5, fontFamily: 'monospace', lineHeight: 1.5 }} spellCheck="false" /></div>}
      </div>

      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 650, cursor: 'pointer' }}>
          <input id="crm-auto-sync" name="autoSync" type="checkbox" checked={form.autoSync} onChange={(e) => setForm((p) => ({ ...p, autoSync: e.target.checked }))} title="When enabled, future completed searches will send leads through this connection." />
          <Zap size={13} color="#059669" /> Auto-send leads when any search completes
        </label>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <LiquidButton type="submit" variant="primary" size="md" icon={Plus} loading={saving} title="Save the connection credentials and selected settings. This alone does not send saved leads.">Save connection</LiquidButton>
          <CrmActionHelp label="Save connection">Stores the destination and credentials for this workspace. It does not upload existing leads; use “Send a saved folder” when you are ready. Auto-send only runs if you enable it.</CrmActionHelp>
        </div>
      </div>
    </form>
  );
}
