import React, { useEffect, useRef } from 'react';
import ReactDOM from 'react-dom';
import { AlertTriangle, Smartphone, Gamepad2, CheckCircle2, Monitor, Globe, Hand } from 'lucide-react';

export type EasterEggId =
  | 'pat'
  | 'dad'
  | 'hat'
  | 'add'
  | 'haha'
  | 'tada'
  | 'aha'
  | 'php'
  | 'app'
  | 'data'
  | 'ahh'
  | 'adhd'
  | 'tdah'
  | 'hd'
  | 'http'
  | 'tap';

export function toggleRetro1995Mode(isEs = true): boolean {
  const enabled = document.documentElement.classList.toggle('easter-retro-1995');
  const existingBar = document.getElementById('easter-retro-1995-bar');
  if (enabled) {
    if (!existingBar) {
      const bar = document.createElement('div');
      bar.id = 'easter-retro-1995-bar';
      bar.innerHTML = isEs
        ? '<span class="retro-counter">Visitante Nº <b>001995</b></span><button type="button" id="retro-exit-btn">Volver al presente</button>'
        : '<span class="retro-counter">Visitor #<b>001995</b></span><button type="button" id="retro-exit-btn">Back to the present</button>';
      document.body.appendChild(bar);
      bar.querySelector('#retro-exit-btn')?.addEventListener('click', () => {
        toggleRetro1995Mode(isEs);
      });
    }
  } else if (existingBar) {
    existingBar.remove();
  }
  return enabled;
}

export function toggleLowResMode(isEs = true): boolean {
  if (!document.getElementById('easter-pixelate-svg')) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.id = 'easter-pixelate-svg';
    svg.setAttribute('width', '0');
    svg.setAttribute('height', '0');
    svg.style.position = 'fixed';
    svg.style.pointerEvents = 'none';
    svg.style.width = '0';
    svg.style.height = '0';
    svg.innerHTML = `
      <defs>
        <filter id="easter-pixelate-filter" x="0" y="0" width="100%" height="100%">
          <feFlood x="0" y="0" height="1" width="1" />
          <feComposite width="2" height="2" />
          <feTile result="a" />
          <feComposite in="SourceGraphic" in2="a" operator="in" />
          <feMorphology operator="dilate" radius="1" />
        </filter>
      </defs>
    `;
    document.body.appendChild(svg);
  }
  const enabled = document.documentElement.classList.toggle('easter-low-res');
  const existingPill = document.getElementById('easter-lowres-indicator');
  if (enabled) {
    if (!existingPill) {
      const pill = document.createElement('button');
      pill.id = 'easter-lowres-indicator';
      pill.type = 'button';
      pill.className = 'easter-lowres-pill';
      pill.innerHTML = isEs
        ? '<span class="easter-lowres-badge">144p</span><span>Toca <strong>H-D</strong> o aquí para volver a HD</span>'
        : '<span class="easter-lowres-badge">144p</span><span>Click <strong>H-D</strong> again or click here for HD</span>';
      pill.addEventListener('click', () => {
        toggleLowResMode(isEs);
      });
      document.body.appendChild(pill);
    }
  } else if (existingPill) {
    existingPill.remove();
  }
  return enabled;
}

let activeAdhdCleanup: (() => void) | null = null;

