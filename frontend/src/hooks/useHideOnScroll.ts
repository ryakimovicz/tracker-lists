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
    minScrollableRange = 120,
    hideOffsetY = 48,
    hideThreshold = 28,
    showThreshold = 20,
    transitionCooldownMs = 240,
  } = options;

  const [isVisible, setIsVisible] = useState<boolean>(true);
  const isVisibleRef = useRef<boolean>(true);
  const lastScrollYRef = useRef<number>(0);
  const accumulatorRef = useRef<number>(0);
  const lockUntilRef = useRef<number>(0);

  // Track real finger swipe direction on touchscreens while actively touching
  // so touch drags can never flip visibility opposite to the user's finger.
  const isTouchingRef = useRef<boolean>(false);
  const lastTouchYRef = useRef<number>(0);
  const touchIntentRef = useRef<'down' | 'up' | null>(null);

  const setVisible = useCallback((next: boolean, lockMs = transitionCooldownMs) => {
    isVisibleRef.current = next;
    setIsVisible(next);
    accumulatorRef.current = 0;
    lockUntilRef.current = Date.now() + lockMs;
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
    touchIntentRef.current = null;
  }, [transitionCooldownMs]);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    lastScrollYRef.current = Math.max(0, window.scrollY || document.documentElement.scrollTop || 0);
    let rafId: number | null = null;

    const handleTouchStart = (e: TouchEvent) => {
      if (e.touches.length === 1) {
        isTouchingRef.current = true;
        lastTouchYRef.current = e.touches[0].clientY;
        touchIntentRef.current = null;
      }
    };

    const handleTouchMove = (e: TouchEvent) => {
      if (!isTouchingRef.current || e.touches.length !== 1) return;
      const y = e.touches[0].clientY;
      const dy = y - lastTouchYRef.current;
      // Only update intent on deliberate vertical movement (>= 6px)
      if (Math.abs(dy) >= 6) {
        // Finger moving UP (dy < 0) => user wants to scroll DOWN
        // Finger moving DOWN (dy > 0) => user wants to scroll UP
        touchIntentRef.current = dy < 0 ? 'down' : 'up';
        lastTouchYRef.current = y;
      }
    };

    const handleTouchEnd = () => {
      isTouchingRef.current = false;
      touchIntentRef.current = null;
    };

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

      // Always show when genuinely back at the very top of the page (unless actively dragging down)
      if (currentScrollY <= 12) {
        if (!isVisibleRef.current && !(isTouchingRef.current && touchIntentRef.current === 'down')) {
          setVisible(true);
        } else {
          accumulatorRef.current = 0;
          lastScrollYRef.current = currentScrollY;
        }
        return;
      }

      // During brief cooldown, ignore spurious scroll events and keep lastScrollY synced
      if (now < lockUntilRef.current) {
        lastScrollYRef.current = currentScrollY;
        accumulatorRef.current = 0;
        return;
      }

      const delta = currentScrollY - lastScrollYRef.current;
      lastScrollYRef.current = currentScrollY;

      // Ignore iOS/Android rubber-band overscroll bounce at the very bottom when scrolling down
      const isAtBottomBounce = currentScrollY > maxScroll || (maxScroll > 0 && currentScrollY >= maxScroll - 4 && delta > 0);
      if (isAtBottomBounce) {
        accumulatorRef.current = 0;
        return;
      }

      // Ignore sub-pixel / micro jitter
      if (Math.abs(delta) < 3) return;

      // Reset accumulator on direction reversal
      if ((delta > 0 && accumulatorRef.current < 0) || (delta < 0 && accumulatorRef.current > 0)) {
        accumulatorRef.current = 0;
      }

      accumulatorRef.current += delta;

      if (isVisibleRef.current) {
        if (
          maxScroll >= minScrollableRange &&
          currentScrollY > hideOffsetY &&
          accumulatorRef.current > hideThreshold &&
          !(isTouchingRef.current && touchIntentRef.current === 'up')
        ) {
          setVisible(false);
        }
      } else {
        if (
          accumulatorRef.current < -showThreshold &&
          !(isTouchingRef.current && touchIntentRef.current === 'down')
        ) {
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
    window.addEventListener('touchstart', handleTouchStart, { passive: true });
    window.addEventListener('touchmove', handleTouchMove, { passive: true });
    window.addEventListener('touchend', handleTouchEnd, { passive: true });
    window.addEventListener('touchcancel', handleTouchEnd, { passive: true });
    return () => {
      window.removeEventListener('scroll', handleScroll);
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('touchstart', handleTouchStart);
      window.removeEventListener('touchmove', handleTouchMove);
      window.removeEventListener('touchend', handleTouchEnd);
      window.removeEventListener('touchcancel', handleTouchEnd);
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
