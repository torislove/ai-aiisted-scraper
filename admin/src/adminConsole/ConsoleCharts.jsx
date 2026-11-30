import React, { useId, useMemo } from 'react';
import { AreaChart, Phone, Mail, MessageCircle } from 'lucide-react';
import { buildIntakeSeries, formatClock, formatNumber, percent } from './consoleData';
import { EmptyState } from './ConsolePrimitives';

export function IntakeChart({ leads }) {
  const uid = useId().replace(/:/g, '');
  const series = useMemo(() => buildIntakeSeries(leads, 16), [leads]);
  const points = series.points;
  const width = 640;
  const height = 196;
  const padX = 10;
  const padTop = 14;
  const padBottom = 28;
  const max = Math.max(1, series.max);
  const stepX = points.length > 1 ? (width - padX * 2) / (points.length - 1) : 0;
  const baseY = height - padBottom;
  const coords = points.map((count, index) => ({
    x: padX + stepX * index,
    y: padTop + (1 - count / max) * (baseY - padTop),
    count
  }));
  const line = coords.map((p, i) => (i === 0 ? 'M' : 'L') + p.x.toFixed(1) + ',' + p.y.toFixed(1)).join(' ');
  const area = line + ' L' + (padX + stepX * (points.length - 1)).toFixed(1) + ',' + baseY + ' L' + padX + ',' + baseY + ' Z';
  const peak = points.reduce((best, n, i) => (n > points[best] ? i : best), 0);

  return (
    <article className="ac-card ac-chart-card">
      <div className="ac-card-head">
        <div>
          <span className="ac-card-kicker"><AreaChart size={13} /> Intake velocity</span>
          <h3>Incoming leads</h3>
        </div>
        <div className="ac-card-stat">
          <strong>{formatNumber(series.total)}</strong>
          <span>recent records</span>
        </div>
      </div>

      {series.total === 0 ? (
        <EmptyState title="No intake yet" copy="The chart draws itself as soon as the first lead lands." icon={AreaChart} />
      ) : (
        <div className="ac-chart">
          <svg viewBox={'0 0 ' + width + ' ' + height} role="img" aria-label={'Distribution of ' + series.total + ' recent incoming leads'}>
            <defs>
              <linearGradient id={'ac-area-' + uid} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#d97706" stopOpacity="0.28" />
                <stop offset="100%" stopColor="#d97706" stopOpacity="0" />
              </linearGradient>
              <linearGradient id={'ac-line-' + uid} x1="0" y1="0" x2="1" y2="0">
                <stop offset="0%" stopColor="#f59e0b" />
                <stop offset="55%" stopColor="#d97706" />
                <stop offset="100%" stopColor="#b45309" />
              </linearGradient>
            </defs>
            {[0, 0.5, 1].map((tick) => (
              <line key={tick} x1={padX} x2={width - padX} y1={padTop + (baseY - padTop) * tick} y2={padTop + (baseY - padTop) * tick} className="ac-chart-grid" />
            ))}
            <path d={area} fill={'url(#ac-area-' + uid + ')'} className="ac-chart-area" />
            <path d={line} fill="none" stroke={'url(#ac-line-' + uid + ')'} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" className="ac-chart-line" />
            {coords.map((p, index) => p.count > 0 ? (
              <g key={index} className="ac-chart-dot">
                <circle cx={p.x} cy={p.y} r="8" fill="transparent" />
                <circle cx={p.x} cy={p.y} r="3" fill="#b45309" stroke="#fff" strokeWidth="1.6" />
                <title>{p.count + ' leads · ' + formatClock(series.start + ((series.end - series.start) / points.length) * index)}</title>
              </g>
            ) : null)}
            <text x={padX} y={height - 8} className="ac-chart-axis">{formatClock(series.start)}</text>
            <text x={width - padX} y={height - 8} textAnchor="end" className="ac-chart-axis">now</text>
          </svg>
          <div className="ac-chart-legend">
            <span><i className="ac-dot ac-dot--gold" /> lead arrivals</span>
            <span>peak {points[peak]} · {series.total} total</span>
          </div>
        </div>
      )}
    </article>
  );
}

export function CoverageBars({ metrics }) {
  const total = Number(metrics.totalLeads) || 0;
  const rows = [
    { key: 'mobile', label: 'Direct mobiles', value: Number(metrics.totalPhones) || 0, icon: Phone, tone: 'cyan' },
    { key: 'whatsapp', label: 'WhatsApp ready', value: Number(metrics.whatsappCount) || 0, icon: MessageCircle, tone: 'emerald' },
    { key: 'email', label: 'Email coverage', value: Number(metrics.emailCount) || 0, icon: Mail, tone: 'gold' }
  ];
  return (
    <article className="ac-card ac-coverage-card">
      <div className="ac-card-head">
        <div>
          <span className="ac-card-kicker">Vault quality</span>
          <h3>Contact coverage</h3>
        </div>
        <span className="ac-mini-badge">Immutable</span>
      </div>
      <div className="ac-coverage-list">
        {rows.map((row) => {
          const rate = percent(row.value, total);
          const Icon = row.icon;
          return (
            <div className={'ac-coverage ac-coverage--' + row.tone} key={row.key}>
              <div className="ac-coverage-top">
                <span className="ac-coverage-label"><Icon size={14} /> {row.label}</span>
                <span className="ac-coverage-rate">{rate}%</span>
              </div>
              <div className="ac-coverage-meter"><i style={{ width: rate + '%' }} /></div>
              <div className="ac-coverage-foot">{formatNumber(row.value)} of {formatNumber(total)} records</div>
            </div>
          );
        })}
      </div>
      <div className="ac-coverage-note">Signals may overlap. Every record stays retained in the vault.</div>
    </article>
  );
}

export function MarketShareBars({ rows, onOpen }) {
  const total = rows.reduce((sum, row) => sum + (Number(row.leadsCount) || 0), 0);
  const sorted = [...rows].sort((a, b) => (Number(b.leadsCount) || 0) - (Number(a.leadsCount) || 0));
  return (
    <article className="ac-card ac-market-card">
      <div className="ac-card-head">
        <div>
          <span className="ac-card-kicker">Distribution</span>
          <h3>Leads by market</h3>
        </div>
        <button type="button" className="ac-text-btn" onClick={onOpen}>Manage <span aria-hidden="true">→</span></button>
      </div>
      {total === 0 ? (
        <EmptyState title="No market volume yet" copy="Run a sweep in Client or Master and the split appears here." />
      ) : (
        <div className="ac-market-bars">
          {sorted.map((row) => {
            const value = Number(row.leadsCount) || 0;
            const rate = percent(value, total);
            return (
              <div className="ac-market-bar" key={row.code}>
                <span className="ac-market-flag" aria-hidden="true">{row.flag}</span>
                <span className="ac-market-name">{row.name}</span>
                <span className="ac-market-track"><i style={{ width: Math.max(rate, value > 0 ? 3 : 0) + '%' }} /></span>
                <span className="ac-market-value">{formatNumber(value)}</span>
                <span className="ac-market-pct">{rate}%</span>
              </div>
            );
          })}
        </div>
      )}
    </article>
  );
}
