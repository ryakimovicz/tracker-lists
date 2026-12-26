import React, { useEffect, useRef } from 'react';
import ReactDOM from 'react-dom';
import { AlertTriangle, Smartphone, Gamepad2, CheckCircle2 } from 'lucide-react';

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
  | 'ahh';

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

    const w = (canvas.width = window.innerWidth);
    const h = (canvas.height = window.innerHeight);
    const fontSize = 16;
    const cols = Math.ceil(w / fontSize);
    const drops = Array.from({ length: cols }, () => Math.floor(Math.random() * -20));
    const chars = 'アイウエオカキクケコサシスセソタチツテトナニヌネノ01PATHD9876543210';

    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, w, h);

    let rafId = 0;
    let lastDraw = 0;
    const start = performance.now();
    const duration = 4200;

    const tick = (now: number) => {
      const elapsed = now - start;
      if (elapsed >= duration) {
        onDoneRef.current();
        return;
      }

      if (now - lastDraw >= 42) {
        lastDraw = now;
        ctx.fillStyle = 'rgba(0, 0, 0, 0.14)';
        ctx.fillRect(0, 0, w, h);
        ctx.font = `bold ${fontSize}px monospace`;

        for (let i = 0; i < drops.length; i++) {
          const text = chars[Math.floor(Math.random() * chars.length)];
          const x = i * fontSize;
          const y = drops[i] * fontSize;

          // Bright white-green head, classic Matrix green body
          ctx.fillStyle = Math.random() > 0.85 ? '#d9ffe6' : '#00ff41';
          ctx.fillText(text, x, y);

          if (y > h && Math.random() > 0.96) {
            drops[i] = 0;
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
        inset: 0,
        width: '100vw',
        height: '100vh',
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
  variant: 'dad' | 'php' | 'app' | 'add';
}

export const EasterToast: React.FC<EasterToastProps> = ({ message, variant }) => {
  const palette =
    variant === 'php'
      ? { bg: '#2a1215', border: '#ef4444', color: '#fecaca', icon: <AlertTriangle size={16} color="#f87171" /> }
      : variant === 'app'
      ? { bg: '#0f1f38', border: '#38bdf8', color: '#e0f2fe', icon: <Smartphone size={16} color="#38bdf8" /> }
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
