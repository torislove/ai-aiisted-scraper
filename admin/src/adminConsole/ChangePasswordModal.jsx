import React, { useState } from 'react';
import { Eye, EyeOff, KeyRound, ShieldCheck } from 'lucide-react';
import toast from 'react-hot-toast';
import { adminFetch } from '../apiConfig';
import { Field, Modal } from './ConsolePrimitives';

function PasswordInput({ value, onChange, placeholder, autoComplete, visible, onToggle, minLength, autoFocus }) {
  return (
    <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
      <input
        type={visible ? 'text' : 'password'}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        autoComplete={autoComplete}
        minLength={minLength}
        autoFocus={autoFocus}
        required
        style={{ paddingRight: 36 }}
      />
      <button
        type="button"
        className="ac-icon-btn"
        onClick={onToggle}
        aria-label={visible ? 'Hide password' : 'Show password'}
        style={{ position: 'absolute', right: 4 }}
      >
        {visible ? <EyeOff size={14} /> : <Eye size={14} />}
      </button>
    </div>
  );
}

export default function ChangePasswordModal({ userEmail, onClose }) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNext, setShowNext] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError('');
    if (!currentPassword) {
      setError('Enter your current admin password.');
      return;
    }
    if (newPassword.length < 8) {
      setError('New password must be at least 8 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('New password and confirmation do not match.');
      return;
    }
    if (newPassword === currentPassword) {
      setError('New password must be different from your current password.');
      return;
    }

    setBusy(true);
    try {
      const res = await adminFetch('/api/auth/change-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPassword, newPassword })
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !(json.ok || json.success)) {
        setError(json.message || json.error || 'Could not update admin password.');
        return;
      }
      try {
        if (json.token) localStorage.setItem('scraper_auth_token', json.token);
        if (json.user) localStorage.setItem('admin_user', JSON.stringify(json.user));
      } catch (_) {
        // Ignore storage quota / private browsing errors
      }
      toast.success('Admin password updated successfully.');
      onClose?.();
    } catch (_) {
      setError('Network error while updating password.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title="Change admin password"
      subtitle={userEmail ? `Update administrator access key for ${userEmail}` : 'Rotate your administrator console password'}
      onClose={busy ? undefined : onClose}
      footer={(
        <>
          <button type="button" className="ac-btn ac-btn--quiet" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="submit" form="ac-change-pass-form" className="ac-btn ac-btn--gold" disabled={busy}>
            <KeyRound size={14} />
            <span>{busy ? 'Updating…' : 'Update password'}</span>
          </button>
        </>
      )}
    >
      <form id="ac-change-pass-form" className="ac-form" onSubmit={handleSubmit}>
        {error ? <div className="ac-form-error" role="alert">{error}</div> : null}

        <Field label="Current password">
          <PasswordInput
            value={currentPassword}
            onChange={setCurrentPassword}
            placeholder="Enter current password"
            autoComplete="current-password"
            visible={showCurrent}
            onToggle={() => setShowCurrent((v) => !v)}
            autoFocus
          />
        </Field>

        <Field label="New password" hint="Minimum 8 characters · older sessions rotate automatically">
          <PasswordInput
            value={newPassword}
            onChange={setNewPassword}
            placeholder="Enter new password"
            autoComplete="new-password"
            visible={showNext}
            onToggle={() => setShowNext((v) => !v)}
            minLength={8}
          />
        </Field>

        <Field label="Confirm new password">
          <PasswordInput
            value={confirmPassword}
            onChange={setConfirmPassword}
            placeholder="Re-enter new password"
            autoComplete="new-password"
            visible={showConfirm}
            onToggle={() => setShowConfirm((v) => !v)}
            minLength={8}
          />
        </Field>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 10.5, color: 'var(--muted)' }}>
          <ShieldCheck size={14} />
          <span>PBKDF2-SHA256 encrypted · active token refreshes seamlessly.</span>
        </div>
      </form>
    </Modal>
  );
}
