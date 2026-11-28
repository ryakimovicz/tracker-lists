import { useRef, useCallback, useEffect } from 'react';

export function useContinuousScroll(
  scrollRef: React.RefObject<HTMLDivElement | null>,
  defaultStep: number = 350,
  speedPxPerFrame: number = 14,
  onScrollUpdate?: () => void
) {
  const isHoldingRef = useRef(false);
  const rafIdRef = useRef<number | null>(null);
  const holdTimeoutRef = useRef<any>(null);
  const defaultStepRef = useRef(defaultStep);
  const speedRef = useRef(speedPxPerFrame);
  const onScrollUpdateRef = useRef(onScrollUpdate);

  defaultStepRef.current = defaultStep;
  speedRef.current = speedPxPerFrame;
  onScrollUpdateRef.current = onScrollUpdate;

  const stopScrolling = useCallback(() => {
    if (holdTimeoutRef.current) {
      clearTimeout(holdTimeoutRef.current);
      holdTimeoutRef.current = null;
    }
    if (rafIdRef.current) {
      cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
    if (onScrollUpdateRef.current) {
      onScrollUpdateRef.current();
    }
  }, []);

  const startScrolling = useCallback((direction: 'left' | 'right', customSpeed?: number) => {
    stopScrolling();
    isHoldingRef.current = false;

    const baseSpeed = customSpeed ?? speedRef.current;
    const dir = direction === 'left' ? -1 : 1;

    // Only start continuous RAF scrolling after holding beyond 140ms
    holdTimeoutRef.current = setTimeout(() => {
      isHoldingRef.current = true;

      const loop = () => {
        if (scrollRef.current) {
          scrollRef.current.scrollLeft += dir * baseSpeed;
          if (onScrollUpdateRef.current) {
            onScrollUpdateRef.current();
          }
        }
        rafIdRef.current = requestAnimationFrame(loop);
      };

      rafIdRef.current = requestAnimationFrame(loop);
    }, 140);
  }, [scrollRef, stopScrolling]);

  const handleClick = useCallback((direction: 'left' | 'right', customStep?: number) => {
    const wasHolding = isHoldingRef.current;
    stopScrolling();
    isHoldingRef.current = false;

    // If it was just a quick click (not a sustained hold), page-scroll so the card cut off
    // at the edge becomes the first fully visible card (right) or fully visible on the right (left).
    if (!wasHolding && scrollRef.current) {
      const el = scrollRef.current;
      const maxScroll = Math.max(0, el.scrollWidth - el.clientWidth);
      const containerRect = el.getBoundingClientRect();
      const computed = window.getComputedStyle(el);
      const padLeft = parseFloat(computed.paddingLeft) || 0;
      const padRight = parseFloat(computed.paddingRight) || 0;

      // Account for the horizontal fade mask (e.g. black 95px in Home/Profile, black 110px in Explore)
      // so the newly aligned first card is never eaten by the blurred/faded left edge.
      const maskStr: string = String(
        el.style.maskImage ||
        (el.style as any).webkitMaskImage ||
        computed.maskImage ||
        (computed as any).webkitMaskImage ||
        ''
      );
      let fadeInset = 0;
      const calcMatch = maskStr.match(/calc\(100%\s*-\s*(\d+(?:\.\d+)?)px\)/);
      if (calcMatch) {
        fadeInset = parseFloat(calcMatch[1]) || 0;
      } else {
        const blackMatches = Array.from(maskStr.matchAll(/black\s+(\d+(?:\.\d+)?)px/g))
          .map((m: RegExpMatchArray) => parseFloat(m[1]) || 0)
          .filter(v => v > 0);
        if (blackMatches.length > 0) {
          fadeInset = Math.max(...blackMatches);
        }
      }
      if (fadeInset === 0 && typeof window !== 'undefined' && window.innerWidth > 768) {
        fadeInset = padLeft + 50;
      }

      const safeLeft = containerRect.left + Math.max(padLeft, fadeInset);
      const safeRight = containerRect.right - Math.max(padRight, fadeInset);
      const safeWidth = Math.max(1, safeRight - safeLeft);

      // Collect unique horizontal columns (handles both 1-row flex and 2-row grid carousels)
      const rawChildren = Array.from(el.children) as HTMLElement[];
      const colMap = new Map<number, { left: number; right: number }>();
      for (const child of rawChildren) {
        const rect = child.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) continue;
        const key = Math.round(rect.left);
        const existing = colMap.get(key);
        if (!existing) {
          colMap.set(key, { left: rect.left, right: rect.right });
        } else {
          existing.left = Math.min(existing.left, rect.left);
          existing.right = Math.max(existing.right, rect.right);
        }
      }
      const columns = Array.from(colMap.values()).sort((a, b) => a.left - b.left);

      let targetScrollLeft: number | null = null;

      if (columns.length > 0) {
        if (direction === 'right') {
          // First card/column entering the right fade or off-screen to the right
          const cutOffCol = columns.find(c => c.right > safeRight + 2 && c.left > safeLeft + 4);
          if (cutOffCol) {
            targetScrollLeft = el.scrollLeft + (cutOffCol.left - safeLeft);
          } else {
            targetScrollLeft = maxScroll;
          }
        } else {
          // Last card/column entering the left fade or off-screen to the left
          let cutOffIdx = -1;
          for (let i = columns.length - 1; i >= 0; i--) {
            if (columns[i].left < safeLeft - 2) {
              cutOffIdx = i;
              break;
            }
          }
          if (cutOffIdx >= 0) {
            const cutOffCol = columns[cutOffIdx];
            // Pick the earliest column that still keeps cutOffCol completely inside the un-faded viewport
            let firstIdx = cutOffIdx;
            for (let i = 0; i <= cutOffIdx; i++) {
              if (cutOffCol.right - columns[i].left <= safeWidth + 2) {
                firstIdx = i;
                break;
              }
            }
            if (firstIdx === 0) {
              // Reaching the very first card: snap cleanly to 0 so the left fade disappears
              targetScrollLeft = 0;
            } else {
              targetScrollLeft = el.scrollLeft + (columns[firstIdx].left - safeLeft);
              // Guarantee forward progress to the left even if a single card is wider than the viewport
              if (targetScrollLeft >= el.scrollLeft - 2 && cutOffIdx > 0) {
                targetScrollLeft = el.scrollLeft + (columns[cutOffIdx - 1].left - safeLeft);
              }
            }
          } else {
            targetScrollLeft = 0;
          }
        }
      }

      if (targetScrollLeft !== null) {
        const clamped = Math.max(0, Math.min(maxScroll, Math.round(targetScrollLeft)));
        el.scrollTo({
          left: clamped,
          behavior: 'smooth'
        });
      } else {
        const step = customStep ?? defaultStepRef.current;
        el.scrollBy({
          left: direction === 'left' ? -step : step,
          behavior: 'smooth'
        });
      }

      // Poll scroll updates frequently during smooth scroll animation
      let count = 0;
      const poll = () => {
        if (onScrollUpdateRef.current) onScrollUpdateRef.current();
        count++;
        if (count < 25) {
          requestAnimationFrame(poll);
        }
      };
      requestAnimationFrame(poll);
    }
  }, [scrollRef, stopScrolling]);

  useEffect(() => {
    return () => {
      if (holdTimeoutRef.current) {
        clearTimeout(holdTimeoutRef.current);
      }
      if (rafIdRef.current) {
        cancelAnimationFrame(rafIdRef.current);
      }
    };
  }, []);

  return {
    startScrolling,
    stopScrolling,
    handleClick
  };
}
