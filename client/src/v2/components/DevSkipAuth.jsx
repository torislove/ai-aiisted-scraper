import React from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, FlaskConical } from 'lucide-react';
import { enableDevAuthSkip } from '../devAuth';

export default function DevSkipAuth({ nextPath = '/command' }) {
  const navigate = useNavigate();
  if (!import.meta.env.DEV || import.meta.env.PROD) return null;

  const skip = () => {
    enableDevAuthSkip();
    navigate(nextPath, { replace: true });
  };

  return (
    <div className="login-dev-skip-wrap">
      <div className="login-dev-skip-divider"><span>or test without auth</span></div>
      <button type="button" className="login-dev-skip" onClick={skip} title="Development only — bypasses auth and opens the cockpit">
        <span className="login-dev-skip-icon"><FlaskConical size={15} /></span>
        <span className="login-dev-skip-copy">
          <strong>Skip auth &amp; open cockpit</strong>
          <small>Development shortcut · no session created</small>
        </span>
        <ArrowRight size={15} className="login-dev-skip-arrow" />
      </button>
    </div>
  );
}
