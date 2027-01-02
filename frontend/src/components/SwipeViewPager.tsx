import React, { useRef, useEffect, useLayoutEffect, useState, useCallback } from 'react';

interface SwipeViewPagerProps {
  currentIndex: number;
  totalSlides: number;
  onSlideChange: (index: number) => void;
  onScrollProgress?: (progress: number) => void;
  children: React.ReactNode;
  ignoreSelector?: string;
  className?: string;
}

interface DirectTransition {
  fromIndex: number;
  toIndex: number;
  direction: 'forward' | 'backward';
}

export const SwipeViewPager: React.FC<SwipeViewPagerProps> = ({
  currentIndex,
  totalSlides,
  onSlideChange,
  onScrollProgress,
  children,
  ignoreSelector,
  className = ''
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const isProgrammaticScrollRef = useRef(false);
  const programmaticScrollTimerRef = useRef<any>(null);
  const hasSettledGestureRef = useRef(false);
  const scrollTimeoutRef = useRef<any>(null);
  const touchStartXRef = useRef<number>(0);
  const touchStartYRef = useRef<number>(0);
  const isHorizontalSwipeRef = useRef<boolean>(false);
  const swipeScrollYRef = useRef<number>(0);
  const [swipeScrollY, setSwipeScrollY] = useState<number>(0);
  const lastSwipedIndexRef = useRef<number | null>(null);
  const isDraggingRef = useRef(false);
  const [isHorizontalSwiping, setIsHorizontalSwiping] = useState(false);
  const [isScrolling, setIsScrolling] = useState(false);
  const [isAnimating, setIsAnimating] = useState(false);
  const [targetIndex, setTargetIndex] = useState<number>(currentIndex);

  // Tracks active index for detecting programmatic jumps
  const activeSlideIndexRef = useRef<number>(currentIndex);
  const [prevPropIndex, setPrevPropIndex] = useState<number>(currentIndex);
  const [directTransition, setDirectTransition] = useState<DirectTransition | null>(null);
  const directTransitionRef = useRef<DirectTransition | null>(null);
  directTransitionRef.current = directTransition;
  const transitionTimerRef = useRef<any>(null);

  const [isMobile, setIsMobile] = useState<boolean>(() => {
    return typeof window !== 'undefined' ? window.innerWidth <= 768 : false;
  });

  useEffect(() => {
    const handleResize = () => {
      setIsMobile(window.innerWidth <= 768);
    };
    window.addEventListener('resize', handleResize, { passive: true });
    return () => {
      window.removeEventListener('resize', handleResize);
      if (typeof document !== 'undefined') {
        document.body.classList.remove('is-swipe-dragging');
      }
    };
  }, []);

  // Synchronous transition detection during render:
  if (currentIndex !== prevPropIndex) {
    setPrevPropIndex(currentIndex);
    setTargetIndex(currentIndex);

    if (isMobile) {
      if (lastSwipedIndexRef.current === currentIndex) {
        lastSwipedIndexRef.current = null;
        activeSlideIndexRef.current = currentIndex;
      } else {
        const fromIndex = activeSlideIndexRef.current;
        const toIndex = currentIndex;
        if (fromIndex !== toIndex) {
          activeSlideIndexRef.current = toIndex;
          const direction: 'forward' | 'backward' = toIndex > fromIndex ? 'forward' : 'backward';
          setDirectTransition({
            fromIndex,
            toIndex,
            direction
          });
          setIsAnimating(true);
        }
      }
    } else {
      activeSlideIndexRef.current = currentIndex;
    }
  }

  const currentIndexRef = useRef(currentIndex);
  currentIndexRef.current = currentIndex;

  // Physical 3-slide window: only [currentIndex - 1, currentIndex, currentIndex + 1]
  // exist in the scrollable flex layout, making it physically impossible to swipe
  // past more than 1 adjacent tab in a single gesture (zero jitter, 100% native).
  const windowStart = Math.max(0, currentIndex - 1);
  const windowStartRef = useRef(windowStart);
  windowStartRef.current = windowStart;
  const localCurrentIndex = currentIndex - windowStart;

  const settleSlideChange = useCallback((newIndex: number) => {
    const cur = currentIndexRef.current;
    // Never jump more than 1 slide per touch gesture
    const clampedIndex = Math.max(0, Math.min(totalSlides - 1, Math.max(cur - 1, Math.min(cur + 1, newIndex))));
    if (clampedIndex === cur) return;
    if (lastSwipedIndexRef.current === clampedIndex) return;

    if (scrollTimeoutRef.current) {
      clearTimeout(scrollTimeoutRef.current);
      scrollTimeoutRef.current = null;
    }

    hasSettledGestureRef.current = true;
    lastSwipedIndexRef.current = clampedIndex;
    activeSlideIndexRef.current = clampedIndex;
    setTargetIndex(clampedIndex);

    const hadScroll = swipeScrollYRef.current > 0;
    swipeScrollYRef.current = 0;
    setSwipeScrollY(0);
    isHorizontalSwipeRef.current = false;
    setIsHorizontalSwiping(false);
    setIsScrolling(false);

    if (onScrollProgress) {
      onScrollProgress(clampedIndex);
    }

    onSlideChange(clampedIndex);

    if (hadScroll && typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'instant' });
    }
  }, [onSlideChange, onScrollProgress, totalSlides]);

  const cancelSwipeScroll = useCallback(() => {
    if (swipeScrollYRef.current > 0 || isHorizontalSwipeRef.current) {
      swipeScrollYRef.current = 0;
      setSwipeScrollY(0);
      isHorizontalSwipeRef.current = false;
    }
    setIsHorizontalSwiping(false);
  }, []);

  // Reposition scrollLeft synchronously BEFORE paint whenever the 3-slide window shifts
  // (e.g. right after settling a finger swipe or finishing a direct tab transition).
  useLayoutEffect(() => {
    if (!isMobile || directTransition) return;
    const el = containerRef.current;
    if (!el) return;
    const width = el.clientWidth;
    if (width <= 0) return;

    const targetLeft = localCurrentIndex * width;
    let rafId: number | null = null;
    const snapToTarget = () => {
      if (!containerRef.current) return;
      const node = containerRef.current;
      node.style.scrollSnapType = 'none';
      node.style.overflowX = 'hidden';
      node.scrollLeft = targetLeft;
      void node.offsetWidth;
      node.style.overflowX = 'auto';
      node.scrollLeft = targetLeft;
      node.scrollTo({ left: targetLeft, behavior: 'instant' as any });
      void node.offsetWidth;
      node.style.scrollSnapType = '';
    };

    if (Math.abs(el.scrollLeft - targetLeft) > 1) {
      if (scrollTimeoutRef.current) {
        clearTimeout(scrollTimeoutRef.current);
        scrollTimeoutRef.current = null;
      }
      if (programmaticScrollTimerRef.current) {
        clearTimeout(programmaticScrollTimerRef.current);
      }

      isProgrammaticScrollRef.current = true;
      snapToTarget();

      rafId = requestAnimationFrame(() => {
        if (!isDraggingRef.current && containerRef.current && Math.abs(containerRef.current.scrollLeft - targetLeft) > 1) {
          snapToTarget();
        }
      });

      programmaticScrollTimerRef.current = setTimeout(() => {
        if (!isDraggingRef.current && containerRef.current && Math.abs(containerRef.current.scrollLeft - targetLeft) > 1) {
          snapToTarget();
        }
        isProgrammaticScrollRef.current = false;
        hasSettledGestureRef.current = false;
        programmaticScrollTimerRef.current = null;
      }, 120);
    } else if (hasSettledGestureRef.current) {
      if (programmaticScrollTimerRef.current) {
        clearTimeout(programmaticScrollTimerRef.current);
      }
      programmaticScrollTimerRef.current = setTimeout(() => {
        if (!isDraggingRef.current && containerRef.current && Math.abs(containerRef.current.scrollLeft - targetLeft) > 1) {
          snapToTarget();
        }
        hasSettledGestureRef.current = false;
        programmaticScrollTimerRef.current = null;
      }, 120);
    }

    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
    };
  }, [isMobile, currentIndex, localCurrentIndex, directTransition]);

  // Handle programmatic tab changes (e.g. clicking a tab in the header)
  useLayoutEffect(() => {
    if (!isMobile || !directTransition) return;
    const el = containerRef.current;
    if (!el) return;

    const { toIndex, direction } = directTransition;
    if (transitionTimerRef.current) clearTimeout(transitionTimerRef.current);

    isProgrammaticScrollRef.current = true;
    const width = el.clientWidth;
    if (width > 0) {
      // Only 2 slides are visible during directTransition:
      // forward => [from(0), to(1)], so to sits at 1 * width
      // backward => [to(0), from(1)], so to sits at 0
      const targetLeft = direction === 'forward' ? width : 0;
      el.scrollLeft = targetLeft;
      el.scrollTo({ left: targetLeft, behavior: 'instant' as any });
    }

    const TRANSITION_DURATION = 240;
    transitionTimerRef.current = setTimeout(() => {
      setDirectTransition(null);
      setIsAnimating(false);
      setTargetIndex(toIndex);

      if (onScrollProgress) {
        onScrollProgress(toIndex);
      }

      setTimeout(() => {
        isProgrammaticScrollRef.current = false;
      }, 50);
    }, TRANSITION_DURATION);

    return () => {
      if (transitionTimerRef.current) clearTimeout(transitionTimerRef.current);
    };
  }, [directTransition, isMobile, onScrollProgress]);

  // Initial scroll position on mount or resize
  useEffect(() => {
    if (!isMobile) return;
    const el = containerRef.current;
    if (!el) return;

    const setPosition = () => {
      const width = el.clientWidth;
      if (width > 0 && !directTransitionRef.current) {
        const localIdx = currentIndexRef.current - windowStartRef.current;
        el.scrollTo({ left: localIdx * width, behavior: 'instant' as any });
        if (onScrollProgress) {
          onScrollProgress(currentIndexRef.current);
        }
      }
    };

    setPosition();
    const raf = requestAnimationFrame(setPosition);
    return () => cancelAnimationFrame(raf);
  }, [isMobile, onScrollProgress]);

  const finalizeScrollSettle = useCallback(() => {
    setIsScrolling(false);
    const el = containerRef.current;
    if (!el) return;
    if (isProgrammaticScrollRef.current || directTransitionRef.current) return;
    if (isDraggingRef.current || hasSettledGestureRef.current) return;

    const finalWidth = el.clientWidth;
    if (finalWidth <= 0) return;

    const finalGlobal = windowStartRef.current + el.scrollLeft / finalWidth;
    const finalNearest = Math.max(0, Math.min(totalSlides - 1, Math.round(finalGlobal)));
    setTargetIndex(finalNearest);
    if (finalNearest !== currentIndexRef.current) {
      settleSlideChange(finalNearest);
    } else {
      cancelSwipeScroll();
    }
  }, [totalSlides, settleSlideChange, cancelSwipeScroll]);

  // Listen to native `scrollend` so we settle at the exact frame native momentum/snap
  // finishes (never mid-flight before the compositor stops).
  useEffect(() => {
    if (!isMobile) return;
    const el = containerRef.current;
    if (!el) return;

    const handleScrollEnd = () => {
      if (scrollTimeoutRef.current) {
        clearTimeout(scrollTimeoutRef.current);
        scrollTimeoutRef.current = null;
      }
      finalizeScrollSettle();
    };

    el.addEventListener('scrollend', handleScrollEnd, { passive: true });
    return () => {
      el.removeEventListener('scrollend', handleScrollEnd);
      if (scrollTimeoutRef.current) clearTimeout(scrollTimeoutRef.current);
      if (programmaticScrollTimerRef.current) clearTimeout(programmaticScrollTimerRef.current);
    };
  }, [isMobile, finalizeScrollSettle]);

  const handleScroll = useCallback(() => {
    if (!isMobile) return;
    const el = containerRef.current;
    if (!el) return;

    const width = el.clientWidth;
    if (width <= 0) return;

    if (isProgrammaticScrollRef.current || directTransitionRef.current || hasSettledGestureRef.current) return;

    const wStart = windowStartRef.current;
    const localCur = currentIndexRef.current - wStart;

    const isMovingAway = Math.abs(el.scrollLeft - localCur * width) > 4;
    if (isMovingAway && !isHorizontalSwipeRef.current) {
      isHorizontalSwipeRef.current = true;
      setIsHorizontalSwiping(true);
      const currentScrollY = typeof window !== 'undefined' ? window.scrollY : 0;
      if (currentScrollY > 0) {
        swipeScrollYRef.current = currentScrollY;
        setSwipeScrollY(currentScrollY);
      }
    }

    const globalProgress = wStart + el.scrollLeft / width;
    if (onScrollProgress) {
      onScrollProgress(globalProgress);
    }

    setIsScrolling(true);

    const nearest = Math.max(0, Math.min(totalSlides - 1, Math.round(globalProgress)));
    setTargetIndex(nearest);

    // Debounce fallback for browsers without native `scrollend`
    if (scrollTimeoutRef.current) clearTimeout(scrollTimeoutRef.current);
    scrollTimeoutRef.current = setTimeout(() => {
      scrollTimeoutRef.current = null;
      finalizeScrollSettle();
    }, 110);
  }, [isMobile, totalSlides, onScrollProgress, finalizeScrollSettle]);

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    lastSwipedIndexRef.current = null;
    hasSettledGestureRef.current = false;
    if (directTransitionRef.current) {
      if (transitionTimerRef.current) clearTimeout(transitionTimerRef.current);
      setDirectTransition(null);
      setIsAnimating(false);
      isProgrammaticScrollRef.current = false;
    }
    if (programmaticScrollTimerRef.current) {
      clearTimeout(programmaticScrollTimerRef.current);
      programmaticScrollTimerRef.current = null;
    }
    if (scrollTimeoutRef.current) {
      clearTimeout(scrollTimeoutRef.current);
      scrollTimeoutRef.current = null;
    }

    isProgrammaticScrollRef.current = false;
    hasSettledGestureRef.current = false;
    isDraggingRef.current = true;
    isHorizontalSwipeRef.current = false;
    setIsHorizontalSwiping(false);
    touchStartXRef.current = e.touches[0].clientX;
    touchStartYRef.current = e.touches[0].clientY;

    if (ignoreSelector && containerRef.current) {
      const target = e.target as HTMLElement;
      if (target && target.closest(ignoreSelector)) {
        containerRef.current.style.overflowX = 'hidden';
      }
    }
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (isHorizontalSwipeRef.current) return;
    const dx = Math.abs(e.touches[0].clientX - touchStartXRef.current);
    const dy = Math.abs(e.touches[0].clientY - touchStartYRef.current);
    if (dx > 6 && dx > dy) {
      isHorizontalSwipeRef.current = true;
      setIsHorizontalSwiping(true);
      if (typeof document !== 'undefined') {
        document.body.classList.add('is-swipe-dragging');
      }
      const currentScrollY = typeof window !== 'undefined' ? window.scrollY : 0;
      if (currentScrollY > 0) {
        swipeScrollYRef.current = currentScrollY;
        setSwipeScrollY(currentScrollY);
      }
    }
  };

  const handleTouchEnd = () => {
    isDraggingRef.current = false;
    setIsHorizontalSwiping(false);
    if (typeof document !== 'undefined') {
      document.body.classList.remove('is-swipe-dragging');
    }
    if (containerRef.current) {
      containerRef.current.style.overflowX = 'auto';
      const width = containerRef.current.clientWidth;
      if (width > 0 && !hasSettledGestureRef.current) {
        const wStart = windowStartRef.current;
        const globalProgress = wStart + containerRef.current.scrollLeft / width;
        const nearest = Math.max(0, Math.min(totalSlides - 1, Math.round(globalProgress)));
        setTargetIndex(nearest);
        // If the user released with 0 momentum right on a snap point, `scrollend` may not fire;
        // schedule a short fallback check (reset if momentum scroll events keep arriving).
        if (scrollTimeoutRef.current) clearTimeout(scrollTimeoutRef.current);
        scrollTimeoutRef.current = setTimeout(() => {
          scrollTimeoutRef.current = null;
          finalizeScrollSettle();
        }, 90);
      }
    }
  };

  if (!isMobile) {
    const childArray = React.Children.toArray(children);
    return <div className={className}>{childArray[currentIndex] || null}</div>;
  }

  const childArray = React.Children.toArray(children);

  return (
    <div
      ref={containerRef}
      className={`swipe-pager-container ${directTransition ? 'is-direct-transitioning' : ''} ${className}`}
      style={{ alignItems: 'flex-start' }}
      onScroll={handleScroll}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={handleTouchEnd}
    >
      {childArray.map((child, idx) => {
        // Direct transition when jumping between tabs via click
        if (directTransition) {
          const { fromIndex, toIndex, direction } = directTransition;
          const isFrom = idx === fromIndex;
          const isTo = idx === toIndex;

          if (!isFrom && !isTo) {
            return (
              <div key={idx} className="swipe-pager-slide is-outside-window">
                {child}
              </div>
            );
          }

          if (isFrom) {
            const fromStart = direction === 'forward' ? 100 : -100;
            const fromTarget = 0;

            return (
              <div
                key={idx}
                className="swipe-pager-slide is-transitioning slide-out-custom"
                style={{
                  height: 'auto',
                  minHeight: 0,
                  overflow: 'visible',
                  visibility: 'visible',
                  zIndex: 1,
                  ['--slide-from-start' as any]: `${fromStart}%`,
                  ['--slide-from-target' as any]: `${fromTarget}%`
                }}
              >
                {child}
              </div>
            );
          }

          // isTo
          const toStart = direction === 'forward' ? 100 : -100;

          return (
            <div
              key={idx}
              className="swipe-pager-slide is-transitioning slide-in-target"
              style={{
                height: 'auto',
                minHeight: 0,
                overflow: 'visible',
                visibility: 'visible',
                zIndex: 2,
                ['--slide-to-start' as any]: `${toStart}%`
              }}
            >
              {child}
            </div>
          );
        }

        // Normal continuous mode: only [currentIndex - 1, currentIndex, currentIndex + 1]
        // participate in the horizontal scroll track.
        const isInWindow = Math.abs(idx - currentIndex) <= 1;
        if (!isInWindow) {
          return (
            <div key={idx} className="swipe-pager-slide is-outside-window">
              {child}
            </div>
          );
        }

        const isCurrent = idx === currentIndex;
        const isTarget = idx === targetIndex;
        const isActivelyMoving = isHorizontalSwiping || isScrolling || isAnimating || swipeScrollY > 0;
        const shouldBeFullHeight = isCurrent || isTarget || (isActivelyMoving && isInWindow);

        return (
          <div
            key={idx}
            className="swipe-pager-slide"
            style={{
              height: 'auto',
              maxHeight: shouldBeFullHeight ? undefined : '100vh',
              minHeight: 0,
              overflow: shouldBeFullHeight ? 'visible' : 'hidden',
              visibility: 'visible',
              transform: idx !== currentIndex && swipeScrollY > 0 ? `translateY(${swipeScrollY}px)` : undefined
            }}
          >
            {child}
          </div>
        );
      })}
    </div>
  );
};
