import React, { useState } from 'react';
import toast from 'react-hot-toast';
import { ArrowRight, Send, ShieldCheck } from 'lucide-react';
import LiquidButton from '../ui/LiquidButton';
import { API_URL } from '../utils/apiConfig';

export default function ApiRequestAccessV3({ onBack }) {
  const [form, setForm] = useState({ name: '', email: '', company: '', editionScope: 'both', expectedVolume: '10k - 50k leads/mo', useCase: '' });
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const submit = async (event) => {
    event.preventDefault(); setBusy(true); setMessage('');
    try {
      const response = await fetch(`${API_URL}/public/api-interest`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(form) });
      const result = await response.json();
      if (!response.ok || !result?.ok) throw new Error(result?.error || 'Could not send request.');
      setMessage('Request sent. After Admin approval, sign in with this email and claim your key under My API Keys.');
      toast.success('Access request sent.');
    } catch (error) { setMessage(error.message); toast.error(error.message); }
    finally { setBusy(false); }
  };
  const set = (key, value) => setForm((old) => ({ ...old, [key]: value }));

  return <main className="api-v3-screen api-v3-request-screen"><section className="api-v3-card api-v3-request-card"><div className="api-v3-request-intro"><span className="api-v3-icon"><ShieldCheck size={20}/></span><span className="api-v3-eyebrow">DEVELOPER ACCESS</span><h2>Request an API plan</h2><p>Tell us what you are building. Admin reviews the request and assigns an access scope and limits.</p><div className="api-v3-callout"><ShieldCheck size={15}/><span>Requests do not create a key or start a scrape. If approved, only the matching signed-in email can claim the key.</span></div><button type="button" className="api-v3-text-button" onClick={onBack}>Return to API operations <ArrowRight size={14}/></button></div>
    <form className="api-v3-form api-v3-request-form" onSubmit={submit}><label>Your name<input required value={form.name} onChange={(event) => set('name', event.target.value)} autoComplete="name" placeholder="Name"/></label><label>Work email<input required type="email" value={form.email} onChange={(event) => set('email', event.target.value)} autoComplete="email" placeholder="you@company.com"/></label><label>Company or product<input value={form.company} onChange={(event) => set('company', event.target.value)} placeholder="Company / app name"/></label><label>API scope<select value={form.editionScope} onChange={(event) => set('editionScope', event.target.value)}><option value="both">Client + Master</option><option value="client">Client city searches</option><option value="master">Master territory searches</option></select></label><label>Expected volume<select value={form.expectedVolume} onChange={(event) => set('expectedVolume', event.target.value)}><option>10k - 50k leads/mo</option><option>50k - 250k leads/mo</option><option>250k+ leads/mo</option></select></label><label className="full">What are you building?<textarea rows={3} value={form.useCase} onChange={(event) => set('useCase', event.target.value)} placeholder="Describe the integration and the data flow you need."/></label><LiquidButton type="submit" variant="primary" size="md" icon={Send} loading={busy} title="Send this API access request to the Scraper Admin review queue">Request API access</LiquidButton>{message && <p className="api-v3-form-message" role="status">{message}</p>}</form>
  </section></main>;
}
