import React, { useId, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, Link2, ShieldCheck } from 'lucide-react';
import HeroBrandLockup from '../ui/HeroBrandLockup';
import './contactsPortal.css';

function getContactPath(value) {
  try {
    const url = new URL(value.trim(), window.location.origin);
    const trustedHost = url.origin === window.location.origin || url.origin === 'https://contacts.scraper.co.in';
    const knownPath = /^\/(?:l|s)\/[a-z\d_-]{1,160}\/?$/i.test(url.pathname);
    return trustedHost && knownPath ? url.pathname.replace(/\/$/, '') : '';
  } catch {
    return '';
  }
}

export default function ContactsPortalHome() {
  const navigate = useNavigate();
  const inputId = useId();
  const [link, setLink] = useState('');
  const [error, setError] = useState('');
  const local = ['localhost', '127.0.0.1'].includes(window.location.hostname);

  const openPage = (event) => {
    event.preventDefault();
    const path = getContactPath(link);
    if (path) navigate(path);
    else setError('Paste the contacts page link exactly as the publisher shared it.');
  };

  return (
    <div className="scraper-contacts-entry">
      <header>
        <HeroBrandLockup compact />
        {local ? <Link to="/">Open Scraper Search</Link> : <a href="https://scraper.co.in">Open Scraper Search</a>}
      </header>
      <main>
        <section className="scraper-contacts-card" aria-labelledby="contacts-entry-title">
          <span className="scraper-contacts-icon"><ShieldCheck size={26} aria-hidden="true" /></span>
          <h1 id="contacts-entry-title">Open a shared contact list</h1>
          <p>Paste the link from your invitation and sign in with the email the publisher invited.</p>
          <form onSubmit={openPage}>
            <label htmlFor={inputId}>Contact page link</label>
            <div className="scraper-contacts-input">
              <Link2 size={17} aria-hidden="true" />
              <input id={inputId} value={link} onChange={(event) => { setLink(event.target.value); setError(''); }}
                placeholder="https://contacts.scraper.co.in/l/your-list" required autoComplete="off"
                aria-invalid={Boolean(error)} aria-describedby={error ? `${inputId}-error` : undefined} />
            </div>
            {error && <p id={`${inputId}-error`} role="alert">{error}</p>}
            <button type="submit">Open contact list <ArrowRight size={16} aria-hidden="true" /></button>
          </form>
          <small>If you don’t have a link or your invitation has expired, contact the person who shared the list.</small>
        </section>
      </main>
    </div>
  );
}
