import React from 'react';
import { Code2, Copy, Check, Terminal, ShieldCheck, Eye, EyeOff, Play, Lightbulb, Users, Wifi, AlertTriangle } from 'lucide-react';
import LiquidButton from '../ui/LiquidButton';

export default function ApiPlaygroundPanel({
  active, lang, setLang, snippet, copied, handleCopy,
  apiKey, updateKeyInput, showKey, setShowKey,
  tryMethod, setTryMethod, tryPath, setTryPath,
  tryBody, setTryBody, tryOutput, runningTry, runLiveTest, cancelLiveTest, environment, apiOrigin
}) {
  return (
    <div className="api-playground">
      {/* Endpoint Header + Plain-English Explanation */}
      <div style={{ borderBottom: '1px solid #e2e8f0', paddingBottom: 10, display: 'flex', flexDirection: 'column', gap: 7 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 11, fontWeight: 800, padding: '2px 8px', borderRadius: 6, background: '#0b1220', color: '#ffffff' }}>{active.method}</span>
            <code style={{ fontSize: 13.5, fontWeight: 800, color: '#0b1220' }}>{active.path}</code>
          </div>
          <span style={{ fontSize: 10.5, fontWeight: 800, padding: '2px 9px', borderRadius: 999, background: active.scope === 'master' ? '#fffbeb' : active.scope === 'client' ? '#f0f9ff' : '#ecfdf5', color: active.scope === 'master' ? '#b45309' : active.scope === 'client' ? '#0369a1' : '#047857' }}>
            {active.scope === 'master' ? 'Master Territory API' : active.scope === 'client' ? 'Client City API' : 'Client + Master'}
          </span>
        </div>

        <div style={{ padding: '9px 11px', borderRadius: 10, background: '#fffbeb', border: '1px solid #fde68a', display: 'flex', flexDirection: 'column', gap: 4 }}>
          <div style={{ fontSize: 12.5, fontWeight: 800, color: '#0b1220', display: 'flex', alignItems: 'center', gap: 6 }}>
            <Lightbulb size={14} color="#d97706" /> {active.plainTitle || active.desc}
          </div>
          <div style={{ fontSize: 12, color: '#334155', lineHeight: 1.45 }}>{active.howItWorks || active.desc}</div>
          {active.whoIsItFor && (
            <div style={{ fontSize: 11, color: '#92400e', fontWeight: 700, display: 'flex', alignItems: 'center', gap: 5 }}>
              <Users size={12} /> Best for: {active.whoIsItFor}
            </div>
          )}
        </div>

        {Array.isArray(active.fields) && active.fields.length > 0 && (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 6 }}>
            {active.fields.map((f) => (
              <div key={f.name} style={{ padding: '6px 9px', borderRadius: 8, background: '#f8fafc', border: '1px solid #e2e8f0', fontSize: 11 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                  <code style={{ fontWeight: 800, color: '#0b1220' }}>{f.name}</code>
                  <span style={{ fontSize: 9.5, fontWeight: 800, color: f.req === 'Required' ? '#b45309' : '#64748b' }}>{f.req}</span>
                </div>
                <div style={{ color: '#475569', marginTop: 2, lineHeight: 1.35 }}>{f.meaning}</div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Code Sample + Response JSON */}
      <div className="api-code-response">
        <div>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 5 }}>
            <span style={{ fontSize: 11.5, fontWeight: 800, display: 'inline-flex', alignItems: 'center', gap: 5 }}><Code2 size={13} /> Copy-ready {lang} request</span>
            <div style={{ display: 'flex', gap: 4 }}>
              {['curl', 'node', 'python'].map((l) => (
                <button key={l} type="button" onClick={() => setLang(l)} className={`api-glass-button${lang === l ? ' active' : ''}`} style={{ padding: '3px 8px', borderRadius: 7, fontSize: 10.5, fontWeight: 800 }}>{l}</button>
              ))}
              <button type="button" onClick={handleCopy} style={{ padding: '2px 7px', borderRadius: 6, border: '1px solid #cbd5e1', background: '#f8fafc', fontSize: 10.5, fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                {copied ? <Check size={11} /> : <Copy size={11} />}
              </button>
            </div>
          </div>
          <pre style={{ margin: 0, padding: 12, borderRadius: 11, background: '#0b1727', border: '1px solid #22384e', color: '#e2f3ff', fontSize: 11.5, lineHeight: 1.55, overflowX: 'auto', maxHeight: 290 }}>{snippet}</pre>
        </div>

        <div>
          <div style={{ fontSize: 11.5, fontWeight: 800, marginBottom: 5, display: 'flex', alignItems: 'center', gap: 5 }}>
            <Terminal size={13} color="#059669" /> Example response <span style={{ color: '#8190a2', fontWeight: 600 }}>· shape only</span>
          </div>
          <pre style={{ margin: 0, padding: 12, borderRadius: 11, background: '#f5f8fb', border: '1px solid #dce5ed', color: '#183047', fontSize: 11.5, lineHeight: 1.55, overflowX: 'auto', maxHeight: 290 }}>{active.response}</pre>
        </div>
      </div>

      {/* Live Interactive Playground */}
      <div style={{ padding: 14, borderRadius: 14, background: 'linear-gradient(150deg,#eef7f8,#f8fafc 52%,#fff)', border: '1px solid #d5e3ea', boxShadow: 'inset 0 1px #fff, 0 8px 24px rgba(19,52,71,.07)', display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
          <span style={{ fontSize: 12, fontWeight: 800, display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            <Wifi size={14} color="#059669" /> Live request playground
          </span>
          <span style={{ fontSize: 11, color: '#64748b' }}>Target: <code>{apiOrigin}{tryPath}</code> · {environment === 'local' ? 'Local server' : 'Production server'}</span>
        </div>
        <div className="api-playground-controls">
          <div style={{ position: 'relative', display: 'flex' }}>
            <input id="api-try-key" name="apiKey" type={showKey ? 'text' : 'password'} value={apiKey} onChange={(e) => updateKeyInput(e.target.value)} placeholder="Paste API key · sk_live_…" className="api-kv-input" style={{ width: '100%', paddingRight: 34 }} autoComplete="off" />
            <button type="button" onClick={() => setShowKey((v) => !v)} aria-label="Toggle API key" style={{ position: 'absolute', right: 6, top: 7, border: 'none', background: 'transparent', color: '#64748b', cursor: 'pointer' }}>
              {showKey ? <EyeOff size={13} /> : <Eye size={13} />}
            </button>
          </div>
          <select id="api-try-method" name="tryMethod" value={tryMethod} onChange={(e) => setTryMethod(e.target.value)} className="api-kv-input" aria-label="Request method">
            <option value="GET">GET</option>
            <option value="POST">POST</option>
            <option value="DELETE">DELETE</option>
          </select>
          <input id="api-try-path" name="tryPath" value={tryPath} onChange={(e) => setTryPath(e.target.value)} className="api-kv-input" style={{ fontFamily: 'monospace' }} aria-label="API path" />
          {runningTry ? <LiquidButton variant="outline" size="sm" onClick={cancelLiveTest} title="Cancel the active request">Cancel</LiquidButton> : <LiquidButton variant="primary" size="sm" icon={Play} onClick={runLiveTest} title="Send this request to the selected environment" style={{ height: 38, padding: '0 15px' }}>Run request</LiquidButton>}
        </div>
        {tryMethod === 'POST' && (
          <label style={{ display: 'grid', gap: 5, fontSize: 11, fontWeight: 800, color: '#516176' }}>JSON request body
            <textarea id="api-try-body" name="tryBody" rows={5} value={tryBody} onChange={(e) => setTryBody(e.target.value)} style={{ width: '100%', padding: 10, borderRadius: 10, border: '1px solid #cbd5e1', fontSize: 11.5, lineHeight: 1.5, fontFamily: 'ui-monospace, SFMono-Regular, Consolas, monospace', background: '#ffffff' }} spellCheck="false" />
          </label>
        )}
        {['search', 'master-search'].includes(active.id) && <div style={{ display: 'flex', gap: 7, alignItems: 'center', color: '#92400e', fontSize: 11.5 }}><ShieldCheck size={13} /> Live searches can use an API scrape credit; Run asks before sending.</div>}
        {tryOutput && (
          <pre className="api-request-output" style={{ margin: 0, padding: 11, borderRadius: 10, background: '#081522', border: '1px solid #20384b', color: '#d6f5ef', fontSize: 11.5, lineHeight: 1.55 }}>{tryOutput}</pre>
        )}
      </div>
    </div>
  );
}
