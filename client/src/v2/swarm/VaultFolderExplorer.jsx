import React, { useState } from 'react';
import { Folder, FolderOpen, Download, ShieldAlert, Sparkles } from 'lucide-react';

export default function VaultFolderExplorer({ tree, selectedFolder, onSelectFolder }) {
  const [expanded, setExpanded] = useState({});
  const toggle = (key) => setExpanded((prev) => ({ ...prev, [key]: !prev[key] }));

  const exportUrl = (state = '', district = '', zone = '', fmt = 'csv') => {
    const p = new URLSearchParams({ format: fmt });
    if (state) p.set('state', state);
    if (district) p.set('district', district);
    if (zone) p.set('zone', zone);
    return `/api/vault/export?${p.toString()}`;
  };

  const countries = tree?.countries || [];

  return (
    <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: 12, padding: 12, display: 'flex', flexDirection: 'column', gap: 10, maxHeight: 680, overflowY: 'auto' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid #f1f5f9', paddingBottom: 8 }}>
        <div>
          <div style={{ fontSize: 13, fontWeight: 800, color: '#0f172a' }}>Auto-Sorted Vault Folders</div>
          <div style={{ fontSize: 11, color: '#64748b' }}>
            {(tree?.total_sorted_leads || 0).toLocaleString()} genuine leads sorted by zone
          </div>
        </div>
        <div style={{ display: 'flex', gap: 4 }}>
          {selectedFolder && (
            <button type="button" onClick={() => onSelectFolder(null)} style={{ fontSize: 11, fontWeight: 700, padding: '4px 8px', borderRadius: 8, border: '1px solid #cbd5e1', background: '#f8fafc', cursor: 'pointer' }}>
              All
            </button>
          )}
          <a href={exportUrl(selectedFolder?.state, selectedFolder?.district, selectedFolder?.zone, 'csv')} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11, fontWeight: 700, padding: '4px 8px', borderRadius: 8, background: '#059669', color: '#ffffff', textDecoration: 'none' }}>
            <Download size={11} /> CSV
          </a>
        </div>
      </div>

      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11, fontWeight: 700, padding: '3px 8px', borderRadius: 8, background: '#fef3c7', color: '#92400e' }}>
          <Sparkles size={11} /> OOB Rescued: {(tree?.oob_rescued_total || 0).toLocaleString()}
        </span>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11, fontWeight: 700, padding: '3px 8px', borderRadius: 8, background: '#ffe4e6', color: '#9f1239' }}>
          <ShieldAlert size={11} /> Quarantine: {(tree?.quarantine_total || 0).toLocaleString()}
        </span>
      </div>

      {countries.length === 0 && (
        <div style={{ fontSize: 12, color: '#64748b', padding: 12, background: '#f8fafc', borderRadius: 8 }}>
          Awaiting first sorted vault batch. Live leads automatically partition into Country / State / District / Zone / Tier here.
        </div>
      )}

      {countries.map((c) => (
        <div key={c.slug} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <button type="button" onClick={() => toggle(c.slug)} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '5px 8px', borderRadius: 8, border: 'none', background: '#f1f5f9', fontWeight: 800, fontSize: 12, cursor: 'pointer', color: '#0f172a' }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              {expanded[c.slug] ? <FolderOpen size={13} /> : <Folder size={13} />} {c.name}
            </span>
            <span>{(c.count || 0).toLocaleString()}</span>
          </button>

          {(expanded[c.slug] ?? true) && (c.states || []).map((st) => {
            const stKey = `${c.slug}:${st.slug}`;
            const isStSel = selectedFolder?.state === st.name && !selectedFolder?.district;
            return (
              <div key={stKey} style={{ paddingLeft: 12, display: 'flex', flexDirection: 'column', gap: 3 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '4px 6px', borderRadius: 6, background: isStSel ? '#ecfdf5' : 'transparent' }}>
                  <button type="button" onClick={() => { toggle(stKey); onSelectFolder({ state: st.name }); }} style={{ border: 'none', background: 'transparent', fontWeight: 700, fontSize: 12, color: '#1e293b', cursor: 'pointer', textAlign: 'left', flex: 1 }}>
                    {expanded[stKey] ? '▾' : '▸'} {st.name}
                  </button>
                  <span style={{ fontSize: 11, fontWeight: 700, color: '#475569' }}>{(st.count || 0).toLocaleString()}</span>
                </div>

                {expanded[stKey] && (st.districts || []).map((dt) => {
                  const dtKey = `${stKey}:${dt.slug}`;
                  return (
                    <div key={dtKey} style={{ paddingLeft: 12, display: 'flex', flexDirection: 'column', gap: 2 }}>
                      <button type="button" onClick={() => { toggle(dtKey); onSelectFolder({ state: st.name, district: dt.name }); }} style={{ display: 'flex', justifyContent: 'space-between', border: 'none', background: 'transparent', fontSize: 11.5, fontWeight: 650, color: '#334155', padding: '3px 4px', cursor: 'pointer' }}>
                        <span>{expanded[dtKey] ? '▾' : '▸'} {dt.name}</span>
                        <span>{(dt.count || 0).toLocaleString()}</span>
                      </button>
                      {expanded[dtKey] && (dt.zones || []).map((zn) => (
                        <div key={zn.slug} style={{ paddingLeft: 14, display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 11, padding: '2px 6px', borderRadius: 6, background: selectedFolder?.zone === zn.name ? '#d1fae5' : 'transparent' }}>
                          <button type="button" onClick={() => onSelectFolder({ state: st.name, district: dt.name, zone: zn.name })} style={{ border: 'none', background: 'transparent', color: '#0f172a', fontWeight: 600, cursor: 'pointer', textAlign: 'left' }}>
                            • {zn.name}
                          </button>
                          <span style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>
                            <span style={{ color: '#64748b' }}>{zn.count}</span>
                            <a href={exportUrl(st.name, dt.name, zn.name, 'csv')} title="Download Zone CSV" style={{ color: '#059669', fontWeight: 800, textDecoration: 'none' }}>↓</a>
                          </span>
                        </div>
                      ))}
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}
