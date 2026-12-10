import { useCallback, useEffect, useRef, useState } from 'react';

interface UseHideOnScrollOptions {
  /** Breakpoint max width in px where hide-on-scroll is active (default 768) */
  mobileMaxWidth?: number;
  /** Optional ref that disables scroll tracking while true (e.g. Guides tab in Home) */
  disabledRef?: React.RefObject<boolean>;
  /** Minimum total scrollable height (scrollHeight - innerHeight) required before hiding (default 220px) */
  minScrollableRange?: number;
  /** Minimum scrollY offset from top before hiding (default 96px) */
  hideOffsetY?: number;
  /** Downward scroll accumulation required to hide (default 44px) */
  hideThreshold?: number;
  /** Upward scroll accumulation required to show (default 36px) */
  showThreshold?: number;
  /** Cooldown after any toggle to ignore layout-shift scroll events (default 420ms) */
  transitionCooldownMs?: number;
}

/**
 * Rock-solid mobile hide-on-scroll hook for sticky filter bars.
 * Prevents the classic layout-collapse <-> scrollY-clamp infinite oscillation loop by:
 * 1. Requiring sufficient scrollable headroom before ever collapsing.
 * 2. Locking out synthetic scroll events during and right after CSS height transitions,
 *    and resyncing lastScrollY once unlocked.
 * 3. Ignoring bottom rubber-band overscroll bounce on iOS/Android.
 */
export function useHideOnScroll(options: UseHideOnScrollOptions = {}) {
  const {
    mobileMaxWidth = 768,
    disabledRef,
    minScrollableRange = 220,
    hideOffsetY = 96,
    hideThreshold = 44,
    showThreshold = 36,
    transitionCooldownMs = 420,
  } = options;

  const [isVisible, setIsVisible] = useState<boolean>(true);
  const isVisibleRef = useRef<boolean>(true);
  const lastScrollYRef = useRef<number>(0);
  const accumulatorRef = useRef<number>(0);
  const lockUntilRef = useRef<number>(0);
  const needsResyncRef = useRef<boolean>(false);

  const setVisible = useCallback((next: boolean, lockMs = transitionCooldownMs) => {
    isVisibleRef.current = next;
    setIsVisible(next);
    accumulatorRef.current = 0;
    lockUntilRef.current = Date.now() + lockMs;
    needsResyncRef.current = true;
    if (typeof window !== 'undefined') {
      lastScrollYRef.current = Math.max(0, window.scrollY || document.documentElement.scrollTop || 0);
    }
  }, [transitionCooldownMs]);

  const resetScroll = useCallback((nextVisible = true) => {
    isVisibleRef.current = nextVisible;
    setIsVisible(nextVisible);
    accumulatorRef.current = 0;
    lastScrollYRef.current = 0;
    lockUntilRef.current = Date.now() + transitionCooldownMs;
    needsResyncRef.current = true;
  }, [transitionCooldownMs]);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    lastScrollYRef.current = Math.max(0, window.scrollY || document.documentElement.scrollTop || 0);
    let rafId: number | null = null;

    const processScroll = () => {
      rafId = null;

      if (disabledRef?.current) return;

      if (window.innerWidth > mobileMaxWidth) {
        if (!isVisibleRef.current) {
          setVisible(true, 0);
        }
        return;
      }

      const docEl = document.documentElement;
      const currentScrollY = Math.max(0, window.scrollY || docEl.scrollTop || 0);
      const maxScroll = Math.max(0, docEl.scrollHeight - window.innerHeight);
      const now = Date.now();

      // During transition cooldown, swallow synthetic scroll events caused by the bar collapsing/expanding
      // and keep lastScrollY synced so the first post-cooldown event never sees a huge fake delta.
      if (now < lockUntilRef.current) {
        lastScrollYRef.current = currentScrollY;
        accumulatorRef.current = 0;
        return;
      }

      if (needsResyncRef.current) {
        needsResyncRef.current = false;
        lastScrollYRef.current = currentScrollY;
        accumulatorRef.current = 0;
        return;
      }

      const delta = currentScrollY - lastScrollYRef.current;
      lastScrollYRef.current = currentScrollY;

      // Always keep visible when very close to the top (<= 16px)
      if (currentScrollY <= 16) {
        if (!isVisibleRef.current) {
          setVisible(true);
        } else {
          accumulatorRef.current = 0;
        }
        return;
      }

      // If the page is too short to safely collapse without clamping scrollY, keep visible
      if (maxScroll < minScrollableRange) {
        if (!isVisibleRef.current) {
          setVisible(true);
        }
        accumulatorRef.current = 0;
        return;
      }

      // Ignore iOS/Android rubber-band overscroll bounce at the very bottom of the page
      const isAtBottomBounce = currentScrollY >= maxScroll - 8;
      if (isAtBottomBounce) {
        accumulatorRef.current = 0;
        return;
      }

      // Ignore sub-pixel / micro jitter
      if (Math.abs(delta) < 2) return;

      // Reset accumulator on direction reversal
      if ((delta > 0 && accumulatorRef.current < 0) || (delta < 0 && accumulatorRef.current > 0)) {
        accumulatorRef.current = 0;
      }

      accumulatorRef.current += delta;

      if (isVisibleRef.current) {
        // Only hide if we're well past top, scrolling down intentionally, and have enough remaining room
        if (currentScrollY > hideOffsetY && accumulatorRef.current > hideThreshold) {
          setVisible(false);
        }
      } else {
        // Show promptly when scrolling up intentionally
        if (accumulatorRef.current < -showThreshold) {
          setVisible(true);
        }
      }
    };

    const handleScroll = () => {
      if (rafId === null) {
        rafId = window.requestAnimationFrame(processScroll);
      }
    };

    const handleResize = () => {
      if (window.innerWidth > mobileMaxWidth && !isVisibleRef.current) {
        setVisible(true, 0);
      }
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    window.addEventListener('resize', handleResize, { passive: true });
    return () => {
      window.removeEventListener('scroll', handleScroll);
      window.removeEventListener('resize', handleResize);
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
    };
  }, [
    mobileMaxWidth,
    disabledRef,
    minScrollableRange,
    hideOffsetY,
    hideThreshold,
    showThreshold,
    transitionCooldownMs,
    setVisible,
  ]);

  return {
    showFiltersOnScroll: isVisible,
    setShowFiltersOnScroll: setVisible,
    resetFiltersScroll: resetScroll,
  };
}
