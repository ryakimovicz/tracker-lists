import React, { useState, useRef, useLayoutEffect, useEffect, Suspense } from 'react';
import { PathdLoader } from './PathdLoader';
import { prefetchRoute } from '../utils/prefetch';

const TAB_LOADERS = {
  home: () => import('../pages/Home'),
  social: () => import('../pages/Social'),
  guides: () => import('../pages/Guides'),
  search: () => import('../pages/Search'),
  profile: () => import('../pages/Profile'),
};

const Home = React.lazy(TAB_LOADERS.home);
const Social = React.lazy(TAB_LOADERS.social);
const Guides = React.lazy(TAB_LOADERS.guides);
const Search = React.lazy(TAB_LOADERS.search);
const Profile = React.lazy(TAB_LOADERS.profile);

export type MainTabType = 'home' | 'social' | 'guides' | 'search' | 'profile';

const ALL_MAIN_TABS: MainTabType[] = ['home', 'social', 'guides', 'search', 'profile'];
const TAB_TO_ROUTE: Record<MainTabType, string> = {
  home: '/',
  social: '/social',
  guides: '/guides',
  search: '/search',
  profile: '/profile',
};

const preloadedChunks = new Set<MainTabType>();

export const preloadMainTab = (tab: MainTabType) => {
  if (!preloadedChunks.has(tab)) {
    preloadedChunks.add(tab);
    TAB_LOADERS[tab]().catch(() => {
      preloadedChunks.delete(tab);
    });
  }
  prefetchRoute(TAB_TO_ROUTE[tab]);
};

interface MainTabsKeeperProps {
  activeTab: MainTabType | null;
  isVisible: boolean;
}

const MemoTabSlot = React.memo(
  ({ children }: { isActive: boolean; children: React.ReactNode }) => <>{children}</>,
  (_prev, next) => !next.isActive
);

