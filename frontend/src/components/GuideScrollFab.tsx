import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowDown, ArrowUp } from 'lucide-react';

interface GuideScrollFabProps {
  language: string;
  sectionSelector?: string;
}

export const GuideScrollFab: React.FC<GuideScrollFabProps> = ({
  language,
  sectionSelector = '[data-guide-section="true"]',
}) => {
  const [visible, setVisible] = useState(false);
  const [isAtBottom, setIsAtBottom] = useState(false);
  const [isMobile, setIsMobile] = useState(() => (typeof window !== 'undefined' ? window.innerWidth <= 768 : false));
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const didLongPressRef = useRef(false);

  useEffect(() => {
    const updateScrollState = () => {
      const docHeight = document.documentElement.scrollHeight;
      const winHeight = window.innerHeight;
      const scrollY = window.scrollY;
      setVisible(docHeight > winHeight + 220);
      setIsAtBottom(winHeight + scrollY >= docHeight - 120);
      setIsMobile(window.innerWidth <= 768);
    };

    updateScrollState();
    window.addEventListener('scroll', updateScrollState, { passive: true });
    window.addEventListener('resize', updateScrollState);
    const interval = window.setInterval(updateScrollState, 1200);

    return () => {
      window.removeEventListener('scroll', updateScrollState);
      window.removeEventListener('resize', updateScrollState);
      window.clearInterval(interval);
      if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
    };
  }, []);

  if (!visible) return null;

  const clearLongPress = () => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  const handlePointerDown = () => {
    didLongPressRef.current = false;
    clearLongPress();
    if (isAtBottom) return;
    longPressTimerRef.current = setTimeout(() => {
      didLongPressRef.current = true;
      window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'smooth' });
    }, 380);
  };

  const handleClick = () => {
    if (didLongPressRef.current) {
      didLongPressRef.current = false;
      return;
    }
    if (isAtBottom) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    const sections = Array.from(document.querySelectorAll<HTMLElement>(sectionSelector));
    const nextSection = sections.find((el) => {
      const rect = el.getBoundingClientRect();
      return rect.height > 0 && rect.top > 95;
    });

    if (nextSection) {
      const rect = nextSection.getBoundingClientRect();
      const targetTop = Math.max(0, window.scrollY + rect.top - 78);
      window.scrollTo({ top: targetTop, behavior: 'smooth' });
    } else {
      window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'smooth' });
    }
  };

  const tooltip = isAtBottom
    ? (language === 'es' ? 'Ir arriba de todo' : 'Scroll to top')
    : (language === 'es' ? 'Siguiente sección (mantener para ir al final)' : 'Next section (hold to scroll to bottom)');

  return createPortal(
    <button
      type="button"
      className="guide-scroll-fab"
      onPointerDown={handlePointerDown}
      onPointerUp={clearLongPress}
      onPointerLeave={clearLongPress}
      onPointerCancel={clearLongPress}
      onContextMenu={(e) => e.preventDefault()}
      onClick={handleClick}
      title={tooltip}
      aria-label={tooltip}
      style={{
        position: 'fixed',
        right: isMobile ? '1rem' : '1.5rem',
        bottom: isMobile ? 'calc(74px + env(safe-area-inset-bottom, 0px))' : '1.5rem',
        zIndex: 900,
        width: 46,
        height: 46,
        padding: 0,
        borderRadius: '50%',
        border: '1px solid var(--accent-primary)',
        background: 'var(--bg-card-solid, #141926)',
        color: 'var(--accent-primary)',
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        cursor: 'pointer',
        boxShadow: '0 8px 24px rgba(0, 0, 0, 0.48)',
        transition: 'transform 0.15s ease, background 0.15s ease',
        touchAction: 'manipulation',
        userSelect: 'none',
      }}
    >
      {isAtBottom ? <ArrowUp size={20} /> : <ArrowDown size={20} />}
    </button>,
    document.body
  );
};