export function triggerAdhdScatter(): () => void {
  if (activeAdhdCleanup) {
    activeAdhdCleanup();
    activeAdhdCleanup = null;
  }

  const root = document.querySelector<HTMLElement>('main.main-content');
  if (!root) {
    return () => {};
  }

  const cardSelector = '.activity-card, .social-feed-card, .guide-explore-card, .glass-card, .shelf-list-item-row, .guide-card, .social-activity-card';
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const selected: HTMLElement[] = [];
  const hiddenSlides: { el: HTMLElement; opacity: string; opacityP: string }[] = [];

  const walk = (el: HTMLElement) => {
    if (selected.length >= 220) return;
    if (el.classList.contains('brand-logo-text') || el.closest('.brand-logo-text')) return;
    if (el.style.display === 'none' || el.style.visibility === 'hidden') return;
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    if (el.classList.contains('swipe-pager-slide') && (rect.right <= 2 || rect.left >= vw - 2)) {
      hiddenSlides.push({
        el,
        opacity: el.style.getPropertyValue('opacity'),
        opacityP: el.style.getPropertyPriority('opacity'),
      });
      el.style.setProperty('opacity', '0', 'important');
      return;
    }

    const hasNestedCard = Boolean(el.querySelector(cardSelector));
    const posterCount = el.querySelectorAll('img, .media-poster-placeholder').length;
    const isCard =
      (el.matches('.activity-card, .social-feed-card, .guide-explore-card, .shelf-list-item-row, .guide-card, .social-activity-card') && !hasNestedCard) ||
      (el.matches('.glass-card, article') && !hasNestedCard && posterCount <= 1 && rect.height <= vh * 0.65);
    const isMediaTile =
      posterCount === 1 &&
      rect.width >= 60 &&
      rect.width <= Math.min(360, window.innerWidth * 0.92) &&
      rect.height >= 70 &&
      rect.height <= 460 &&
      !hasNestedCard;
    const isControlOrHeading = el.matches('h1, h2, h3, button, input, select, textarea, [role="tab"], [class*="-tab-item"]');

    if (isCard || isMediaTile || isControlOrHeading) {
      if (rect.right > -40 && rect.left < vw + 80) {
        selected.push(el);
      }
      return;
    }

    for (const child of Array.from(el.children)) {
      if (child instanceof HTMLElement) {
        walk(child);
      }
      if (selected.length >= 220) return;
    }
  };

  for (const child of Array.from(root.children)) {
    if (child instanceof HTMLElement) {
      walk(child);
    }
    if (selected.length >= 220) break;
  }

  const restoreProp = (el: HTMLElement, prop: string, val: string, priority: string) => {
    if (val) {
      el.style.setProperty(prop, val, priority);
    } else {
      el.style.removeProperty(prop);
    }
  };

  // Temporarily unclip ancestors up to root so tabs/carousels/panels never clip moving items
  const ancestorSet = new Set<HTMLElement>();
  for (const el of selected) {
    let parent = el.parentElement;
    while (parent && parent !== root && parent !== document.body) {
      ancestorSet.add(parent);
      parent = parent.parentElement;
    }
  }
  ancestorSet.add(root);
  const isScrollContainer = (el: HTMLElement) => {
    if (el.classList.contains('swipe-pager-container')) return true;
    if (el.scrollTop > 0 || el.scrollLeft > 0) return true;
    const oy = getComputedStyle(el).overflowY;
    return (oy === 'auto' || oy === 'scroll') && el.scrollHeight > el.clientHeight + 2;
  };
  const savedAncestors = Array.from(ancestorSet)
    .filter((el) => !isScrollContainer(el))
    .map((el) => ({
      el,
      overflow: el.style.getPropertyValue('overflow'),
      overflowP: el.style.getPropertyPriority('overflow'),
      overflowX: el.style.getPropertyValue('overflow-x'),
      overflowXP: el.style.getPropertyPriority('overflow-x'),
      overflowY: el.style.getPropertyValue('overflow-y'),
      overflowYP: el.style.getPropertyPriority('overflow-y'),
    }));
  for (const a of savedAncestors) {
    a.el.style.setProperty('overflow', 'visible', 'important');
    a.el.style.setProperty('overflow-x', 'visible', 'important');
    a.el.style.setProperty('overflow-y', 'visible', 'important');
  }

  const saved = selected.map((el) => {
    const r = el.getBoundingClientRect();
    return {
      el,
      originX: r.left + r.width / 2,
      originY: r.top + r.height / 2,
      transform: el.style.getPropertyValue('transform'),
      transformP: el.style.getPropertyPriority('transform'),
      transition: el.style.getPropertyValue('transition'),
      transitionP: el.style.getPropertyPriority('transition'),
      willChange: el.style.getPropertyValue('will-change'),
      willChangeP: el.style.getPropertyPriority('will-change'),
    };
  });
  const prevHtmlOverflowX = document.documentElement.style.getPropertyValue('overflow-x');
  const prevHtmlOverflowXP = document.documentElement.style.getPropertyPriority('overflow-x');
  const prevBodyOverflowX = document.body.style.getPropertyValue('overflow-x');
  const prevBodyOverflowXP = document.body.style.getPropertyPriority('overflow-x');
  document.documentElement.style.setProperty('overflow-x', 'clip', 'important');
  document.body.style.setProperty('overflow-x', 'clip', 'important');

  const tempStyle = document.createElement('style');
  tempStyle.id = 'easter-adhd-style';
  tempStyle.textContent = `
    .explore-sticky-header-wrapper,
    .home-tabs-container,
    .social-tabs-container,
    .profile-sticky-header-wrapper {
      background: transparent !important;
      z-index: auto !important;
    }
    main.main-content * {
      mask-image: none !important;
      -webkit-mask-image: none !important;
      clip-path: none !important;
    }
  `;
  document.head.appendChild(tempStyle);

  const applyRandomHop = () => {
    for (let i = 0; i < saved.length; i++) {
      const item = saved[i];
      let dx = 0;
      let dy = 0;

      if (saved.length > 1 && Math.random() < 0.65) {
        const nearby = saved.filter(
          (other, idx) => idx !== i && Math.abs(other.originY - item.originY) <= 500
        );
        if (nearby.length > 0) {
          const partner = nearby[Math.floor(Math.random() * nearby.length)];
          const jitterX = Math.round((Math.random() * 2 - 1) * 32);
          const jitterY = Math.round((Math.random() * 2 - 1) * 24);
          dx = Math.round(partner.originX - item.originX + jitterX);
          dy = Math.round(partner.originY - item.originY + jitterY);
        } else {
          dx = Math.round((Math.random() * 2 - 1) * 140);
          dy = Math.round((Math.random() * 2 - 1) * 100);
        }
      } else {
        dx = Math.round((Math.random() * 2 - 1) * 140);
        dy = Math.round((Math.random() * 2 - 1) * 100);
      }

      const rot = (Math.random() * 2 - 1) * 20;
      const sc = 0.9 + Math.random() * 0.2;
      const dur = 300 + Math.round(Math.random() * 160);
      item.el.style.setProperty('transition', `transform ${dur}ms cubic-bezier(0.34, 1.56, 0.64, 1)`, 'important');
      item.el.style.setProperty('transform', `translate(${dx}px, ${dy}px) rotate(${rot.toFixed(1)}deg) scale(${sc.toFixed(2)})`, 'important');
    }
  };

  const restoreSmooth = () => {
    for (const item of saved) {
      item.el.style.setProperty('transition', 'transform 0.6s cubic-bezier(0.22, 1, 0.36, 1)', 'important');
      item.el.style.setProperty('transform', item.transform || 'none', 'important');
    }
  };

  const restoreImmediate = () => {
    for (const item of saved) {
      restoreProp(item.el, 'transform', item.transform, item.transformP);
      restoreProp(item.el, 'transition', item.transition, item.transitionP);
      restoreProp(item.el, 'will-change', item.willChange, item.willChangeP);
    }
    for (const a of savedAncestors) {
      restoreProp(a.el, 'overflow', a.overflow, a.overflowP);
      restoreProp(a.el, 'overflow-x', a.overflowX, a.overflowXP);
      restoreProp(a.el, 'overflow-y', a.overflowY, a.overflowYP);
    }
    for (const s of hiddenSlides) {
      restoreProp(s.el, 'opacity', s.opacity, s.opacityP);
    }
    tempStyle.remove();
    restoreProp(document.documentElement, 'overflow-x', prevHtmlOverflowX, prevHtmlOverflowXP);
    restoreProp(document.body, 'overflow-x', prevBodyOverflowX, prevBodyOverflowXP);
  };

  const timers: ReturnType<typeof setTimeout>[] = [];
  applyRandomHop();
  for (let hop = 1; hop < 7; hop++) {
    timers.push(setTimeout(applyRandomHop, hop * 420));
  }
  timers.push(setTimeout(restoreSmooth, 3200));
  timers.push(setTimeout(() => {
    restoreImmediate();
    activeAdhdCleanup = null;
  }, 3850));

  const cleanup = () => {
    timers.forEach((t) => clearTimeout(t));
    restoreImmediate();
  };
  activeAdhdCleanup = cleanup;
  return cleanup;
}

