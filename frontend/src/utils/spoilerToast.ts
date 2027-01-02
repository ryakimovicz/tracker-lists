let activeTimer: number | null = null;
const TOAST_ID = 'pathd-spoiler-toast';

export function showSpoilerToast(enabled: boolean, language: string): void {
  if (typeof document === 'undefined') return;

  let el = document.getElementById(TOAST_ID);
  if (!el) {
    el = document.createElement('span');
    el.id = TOAST_ID;
    document.body.appendChild(el);
  }

  const isEs = language === 'es';
  const text = enabled
    ? (isEs ? 'Spoiler activado' : 'Spoiler enabled')
    : (isEs ? 'Spoiler desactivado' : 'Spoiler disabled');

  el.textContent = text;
  el.setAttribute('role', 'status');
  el.setAttribute('aria-live', 'polite');

  const isMobile = typeof window !== 'undefined' && window.innerWidth <= 768;
  const isLight = document.documentElement.getAttribute('data-theme') === 'light';

  Object.assign(el.style, {
    position: 'fixed',
    display: 'inline-block',
    width: 'auto',
    height: 'auto',
    right: 'auto',
    left: isMobile ? '50%' : 'calc(50% + 125px - var(--main-content-margin-right, 0px) / 2)',
    top: 'auto',
    bottom: isMobile ? 'calc(4.75rem + env(safe-area-inset-bottom, 0px))' : '1.5rem',
    transform: 'translateX(-50%) translateY(0)',
    zIndex: '100001',
    pointerEvents: 'none',
    maxWidth: 'calc(100vw - 2rem)',
    padding: isMobile ? '0.55rem 1.1rem' : '0.5rem 1rem',
    borderRadius: '999px',
    fontSize: isMobile ? '0.88rem' : '0.85rem',
    fontWeight: '600',
    lineHeight: '1.2',
    letterSpacing: '0.01em',
    whiteSpace: 'nowrap',
    background: isLight ? '#ffffff' : '#0f172a',
    color: enabled ? '#ef4444' : (isLight ? '#0f172a' : '#f8fafc'),
    border: enabled
      ? '1px solid rgba(239, 68, 68, 0.55)'
      : `1px solid ${isLight ? 'rgba(15, 23, 42, 0.14)' : 'rgba(255, 255, 255, 0.16)'}`,
    boxShadow: '0 8px 24px rgba(0, 0, 0, 0.4)',
    opacity: '1',
    transition: 'opacity 0.2s ease, transform 0.2s ease',
  });

  if (activeTimer !== null) {
    window.clearTimeout(activeTimer);
  }

  activeTimer = window.setTimeout(() => {
    const current = document.getElementById(TOAST_ID);
    if (current) {
      current.style.opacity = '0';
      current.style.transform = 'translateX(-50%) translateY(6px)';
    }
    activeTimer = null;
  }, 1800);
}
