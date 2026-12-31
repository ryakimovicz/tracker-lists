import { BrowserRouter as Router, Routes, Route, useLocation, useNavigate } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { Sidebar } from './components/Sidebar';
import { RouteGuard } from './components/RouteGuard';
import { AdminWarningModal } from './components/AdminWarningModal';
// Lazy-loaded page components for Code-Splitting and instant initial page load
const Landing = React.lazy(() => import('./pages/Landing'));
const Login = React.lazy(() => import('./pages/Login'));
const Register = React.lazy(() => import('./pages/Register'));
const Search = React.lazy(() => import('./pages/Search'));
const AdminPanel = React.lazy(() => import('./pages/AdminPanel'));
const Recommended = React.lazy(() => import('./pages/Recommended'));
const ForgotPassword = React.lazy(() => import('./pages/ForgotPassword'));
const ResetPassword = React.lazy(() => import('./pages/ResetPassword'));
const VerifyEmail = React.lazy(() => import('./pages/VerifyEmail'));

const Home = React.lazy(() => import('./pages/Home'));
const Profile = React.lazy(() => import('./pages/Profile'));
const Social = React.lazy(() => import('./pages/Social'));
const Guides = React.lazy(() => import('./pages/Guides'));
const CreateGuide = React.lazy(() => import('./pages/CreateGuide'));
const ViewGuide = React.lazy(() => import('./pages/ViewGuide'));
const ExtensionEditor = React.lazy(() => import('./pages/ExtensionEditor'));
const SettingsPage = React.lazy(() => import('./pages/Settings'));
const ImportLibraryPage = React.lazy(() => import('./pages/ImportLibrary'));
const CustomizePage = React.lazy(() => import('./pages/Customize'));
const PrivacyPolicy = React.lazy(() => import('./pages/PrivacyPolicy'));
const TermsOfService = React.lazy(() => import('./pages/TermsOfService'));
const NotFound = React.lazy(() => import('./pages/NotFound'));
const SuspendedPage = React.lazy(() => import('./pages/Suspended'));

import { LanguageProvider } from './context/LanguageContext';
import { ThemeProvider, useTheme } from './context/ThemeContext';
import { GoogleOAuthProvider } from '@react-oauth/google';
import { getProfileTheme } from './utils/profileThemes';

const GOOGLE_CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID || '';

import { ErrorBoundary } from './components/ErrorBoundary';
import { OfflineDetector } from './components/OfflineDetector';
import { CookieBanner } from './components/CookieBanner';
import { ImportProgressToast } from './components/ImportProgressToast';
import { RightSidebarAd } from './components/RightSidebarAd';

import { PathdLoader } from './components/PathdLoader';
import { initGlobalPrefetch } from './utils/prefetch';
import { ItemRouteModal } from './components/ItemRouteModal';
import { PostRouteModal } from './components/PostRouteModal';
import { MusicRouteModal } from './components/MusicRouteModal';
import { PremiumRouteModal } from './components/PremiumRouteModal';
import { MobileHeader } from './components/MobileHeader';
import { MobileBottomNav } from './components/MobileBottomNav';
import { MobilePushPrompt } from './components/MobilePushPrompt';
import { ServiceStatusBanner } from './components/ServiceStatusBanner';
import { MainTabsKeeper } from './components/MainTabsKeeper';
import type { MainTabType } from './components/MainTabsKeeper';
import React, { useEffect, Suspense } from 'react';