interface ConfettiOverlayProps {
  origin: { x: number; y: number };
  onDone: () => void;
}

export const ConfettiOverlay: React.FC<ConfettiOverlayProps> = ({ origin, onDone }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const resize = () => {
      canvas.width = window.innerWidth * dpr;
      canvas.height = window.innerHeight * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();

    const colors = ['#4ade80', '#60a5fa', '#c084fc', '#f87171', '#ff8833', '#facc15', '#2dd4bf', '#f472b6'];
    const particles = Array.from({ length: 110 }, () => {
      const angle = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 1.45;
      const speed = 5 + Math.random() * 14;
      return {
        x: origin.x + (Math.random() - 0.5) * 30,
        y: origin.y + (Math.random() - 0.5) * 14,
        vx: Math.cos(angle) * speed + (Math.random() - 0.25) * 4,
        vy: Math.sin(angle) * speed - Math.random() * 3,
        w: 6 + Math.random() * 6,
        h: 4 + Math.random() * 4,
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 0.28,
        color: colors[Math.floor(Math.random() * colors.length)],
        life: 1,
      };
    });

    let rafId = 0;
    const start = performance.now();
    const duration = 3200;

    const tick = (now: number) => {
      const elapsed = now - start;
      ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);

      let alive = false;
      for (const p of particles) {
        p.vy += 0.28; // gravity
        p.vx *= 0.992;
        p.x += p.vx;
        p.y += p.vy;
        p.rot += p.vrot;
        if (elapsed > duration - 700) {
          p.life = Math.max(0, 1 - (elapsed - (duration - 700)) / 700);
        }
        if (p.y < window.innerHeight + 30 && p.life > 0.01) {
          alive = true;
          ctx.save();
          ctx.globalAlpha = p.life;
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          ctx.fillStyle = p.color;
          ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
          ctx.restore();
        }
      }

      if (alive && elapsed < duration) {
        rafId = requestAnimationFrame(tick);
      } else {
        onDoneRef.current();
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [origin.x, origin.y]);

  return ReactDOM.createPortal(
    <canvas
      ref={canvasRef}
      style={{
        position: 'fixed',
        inset: 0,
        width: '100vw',
        height: '100vh',
        pointerEvents: 'none',
        zIndex: 10000,
      }}
    />,
    document.body
  );
};

interface MatrixOverlayProps {
  onDone: () => void;
}

export const MatrixOverlay: React.FC<MatrixOverlayProps> = ({ onDone }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const rect = canvas.getBoundingClientRect();
    const w = (canvas.width = Math.max(1, Math.round(rect.width || window.innerWidth)));
    const h = (canvas.height = Math.max(1, Math.round(rect.height || window.innerHeight)));
    const fontSize = 16;
    const cols = Math.ceil(w / fontSize);
    const maxStartDelay = 14;
    const drops = Array.from({ length: cols }, () => Math.floor(Math.random() * -maxStartDelay));
    const chars = 'アイウエオカキクケコサシスセソタチツテトナニヌネノ01PATHD9876543210';

    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, w, h);

    let rafId = 0;
    let lastDraw = 0;
    const stepMs = 32;
    const rows = Math.ceil(h / fontSize);
    const fadeTailSteps = 16;
    const duration = Math.ceil(((rows + maxStartDelay + fadeTailSteps) * stepMs) / 0.88);
    canvas.style.animationDuration = `${duration}ms`;
    const start = performance.now();

    const tick = (now: number) => {
      const elapsed = now - start;
      if (elapsed >= duration) {
        onDoneRef.current();
        return;
      }

      if (now - lastDraw >= stepMs) {
        lastDraw = now;
        ctx.fillStyle = 'rgba(0, 0, 0, 0.14)';
        ctx.fillRect(0, 0, w, h);
        ctx.font = `bold ${fontSize}px monospace`;

        for (let i = 0; i < drops.length; i++) {
          const text = chars[Math.floor(Math.random() * chars.length)];
          const x = i * fontSize;
          const y = drops[i] * fontSize;

          if (y >= 0 && y <= h + fontSize) {
            // Bright white-green head, classic Matrix green body
            ctx.fillStyle = Math.random() > 0.85 ? '#d9ffe6' : '#00ff41';
            ctx.fillText(text, x, y);
          }

          drops[i]++;
        }
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, []);

  return ReactDOM.createPortal(
    <canvas
      ref={canvasRef}
      className="easter-matrix-canvas"
      style={{
        position: 'fixed',
        background: '#000000',
        pointerEvents: 'none',
        zIndex: 10000,
      }}
    />,
    document.body
  );
};

interface TakeOnMeFilterProps {
  onDismiss: () => void;
}

export const TakeOnMeFilter: React.FC<TakeOnMeFilterProps> = ({ onDismiss }) => {
  const onDismissRef = useRef(onDismiss);
  onDismissRef.current = onDismiss;

  useEffect(() => {
    document.documentElement.classList.add('easter-take-on-me');
    const timer = setTimeout(() => {
      document.documentElement.classList.remove('easter-take-on-me');
      onDismissRef.current();
    }, 6200);
    return () => {
      clearTimeout(timer);
      document.documentElement.classList.remove('easter-take-on-me');
    };
  }, []);

  return ReactDOM.createPortal(
    <svg width="0" height="0" style={{ position: 'fixed', pointerEvents: 'none' }} aria-hidden="true">
      <defs>
        {/* Light mode: dark graphite strokes on light paper */}
        <filter id="pathd-pencil-sketch-light" colorInterpolationFilters="sRGB">
          <feColorMatrix type="saturate" values="0" result="gray" />
          <feConvolveMatrix
            in="gray"
            order="3"
            kernelMatrix="-1 -1 -1 -1 8.8 -1 -1 -1 -1"
            preserveAlpha="true"
            result="edges"
          />
          <feComponentTransfer in="edges" result="inverted">
            <feFuncR type="table" tableValues="1 0.12" />
            <feFuncG type="table" tableValues="1 0.12" />
            <feFuncB type="table" tableValues="1 0.12" />
          </feComponentTransfer>
          <feTurbulence type="fractalNoise" baseFrequency="0.045" numOctaves="2" result="noise" />
          <feDisplacementMap in="inverted" in2="noise" scale="1.6" xChannelSelector="R" yChannelSelector="G" />
        </filter>

        {/* Dark mode: light chalk/pencil strokes on dark paper */}
        <filter id="pathd-pencil-sketch-dark" colorInterpolationFilters="sRGB">
          <feColorMatrix type="saturate" values="0" result="gray" />
          <feConvolveMatrix
            in="gray"
            order="3"
            kernelMatrix="-1 -1 -1 -1 8.8 -1 -1 -1 -1"
            preserveAlpha="true"
            result="edges"
          />
          <feComponentTransfer in="edges" result="chalk">
            <feFuncR type="table" tableValues="0.07 0.96" />
            <feFuncG type="table" tableValues="0.07 0.96" />
            <feFuncB type="table" tableValues="0.08 0.96" />
          </feComponentTransfer>
          <feTurbulence type="fractalNoise" baseFrequency="0.045" numOctaves="2" result="noise" />
          <feDisplacementMap in="chalk" in2="noise" scale="1.6" xChannelSelector="R" yChannelSelector="G" />
        </filter>
      </defs>
    </svg>,
    document.body
  );
};

interface EasterToastProps {
  message: string;
  variant: 'dad' | 'php' | 'app' | 'add' | 'hd' | 'http' | 'http-exit' | 'tap';
}

export const EasterToast: React.FC<EasterToastProps> = ({ message, variant }) => {
  const palette =
    variant === 'php'
      ? { bg: '#2a1215', border: '#ef4444', color: '#fecaca', icon: <AlertTriangle size={16} color="#f87171" /> }
      : variant === 'app'
      ? { bg: '#0f1f38', border: '#38bdf8', color: '#e0f2fe', icon: <Smartphone size={16} color="#38bdf8" /> }
      : variant === 'hd'
      ? { bg: '#0f172a', border: '#38bdf8', color: '#e0f2fe', icon: <Monitor size={16} color="#38bdf8" /> }
      : variant === 'http'
      ? { bg: '#c0c0c0', border: '#000000', color: '#000000', icon: <Globe size={16} color="#000080" /> }
      : variant === 'http-exit'
      ? { bg: '#0f172a', border: '#38bdf8', color: '#e0f2fe', icon: <Globe size={16} color="#38bdf8" /> }
      : variant === 'tap'
      ? { bg: '#1f1b2e', border: '#a855f7', color: '#f3e8ff', icon: <Hand size={16} color="#c084fc" /> }
      : variant === 'add'
      ? { bg: '#0f2922', border: '#10b981', color: '#d1fae5', icon: <CheckCircle2 size={16} color="#34d399" /> }
      : { bg: '#1e1b2e', border: '#f59e0b', color: '#fef3c7', icon: <Gamepad2 size={16} color="#fbbf24" /> };

  return ReactDOM.createPortal(
    <div
      className="easter-floating-toast"
      style={{
        position: 'fixed',
        top: '1.25rem',
        left: '50%',
        transform: 'translateX(-50%)',
        zIndex: 10001,
        background: palette.bg,
        border: `1.5px solid ${palette.border}`,
        color: palette.color,
        padding: '0.65rem 1.15rem',
        borderRadius: '12px',
        fontSize: '0.88rem',
        fontWeight: 700,
        boxShadow: '0 14px 32px rgba(0,0,0,0.45)',
        display: 'inline-flex',
        alignItems: 'center',
        gap: '0.55rem',
        maxWidth: 'calc(100vw - 2rem)',
        textAlign: 'center',
        pointerEvents: 'none',
      }}
    >
      <span style={{ display: 'inline-flex', alignItems: 'center', flexShrink: 0 }}>{palette.icon}</span>
      <span>{message}</span>
    </div>,
    document.body
  );
};

interface ComicBubbleProps {
  text: string;
  anchor: { x: number; y: number };
}

export const ComicAhhBubble: React.FC<ComicBubbleProps> = ({ text, anchor }) => {
  const left = Math.min(window.innerWidth - 150, Math.max(16, anchor.x + 28));
  const top = Math.max(12, anchor.y - 10);

  return ReactDOM.createPortal(
    <div
      className="easter-comic-bubble"
      style={{
        position: 'fixed',
        left: `${left}px`,
        top: `${top}px`,
        zIndex: 10001,
        pointerEvents: 'none',
      }}
    >
      <svg width="142" height="96" viewBox="0 0 142 96" style={{ overflow: 'visible', filter: 'drop-shadow(4px 4px 0 #090d16)' }}>
        <polygon
          points="71,3 84,21 108,8 106,29 135,24 118,45 140,59 114,66 125,88 96,76 86,94 69,78 49,93 48,74 18,84 31,63 5,55 27,42 12,21 41,28 45,6 62,22"
          fill="#facc15"
          stroke="#090d16"
          strokeWidth="3.5"
          strokeLinejoin="miter"
        />
        <text
          x="72"
          y="56"
          textAnchor="middle"
          fill="#dc2626"
          stroke="#090d16"
          strokeWidth="4.5"
          paintOrder="stroke"
          style={{
            fontFamily: 'Impact, "Arial Black", sans-serif',
            fontSize: '25px',
            fontWeight: 900,
            letterSpacing: '1px',
          }}
        >
          {text}
        </text>
      </svg>
    </div>,
    document.body
  );
};
