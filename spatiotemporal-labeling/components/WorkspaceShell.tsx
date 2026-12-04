'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { PenLine } from 'lucide-react';
import { useAuth } from '@/lib/AuthContext';

interface WorkspaceShellProps {
  title: string;
  children: React.ReactNode;
}

const navItems = [
  { href: '/dashboard', label: 'Dashboard', icon: '▦' },
  { href: '/stems', label: 'All Stems', icon: '≡' },
  { href: '/completed', label: 'Completed', icon: '✓' },
];

export default function WorkspaceShell({ title, children }: WorkspaceShellProps) {
  const pathname = usePathname();
  const { user, logout } = useAuth();
  const [collapsed, setCollapsed] = useState(false);
  const [theme, setTheme] = useState<'light' | 'dark'>('light');

  useEffect(() => {
    const savedTheme = window.localStorage.getItem('spatiotemporal-theme');
    const nextTheme = savedTheme === 'light' || savedTheme === 'dark'
      ? savedTheme
      : window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    setTheme(nextTheme);
    document.documentElement.dataset.theme = nextTheme;
  }, []);

  const toggleTheme = () => {
    const nextTheme = theme === 'dark' ? 'light' : 'dark';
    setTheme(nextTheme);
    document.documentElement.dataset.theme = nextTheme;
    window.localStorage.setItem('spatiotemporal-theme', nextTheme);
  };

  return (
    <div className={`workspace-shell${collapsed ? ' workspace-shell--collapsed' : ''}`}>
      <aside className="workspace-sidebar">
        <div className="workspace-brand-row">
          <Link href="/dashboard" className="workspace-brand" aria-label="Dashboard">
            <PenLine size={23} strokeWidth={2} aria-hidden="true" />
          </Link>
          <button
            type="button"
            className="workspace-menu-button"
            onClick={() => setCollapsed(value => !value)}
            aria-label={collapsed ? 'Expand navigation' : 'Collapse navigation'}
            title={collapsed ? 'Expand navigation' : 'Collapse navigation'}
          >
            ☰
          </button>
        </div>

        <Link href="/stems" className="workspace-build-button" aria-label="Build Batch" title={collapsed ? 'Build Batch' : undefined}>
          <span aria-hidden="true">＋</span>
          <span className="workspace-nav-label">Build Batch</span>
        </Link>

        <nav className="workspace-nav" aria-label="Main navigation">
          {navItems.map(item => {
            const active = item.href === '/dashboard'
              ? pathname === '/dashboard'
              : pathname === item.href || pathname.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`workspace-nav-link${active ? ' workspace-nav-link--active' : ''}`}
                aria-current={active ? 'page' : undefined}
                title={collapsed ? item.label : undefined}
              >
                <span className="workspace-nav-icon" aria-hidden="true">{item.icon}</span>
                <span className="workspace-nav-label">{item.label}</span>
              </Link>
            );
          })}
          {(user?.role === 'reviewer' || user?.role === 'admin') && (
            <Link
              href="/reviews"
              className={`workspace-nav-link${pathname.startsWith('/reviews') ? ' workspace-nav-link--active' : ''}`}
              aria-current={pathname.startsWith('/reviews') ? 'page' : undefined}
              title={collapsed ? 'Reviews' : undefined}
            >
              <span className="workspace-nav-icon" aria-hidden="true">⚑</span>
              <span className="workspace-nav-label">Reviews</span>
            </Link>
          )}
        </nav>

        <div className="workspace-profile">
          <div className="workspace-avatar" aria-hidden="true">
            {(user?.username?.[0] || 'U').toUpperCase()}
          </div>
          <div className="workspace-profile-copy">
            <strong>{user?.username || 'Annotator'}</strong>
            <span>{user?.role || 'annotator'}</span>
          </div>
          <button type="button" className="workspace-logout" aria-label="Logout" onClick={() => void logout()}>
            <span aria-hidden="true">↪</span>
            <span className="workspace-nav-label">Logout</span>
          </button>
        </div>
      </aside>

      <section className="workspace-main">
        <header className="workspace-topbar">
          <div className="workspace-title-group">
            <h1>{title}</h1>
          </div>
          <button type="button" className="workspace-theme-button" onClick={toggleTheme}>
            <span aria-hidden="true">{theme === 'dark' ? '☀' : '◐'}</span>
            <span>Theme</span>
          </button>
        </header>
        {children}
      </section>
    </div>
  );
}