export const MainTabsKeeper: React.FC<MainTabsKeeperProps> = React.memo(({ activeTab, isVisible }) => {
  // Track which tabs have been visited so we mount each tab on-demand the first time,
  // but keep it alive in the DOM afterwards for 0ms instantaneous tab switching.
  const [visitedTabs, setVisitedTabs] = useState<Record<MainTabType, boolean>>(() => ({
    home: activeTab === 'home',
    social: activeTab === 'social',
    guides: activeTab === 'guides',
    search: activeTab === 'search',
    profile: activeTab === 'profile'
  }));

  // Store scroll positions per tab to preserve user reading position exactly like native apps
  const scrollPositionsRef = useRef<Record<MainTabType, number>>({
    home: 0,
    social: 0,
    guides: 0,
    search: 0,
    profile: 0
  });

  const prevTabRef = useRef<MainTabType | null>(activeTab);
  const wasVisibleRef = useRef<boolean>(isVisible);

  // Guarantee that whenever a tab is active and visible, it is marked as visited immediately
  useEffect(() => {
    if (isVisible && activeTab) {
      setVisitedTabs(prev => prev[activeTab] ? prev : { ...prev, [activeTab]: true });
    }
  }, [activeTab, isVisible]);

  // Background warm-up: after initial paint, preload JS chunks & API caches for remaining tabs
  // WITHOUT mounting unvisited heavy tabs into the DOM (avoids 5x simultaneous re-renders on navigation).
  useEffect(() => {
    let cancelled = false;
    const timers: ReturnType<typeof setTimeout>[] = [];

    const remainingTabs = ALL_MAIN_TABS.filter(t => t !== activeTab);
    const startWarmup = () => {
      remainingTabs.forEach((tab, idx) => {
        const t = setTimeout(() => {
          if (cancelled) return;
          preloadMainTab(tab);
        }, idx * 320);
        timers.push(t);
      });
    };

    const ric = (window as any).requestIdleCallback;
    let idleId: any = null;
    if (typeof ric === 'function') {
      idleId = ric(startWarmup, { timeout: 900 });
    } else {
      timers.push(setTimeout(startWarmup, 450));
    }

    return () => {
      cancelled = true;
      timers.forEach(clearTimeout);
      if (idleId !== null && typeof (window as any).cancelIdleCallback === 'function') {
        (window as any).cancelIdleCallback(idleId);
      }
    };
  }, []);

  useLayoutEffect(() => {
    const currentScrollY = window.scrollY || document.documentElement.scrollTop || 0;

    // If we are navigating away from main tabs to a sub-route (e.g. /settings), save active tab's scroll
    if (wasVisibleRef.current && !isVisible && prevTabRef.current) {
      scrollPositionsRef.current[prevTabRef.current] = currentScrollY;
      wasVisibleRef.current = false;
      return;
    }

    // If we are returning to main tabs from a sub-route or after login
    if (!wasVisibleRef.current && isVisible && activeTab) {
      wasVisibleRef.current = true;
      prevTabRef.current = activeTab;
      setVisitedTabs(prev => prev[activeTab] ? prev : { ...prev, [activeTab]: true });
      const targetScrollY = scrollPositionsRef.current[activeTab] || 0;
      requestAnimationFrame(() => {
        window.scrollTo({ top: targetScrollY, left: 0, behavior: 'instant' });
      });
      return;
    }

    wasVisibleRef.current = isVisible;

    if (!activeTab) return;

    const prevTab = prevTabRef.current;
    if (prevTab !== activeTab) {
      // 1. Save scroll position of previous tab
      if (prevTab) {
        scrollPositionsRef.current[prevTab] = currentScrollY;
      }
      prevTabRef.current = activeTab;

      // 2. Mark target tab as visited
      setVisitedTabs(prev => prev[activeTab] ? prev : { ...prev, [activeTab]: true });

      // 3. Restore target tab's scroll position instantly
      const targetScrollY = scrollPositionsRef.current[activeTab] || 0;
      requestAnimationFrame(() => {
        window.scrollTo({ top: targetScrollY, left: 0, behavior: 'instant' });
      });
    }
  }, [activeTab, isVisible]);

  return (
    <div
      className="main-tabs-keeper-container"
      style={{
        display: isVisible ? 'flex' : 'none',
        flexDirection: 'column',
        flex: '1 0 auto',
        width: '100%',
        minWidth: 0,
        maxWidth: '100%'
      }}
    >
      <div
        id="tab-view-home"
        style={{
          display: activeTab === 'home' ? 'flex' : 'none',
          flexDirection: 'column',
          flex: '1 0 auto',
          width: '100%',
          minWidth: 0,
          maxWidth: '100%'
        }}
      >
        {(visitedTabs.home || activeTab === 'home') && (
          <MemoTabSlot isActive={isVisible && activeTab === 'home'}>
            <Suspense fallback={activeTab === 'home' ? <PathdLoader fullScreen /> : null}>
              <Home />
            </Suspense>
          </MemoTabSlot>
        )}
      </div>

      <div
        id="tab-view-social"
        style={{
          display: activeTab === 'social' ? 'flex' : 'none',
          flexDirection: 'column',
          flex: '1 0 auto',
          width: '100%',
          minWidth: 0,
          maxWidth: '100%'
        }}
      >
        {(visitedTabs.social || activeTab === 'social') && (
          <MemoTabSlot isActive={isVisible && activeTab === 'social'}>
            <Suspense fallback={activeTab === 'social' ? <PathdLoader fullScreen /> : null}>
              <Social />
            </Suspense>
          </MemoTabSlot>
        )}
      </div>

      <div
        id="tab-view-guides"
        style={{
          display: activeTab === 'guides' ? 'flex' : 'none',
          flexDirection: 'column',
          flex: '1 0 auto',
          width: '100%',
          minWidth: 0,
          maxWidth: '100%'
        }}
      >
        {(visitedTabs.guides || activeTab === 'guides') && (
          <MemoTabSlot isActive={isVisible && activeTab === 'guides'}>
            <Suspense fallback={activeTab === 'guides' ? <PathdLoader fullScreen /> : null}>
              <Guides />
            </Suspense>
          </MemoTabSlot>
        )}
      </div>

      <div
        id="tab-view-search"
        style={{
          display: activeTab === 'search' ? 'flex' : 'none',
          flexDirection: 'column',
          flex: '1 0 auto',
          width: '100%',
          minWidth: 0,
          maxWidth: '100%'
        }}
      >
        {(visitedTabs.search || activeTab === 'search') && (
          <MemoTabSlot isActive={isVisible && activeTab === 'search'}>
            <Suspense fallback={activeTab === 'search' ? <PathdLoader fullScreen /> : null}>
              <Search />
            </Suspense>
          </MemoTabSlot>
        )}
      </div>

      <div
        id="tab-view-profile"
        style={{
          display: activeTab === 'profile' ? 'flex' : 'none',
          flexDirection: 'column',
          flex: '1 0 auto',
          width: '100%',
          minWidth: 0,
          maxWidth: '100%'
        }}
      >
        {(visitedTabs.profile || activeTab === 'profile') && (
          <MemoTabSlot isActive={isVisible && activeTab === 'profile'}>
            <Suspense fallback={activeTab === 'profile' ? <PathdLoader fullScreen /> : null}>
              <Profile />
            </Suspense>
          </MemoTabSlot>
        )}
      </div>
    </div>
  );
});
