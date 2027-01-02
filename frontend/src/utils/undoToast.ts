let activeTimer: number | null = null;
let activeKeydownHandler: ((e: KeyboardEvent) => void) | null = null;
const TOAST_ID = 'pathd-undo-toast';
const DURATION_MS = 5000;
const ERROR_DURATION_MS = 3500;

function clearActiveListeners(): void {
  if (activeTimer !== null) {
    window.clearTimeout(activeTimer);
    activeTimer = null;
  }
  if (activeKeydownHandler !== null && typeof window !== 'undefined') {
    window.removeEventListener('keydown', activeKeydownHandler);
    activeKeydownHandler = null;
  }
}

export function dismissUndoToast(): void {
  if (typeof document === 'undefined') return;
  clearActiveListeners();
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

function showUndoErrorToast(language = 'es'): void {
  if (typeof document === 'undefined') return;
  clearActiveListeners();

  let el = document.getElementById(TOAST_ID);
  if (!el) {
    el = document.createElement('span');
    el.id = TOAST_ID;
    document.body.appendChild(el);
  }

  const isMobile = typeof window !== 'undefined' && window.innerWidth <= 768;
  const isLight = document.documentElement.getAttribute('data-theme') === 'light';

  el.innerHTML = '';
  el.onmouseenter = null;
  el.onmouseleave = null;
  el.ontouchstart = null;
  el.ontouchmove = null;
  el.ontouchend = null;
  el.setAttribute('role', 'alert');
  el.setAttribute('aria-live', 'assertive');

  Object.assign(el.style, {
    position: 'fixed',
    overflow: 'hidden',
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '0.65rem',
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
    padding: '0.6rem 1rem',
    borderRadius: '12px',
    fontSize: '0.86rem',
    fontWeight: '600',
    lineHeight: '1.25',
    background: isLight ? '#fef2f2' : '#2a1215',
    color: '#ef4444',
    border: '1px solid rgba(239, 68, 68, 0.4)',
    boxShadow: '0 10px 28px rgba(0, 0, 0, 0.42)',
    opacity: '1',
    transition: 'opacity 0.2s ease, transform 0.2s ease',
  });

  const msgSpan = document.createElement('span');
  msgSpan.textContent = language === 'es' ? 'No se pudo deshacer' : 'Could not undo';
  el.appendChild(msgSpan);

  activeTimer = window.setTimeout(() => {
    dismissUndoToast();
  }, ERROR_DURATION_MS);
}

export function showUndoToast(
  message: string,
  onUndo: () => void | Promise<void>,
  language = 'es'
): void {
  if (typeof document === 'undefined') return;

  clearActiveListeners();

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
    overflow: 'hidden',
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
    padding: isMobile ? '0.55rem 0.65rem 0.68rem 1rem' : '0.55rem 0.7rem 0.68rem 1.05rem',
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
    touchAction: 'none',
  });

  const msgSpan = document.createElement('span');
  msgSpan.textContent = message;
  msgSpan.style.overflow = 'hidden';
  msgSpan.style.textOverflow = 'ellipsis';
  msgSpan.style.whiteSpace = 'nowrap';
  el.appendChild(msgSpan);

  const progressBar = document.createElement('div');
  Object.assign(progressBar.style, {
    position: 'absolute',
    left: '0',
    bottom: '0',
    height: '3px',
    width: '100%',
    background: 'var(--accent-primary, #f59e0b)',
    opacity: '0.85',
    pointerEvents: 'none',
  });
  el.appendChild(progressBar);

  let remainingMs = DURATION_MS;
  let startedAt = Date.now();
  let isPaused = false;
  let didTrigger = false;

  const startCountdown = () => {
    if (didTrigger) return;
    if (activeTimer !== null) {
      window.clearTimeout(activeTimer);
      activeTimer = null;
    }
    isPaused = false;
    startedAt = Date.now();
    progressBar.style.transition = `width ${remainingMs}ms linear`;
    progressBar.style.width = '0%';
    activeTimer = window.setTimeout(() => {
      dismissUndoToast();
    }, remainingMs);
  };

  const pauseCountdown = () => {
    if (isPaused || didTrigger) return;
    isPaused = true;
    if (activeTimer !== null) {
      window.clearTimeout(activeTimer);
      activeTimer = null;
    }
    remainingMs = Math.max(0, remainingMs - (Date.now() - startedAt));
    progressBar.style.transition = 'none';
    progressBar.style.width = `${(remainingMs / DURATION_MS) * 100}%`;
  };

  const triggerUndo = async () => {
    if (didTrigger) return;
    didTrigger = true;
    dismissUndoToast();
    try {
      await onUndo();
    } catch (err) {
      console.error('Undo action failed:', err);
      showUndoErrorToast(language);
    }
  };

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
    void triggerUndo();
  };
  el.appendChild(undoBtn);

  // Desktop hover pause
  el.onmouseenter = pauseCountdown;
  el.onmouseleave = () => {
    if (remainingMs > 0) startCountdown();
    else dismissUndoToast();
  };

  // Mobile horizontal swipe-to-dismiss
  let touchStartX = 0;
  let lastDx = 0;

  el.ontouchstart = (e: TouchEvent) => {
    if (!e.touches.length) return;
    touchStartX = e.touches[0].clientX;
    lastDx = 0;
    pauseCountdown();
  };

  el.ontouchmove = (e: TouchEvent) => {
    if (!e.touches.length) return;
    const dx = e.touches[0].clientX - touchStartX;
    lastDx = dx;
    el.style.transition = 'none';
    el.style.transform = `translateX(calc(-50% + ${dx}px)) translateY(0)`;
  };

  el.ontouchend = () => {
    if (Math.abs(lastDx) > 70) {
      dismissUndoToast();
      return;
    }
    el.style.transition = 'opacity 0.2s ease, transform 0.2s ease';
    el.style.transform = 'translateX(-50%) translateY(0)';
    if (remainingMs > 0) startCountdown();
    else dismissUndoToast();
  };

  // Desktop Ctrl+Z / Cmd+Z shortcut
  activeKeydownHandler = (e: KeyboardEvent) => {
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'z') {
      const active = document.activeElement as HTMLElement | null;
      const tag = active?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || active?.isContentEditable) {
        return;
      }
      e.preventDefault();
      void triggerUndo();
    }
  };
  window.addEventListener('keydown', activeKeydownHandler);

  // Start countdown & animate progress bar on next frame
  window.requestAnimationFrame(() => {
    window.requestAnimationFrame(() => {
      if (!isPaused && !didTrigger && document.getElementById(TOAST_ID) === el) {
        startCountdown();
      }
    });
  });
}
