import React from 'react';
import { Code2, Copy, Check, Terminal, ShieldCheck, Eye, EyeOff, Play, Lightbulb, Users } from 'lucide-react';
import LiquidButton from '../ui/LiquidButton';

export default function ApiPlaygroundPanel({
  active, lang, setLang, snippet, copied, handleCopy,
  apiKey, updateKeyInput, showKey, setShowKey,
  tryMethod, setTryMethod, tryPath, setTryPath,
  tryBody, setTryBody, tryOutput, runningTry, runLiveTest
}) {
  return (
    <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: 14, padding: 14, minHeight: 0, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 11 }}>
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
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 5 }}>
            <span style={{ fontSize: 11.5, fontWeight: 800, display: 'inline-flex', alignItems: 'center', gap: 5 }}><Code2 size={13} /> Code Sample</span>
            <div style={{ display: 'flex', gap: 4 }}>
              {['curl', 'node', 'python'].map((l) => (
                <button key={l} type="button" onClick={() => setLang(l)} style={{ padding: '2px 7px', borderRadius: 6, border: '1px solid #cbd5e1', background: lang === l ? '#0b1220' : '#ffffff', color: lang === l ? '#ffffff' : '#334155', fontSize: 10.5, fontWeight: 700, cursor: 'pointer' }}>{l}</button>
              ))}
              <button type="button" onClick={handleCopy} style={{ padding: '2px 7px', borderRadius: 6, border: '1px solid #cbd5e1', background: '#f8fafc', fontSize: 10.5, fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                {copied ? <Check size={11} /> : <Copy size={11} />}
              </button>
            </div>
          </div>
          <pre style={{ margin: 0, padding: 10, borderRadius: 10, background: '#f8fafc', border: '1px solid #e2e8f0', color: '#0b1220', fontSize: 11, overflowX: 'auto', maxHeight: 165 }}>{snippet}</pre>
        </div>

        <div>
          <div style={{ fontSize: 11.5, fontWeight: 800, marginBottom: 5, display: 'flex', alignItems: 'center', gap: 5 }}>
            <Terminal size={13} color="#059669" /> Response JSON
          </div>
          <pre style={{ margin: 0, padding: 10, borderRadius: 10, background: '#f8fafc', border: '1px solid #e2e8f0', color: '#0b1220', fontSize: 11, overflowX: 'auto', maxHeight: 165 }}>{active.response}</pre>
        </div>
      </div>

      {/* Live Interactive Playground */}
      <div style={{ padding: 12, borderRadius: 12, background: '#f8fafc', border: '1px solid #e2e8f0', display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
          <span style={{ fontSize: 12, fontWeight: 800, display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            <ShieldCheck size={14} color="#059669" /> Interactive Live API Playground
          </span>
          <span style={{ fontSize: 11, color: '#64748b' }}>Header: <code>x-api-key</code> · Webhooks signed via <code>X-Scraper-Signature</code></span>
        </div>
        <div style={{ display: 'flex', gap: 7, flexWrap: 'wrap' }}>
          <div style={{ position: 'relative', display: 'flex', width: 205 }}>
            <input id="api-try-key" name="apiKey" type={showKey ? 'text' : 'password'} value={apiKey} onChange={(e) => updateKeyInput(e.target.value)} placeholder="x-api-key (sk_live_...)" style={{ width: '100%', height: 32, padding: '0 28px 0 9px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 11.5, background: '#ffffff' }} />
            <button type="button" onClick={() => setShowKey((v) => !v)} aria-label="Toggle API key" style={{ position: 'absolute', right: 6, top: 7, border: 'none', background: 'transparent', color: '#64748b', cursor: 'pointer' }}>
              {showKey ? <EyeOff size={13} /> : <Eye size={13} />}
            </button>
          </div>
          <select id="api-try-method" name="tryMethod" value={tryMethod} onChange={(e) => setTryMethod(e.target.value)} style={{ width: 82, height: 32, padding: '0 6px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 11.5, fontWeight: 700, background: '#ffffff' }}>
            <option value="GET">GET</option>
            <option value="POST">POST</option>
            <option value="DELETE">DELETE</option>
          </select>
          <input id="api-try-path" name="tryPath" value={tryPath} onChange={(e) => setTryPath(e.target.value)} style={{ flex: 1, minWidth: 160, height: 32, padding: '0 9px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 11.5, fontFamily: 'monospace', background: '#ffffff' }} />
          <LiquidButton variant="primary" size="sm" icon={Play} loading={runningTry} onClick={runLiveTest} style={{ height: 32, padding: '0 12px' }}>Run</LiquidButton>
        </div>
        {tryMethod === 'POST' && (
          <textarea id="api-try-body" name="tryBody" rows={3} value={tryBody} onChange={(e) => setTryBody(e.target.value)} style={{ width: '100%', padding: 8, borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 11, fontFamily: 'monospace', background: '#ffffff' }} />
        )}
        {tryOutput && (
          <pre style={{ margin: 0, padding: 8, borderRadius: 8, background: '#ffffff', border: '1px solid #cbd5e1', color: '#047857', fontSize: 11, maxHeight: 110, overflow: 'auto' }}>{tryOutput}</pre>
        )}
      </div>
    </div>
  );
}
