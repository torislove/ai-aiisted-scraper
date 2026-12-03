import React from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Home, Search, Folder, LayoutDashboard, Sparkles, Tag, Terminal } from 'lucide-react';
import './mobileApp.css';

/**
 * Native-app frosted mobile bottom tab bar (< 768px only).
 * Automatically adapts dark glass vs Pearl ceramic surface and switches
 * tab actions seamlessly between Public Landing & Command Center modes.
 */
export default function MobileBottomNav({
  mode = 'landing',
  tone = 'dark',
  activeTab = 'leads',
  onSelectTab,
  onFocusSearch,
  onOpenFolders,
  leadsCount = 0
}) {
  const location = useLocation();
  const navigate = useNavigate();

  if (mode === 'cockpit') {
    const items = [
      {
        id: 'search',
        label: 'Search',
        icon: Search,
        active: false,
        onClick: () => {
          if (onFocusSearch) onFocusSearch();
          else window.dispatchEvent(new Event('scraper:focus-search'));
        }
      },
      {
        id: 'leads',
        label: 'Cockpit',
        icon: LayoutDashboard,
        active: activeTab === 'leads',
        badge: leadsCount > 0 ? (leadsCount > 999 ? '999+' : String(leadsCount)) : '',
        onClick: () => {
          onSelectTab?.('leads');
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }
      },
      {
        id: 'runs',
        label: 'Runs',
        icon: Terminal,
        active: activeTab === 'runs' || activeTab === 'sessions',
        onClick: () => onSelectTab?.('sessions')
      },
      {
        id: 'folders',
        label: 'Folders',
        icon: Folder,
        active: false,
        onClick: () => {
          if (onOpenFolders) onOpenFolders();
          else navigate('/folders');
        }
      }
    ];

    return (
      <nav className={`mbn-bar ${tone === 'light' || tone === 'pearl' ? 'mbn-bar--pearl' : 'mbn-bar--dark'}`} aria-label="Mobile workspace bar">
        {items.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              className={`mbn-item${item.active ? ' is-active' : ''}`}
              onClick={item.onClick}
            >
              <Icon size={18} strokeWidth={2.1} />
              <span>{item.label}</span>
              {item.badge && <em className="mbn-badge">{item.badge}</em>}
            </button>
          );
        })}
      </nav>
    );
  }

  const path = location.pathname || '/';
  const landingItems = [
    {
      id: 'home',
      label: 'Home',
      icon: Home,
      active: path === '/',
      onClick: () => {
        navigate('/');
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    },
    {
      id: 'search',
      label: 'Search',
      icon: Search,
      active: false,
      onClick: () => {
        if (path !== '/') navigate('/?focus=search');
        else window.dispatchEvent(new Event('scraper:focus-search'));
      }
    },
    {
      id: 'pricing',
      label: 'Pricing',
      icon: Tag,
      active: path.startsWith('/pricing'),
      onClick: () => navigate('/pricing')
    },
    {
      id: 'cockpit',
      label: 'Cockpit',
      icon: LayoutDashboard,
      active: path.startsWith('/command') || path.startsWith('/folders'),
      onClick: () => navigate('/command')
    }
  ];

  return (
    <nav className="mbn-bar mbn-bar--dark" aria-label="Mobile navigation">
      {landingItems.map((item) => {
        const Icon = item.icon;
        return (
          <button
            key={item.id}
            type="button"
            className={`mbn-item${item.active ? ' is-active' : ''}`}
            onClick={item.onClick}
          >
            <Icon size={18} strokeWidth={2.1} />
            <span>{item.label}</span>
          </button>
        );
      })}
    </nav>
  );
}
