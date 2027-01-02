let activeTimer: number | null = null;
const TOAST_ID = 'pathd-undo-toast';

export function dismissUndoToast(): void {
  if (typeof document === 'undefined') return;
  if (activeTimer !== null) {
    window.clearTimeout(activeTimer);
    activeTimer = null;
  }
  const el = document.getElementById(TOAST_ID);
  if (el) {
    el.style.opacity = '0';
    el.style.transform = 'translateX(-50%) translateY(8px)';
    window.setTimeout(() => {
      if (el.parentNode && el.style.opacity === '0') {
        el.parentNode.removeChild(el);
      }
    }, 220);
  }
}

export function showUndoToast(
  message: string,
  onUndo: () => void | Promise<void>,
  language = 'es'
): void {
  if (typeof document === 'undefined') return;

  if (activeTimer !== null) {
    window.clearTimeout(activeTimer);
    activeTimer = null;
  }

  let el = document.getElementById(TOAST_ID);
  if (!el) {
    el = document.createElement('span');
    el.id = TOAST_ID;
    document.body.appendChild(el);
  }

  const isMobile = typeof window !== 'undefined' && window.innerWidth <= 768;
  const isLight = document.documentElement.getAttribute('data-theme') === 'light';

  el.innerHTML = '';
  el.setAttribute('role', 'status');
  el.setAttribute('aria-live', 'polite');

  Object.assign(el.style, {
    position: 'fixed',
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: '0.85rem',
    width: 'auto',
    height: 'auto',
    right: 'auto',
    left: isMobile ? '50%' : 'calc(50% + 125px - var(--main-content-margin-right, 0px) / 2)',
    top: 'auto',
    bottom: isMobile ? 'calc(4.75rem + env(safe-area-inset-bottom, 0px))' : '1.5rem',
    transform: 'translateX(-50%) translateY(0)',
    zIndex: '100001',
    pointerEvents: 'auto',
    maxWidth: 'calc(100vw - 1.5rem)',
    padding: isMobile ? '0.55rem 0.65rem 0.55rem 1rem' : '0.55rem 0.7rem 0.55rem 1.05rem',
    borderRadius: '12px',
    fontSize: '0.86rem',
    fontWeight: '500',
    lineHeight: '1.25',
    background: isLight ? '#ffffff' : '#0f172a',
    color: isLight ? '#0f172a' : '#f8fafc',
    border: `1px solid ${isLight ? 'rgba(15, 23, 42, 0.14)' : 'rgba(255, 255, 255, 0.16)'}`,
    boxShadow: '0 10px 28px rgba(0, 0, 0, 0.42)',
    opacity: '1',
    transition: 'opacity 0.2s ease, transform 0.2s ease',
  });

  const msgSpan = document.createElement('span');
  msgSpan.textContent = message;
  msgSpan.style.overflow = 'hidden';
  msgSpan.style.textOverflow = 'ellipsis';
  msgSpan.style.whiteSpace = 'nowrap';
  el.appendChild(msgSpan);

  const undoBtn = document.createElement('button');
  undoBtn.type = 'button';
  undoBtn.textContent = language === 'es' ? 'Deshacer' : 'Undo';
  Object.assign(undoBtn.style, {
    background: 'var(--accent-primary, #f59e0b)',
    color: 'var(--accent-text, #0f172a)',
    border: 'none',
    borderRadius: '8px',
    padding: '0.32rem 0.7rem',
    fontSize: '0.8rem',
    fontWeight: '700',
    cursor: 'pointer',
    whiteSpace: 'nowrap',
    flexShrink: '0',
  });
  undoBtn.onclick = () => {
    dismissUndoToast();
    try {
      void onUndo();
    } catch {}
  };
  el.appendChild(undoBtn);

  activeTimer = window.setTimeout(() => {
    dismissUndoToast();
  }, 5000);
}
