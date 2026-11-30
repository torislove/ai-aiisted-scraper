import React, { useEffect } from 'react';
import { X, Inbox } from 'lucide-react';

export function PanelHeader({ index, title, description, action }) {
  return (
    <div className="ac-sec-head">
      <div className="ac-sec-id" aria-hidden="true">{String(index).padStart(2, '0')}</div>
      <div className="ac-sec-copy">
        <h2>{title}</h2>
        {description ? <p>{description}</p> : null}
      </div>
      {action ? <div className="ac-sec-action">{action}</div> : null}
    </div>
  );
}

export function MetricCard({ icon: Icon, label, value, sub, tone = 'gold', progress, index = 0 }) {
  return (
    <article className={'ac-kpi ac-kpi--' + tone} style={{ '--i': index }}>
      <div className="ac-kpi-top">
        <span className="ac-kpi-icon"><Icon size={17} strokeWidth={1.9} /></span>
        <span className="ac-kpi-label">{label}</span>
      </div>
      <div className="ac-kpi-value">{value}</div>
      <div className="ac-kpi-foot">
        <span>{sub}</span>
        {Number.isFinite(progress) ? (
          <span className="ac-kpi-meter" aria-hidden="true">
            <i style={{ width: Math.max(0, Math.min(100, progress)) + '%' }} />
          </span>
        ) : null}
      </div>
    </article>
  );
}

export function Pill({ children, tone = 'neutral', dot = false }) {
  return (
    <span className={'ac-pill ac-pill--' + tone}>
      {dot ? <i className="ac-pill-dot" aria-hidden="true" /> : null}
      {children}
    </span>
  );
}

export function EmptyState({ title = 'Nothing here yet', copy = 'Data will appear as the fleet reports in.', icon: Icon = Inbox }) {
  return (
    <div className="ac-empty">
      <span className="ac-empty-icon"><Icon size={19} /></span>
      <strong>{title}</strong>
      <p>{copy}</p>
    </div>
  );
}

export function Modal({ title, subtitle, onClose, children, footer }) {
  useEffect(() => {
    const onKey = (event) => { if (event.key === 'Escape') onClose?.(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="ac-modal-backdrop" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose?.(); }}>
      <div className="ac-modal" role="dialog" aria-modal="true" aria-label={title}>
        <div className="ac-modal-head">
          <div>
            <h3>{title}</h3>
            {subtitle ? <p>{subtitle}</p> : null}
          </div>
          <button type="button" className="ac-icon-btn" onClick={onClose} aria-label="Close dialog"><X size={17} /></button>
        </div>
        <div className="ac-modal-body">{children}</div>
        {footer ? <div className="ac-modal-foot">{footer}</div> : null}
      </div>
    </div>
  );
}

export function Field({ label, hint, children }) {
  return (
    <label className="ac-field">
      <span className="ac-field-label">{label}</span>
      {children}
      {hint ? <span className="ac-field-hint">{hint}</span> : null}
    </label>
  );
}
