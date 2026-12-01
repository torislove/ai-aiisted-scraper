import React from 'react';
import { ShieldCheck, Sparkles, Waypoints } from 'lucide-react';
import BrowserLiquidGlassLogo from '../ui/BrowserLiquidGlassLogo';

/**
 * Signature moment for the Aurora auth screen: three liquid-glass browser
 * marks in orbit, with quiet proof chips. Rendered only in Aurora mode; the
 * Classic auth pane is untouched.
 */
export default function AuroraAuthStage() {
  return (
    <div className="aurora-stage" aria-hidden="true">
      <span className="aurora-stage__orbit aurora-stage__orbit--outer" />
      <span className="aurora-stage__orbit aurora-stage__orbit--inner" />
      <span className="aurora-stage__beam" />

      <div className="aurora-stage__trio">
        <BrowserLiquidGlassLogo browser="firefox" size={56} tone="direct" className="aurora-logo aurora-logo--left" />
        <BrowserLiquidGlassLogo browser="edge" size={76} tone="live" className="aurora-logo aurora-logo--center" />
        <BrowserLiquidGlassLogo browser="chrome" size={56} tone="direct" className="aurora-logo aurora-logo--right" />
      </div>

      <div className="aurora-stage__chips">
        <span className="aurora-chip"><ShieldCheck size={11} /> Verified phones first</span>
        <span className="aurora-chip"><Waypoints size={11} /> 5 live markets</span>
        <span className="aurora-chip"><Sparkles size={11} /> Liquid glass UI</span>
      </div>
    </div>
  );
}
