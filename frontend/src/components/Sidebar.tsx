import React, { useState, useEffect, useRef } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useTranslation } from '../context/LanguageContext';
import { useTheme } from '../context/ThemeContext';
import type { Theme } from '../context/ThemeContext';
import { LogOut, Shield, Globe, Sun, Moon, Monitor, Home, Users, PlusCircle, Compass, User, Crown, Settings, Bell, Share2, Check } from 'lucide-react';
import { prefetchRoute } from '../utils/prefetch';
import { GuideIcon } from './CreateGuideIcon';

import { ProModal } from './ProModal';
import { ConfirmModal } from './ConfirmModal';
import { BrandLogo } from './BrandLogo';
import { NotificationFlyout } from './NotificationFlyout';
import { apiClient } from '../api/client';
import { getAvatarImageStyle } from '../utils/artworkPosition';

interface NavItemProps {
  to: string;
  icon: any;
  label: string;
  currentPath: string;
  currentSearch: string;
  currentUserId?: number;
}

const NavItem: React.FC<NavItemProps> = ({ to, icon: Icon, label, currentPath, currentSearch, currentUserId }) => {
  const searchParams = new URLSearchParams(currentSearch);
  const userIdParam = searchParams.get('user_id');
  const isOtherUserProfile = currentPath === '/profile' && !!userIdParam && String(userIdParam) !== String(currentUserId);

  let isActive = currentPath === to || (to !== '/' && currentPath.startsWith(to));
  if (to === '/guides' && currentPath.startsWith('/create')) {
    isActive = true;
  }
  if (to === '/profile' && isOtherUserProfile) {
    isActive = false;
  }

  return (
    <Link
      to={to}
      onClick={() => {
        if (isActive) {
          window.scrollTo({ top: 0, left: 0, behavior: 'smooth' });
        }
      }}
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: '1rem',
        padding: '0.75rem 1rem',
        textDecoration: 'none',
        color: isActive ? 'var(--accent-primary)' : 'var(--text-secondary)',
        background: isActive ? 'var(--border-glow)' : 'transparent',
        borderRadius: '8px',
        fontWeight: isActive ? 600 : 500,
        transition: 'all 0.2s',
      }}
    >
      <Icon size={20} />
      <span style={{ fontSize: '1.05rem' }}>{label}</span>
    </Link>
  );
};

