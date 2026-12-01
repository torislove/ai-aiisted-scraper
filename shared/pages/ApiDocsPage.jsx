import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Code2, Copy, Check, KeyRound, Send, Activity, Terminal } from 'lucide-react';
import { API_URL, BACKEND_URL } from '../utils/apiConfig';
import SeoHead from '../seo/SeoHead';

const ENDPOINTS = [
  { method: 'GET', path: '/api/v1/health', desc: 'Verify API key status, rate limit, and live usage count.' },
  { method: 'GET', path: '/api/v1/zones?city=Hyderabad&country=IN', desc: 'Retrieve genuine municipal zones for any supported market.' },
  { method: 'POST', path: '/api/v1/search', desc: 'Start a sandboxed extraction job. Body: { query, city, country, maxLeads }.' },
  { method: 'GET', path: '/api/v1/jobs/:jobId', desc: 'Poll normalized JSON leads & progress for an active or completed job.' },
  { method: 'GET', path: '/api/v1/stream/:jobId', desc: 'Subscribe to real-time SSE lead events as records arrive.' }
];

function buildSnippet(lang, base) {
  if (lang === 'python') {
    return `import requests\n\nresp = requests.post(\n    "${base}/api/v1/search",\n    headers={"x-api-key": "sk_live_YOUR_KEY"},\n    json={"query": "Hospitals", "city": "Hyderabad", "country": "IN", "maxLeads": 100}\n)\nprint(resp.json())`;
  }
  if (lang === 'javascript') {
    return `const res = await fetch("${base}/api/v1/search", {\n  method: "POST",\n  headers: { "Content-Type": "application/json", "x-api-key": "sk_live_YOUR_KEY" },\n  body: JSON.stringify({ query: "Hospitals", city: "Hyderabad", country: "IN", maxLeads: 100 })\n});\nconst job = await res.json();\nconsole.log(job);`;
  }
  return `curl -X POST "${base}/api/v1/search" \\\n  -H "Content-Type: application/json" \\\n  -H "x-api-key: sk_live_YOUR_KEY" \\\n  -d '{"query":"Hospitals","city":"Hyderabad","country":"IN","maxLeads":100}'`;
}

