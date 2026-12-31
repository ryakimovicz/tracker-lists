import React, { useRef, useState, useEffect, useCallback } from 'react';
import { ChevronLeft, ChevronRight, ChevronDown, ChevronUp } from 'lucide-react';
import { useContinuousScroll } from '../hooks/useContinuousScroll';

type RowMode = 'one-row' | 'two-rows' | 'collapsed';

const getSavedMode = (key?: string): RowMode => {
  if (!key || typeof window === 'undefined') return 'one-row';
  try {
    const saved = localStorage.getItem(`explore_scroll_mode_${key}`);
    if (saved === 'one-row' || saved === 'two-rows' || saved === 'collapsed') {
      return saved;
    }
  } catch {}
  return 'one-row';
};

interface HorizontalScrollProps {
  children: React.ReactNode;
  title?: React.ReactNode;
  outlineColor?: string;
  className?: string;
  itemCount?: number;
  storageKey?: string;
}

export const HorizontalScroll: React.FC<HorizontalScrollProps> = ({ children, title, outlineColor, className = "", itemCount, storageKey }) => {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);
  const [rowMode, setRowMode] = useState<RowMode>(() => getSavedMode(storageKey));
  const { startScrolling, stopScrolling, handleClick } = useContinuousScroll(scrollRef, 350);

  const actualItemCount = itemCount ?? React.Children.count(children);
  const canExpandMore = actualItemCount > 1;
  const effectiveRowMode: RowMode = !canExpandMore && rowMode === 'two-rows' ? 'one-row' : rowMode;
  const isTwoRows = effectiveRowMode === 'two-rows';

  useEffect(() => {
    if (!storageKey) return;
    try {
      localStorage.setItem(`explore_scroll_mode_${storageKey}`, rowMode);
    } catch {}
  }, [storageKey, rowMode]);

  const toggleRowMode = () => {
    setRowMode(current => {
      if (current === 'one-row') return canExpandMore ? 'two-rows' : 'collapsed';
      if (current === 'two-rows') return 'collapsed';
      return 'one-row';
    });
  };

  const updateScrollState = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const { scrollLeft, scrollWidth, clientWidth } = el;
    setCanScrollLeft(scrollLeft > 6);
    setCanScrollRight(scrollLeft < scrollWidth - clientWidth - 6);
  }, []);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    if (el.scrollLeft <= 6) {
      el.scrollLeft = 0;
    }
    updateScrollState();
    const timer = setTimeout(updateScrollState, 50);
    el.addEventListener('scroll', updateScrollState, { passive: true });
    window.addEventListener('resize', updateScrollState);
    return () => {
      clearTimeout(timer);
      el.removeEventListener('scroll', updateScrollState);
      window.removeEventListener('resize', updateScrollState);
    };
  }, [updateScrollState, children, effectiveRowMode]);

  const getMaskImage = () => {
    const isMobile = typeof window !== 'undefined' && window.innerWidth <= 768;
    if (isMobile) {
      if (canScrollLeft && canScrollRight) {
        return 'linear-gradient(to right, transparent 0px, black 28px, black calc(100% - 28px), transparent 100%)';
      } else if (canScrollLeft) {
        return 'linear-gradient(to right, transparent 0px, black 28px, black 100%)';
      } else if (canScrollRight) {
        return 'linear-gradient(to right, black 0px, black calc(100% - 28px), transparent 100%)';
      }
      return 'none';
    }

    if (canScrollLeft && canScrollRight) {
      return 'linear-gradient(to right, transparent 0px, transparent 55px, black 110px, black calc(100% - 110px), transparent calc(100% - 55px), transparent 100%)';
    } else if (canScrollLeft) {
      return 'linear-gradient(to right, transparent 0px, transparent 55px, black 110px, black 100%)';
    } else if (canScrollRight) {
      return 'linear-gradient(to right, black 0px, black calc(100% - 110px), transparent calc(100% - 55px), transparent 100%)';
    }
    return 'none';
  };

  return (
    <div className={`horizontal-scroll-container ${className}`} style={{ position: "relative", marginBottom: effectiveRowMode === 'collapsed' ? "0.75rem" : "2rem", width: "100%", maxWidth: "100%", overflow: "hidden" }}>
      {title && (
        <div className="home-category-header-wrap" style={{ display: "flex", paddingLeft: "45px", marginBottom: effectiveRowMode === 'collapsed' ? "0.25rem" : "1rem" }}>
          <button
            type="button"
            onClick={toggleRowMode}
            className="home-category-toggle-btn"
            style={{ 
              fontSize: "1.2rem", 
              fontWeight: 600, 
              color: "var(--text-primary)", 
              border: `2px solid ${outlineColor || "var(--border-color)"}`, 
              borderRadius: "8px", 
              padding: "0.2rem 0.75rem", 
              background: "var(--bg-secondary)",
              display: "inline-flex",
              alignItems: "center",
              gap: "0.45rem",
              margin: 0,
              cursor: "pointer"
            }}
          >
            {title}
            {itemCount !== undefined && (
              <span
                className="category-count-badge"
                style={{
                  fontSize: '0.8rem',
                  fontWeight: 700,
                  padding: '0.15rem 0.55rem',
                  borderRadius: '12px',
                  background: 'rgba(255, 255, 255, 0.08)',
                  color: outlineColor || 'var(--text-primary)',
                  border: `1px solid ${outlineColor || 'var(--border-color)'}`
                }}
              >
                {itemCount}
              </span>
            )}
            <span style={{ display: "inline-flex", alignItems: "center", color: outlineColor || "var(--accent-primary)" }}>
              {effectiveRowMode === 'collapsed' ? (
                <ChevronRight size={18} />
              ) : effectiveRowMode === 'two-rows' ? (
                <ChevronUp size={18} />
              ) : (
                <ChevronDown size={18} />
              )}
            </span>
          </button>
        </div>
      )}
      
      {effectiveRowMode !== 'collapsed' && (() => {
        const catColor = outlineColor || "var(--accent-primary)";
        const buttonBaseStyle: React.CSSProperties = {
          position: "absolute",
          top: "50%",
          transform: "translateY(-50%)",
          zIndex: 10,
          background: "var(--bg-tertiary)",
          border: "1.5px solid var(--border-color)",
          borderRadius: "50%",
          width: "40px",
          height: "40px",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          cursor: "pointer",
          boxShadow: "0 4px 6px rgba(0,0,0,0.3)",
          color: "var(--text-primary)",
          transition: "border-color 0.15s ease, background 0.1s ease, color 0.1s ease, transform 0.1s ease, opacity 0.2s ease, visibility 0.2s ease"
        };

        const handleMouseEnter = (e: React.MouseEvent<HTMLButtonElement>) => {
          e.currentTarget.style.borderColor = catColor;
        };
        const handleMouseLeave = (e: React.MouseEvent<HTMLButtonElement>) => {
          e.currentTarget.style.borderColor = "var(--border-color)";
          e.currentTarget.style.background = "var(--bg-tertiary)";
          e.currentTarget.style.color = "var(--text-primary)";
          stopScrolling();
        };
        const handleMouseDown = (e: React.MouseEvent<HTMLButtonElement>) => {
          e.currentTarget.style.background = catColor;
          e.currentTarget.style.borderColor = catColor;
          e.currentTarget.style.color = "var(--bg-primary)";
          startScrolling("left");
        };
        const handleMouseUp = (e: React.MouseEvent<HTMLButtonElement>) => {
          e.currentTarget.style.background = "var(--bg-tertiary)";
          e.currentTarget.style.borderColor = catColor;
          e.currentTarget.style.color = "var(--text-primary)";
          stopScrolling();
        };

        const handleMouseDownRight = (e: React.MouseEvent<HTMLButtonElement>) => {
          e.currentTarget.style.background = catColor;
          e.currentTarget.style.borderColor = catColor;
          e.currentTarget.style.color = "var(--bg-primary)";
          startScrolling("right");
        };

        return (
          <>
            <button 
              type="button"
              className="scroll-nav-arrow scroll-nav-arrow-left"
              onClick={() => handleClick("left")}
              onMouseEnter={handleMouseEnter}
              onMouseLeave={handleMouseLeave}
              onMouseDown={handleMouseDown}
              onMouseUp={handleMouseUp}
              onTouchStart={() => startScrolling("left")}
              onTouchEnd={stopScrolling}
              onTouchCancel={stopScrolling}
              style={{ 
                ...buttonBaseStyle, 
                left: "10px",
                opacity: canScrollLeft ? 1 : 0,
                visibility: canScrollLeft ? "visible" : "hidden",
                pointerEvents: canScrollLeft ? "auto" : "none"
              }}
              aria-label="Scroll left"
            >
              <ChevronLeft size={20} color="currentColor" />
            </button>
            
            <div 
              ref={scrollRef} 
              className={`home-scroll-carousel ${isTwoRows ? 'is-expanded' : ''}`}
              style={{ 
                display: isTwoRows ? "grid" : "flex", 
                gridTemplateRows: isTwoRows ? "repeat(2, auto)" : undefined,
                gridAutoFlow: isTwoRows ? "column" : undefined,
                gridAutoColumns: isTwoRows ? "max-content" : undefined,
                gap: "1.25rem", 
                overflowX: "auto", 
                scrollbarWidth: "none", 
                msOverflowStyle: "none", 
                paddingTop: "8px", 
                paddingBottom: "1.5rem", 
                paddingLeft: "60px", 
                paddingRight: "60px",
                WebkitMaskImage: getMaskImage(),
                maskImage: getMaskImage()
              }}
            >
              {children}
            </div>

            {/* Left fade click-blocking zone */}
            {canScrollLeft && (
              <div 
                className="scroll-fade-zone scroll-fade-zone-left"
                style={{
                  position: "absolute",
                  left: 0,
                  top: title ? "3rem" : 0,
                  bottom: 0,
                  width: "75px",
                  zIndex: 8,
                  pointerEvents: "auto",
                  cursor: "default"
                }}
                onClick={(e) => e.stopPropagation()}
              />
            )}

            <button 
              type="button"
              className="scroll-nav-arrow scroll-nav-arrow-right"
              onClick={() => handleClick("right")}
              onMouseEnter={handleMouseEnter}
              onMouseLeave={handleMouseLeave}
              onMouseDown={handleMouseDownRight}
              onMouseUp={handleMouseUp}
              onTouchStart={() => startScrolling("right")}
              onTouchEnd={stopScrolling}
              onTouchCancel={stopScrolling}
              style={{ 
                ...buttonBaseStyle, 
                right: "10px",
                opacity: canScrollRight ? 1 : 0,
                visibility: canScrollRight ? "visible" : "hidden",
                pointerEvents: canScrollRight ? "auto" : "none"
              }}
              aria-label="Scroll right"
            >
              <ChevronRight size={20} color="currentColor" />
            </button>

            {/* Right fade click-blocking zone */}
            {canScrollRight && (
              <div 
                className="scroll-fade-zone scroll-fade-zone-right"
                style={{
                  position: "absolute",
                  right: 0,
                  top: title ? "3rem" : 0,
                  bottom: 0,
                  width: "75px",
                  zIndex: 8,
                  pointerEvents: "auto",
                  cursor: "default"
                }}
                onClick={(e) => e.stopPropagation()}
              />
            )}
          </>
        );
      })()}
    </div>
  );
};
