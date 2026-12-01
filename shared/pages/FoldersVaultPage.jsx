import React, { useState, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Folder, Download, Play, Trash2, Search, ArrowLeft, RefreshCw, Eye, X,
  ExternalLink, Phone, Globe, Mail, MapPin, CheckCircle
} from 'lucide-react';
import { useScrapedFolders } from '../folders/useScrapedFolders';
import LiquidButton from '../ui/LiquidButton';
import BrandLogo from '../../client/src/v2/components/BrandLogo';

export default function FoldersVaultPage() {
  const navigate = useNavigate();
  const {
    folders,
    loading,
    refreshFolders,
    loadFolderScope,
    exportFolderCsv,
    deleteFolder
  } = useScrapedFolders();

  const [search, setSearch] = useState('');
  const [previewFolder, setPreviewFolder] = useState(null);
  const [previewLeads, setPreviewLeads] = useState([]);
  const [previewLoading, setPreviewLoading] = useState(false);

  const filteredFolders = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return folders;
    return folders.filter((f) => {
      const title = (f.title || f.name || '').toLowerCase();
      const query = (f.query || '').toLowerCase();
      const loc = (f.location || f.city || '').toLowerCase();
      const cc = (f.country || '').toLowerCase();
      return title.includes(q) || query.includes(q) || loc.includes(q) || cc.includes(q);
    });
  }, [folders, search]);

  const totalLeads = useMemo(() => {
    return folders.reduce((sum, f) => sum + (Number(f.leadCount ?? f.totalLeads ?? f.count ?? 0)), 0);
  }, [folders]);

  const handleOpenPreview = async (folder) => {
    setPreviewFolder(folder);
    setPreviewLoading(true);
    try {
      const res = await loadFolderScope(folder.id);
      setPreviewLeads(res?.leads || []);
    } catch (_) {
      setPreviewLeads([]);
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleDelete = async (folderId, title) => {
    if (window.confirm(`Are you sure you want to delete folder "${title || 'this folder'}"?`)) {
      await deleteFolder(folderId);
      if (previewFolder?.id === folderId) {
        setPreviewFolder(null);
        setPreviewLeads([]);
      }
    }
  };

  return (
    <div className="lp-folders-page" style={{ minHeight: '100vh', background: 'var(--lp-bg, #f8fafc)', color: '#0f172a', display: 'flex', flexDirection: 'column' }}>
      {/* Top Navbar */}
      <header
        className="lp-folders-head"
        style={{
          position: 'sticky',
          top: 0,
          zIndex: 40,
          minHeight: 60,
          padding: '10px 16px',
          background: 'rgba(255, 255, 255, 0.94)',
          backdropFilter: 'blur(20px)',
          borderBottom: '1px solid rgba(226, 232, 240, 0.9)',
          boxShadow: '0 1px 3px rgba(0, 0, 0, 0.05)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 10
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <LiquidButton
            size="sm"
            variant="glass-gold"
            icon={ArrowLeft}
            onClick={() => navigate('/command')}
            style={{ height: 34, padding: '0 12px', borderRadius: 10, fontSize: 12 }}
          >
            Cockpit
          </LiquidButton>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <BrandLogo size={28} variant="compact" theme="dark" />
            <h1 style={{ fontSize: 15.5, fontWeight: 800, margin: 0, letterSpacing: '-0.02em', color: '#0f172a' }}>
              Saved Folders Vault
            </h1>
          </div>
          <span
            className="lp-folders-count"
            style={{
              padding: '2px 8px',
              borderRadius: 8,
              fontSize: 11,
              fontWeight: 700,
              background: 'rgba(16, 185, 129, 0.1)',
              color: '#059669',
              border: '1px solid rgba(16, 185, 129, 0.25)'
            }}
          >
            {folders.length} Folders · {totalLeads.toLocaleString()} Leads
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flex: '1 1 240px', justifyContent: 'flex-end', maxWidth: '100%' }}>
          <div style={{ position: 'relative', flex: '1 1 180px', maxWidth: 280 }}>
            <Search size={14} style={{ position: 'absolute', left: 10, top: 10, color: '#94a3b8' }} />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter folders by query, city..."
              style={{
                width: '100%',
                height: 34,
                padding: '0 12px 0 32px',
                borderRadius: 10,
                border: '1px solid #cbd5e1',
                fontSize: 12,
                outline: 'none',
                background: '#ffffff',
                color: '#0f172a'
              }}
            />
          </div>
          <LiquidButton
            size="sm"
            variant="glass-gold"
            icon={RefreshCw}
            onClick={refreshFolders}
            title="Refresh folders"
            style={{ height: 34, padding: '0 10px', borderRadius: 10 }}
          />
        </div>
      </header>

      {/* Main Container */}
      <main className="lp-folders-main" style={{ flex: 1, padding: '24px', maxWidth: 1280, margin: '0 auto', width: '100%' }}>
        <div className="lp-folders-intro">
          <div>
            <h2>Saved folders</h2>
            <p>Every sweep lands here, enriched and ready to export. Open one to continue in the cockpit.</p>
          </div>
          <span>{totalLeads.toLocaleString()} leads ready</span>
        </div>
        {loading && folders.length === 0 ? (
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', minHeight: 300, gap: 12 }}>
            <div style={{ width: 36, height: 36, borderRadius: '50%', border: '3px solid #cbd5e1', borderTopColor: '#059669', animation: 'v2-spin 0.8s linear infinite' }} />
            <span style={{ fontSize: 13, fontWeight: 600, color: '#64748b' }}>Loading folders...</span>
          </div>
        ) : filteredFolders.length === 0 ? (
          <div
            style={{
              padding: '60px 20px',
              textAlign: 'center',
              background: '#ffffff',
              borderRadius: 16,
              border: '1px dashed #cbd5e1',
              maxWidth: 480,
              margin: '40px auto'
            }}
          >
            <Folder size={48} style={{ color: '#94a3b8', margin: '0 auto 16px' }} />
            <h3 style={{ fontSize: 16, fontWeight: 700, margin: '0 0 8px', color: '#1e293b' }}>
              {search ? 'No matching folders found' : 'No Scraped Folders Yet'}
            </h3>
            <p style={{ fontSize: 13, color: '#64748b', margin: '0 0 20px', lineHeight: 1.5 }}>
              {search ? 'Try clearing your search keyword.' : 'Run a search in the Scraper Cockpit to automatically save enriched lead folders.'}
            </p>
            <LiquidButton
              variant="gold"
              onClick={() => navigate('/command')}
              style={{ padding: '0 20px', height: 38, fontSize: 13, borderRadius: 10, margin: '0 auto' }}
            >
              Open Scraper Cockpit
            </LiquidButton>
          </div>
        ) : (
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fill, minmax(360px, 1fr))',
              gap: 16
            }}
          >
            {filteredFolders.map((f) => {
              const leadCount = Number(f.leadCount ?? f.totalLeads ?? f.count ?? 0);
              const phoneCount = Number(f.phoneCount ?? f.mobileCount ?? 0);
              const title = f.title || f.name || `${f.query || 'Scrape'} · ${f.location || ''}`;
              const dateStr = f.createdAt ? new Date(f.createdAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : '';
              return (
                <div
                  key={f.id}
                  className="lp-folder-card"
                  style={{
                    background: '#ffffff',
                    borderRadius: 14,
                    border: '1px solid #e2e8f0',
                    boxShadow: '0 2px 8px rgba(15, 23, 42, 0.04)',
                    padding: '16px',
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    gap: 12,
                    transition: 'all 0.15s ease'
                  }}
                >
                  <div>
                    <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10, marginBottom: 8 }}>
                      <div
                        onClick={() => navigate(`/command?folderId=${encodeURIComponent(f.id)}&country=${encodeURIComponent(f.country || 'IN')}`)}
                        title="Click to open mission in Cockpit"
                        style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}
                      >
                        <div
                          style={{
                            width: 32,
                            height: 32,
                            borderRadius: 8,
                            background: 'rgba(217, 119, 6, 0.1)',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            color: '#d97706',
                            flexShrink: 0
                          }}
                        >
                          <Folder size={18} />
                        </div>
                        <div>
                          <h3 style={{ fontSize: 14, fontWeight: 700, margin: 0, color: '#0f172a', wordBreak: 'break-word' }}>
                            {title}
                          </h3>
                          {dateStr && <span style={{ fontSize: 11, color: '#94a3b8' }}>{dateStr}</span>}
                        </div>
                      </div>
                      <span
                        style={{
                          padding: '2px 8px',
                          borderRadius: 6,
                          fontSize: 11,
                          fontWeight: 700,
                          background: leadCount > 0 ? '#ecfdf5' : '#f1f5f9',
                          color: leadCount > 0 ? '#047857' : '#475569',
                          border: leadCount > 0 ? '1px solid rgba(5,150,105,0.25)' : '1px solid #e2e8f0',
                          flexShrink: 0
                        }}
                      >
                        {leadCount.toLocaleString()} leads
                      </span>
                    </div>

                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
                      {f.country && (
                        <span style={{ fontSize: 11, padding: '2px 6px', background: '#e0f2fe', color: '#0369a1', borderRadius: 4, fontWeight: 600 }}>
                          {f.country.toUpperCase()}
                        </span>
                      )}
                      {phoneCount > 0 && (
                        <span style={{ fontSize: 11, padding: '2px 6px', background: '#ecfdf5', color: '#047857', borderRadius: 4, fontWeight: 700, border: '1px solid rgba(5,150,105,0.2)' }}>
                          📞 {phoneCount.toLocaleString()} Phones
                        </span>
                      )}
                      {f.location && (
                        <span style={{ fontSize: 11, padding: '2px 6px', background: '#f8fafc', color: '#64748b', borderRadius: 4, border: '1px solid #e2e8f0' }}>
                          📍 {f.location}
                        </span>
                      )}
                    </div>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', paddingTop: 10, borderTop: '1px solid #f1f5f9' }}>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <LiquidButton
                        size="sm"
                        variant="glass-gold"
                        icon={Eye}
                        onClick={() => handleOpenPreview(f)}
                        style={{ height: 30, padding: '0 10px', fontSize: 11.5, borderRadius: 8 }}
                      >
                        Preview
                      </LiquidButton>
                      <LiquidButton
                        size="sm"
                        variant="sapphire"
                        icon={Download}
                        onClick={() => exportFolderCsv(f.id)}
                        style={{ height: 30, padding: '0 10px', fontSize: 11.5, borderRadius: 8 }}
                      >
                        CSV
                      </LiquidButton>
                    </div>

                    <div style={{ display: 'flex', gap: 6 }}>
                      <LiquidButton
                        size="sm"
                        variant="gold"
                        icon={Play}
                        onClick={() => navigate(`/command?resumeFolder=${f.id}`)}
                        title="Resume scrape or inspect in Cockpit"
                        style={{ height: 30, padding: '0 10px', fontSize: 11.5, borderRadius: 8 }}
                      >
                        Resume
                      </LiquidButton>
                      <button
                        onClick={() => handleDelete(f.id, title)}
                        title="Delete folder"
                        style={{
                          width: 30,
                          height: 30,
                          borderRadius: 8,
                          border: '1px solid #fee2e2',
                          background: '#fff5f5',
                          color: '#ef4444',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          cursor: 'pointer'
                        }}
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </main>

      {/* Quick Preview Drawer */}
      {previewFolder && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 100,
            background: 'rgba(15, 23, 42, 0.4)',
            backdropFilter: 'blur(4px)',
            display: 'flex',
            justifyContent: 'flex-end'
          }}
          onClick={() => setPreviewFolder(null)}
        >
          <div
            className="lp-folders-drawer"
            style={{
              width: '100%',
              maxWidth: 720,
              height: '100%',
              background: '#ffffff',
              boxShadow: '-4px 0 24px rgba(0, 0, 0, 0.15)',
              display: 'flex',
              flexDirection: 'column',
              zIndex: 101
            }}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Drawer Header */}
            <div
              className="lp-folders-drawer-head"
              style={{
                padding: '16px 20px',
                borderBottom: '1px solid #e2e8f0',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                background: '#f8fafc'
              }}
            >
              <div>
                <h2 style={{ fontSize: 15, fontWeight: 800, margin: 0, color: '#0f172a' }}>
                  {previewFolder.title || previewFolder.name || 'Folder Preview'}
                </h2>
                <span style={{ fontSize: 12, color: '#64748b' }}>
                  {previewLeads.length} leads loaded
                </span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <LiquidButton
                  size="sm"
                  variant="gold"
                  icon={Download}
                  onClick={() => exportFolderCsv(previewFolder.id)}
                  style={{ height: 32, padding: '0 12px', fontSize: 12, borderRadius: 8 }}
                >
                  Export CSV
                </LiquidButton>
                <button
                  onClick={() => setPreviewFolder(null)}
                  style={{
                    width: 32,
                    height: 32,
                    borderRadius: 8,
                    border: '1px solid #cbd5e1',
                    background: '#ffffff',
                    color: '#64748b',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: 'pointer'
                  }}
                >
                  <X size={16} />
                </button>
              </div>
            </div>

            {/* Drawer Content */}
            <div style={{ flex: 1, overflowY: 'auto', padding: '16px' }}>
              {previewLoading ? (
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', minHeight: 200, gap: 10 }}>
                  <div style={{ width: 28, height: 28, borderRadius: '50%', border: '2px solid #cbd5e1', borderTopColor: '#059669', animation: 'v2-spin 0.8s linear infinite' }} />
                  <span style={{ fontSize: 12, color: '#64748b' }}>Fetching leads...</span>
                </div>
              ) : previewLeads.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '40px 20px', color: '#94a3b8' }}>
                  No leads recorded in this folder.
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {previewLeads.map((lead, idx) => (
                    <div
                      key={lead.id || idx}
                      className="lp-folder-preview-card"
                      style={{
                        padding: '12px 14px',
                        background: '#ffffff',
                        border: '1px solid #e2e8f0',
                        borderRadius: 10,
                        fontSize: 12
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8, marginBottom: 4 }}>
                        <span style={{ fontWeight: 700, fontSize: 13, color: '#0f172a' }}>
                          {lead.name || lead.title}
                        </span>
                        {lead.mobileVerified === 'Yes' && (
                          <span style={{ fontSize: 10, fontWeight: 700, color: '#059669', background: '#ecfdf5', padding: '1px 6px', borderRadius: 4 }}>
                            Verified Mobile
                          </span>
                        )}
                      </div>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, color: '#475569', marginTop: 4 }}>
                        {(lead.mobilePhone || lead.phone) && (
                          <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                            <Phone size={12} style={{ color: '#059669' }} /> {lead.mobilePhone || lead.phone}
                          </span>
                        )}
                        {lead.email && (
                          <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                            <Mail size={12} style={{ color: '#0284c7' }} /> {lead.email}
                          </span>
                        )}
                        {lead.website && (
                          <a
                            href={lead.website.startsWith('http') ? lead.website : `https://${lead.website}`}
                            target="_blank"
                            rel="noreferrer"
                            style={{ display: 'flex', alignItems: 'center', gap: 4, color: '#d97706', textDecoration: 'none' }}
                          >
                            <Globe size={12} /> {lead.website.replace(/^https?:\/\//i, '').slice(0, 24)}
                          </a>
                        )}
                        {(lead.address || lead.locality || lead.city) && (
                          <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                            <MapPin size={12} style={{ color: '#94a3b8' }} /> {lead.address || lead.locality || lead.city}
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
