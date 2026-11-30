import React from 'react';
import { Globe2, Power, PhoneCall, Radio, ShieldCheck } from 'lucide-react';
import { PanelHeader, Pill, EmptyState } from './ConsolePrimitives';
import { formatNumber, percent } from './consoleData';

export default function MarketsPanel({ rows, totalLeads, onToggle, busyCode, loaded }) {
  const enabled = rows.filter((row) => row.enabled).length;
  return (
    <section className="ac-sec" id="sec-markets" aria-labelledby="ac-markets-title">
      <PanelHeader
        index={3}
        title="Markets"
        description="Five sovereign markets, one switch each. Disabling a market removes it from Client and Master immediately."
        action={<Pill tone="gold">{enabled}/5 enabled</Pill>}
      />

      {!loaded ? (
        <div className="ac-card ac-panel-card"><EmptyState title="Market registry unavailable" copy="The admin API did not return country metrics. Refresh to retry." icon={Globe2} /></div>
      ) : (
        <div className="ac-market-grid">
          {rows.map((market) => {
            const value = Number(market.leadsCount) || 0;
            const share = percent(value, totalLeads);
            const busy = busyCode === market.code;
            return (
              <article className={'ac-market-tile' + (market.enabled ? '' : ' is-off')} key={market.code}>
                <div className="ac-market-tile-top">
                  <span className="ac-market-tile-flag" aria-hidden="true">{market.flag}</span>
                  <div className="ac-market-tile-name">
                    <strong>{market.name}</strong>
                    <small>{market.code} · {market.dial} · {market.currency}</small>
                  </div>
                  <span className={'ac-market-state' + (market.enabled ? ' is-on' : '')}><i />{market.enabled ? 'Live' : 'Off'}</span>
                </div>

                <div className="ac-market-tile-metrics">
                  <span><small>Vault leads</small><strong>{formatNumber(value)}</strong></span>
                  <span><small>Mobile rate</small><strong>{Number(market.mobileRate) || 0}%</strong></span>
                  <span><small>Live sweeps</small><strong>{formatNumber(market.sessionCount)}</strong></span>
                </div>

                <div className="ac-market-share">
                  <div><span>Share of vault</span><strong>{share}%</strong></div>
                  <span className="ac-market-track"><i style={{ width: Math.max(share, value > 0 ? 2 : 0) + '%' }} /></span>
                </div>

                <div className="ac-market-tile-foot">
                  <span className="ac-market-engines"><ShieldCheck size={12} /> Engine routing ready</span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={Boolean(market.enabled)}
                    aria-label={(market.enabled ? 'Disable ' : 'Enable ') + market.name}
                    className={'ac-switch' + (market.enabled ? ' is-on' : '') + (busy ? ' is-busy' : '')}
                    disabled={busy}
                    onClick={() => onToggle(market.code, !market.enabled)}
                  >
                    <span className="ac-switch-track"><i /></span>
                    <span>{busy ? 'Saving…' : market.enabled ? 'Enabled' : 'Disabled'}</span>
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <div className="ac-callout">
        <div className="ac-callout-icon"><Power size={16} /></div>
        <div>
          <strong>Expansion stays locked</strong>
          <p>Only IN, US, GB, AU and AE are managed here. Additional countries remain rejected at the engine layer until a future governed rollout.</p>
        </div>
        <span className="ac-callout-meta"><PhoneCall size={13} /> {formatNumber(totalLeads)} records retained</span>
        <span className="ac-callout-meta"><Radio size={13} /> {enabled} live</span>
      </div>
    </section>
  );
}