export const Sidebar: React.FC = () => {
  const { user, isAuthenticated, isLoading, logout } = useAuth();
  const { language, setLanguage, t } = useTranslation();
  const { theme, setTheme } = useTheme();
  const navigate = useNavigate();
  const location = useLocation();
  const [showNotifFlyout, setShowNotifFlyout] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const [shareCopied, setShareCopied] = useState(false);
  const notifBtnRef = useRef<HTMLButtonElement>(null);
  const isUserLoggedIn = Boolean(user && isAuthenticated);
  const showAuthNav = isUserLoggedIn || (isLoading && Boolean(localStorage.getItem('access_token')));

  // Poll or check unread notification count
  useEffect(() => {
    if (!isUserLoggedIn) return;
    let lastUnreadFetch = Date.now();

    const fetchUnread = async () => {
      try {
        const res = await apiClient.get('/notifications/unread-count');
        if (typeof res.data?.unread === 'number') {
          setUnreadCount(res.data.unread);
        }
        lastUnreadFetch = Date.now();
      } catch (err) {
        // silent fail
      }
    };

    fetchUnread();
    const interval = setInterval(fetchUnread, 45000); // Poll every 45s

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        if (Date.now() - lastUnreadFetch > 15000) {
          fetchUnread();
        }
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    window.addEventListener('focus', handleVisibilityOrFocus);

    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      window.removeEventListener('focus', handleVisibilityOrFocus);
    };
  }, [isUserLoggedIn]);

  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  const toggleLanguage = () => {
    setLanguage(language === 'en' ? 'es' : 'en');
  };

  const cycleTheme = () => {
    const sequence: Theme[] = ['system', 'light', 'dark'];
    const nextIndex = (sequence.indexOf(theme) + 1) % sequence.length;
    setTheme(sequence[nextIndex]);
  };

  const getThemeIcon = () => {
    if (theme === 'light') return <Sun size={16} />;
    if (theme === 'dark') return <Moon size={16} />;
    return <Monitor size={16} />;
  };

  return (
    <div className="sidebar">
      {/* Title */}
      <div style={{ padding: '0.5rem 0 1.5rem 0', flexShrink: 0 }}>
        <BrandLogo enableEasterEggs={true} />
      </div>


      {/* Main Navigation */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', flexShrink: 0 }}>
        <NavItem to="/" icon={Home} label={t('navHome') || 'Inicio'} currentPath={location.pathname} currentSearch={location.search} currentUserId={user?.id} />
        {showAuthNav && (
          <>
            <NavItem to="/social" icon={Users} label={t('navSocial') || 'Social'} currentPath={location.pathname} currentSearch={location.search} currentUserId={user?.id} />
            <NavItem
              to="/guides"
              icon={({ size }: { size?: number }) => (
                <GuideIcon size={size || 20} />
              )}
              label={t('navGuides') || 'Guías'}
              currentPath={location.pathname}
              currentSearch={location.search}
              currentUserId={user?.id}
            />
            <NavItem to="/search" icon={Compass} label={t('navExplore') || 'Explorar'} currentPath={location.pathname} currentSearch={location.search} currentUserId={user?.id} />
            <NavItem to="/profile" icon={User} label={t('navProfile') || 'Perfil'} currentPath={location.pathname} currentSearch={location.search} currentUserId={user?.id} />
          </>
        )}
      </div>

      {/* Bottom Area */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', marginTop: 'auto', paddingTop: '1rem', borderTop: '1px solid var(--border-color)', flexShrink: 0 }}>
        
        {/* Toggles (hidden when on /settings) - below separator, above Admin / Settings */}
        {location.pathname !== '/settings' && (
          <div style={{ display: 'flex', gap: '0.5rem', padding: '0 0.5rem' }}>
            <button onClick={toggleLanguage} className="btn-secondary" style={{ padding: '0.4rem 0.6rem', flex: 1 }}>
              <Globe size={16} /> {language.toUpperCase()}
            </button>
            <button onClick={cycleTheme} className="btn-secondary" style={{ padding: '0.4rem 0.6rem', flex: 1 }} title="Theme">
              {getThemeIcon()}
            </button>
          </div>
        )}

        {/* Settings, Notifications & Admin in Bottom Area */}
        {isUserLoggedIn && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
            <button
              type="button"
              onClick={async () => {
                const shareUrl = 'https://pathd.net';
                const shareText = language === 'es'
                  ? 'Pathd — Seguí películas, series, anime, cómics, libros y juegos en un solo lugar'
                  : 'Pathd — Track movies, TV shows, anime, comics, books and games in one place';
                if (typeof navigator !== 'undefined' && navigator.share) {
                  try {
                    await navigator.share({ title: 'Pathd', text: shareText, url: shareUrl });
                    return;
                  } catch (err: any) {
                    if (err?.name === 'AbortError') return;
                  }
                }
                try {
                  await navigator.clipboard.writeText(shareUrl);
                } catch {
                  const ta = document.createElement('textarea');
                  ta.value = shareUrl;
                  ta.style.position = 'fixed';
                  ta.style.opacity = '0';
                  document.body.appendChild(ta);
                  ta.select();
                  try { document.execCommand('copy'); } catch {}
                  document.body.removeChild(ta);
                }
                setShareCopied(true);
                window.setTimeout(() => setShareCopied(false), 2000);
              }}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '0.75rem 1rem',
                border: 'none',
                background: 'transparent',
                borderRadius: '8px',
                color: shareCopied ? '#10b981' : 'var(--text-secondary)',
                fontWeight: shareCopied ? 600 : 500,
                cursor: 'pointer',
                transition: 'all 0.2s',
                width: '100%',
                textAlign: 'left'
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
                {shareCopied ? <Check size={20} /> : <Share2 size={20} />}
                <span style={{ fontSize: '1.05rem' }}>
                  {shareCopied
                    ? (language === 'es' ? 'Enlace copiado' : 'Link copied')
                    : (language === 'es' ? 'Compartir' : 'Share')}
                </span>
              </div>
            </button>
            <button
              ref={notifBtnRef}
              onClick={() => setShowNotifFlyout(prev => !prev)}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '0.75rem 1rem',
                border: 'none',
                background: showNotifFlyout ? 'var(--border-glow)' : 'transparent',
                borderRadius: '8px',
                color: showNotifFlyout ? 'var(--accent-primary)' : 'var(--text-secondary)',
                fontWeight: showNotifFlyout ? 600 : 500,
                cursor: 'pointer',
                transition: 'all 0.2s',
                width: '100%',
                textAlign: 'left'
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
                <Bell size={20} />
                <span style={{ fontSize: '1.05rem' }}>{language === 'es' ? 'Notificaciones' : 'Notifications'}</span>
              </div>
              {unreadCount > 0 && (
                <span
                  style={{
                    background: '#ef4444',
                    color: '#fff',
                    borderRadius: '12px',
                    padding: '0.1rem 0.5rem',
                    fontSize: '0.75rem',
                    fontWeight: 700,
                    minWidth: '20px',
                    textAlign: 'center'
                  }}
                >
                  {unreadCount > 99 ? '99+' : unreadCount}
                </span>
              )}
            </button>
            {user?.is_admin && (
              <NavItem to="/admin" icon={Shield} label={t('navAdmin') || 'Admin'} currentPath={location.pathname} currentSearch={location.search} currentUserId={user?.id} />
            )}
            <NavItem to="/settings" icon={Settings} label={language === 'es' ? 'Ajustes' : 'Settings'} currentPath={location.pathname} currentSearch={location.search} currentUserId={user?.id} />
          </div>
        )}

        {isUserLoggedIn ? (

          <>
            {user && !(user.is_admin || user.is_vip || (user.is_pro && user.has_active_subscription && (!user.plan_tier || String(user.plan_tier).toLowerCase() === 'premium'))) && (() => {
              const isTemporaryPremium = Boolean(user.is_pro && !user.has_active_subscription);
              return (
              <button
                onClick={() => {
                  window.dispatchEvent(new CustomEvent('open-pro-modal'));
                }}
                className="btn-primary"
                style={{
                  padding: '0.5rem 1rem',
                  fontSize: '0.9rem',
                  background: 'var(--accent-primary)',
                  border: 'none',
                  color: 'var(--accent-text, #0f172a)',
                  width: '100%',
                  margin: '0.5rem 0',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '0.4rem',
                  fontWeight: 600
                }}
              >
                <Crown size={16} />{' '}
                {isTemporaryPremium
                  ? (language === 'es' ? 'Mantener Premium' : 'Keep Premium')
                  : (t('navUpgradePro') || (language === 'es' ? 'Hacerse Premium' : 'Get Premium'))}
              </button>
              );
            })()}

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0.5rem 1rem' }}>
               <Link to="/profile" style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', textDecoration: 'none', color: 'inherit', minWidth: 0, cursor: 'pointer' }}>
                 {user?.photo_url ? (
                   <div style={{ width: 32, height: 32, borderRadius: '50%', overflow: 'hidden', flexShrink: 0 }}>
                     <img src={user.photo_url} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block', ...getAvatarImageStyle(user.photo_position) }} />
                   </div>
                 ) : (
                   <div style={{
                     width: 32,
                     height: 32,
                     borderRadius: '50%',
                     background: 'linear-gradient(135deg, var(--accent-primary), #4f46e5)',
                     color: 'white',
                     display: 'flex',
                     alignItems: 'center',
                     justifyContent: 'center',
                     fontSize: '0.85rem',
                     fontWeight: 700
                   }}>
                     {user?.username?.charAt(0).toUpperCase() || 'U'}
                   </div>
                 )}
                 <span style={{ fontWeight: 600, fontSize: '0.9rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '110px' }}>
                   {user?.username}
                 </span>
               </Link>
               <button onClick={() => setShowLogoutConfirm(true)} style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer' }} title={language === 'es' ? 'Cerrar sesión' : 'Log out'}>
                 <LogOut size={18} />
               </button>
            </div>

            <ConfirmModal
              isOpen={showLogoutConfirm}
              title={language === 'es' ? 'Cerrar sesión' : 'Log out'}
              message={language === 'es' ? '¿Estás seguro de que quieres cerrar sesión?' : 'Are you sure you want to log out?'}
              confirmText={language === 'es' ? 'Cerrar sesión' : 'Log out'}
              type="danger"
              onConfirm={async () => {
                setShowLogoutConfirm(false);
                await handleLogout();
              }}
              onClose={() => setShowLogoutConfirm(false)}
            />

          </>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', padding: '0 1rem' }}>
            <Link to="/login" className="btn-secondary" style={{ width: '100%', textAlign: 'center' }}>{t('navLogin') || 'Login'}</Link>
            <Link to="/register" className="btn-primary" style={{ width: '100%', textAlign: 'center' }}>{t('navRegister') || 'Register'}</Link>
          </div>
        )}
      </div>
      
      {/* Notification Flyout */}
      <NotificationFlyout
        isOpen={showNotifFlyout}
        onClose={() => setShowNotifFlyout(false)}
        onUnreadCountChange={(cnt) => setUnreadCount(cnt)}
        ignoreRef={notifBtnRef}
      />
    </div>
  );
};