function AppContent() {
  const { user, isAuthenticated, isLoading } = useAuth();
  const { resolvedTheme } = useTheme();
  const isLight = resolvedTheme === 'light';
  const [contentMarginRight, setContentMarginRight] = React.useState<number>(0);
  const hasToken = Boolean(localStorage.getItem('access_token'));
  const location = useLocation();
  const navigate = useNavigate();
  const state = location.state as { backgroundLocation?: any } | undefined;

  const currentPath = location.pathname;
  const rawPath = state?.backgroundLocation?.pathname || currentPath;
  const effectivePathname = (rawPath.length > 1 && rawPath.endsWith('/')) ? rawPath.slice(0, -1) : rawPath;
  const effectiveSearch = state?.backgroundLocation?.search || location.search;
  const effectiveSearchParams = new URLSearchParams(effectiveSearch);
  const effectiveUserIdParam = effectiveSearchParams.get('user_id');
  const isEffectiveOtherUserProfile = effectivePathname === '/profile' && !!effectiveUserIdParam && String(effectiveUserIdParam) !== String(user?.id);

  const activeMainTab: MainTabType | null = React.useMemo(() => {
    if (effectivePathname === '/') return 'home';
    if (effectivePathname.startsWith('/social')) return 'social';
    if (effectivePathname.startsWith('/guides')) return 'guides';
    if (effectivePathname.startsWith('/search')) return 'search';
    if (effectivePathname === '/profile' && !isEffectiveOtherUserProfile) return 'profile';
    return null;
  }, [effectivePathname, isEffectiveOtherUserProfile]);

  const isMainTabActive = Boolean(isAuthenticated && !(user?.is_suspended) && activeMainTab !== null);

  const isSuspended = Boolean(user?.is_suspended);
  const isAllowedSuspendedRoute = 
    location.pathname === '/suspended' || 
    location.pathname === '/terms' || 
    location.pathname === '/privacy';

  useEffect(() => {
    if (isSuspended && !isAllowedSuspendedRoute) {
      navigate('/suspended', { replace: true });
    }
  }, [isSuspended, isAllowedSuspendedRoute, navigate]);

  useEffect(() => {
    if (!isLoading && !isSuspended && location.pathname === '/suspended') {
      navigate('/', { replace: true });
    }
  }, [isLoading, isSuspended, location.pathname, navigate]);

  useEffect(() => {
    if (isAuthenticated && !isSuspended) {
      initGlobalPrefetch();
    }
  }, [isAuthenticated, isSuspended]);

  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const updateKeyboardOffset = () => {
      const layoutHeight = document.documentElement.clientHeight || window.innerHeight;
      const offset = Math.max(0, Math.round(layoutHeight - vv.height - vv.offsetTop));
      document.documentElement.style.setProperty('--mobile-keyboard-offset', `${offset}px`);
    };
    updateKeyboardOffset();
    vv.addEventListener('resize', updateKeyboardOffset);
    vv.addEventListener('scroll', updateKeyboardOffset);
    return () => {
      vv.removeEventListener('resize', updateKeyboardOffset);
      vv.removeEventListener('scroll', updateKeyboardOffset);
      document.documentElement.style.setProperty('--mobile-keyboard-offset', '0px');
    };
  }, []);

  useEffect(() => {
    // Whenever navigating to a non-tab page (unless opening a modal over backgroundLocation or targeting a hash anchor), scroll to top
    if (!state?.backgroundLocation && !isMainTabActive && !location.hash) {
      window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    }
  }, [location.pathname, location.hash, isMainTabActive]);

  useEffect(() => {
    const updateCentering = () => {
      const viewportWidth = document.documentElement.clientWidth || window.innerWidth;
      const viewportHeight = window.innerHeight || document.documentElement.clientHeight;
      const sidebarWidth = 250;
      const comfortContentWidth = 1150;

      // Mirror the 250px left sidebar with up to 250px right margin so content is centered on the full
      // screen when no side panel is docked, and automatically subtract any docked DevTools width
      // (zoom-normalized via outerHeight/innerHeight) so content stays centered between the left
      // sidebar and DevTools without shifting past the screen midpoint.
      if (viewportWidth > 768) {
        const isFullscreen =
          Boolean(document.fullscreenElement) ||
          (window.screen?.height > 0 && Math.abs(window.outerHeight - window.screen.height) <= 4 && viewportHeight >= window.outerHeight - 16) ||
          Math.abs(window.outerHeight - viewportHeight) <= 16;
        const estimatedBrowserChromeHeight = isFullscreen ? 0 : 95;
        const estimatedZoom =
          viewportHeight > 0 && window.outerHeight > estimatedBrowserChromeHeight
            ? (window.outerHeight - estimatedBrowserChromeHeight) / viewportHeight
            : 1;
        const safeZoom = Math.max(0.25, Math.min(4, estimatedZoom));
        const expectedCssWindowWidth = window.outerWidth ? window.outerWidth / safeZoom : viewportWidth;
        const dockedSidePanel = Math.max(0, expectedCssWindowWidth - window.innerWidth);
        const targetMirrorMargin = dockedSidePanel > 40
          ? Math.max(0, sidebarWidth - dockedSidePanel)
          : sidebarWidth;
        const availableRightSpace = viewportWidth - sidebarWidth - comfortContentWidth;
        const balancedMarginRight = Math.max(0, Math.min(targetMirrorMargin, Math.round(availableRightSpace)));
        setContentMarginRight(balancedMarginRight);
      } else {
        setContentMarginRight(0);
      }
    };

    updateCentering();
    window.addEventListener('resize', updateCentering);
    document.addEventListener('fullscreenchange', updateCentering);
    return () => {
      window.removeEventListener('resize', updateCentering);
      document.removeEventListener('fullscreenchange', updateCentering);
    };
  }, []);

  const appProfileTheme = React.useMemo(() => {
    if (user?.is_pro && user?.profile_color) {
      return getProfileTheme(user.profile_color, isLight);
    }
    return null;
  }, [user?.is_pro, user?.profile_color, isLight]);

  // Synchronize custom accent / theme variables to document.documentElement
  // so portals, modals (e.g. ActivityModal, KlipyPicker), tooltips and roots inherit the custom accent
  useEffect(() => {
    const root = document.documentElement;
    const vars = appProfileTheme?.cssVariables as Record<string, string> | undefined;

    const themeVarKeys = [
      '--accent-primary',
      '--accent-secondary',
      '--accent-hover',
      '--border-color',
      '--border-glow',
      '--btn-glow',
      '--btn-glow-hover',
      '--accent-text',
      '--accent-text-hover'
    ];

    if (vars) {
      Object.entries(vars).forEach(([key, value]) => {
        if (value) root.style.setProperty(key, String(value));
      });
    } else {
      themeVarKeys.forEach((key) => root.style.removeProperty(key));
    }

    return () => {
      themeVarKeys.forEach((key) => root.style.removeProperty(key));
    };
  }, [appProfileTheme]);

  useEffect(() => {
    document.documentElement.style.setProperty(
      '--main-content-margin-right',
      `${isSuspended ? 0 : contentMarginRight}px`
    );
  }, [isSuspended, contentMarginRight]);

  return (
    <div 
      className="app-container"
      style={appProfileTheme?.cssVariables}
    >
      <OfflineDetector />
      {!isSuspended && <Sidebar />}
      {!isSuspended && <MobileHeader />}

      <main 
        className="main-content"
        style={{
          '--main-content-margin-right': `${isSuspended ? 0 : contentMarginRight}px`,
          ...(isSuspended ? { width: '100%', maxWidth: '100%', padding: location.pathname === '/suspended' ? 0 : '1.5rem', minHeight: '100vh' } : {})
        } as React.CSSProperties}
      >
        <ErrorBoundary>
          {isAuthenticated && !isSuspended && (
            <MainTabsKeeper
              activeTab={activeMainTab}
              isVisible={isMainTabActive}
            />
          )}

          <div style={{ display: isMainTabActive ? 'none' : 'contents', width: '100%' }}>
            <Suspense fallback={<PathdLoader fullScreen />}>
              <Routes location={state?.backgroundLocation || location}>
              {/* Conditional homepage depending on authentication status */}
              <Route
                path="/"
                element={
                  isMainTabActive ? null : isAuthenticated ? (
                    <RouteGuard>
                      <Home />
                    </RouteGuard>
                  ) : isLoading && hasToken ? (
                    <PathdLoader fullScreen />
                  ) : (
                    <Landing />
                  )
                }
              />
              <Route path="/recommended" element={<Recommended />} />
              <Route path="/login" element={<Login />} />
              <Route path="/register" element={<Register />} />
              <Route path="/verify-email" element={<VerifyEmail />} />
              <Route path="/forgot-password" element={<ForgotPassword />} />
              <Route path="/reset-password" element={<ResetPassword />} />
              <Route path="/privacy" element={<PrivacyPolicy />} />
              <Route path="/terms" element={<TermsOfService />} />
              <Route path="/suspended" element={<SuspendedPage />} />
              <Route
                path="/premium"
                element={
                  isAuthenticated ? null : isLoading && hasToken ? (
                    <PathdLoader fullScreen />
                  ) : (
                    <Landing />
                  )
                }
              />
              <Route
                path="/pro"
                element={
                  isAuthenticated ? null : isLoading && hasToken ? (
                    <PathdLoader fullScreen />
                  ) : (
                    <Landing />
                  )
                }
              />

              
              {/* Authenticated Routes */}
              <Route
                path="/settings"
                element={
                  <RouteGuard>
                    <SettingsPage />
                  </RouteGuard>
                }
              />
              <Route
                path="/import"
                element={
                  <RouteGuard>
                    <ImportLibraryPage />
                  </RouteGuard>
                }
              />
              <Route
                path="/customize"
                element={
                  <RouteGuard>
                    <CustomizePage />
                  </RouteGuard>
                }
              />
              <Route
                path="/profile"
                element={
                  isMainTabActive ? null : (
                    <RouteGuard>
                      <Profile />
                    </RouteGuard>
                  )
                }
              />
              <Route
                path="/user/:username"
                element={
                  <RouteGuard>
                    <Profile />
                  </RouteGuard>
                }
              />
              <Route
                path="/guide/:id"
                element={<ViewGuide />}
              />
              <Route
                path="/guide/:id/extensions/new"
                element={
                  <RouteGuard>
                    <ExtensionEditor />
                  </RouteGuard>
                }
              />
              <Route
                path="/guide/:id/extensions/:extId/edit"
                element={
                  <RouteGuard>
                    <ExtensionEditor />
                  </RouteGuard>
                }
              />
              <Route
                path="/social"
                element={
                  isMainTabActive ? null : (
                    <RouteGuard>
                      <Social />
                    </RouteGuard>
                  )
                }
              />
              <Route
                path="/guides"
                element={
                  isMainTabActive ? null : (
                    <RouteGuard>
                      <Guides />
                    </RouteGuard>
                  )
                }
              />
              <Route
                path="/create"
                element={
                  <RouteGuard>
                    <CreateGuide />
                  </RouteGuard>
                }
              />
              <Route
                path="/search"
                element={
                  isMainTabActive ? null : (
                    <RouteGuard>
                      <Search />
                    </RouteGuard>
                  )
                }
              />

              {/* Admin Routes */}
              <Route
                path="/admin"
                element={
                  <RouteGuard requireAdmin>
                    <AdminPanel />
                  </RouteGuard>
                }
              />

              {/* Direct item view when accessed without backgroundLocation */}
              <Route
                path="/item/:type/:id"
                element={
                  <RouteGuard>
                    <Search />
                  </RouteGuard>
                }
              />

              {/* Direct post / activity view when accessed without backgroundLocation */}
              <Route
                path="/post/:id"
                element={
                  <RouteGuard>
                    <Social />
                  </RouteGuard>
                }
              />
              {/* Direct music view when accessed without backgroundLocation */}
              <Route
                path="/music/artist/:artist"
                element={
                  <RouteGuard>
                    <Profile />
                  </RouteGuard>
                }
              />
              {/* 404 Catch-All Route */}
              <Route path="*" element={<NotFound />} />
            </Routes>
          </Suspense>
        </div>
      </ErrorBoundary>

      {/* Modal overlay route when navigating from within the app */}
      {!isSuspended && state?.backgroundLocation && (
        <ErrorBoundary>
          <Suspense fallback={null}>
            <Routes>
              <Route
                path="/item/:type/:id"
                element={<ItemRouteModal key={location.pathname} />}
              />
              <Route
                path="/post/:id"
                element={<PostRouteModal key={location.pathname} />}
              />
              <Route
                path="/music/artist/:artist"
                element={<MusicRouteModal key={location.pathname} />}
              />
              <Route
                path="/music/:type/:artist/:name"
                element={<MusicRouteModal key={location.pathname} />}
              />
            </Routes>
          </Suspense>
        </ErrorBoundary>
      )}

          {/* Also mount ItemRouteModal, PostRouteModal or MusicRouteModal if accessed directly over fallback background */}
          {!isSuspended && !state?.backgroundLocation && (location.pathname.startsWith('/item/') || location.pathname.startsWith('/post/') || location.pathname.startsWith('/music/')) && (
            <Routes>
              <Route
                path="/item/:type/:id"
                element={<ItemRouteModal key={location.pathname} />}
              />
              <Route
                path="/post/:id"
                element={<PostRouteModal key={location.pathname} />}
              />
              <Route
                path="/music/artist/:artist"
                element={<MusicRouteModal key={location.pathname} />}
              />
              <Route
                path="/music/:type/:artist/:name"
                element={<MusicRouteModal key={location.pathname} />}
              />
            </Routes>
          )}
        </main>
        {!isSuspended && <PremiumRouteModal />}
        {!isSuspended && <RightSidebarAd />}
        <CookieBanner />
        {!isSuspended && <ImportProgressToast />}
        {!isSuspended && <MobileBottomNav />}
        {!isSuspended && <ServiceStatusBanner />}
        {!isSuspended && <MobilePushPrompt />}
        <AdminWarningModal />
      </div>
  );
}

function AppRoutes() {
  return (
    <Router>
      <AppContent />
    </Router>
  );
}

function App() {
  return (
    <GoogleOAuthProvider clientId={GOOGLE_CLIENT_ID}>
      <ThemeProvider>
        <LanguageProvider>
          <AuthProvider>
            <AppRoutes />
          </AuthProvider>
        </LanguageProvider>
      </ThemeProvider>
    </GoogleOAuthProvider>
  );
}

// App Version: Pathd v0.9.10
export default App;


