import React, { useState, useEffect, useRef } from 'react';
import { useNavigate, useLocation, useSearchParams, Link } from 'react-router-dom';
import { Bell, Settings, Crown, Home, LogIn, Sun, Moon, Monitor, Share2, Check } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTranslation } from '../context/LanguageContext';
import { useTheme } from '../context/ThemeContext';
import { BrandLogo } from './BrandLogo';
import { NotificationFlyout } from './NotificationFlyout';
import { apiClient } from '../api/client';

export const MobileHeader: React.FC = () => {
  const { user, isAuthenticated, isLoading } = useAuth();
  const { language, setLanguage, t } = useTranslation();
  const { theme, setTheme } = useTheme();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const showNotifFlyout = searchParams.get('notifications') === 'true' || searchParams.has('notifications');
  const isSettingsActive = location.pathname === '/settings';
  const [unreadCount, setUnreadCount] = useState(0);
  const [shareCopied, setShareCopied] = useState(false);
  const notifBtnRef = useRef<HTMLButtonElement>(null);
  const isUserLoggedIn = Boolean(user && isAuthenticated);
  const showAuthControls = isUserLoggedIn || (isLoading && Boolean(localStorage.getItem('access_token')));

  const handleSharePathd = async () => {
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
  };

  // Poll unread notifications count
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
      } catch {
        // Silent fail
      }
    };

    fetchUnread();
    const interval = setInterval(fetchUnread, 45000);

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

  return (
    <>
      <header className="mobile-header">
        {/* Left Slot: Brand Logo (tap triggers letter animation only, does not redirect) */}
        <div className="mobile-header-left">
          <BrandLogo fontSize="1.65rem" disableLink={true} enableEasterEggs={true} />
        </div>

        {/* Right Slot: Premium, Notifications, Auth Actions & Settings */}
        <div className="mobile-header-right">
          {!showAuthControls && (
            <>
              <button
                type="button"
                onClick={() => setLanguage(language === 'es' ? 'en' : 'es')}
                className="mobile-header-icon-btn"
                title={language === 'es' ? 'Switch to English' : 'Cambiar a Español'}
                aria-label={language === 'es' ? 'Switch to English' : 'Cambiar a Español'}
                style={{ fontSize: '0.75rem', fontWeight: 800, color: 'var(--text-secondary)', letterSpacing: '0.03em' }}
              >
                {language === 'es' ? 'ES' : 'EN'}
              </button>
              <button
                type="button"
                onClick={() => {
                  const next = theme === 'dark' ? 'light' : theme === 'light' ? 'system' : 'dark';
                  setTheme(next);
                }}
                className="mobile-header-icon-btn"
                title={
                  theme === 'system'
                    ? (language === 'es' ? 'Tema: Automático (sistema)' : 'Theme: System')
                    : theme === 'light'
                      ? (language === 'es' ? 'Tema: Claro' : 'Theme: Light')
                      : (language === 'es' ? 'Tema: Oscuro' : 'Theme: Dark')
                }
                aria-label={
                  theme === 'system'
                    ? (language === 'es' ? 'Tema: Automático (sistema)' : 'Theme: System')
                    : theme === 'light'
                      ? (language === 'es' ? 'Tema: Claro' : 'Theme: Light')
                      : (language === 'es' ? 'Tema: Oscuro' : 'Theme: Dark')
                }
              >
                {theme === 'system' ? (
                  <Monitor size={19} color="var(--text-secondary)" />
                ) : theme === 'light' ? (
                  <Sun size={19} color="var(--text-secondary)" />
                ) : (
                  <Moon size={19} color="var(--text-secondary)" />
                )}
              </button>
              {location.pathname === '/' ? (
                <Link
                  to="/login"
                  className="mobile-header-pill-btn primary"
                  title={language === 'es' ? 'Iniciar sesión' : 'Login'}
                >
                  <LogIn size={15} />
                  <span>{language === 'es' ? 'Iniciar sesión' : 'Login'}</span>
                </Link>
              ) : (
                <Link
                  to="/"
                  className="mobile-header-pill-btn"
                  title={language === 'es' ? 'Inicio' : 'Home'}
                >
                  <Home size={15} />
                  <span>{language === 'es' ? 'Inicio' : 'Home'}</span>
                </Link>
              )}
            </>
          )}
          {isUserLoggedIn && !(user?.is_admin || user?.is_vip || (user?.is_pro && user?.has_active_subscription && (!user?.plan_tier || String(user.plan_tier).toLowerCase() === 'premium'))) && (() => {
            const hasLowerPack = Boolean(user?.is_pro && user?.plan_tier && ['streaming', 'reading'].includes(String(user.plan_tier).toLowerCase()));
            const upgradeLabel = hasLowerPack
              ? (language === 'es' ? 'Mejorar a Premium' : 'Upgrade to Premium')
              : (t('navUpgradePro') || (language === 'es' ? 'Hacerse Premium' : 'Get Premium'));
            return (
            <button
              type="button"
              onClick={() => {
                window.dispatchEvent(new CustomEvent('open-pro-modal'));
              }}
              className="mobile-header-icon-btn"
              title={upgradeLabel}
              aria-label={upgradeLabel}
              style={{ color: 'var(--accent-primary)' }}
            >
              <Crown size={22} color="var(--accent-primary)" />
            </button>
            );
          })()}

          {isUserLoggedIn && (
            <button
              type="button"
              onClick={handleSharePathd}
              className="mobile-header-icon-btn"
              title={
                shareCopied
                  ? (language === 'es' ? 'Enlace copiado' : 'Link copied')
                  : (language === 'es' ? 'Compartir Pathd' : 'Share Pathd')
              }
              aria-label={
                shareCopied
                  ? (language === 'es' ? 'Enlace copiado' : 'Link copied')
                  : (language === 'es' ? 'Compartir Pathd' : 'Share Pathd')
              }
            >
              {shareCopied ? (
                <Check size={20} color="#10b981" />
              ) : (
                <Share2 size={20} color="var(--text-secondary)" />
              )}
            </button>
          )}

          {isUserLoggedIn && (
            <button
              ref={notifBtnRef}
              type="button"
              onClick={() => {
                if (showNotifFlyout) {
                  // If notifications are open, closing them returns to the underlying screen (or removes params)
                  const newParams = new URLSearchParams(searchParams);
                  newParams.delete('notifications');
                  newParams.delete('notif_tab');
                  setSearchParams(newParams, { replace: true, state: location.state });
                } else {
                  // Opening notifications:
                  const newParams = new URLSearchParams(searchParams);
                  newParams.set('notifications', 'true');
                  setSearchParams(newParams, { replace: true, state: location.state });
                }
              }}
              className={`mobile-header-icon-btn ${showNotifFlyout ? 'active' : ''}`}
              title="Notificaciones"
              aria-label="Notificaciones"
            >
              <Bell size={22} color={showNotifFlyout ? 'var(--accent-primary)' : 'var(--text-secondary)'} />
              {unreadCount > 0 && (
                <span className="mobile-header-badge">
                  {unreadCount > 99 ? '99+' : unreadCount}
                </span>
              )}
            </button>
          )}

          {showAuthControls && (
            <button
              type="button"
              onClick={() => {
                if (showNotifFlyout) {
                  // Notifications are open!
                  if (isSettingsActive) {
                    // We are already on /settings, so just close notifications to reveal settings!
                    const newParams = new URLSearchParams(searchParams);
                    newParams.delete('notifications');
                    newParams.delete('notif_tab');
                    setSearchParams(newParams, { replace: true, state: location.state });
                  } else {
                    // We were somewhere else, close notifications and navigate to settings!
                    const newParams = new URLSearchParams(searchParams);
                    newParams.delete('notifications');
                    newParams.delete('notif_tab');
                    const cleanSearch = newParams.toString();
                    const cleanCurrentLoc = {
                      ...location,
                      search: cleanSearch ? `?${cleanSearch}` : ''
                    };
                    navigate('/settings', {
                      state: { from: cleanCurrentLoc }
                    });
                  }
                } else if (isSettingsActive) {
                  // Settings is open and notifications are NOT open: return to previous screen
                  const fromLocation = (location.state as any)?.from;
                  if (fromLocation) {
                    navigate(fromLocation);
                  } else if (window.history.length > 1) {
                    navigate(-1);
                  } else {
                    navigate('/');
                  }
                } else {
                  // Navigate to /settings remembering the current page
                  navigate('/settings', {
                    state: { from: location }
                  });
                }
              }}
              className={`mobile-header-icon-btn ${isSettingsActive && !showNotifFlyout ? 'active' : ''}`}
              title="Ajustes"
              aria-label="Ajustes"
            >
              <Settings size={22} color={isSettingsActive && !showNotifFlyout ? 'var(--accent-primary)' : 'var(--text-secondary)'} />
            </button>
          )}
        </div>
      </header>

      {/* Notifications Flyout Modal for Mobile */}
      <NotificationFlyout
        isOpen={showNotifFlyout}
        onClose={() => {
          const newParams = new URLSearchParams(searchParams);
          newParams.delete('notifications');
          newParams.delete('notif_tab');
          setSearchParams(newParams, { replace: true, state: location.state });
        }}
        onUnreadCountChange={(cnt) => setUnreadCount(cnt)}
        ignoreRef={notifBtnRef}
      />
    </>
  );
};
