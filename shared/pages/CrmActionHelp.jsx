import React, { useState } from 'react';
import { CircleHelp, X } from 'lucide-react';

export default function CrmActionHelp({ label, children }) {
  const [open, setOpen] = useState(false);
  return (
    <span className="crm-action-help">
      <button type="button" className="crm-help-button" aria-label={`Explain ${label}`} aria-expanded={open} title={`What does ${label} do?`} onClick={() => setOpen((value) => !value)}>
        {open ? <X size={13} /> : <CircleHelp size={14} />}
      </button>
      {open && <span className="crm-help-popover" role="status"><strong>{label}</strong><span>{children}</span></span>}
    </span>
  );
}