export default function ApiDocsPage() {
  const [lang, setLang] = useState('curl');
  const [copied, setCopied] = useState(false);
  const [pingResult, setPingResult] = useState('');
  const [form, setForm] = useState({ name: '', email: '', company: '', expectedVolume: '10k - 50k leads/mo', useCase: '' });
  const [submitting, setSubmitting] = useState(false);
  const [submittedMsg, setSubmittedMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const apiOrigin = String(BACKEND_URL || 'https://api.scraper.co.in').replace(/\/+$/, '');
  const snippet = buildSnippet(lang, apiOrigin);

  const copyCode = async () => {
    try {
      await navigator.clipboard.writeText(snippet);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch (_) {}
  };

  const pingHealth = async () => {
    setPingResult('Checking...');
    try {
      const res = await fetch(`${API_URL}/health`);
      const data = await res.json();
      setPingResult(res.ok ? `Online · ${data?.status || 'healthy'}` : `HTTP ${res.status}`);
    } catch (_) {
      setPingResult('Unreachable');
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrorMsg('');
    setSubmittedMsg('');
    setSubmitting(true);
    try {
      const res = await fetch(`${API_URL}/public/api-interest`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form)
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) throw new Error(data?.error || 'Could not submit request.');
      setSubmittedMsg('Request received! Our Admin team will review and issue your scoped API key.');
      setForm({ name: '', email: '', company: '', expectedVolume: '10k - 50k leads/mo', useCase: '' });
    } catch (err) {
      setErrorMsg(err.message || 'Submission failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div style={{ minHeight: '100dvh', position: 'relative', overflow: 'hidden', padding: '92px 20px 72px', background: 'linear-gradient(180deg, #060911 0%, #0b111e 340px, #f8fafc 340px, #f8fafc 100%)' }}>
      <SeoHead
        title="Developer API & Documentation | Scraper.co.in"
        description="Integrate real-time B2B lead intelligence into your CRM or backend via REST and SSE with Admin-issued API keys."
        path="/api-docs"
      />

      <motion.div
        aria-hidden="true"
        animate={{ x: [0, 20, 0], opacity: [0.5, 0.85, 0.5] }}
        transition={{ duration: 9, repeat: Infinity, ease: 'easeInOut' }}
        style={{ position: 'absolute', top: -70, right: '14%', width: 440, height: 280, borderRadius: '50%', background: 'radial-gradient(circle, rgba(14,165,233,0.22), transparent 70%)', pointerEvents: 'none' }}
      />

      <div style={{ maxWidth: 1120, margin: '0 auto', position: 'relative', zIndex: 1 }}>
        <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.45 }} style={{ textAlign: 'center', color: '#f8fafc', marginBottom: 36 }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '5px 13px', borderRadius: 999, background: 'rgba(14,165,233,0.18)', border: '1px solid rgba(56,189,248,0.4)', color: '#7dd3fc', fontSize: 11.5, fontWeight: 800, marginBottom: 12 }}>
            <Code2 size={13} /> REST &amp; SSE Developer API (v1)
          </span>
          <h1 style={{ fontSize: 'clamp(30px, 4.5vw, 48px)', fontWeight: 900, margin: '0 0 10px', letterSpacing: '-0.03em' }}>
            Build directly on Scraper API
          </h1>
          <p style={{ maxWidth: 660, margin: '0 auto', color: '#cbd5e1', fontSize: 15, lineHeight: 1.6 }}>
            Stream verified business contacts, municipal zones, and real-time extraction jobs into your CRM, n8n, or backend using a single <code style={{ color: '#fde68a' }}>x-api-key</code> header.
          </p>
        </motion.div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(330px, 1fr))', gap: 22, alignItems: 'start' }}>
          <motion.div initial={{ opacity: 0, x: -16 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.1, duration: 0.4 }} style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
            <div style={{ background: '#ffffff', borderRadius: 22, border: '1px solid #e2e8f0', padding: 22, boxShadow: '0 14px 34px -18px rgba(15,23,42,0.16)' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14, flexWrap: 'wrap', gap: 8 }}>
                <h2 style={{ margin: 0, fontSize: 17, fontWeight: 850, color: '#0f172a', display: 'inline-flex', alignItems: 'center', gap: 7 }}>
                  <Terminal size={17} color="#059669" /> Core Endpoints
                </h2>
                <motion.button
                  type="button"
                  whileHover={{ scale: 1.03 }}
                  whileTap={{ scale: 0.97 }}
                  onClick={pingHealth}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '6px 12px', borderRadius: 999, border: '1px solid #cbd5e1', background: '#f8fafc', color: '#0f172a', fontSize: 11.5, fontWeight: 750, cursor: 'pointer' }}
                >
                  <Activity size={12} color="#059669" /> {pingResult || 'Test API Health'}
                </motion.button>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {ENDPOINTS.map((ep, idx) => (
                  <motion.div
                    key={ep.path}
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: 0.12 + idx * 0.05 }}
                    whileHover={{ x: 4 }}
                    style={{ padding: '10px 12px', borderRadius: 12, background: '#f8fafc', border: '1px solid #e2e8f0' }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <span style={{ padding: '2px 7px', borderRadius: 6, background: ep.method === 'POST' ? '#fef3c7' : '#ecfdf5', color: ep.method === 'POST' ? '#92400e' : '#047857', fontSize: 10.5, fontWeight: 850 }}>
                        {ep.method}
                      </span>
                      <code style={{ fontSize: 12.5, fontWeight: 700, color: '#0f172a' }}>{ep.path}</code>
                    </div>
                    <div style={{ fontSize: 12, color: '#475569', marginTop: 4 }}>{ep.desc}</div>
                  </motion.div>
                ))}
              </div>
            </div>

            <div style={{ background: '#0f172a', borderRadius: 22, border: '1px solid rgba(255,255,255,0.12)', padding: 18, color: '#f8fafc', boxShadow: '0 18px 42px -18px rgba(2,6,23,0.45)' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
                <div style={{ display: 'flex', gap: 6 }}>
                  {['curl', 'javascript', 'python'].map((item) => (
                    <button
                      key={item}
                      type="button"
                      onClick={() => setLang(item)}
                      style={{
                        padding: '5px 11px',
                        borderRadius: 8,
                        border: 'none',
                        background: lang === item ? '#10b981' : 'rgba(255,255,255,0.08)',
                        color: '#ffffff',
                        fontSize: 11.5,
                        fontWeight: 750,
                        cursor: 'pointer',
                        textTransform: 'uppercase'
                      }}
                    >
                      {item}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={copyCode}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '5px 10px', borderRadius: 8, border: '1px solid rgba(255,255,255,0.16)', background: 'transparent', color: '#cbd5e1', fontSize: 11.5, fontWeight: 700, cursor: 'pointer' }}
                >
                  {copied ? <Check size={12} color="#34d399" /> : <Copy size={12} />}
                  <span>{copied ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
              <AnimatePresence mode="wait">
                <motion.pre
                  key={lang}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.18 }}
                  style={{ margin: 0, overflowX: 'auto', fontSize: 12, lineHeight: 1.55, color: '#e2e8f0' }}
                >
                  {snippet}
                </motion.pre>
              </AnimatePresence>
            </div>
          </motion.div>

          <motion.form
            initial={{ opacity: 0, x: 16 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ delay: 0.15, duration: 0.4 }}
            onSubmit={handleSubmit}
            style={{ background: '#ffffff', borderRadius: 22, border: '1px solid #e2e8f0', padding: 24, boxShadow: '0 14px 34px -18px rgba(15,23,42,0.16)', display: 'flex', flexDirection: 'column', gap: 13 }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
              <span style={{ width: 38, height: 38, borderRadius: 12, background: '#ecfdf5', color: '#059669', display: 'grid', placeItems: 'center' }}>
                <KeyRound size={18} />
              </span>
              <div>
                <h2 style={{ margin: 0, fontSize: 17, fontWeight: 850, color: '#0f172a' }}>Request API Access</h2>
                <div style={{ fontSize: 12, color: '#64748b' }}>Interested in API integration? We issue scoped keys via Admin.</div>
              </div>
            </div>

            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, fontWeight: 700, color: '#334155' }}>
              Full Name *
              <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Your name" style={{ padding: '10px 12px', borderRadius: 10, border: '1px solid #cbd5e1', fontSize: 13 }} />
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, fontWeight: 700, color: '#334155' }}>
              Work Email *
              <input required type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="you@company.com" style={{ padding: '10px 12px', borderRadius: 10, border: '1px solid #cbd5e1', fontSize: 13 }} />
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, fontWeight: 700, color: '#334155' }}>
              Company / Product
              <input value={form.company} onChange={(e) => setForm({ ...form, company: e.target.value })} placeholder="Company name" style={{ padding: '10px 12px', borderRadius: 10, border: '1px solid #cbd5e1', fontSize: 13 }} />
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, fontWeight: 700, color: '#334155' }}>
              Expected Monthly Volume
              <select value={form.expectedVolume} onChange={(e) => setForm({ ...form, expectedVolume: e.target.value })} style={{ padding: '10px 12px', borderRadius: 10, border: '1px solid #cbd5e1', fontSize: 13, background: '#fff' }}>
                <option value="Under 10k leads/mo">Under 10k leads / month</option>
                <option value="10k - 50k leads/mo">10k – 50k leads / month</option>
                <option value="50k - 250k leads/mo">50k – 250k leads / month</option>
                <option value="250k+ enterprise">250k+ Enterprise volume</option>
              </select>
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, fontWeight: 700, color: '#334155' }}>
              Use Case
              <textarea rows={3} value={form.useCase} onChange={(e) => setForm({ ...form, useCase: e.target.value })} placeholder="CRM enrichment, automated outbound, SaaS data pipeline..." style={{ padding: '10px 12px', borderRadius: 10, border: '1px solid #cbd5e1', fontSize: 13, resize: 'vertical' }} />
            </label>

            {errorMsg && <div style={{ padding: '8px 10px', borderRadius: 9, background: '#fff1f2', color: '#be123c', fontSize: 12, fontWeight: 700 }}>{errorMsg}</div>}
            {submittedMsg && <div style={{ padding: '9px 11px', borderRadius: 9, background: '#ecfdf5', color: '#047857', fontSize: 12.5, fontWeight: 700 }}>{submittedMsg}</div>}

            <motion.button
              type="submit"
              disabled={submitting}
              whileHover={{ scale: 1.02 }}
              whileTap={{ scale: 0.98 }}
              style={{ marginTop: 4, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 7, padding: '12px 16px', borderRadius: 12, border: 'none', background: 'linear-gradient(135deg, #059669, #10b981)', color: '#ffffff', fontSize: 13.5, fontWeight: 800, cursor: 'pointer' }}
            >
              <Send size={14} />
              <span>{submitting ? 'Submitting...' : 'Request Developer API Key'}</span>
            </motion.button>
          </motion.form>
        </div>
      </div>
    </div>
  );
}
