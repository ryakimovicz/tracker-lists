import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Hand } from 'lucide-react';
import { useTranslation } from '../context/LanguageContext';
import { useAuth } from '../context/AuthContext';
import { apiClient } from '../api/client';
import { updateCachedShelfItem } from '../utils/shelfCache';
import {
  ConfettiOverlay,
  MatrixOverlay,
  TakeOnMeFilter,
  EasterToast,
  ComicAhhBubble,
  triggerAdhdScatter,
  toggleLowResMode,
  toggleRetro1995Mode,
  type EasterEggId,
} from './BrandLogoEasterEggs';

interface LetterConfig {
  char: string;
  colorVar: string;
  glow: string;
}

const LETTERS: LetterConfig[] = [
  { char: 'P', colorVar: 'var(--color-movie)', glow: 'rgba(74, 222, 128, 0.65)' },
  { char: 'a', colorVar: 'var(--color-manga)', glow: 'rgba(96, 165, 250, 0.65)' },
  { char: 't', colorVar: 'var(--color-game)', glow: 'rgba(192, 132, 252, 0.65)' },
  { char: 'h', colorVar: 'var(--color-comic)', glow: 'rgba(248, 113, 113, 0.65)' },
  { char: 'd', colorVar: 'var(--color-anime)', glow: 'rgba(255, 136, 51, 0.65)' },
];

// Ordered from longest to shortest so 4-letter sequences (e.g. "haha") win over 3-letter suffixes ("aha")
const EASTER_SEQUENCES: EasterEggId[] = [
  'haha',
  'tada',
  'data',
  'adhd',
  'tdah',
  'http',
  'pat',
  'tap',
  'dad',
  'hat',
  'add',
  'aha',
  'php',
  'app',
  'ahh',
  'hd',
];

interface BrandLogoProps {
  fontSize?: string;
  disableLink?: boolean;
  enableEasterEggs?: boolean;
}

// Active every year from Dec 8 00:00 through Jan 6 23:59:59 (local device time)
function isChristmasSeason(now: Date = new Date()): boolean {
  const month = now.getMonth(); // 0 = Jan, 11 = Dec
  const day = now.getDate();
  return (month === 11 && day >= 8) || (month === 0 && day <= 6);
}

// Active every year on January 1st (local device time)
function isNewYearsDay(now: Date = new Date()): boolean {
  return now.getMonth() === 0 && now.getDate() === 1;
}

export const BrandLogo: React.FC<BrandLogoProps> = ({
  fontSize = '2.15rem',
  disableLink = false,
  enableEasterEggs = false,
}) => {
  const { language } = useTranslation();
  const { user } = useAuth();
  const location = useLocation();
  const isEs = language === 'es';

  // activeLetter is the letter currently highlighted by wave or hover (-1 when in idle state)
  const [activeLetter, setActiveLetter] = useState<number>(-1);
  const [clickedLetter, setClickedLetter] = useState<number>(-1);
  const clickedLetterTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isHoveredRef = useRef(false);
  const lastHoveredIndexRef = useRef<number>(4);
  const timeoutsRef = useRef<ReturnType<typeof setTimeout>[]>([]);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const logoWrapRef = useRef<HTMLSpanElement>(null);

  // Sliding window buffer (last 4 letters)
  const bufferRef = useRef<string>('');
  const bufferResetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const eggTimersRef = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const reportedEggsRef = useRef<Set<string>>(new Set());

  const recordEasterEgg = useCallback((id: EasterEggId) => {
    if (!user) return;
    const canonical = id === 'tdah' ? 'adhd' : id;
    if (reportedEggsRef.current.has(canonical)) return;
    reportedEggsRef.current.add(canonical);
    apiClient.post(`/users/me/easter-eggs/${canonical}`)
      .then(() => {
        window.dispatchEvent(new CustomEvent('easter-egg-discovered', { detail: { eggId: canonical } }));
      })
      .catch(() => {
        reportedEggsRef.current.delete(canonical);
      });
  }, [user]);

  // Easter egg active states
  const [patKey, setPatKey] = useState<number>(0);
  const [showPat, setShowPat] = useState<boolean>(false);
  const [showTap, setShowTap] = useState<boolean>(false);
  const [showHat, setShowHat] = useState<boolean>(false);
  const [showHaha, setShowHaha] = useState<boolean>(false);
  const [hahaKey, setHahaKey] = useState<number>(0);
  const [confettiOrigin, setConfettiOrigin] = useState<{ x: number; y: number } | null>(null);
  const [showTakeOnMe, setShowTakeOnMe] = useState<boolean>(false);
  const [showMatrix, setShowMatrix] = useState<boolean>(false);
  const [toastState, setToastState] = useState<{ variant: 'dad' | 'php' | 'app' | 'add' | 'hd' | 'http' | 'http-exit' | 'tap'; message: string; key: number } | null>(null);
  const [comicAnchor, setComicAnchor] = useState<{ x: number; y: number; key: number } | null>(null);

  const clearAllTimeouts = () => {
    timeoutsRef.current.forEach((t) => clearTimeout(t));
    timeoutsRef.current = [];
  };

  const scheduleEggTimer = useCallback((id: string, fn: () => void, ms: number) => {
    if (eggTimersRef.current[id]) clearTimeout(eggTimersRef.current[id]);
    eggTimersRef.current[id] = setTimeout(() => {
      delete eggTimersRef.current[id];
      fn();
    }, ms);
  }, []);

  const triggerEasterEgg = useCallback((id: EasterEggId) => {
    const rect = logoWrapRef.current?.getBoundingClientRect();
    const center = rect
      ? { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
      : { x: 100, y: 40 };

    if (id === 'adhd') {
      if (!isEs) recordEasterEgg(id);
    } else if (id === 'tdah') {
      if (isEs) recordEasterEgg(id);
    } else {
      recordEasterEgg(id);
    }

    switch (id) {
      case 'pat':
        setShowPat(true);
        setPatKey((k) => k + 1);
        scheduleEggTimer('pat', () => setShowPat(false), 2250);
        break;
      case 'dad':
        setToastState({ variant: 'dad', message: 'Are you winning, son?', key: Date.now() });
        scheduleEggTimer('toast', () => setToastState(null), 3400);
        break;
      case 'hat':
        setShowHat((prev) => {
          const next = !prev;
          if (next) {
            scheduleEggTimer('hat', () => setShowHat(false), 8000);
          } else if (eggTimersRef.current['hat']) {
            clearTimeout(eggTimersRef.current['hat']);
          }
          return next;
        });
        break;
      case 'add':
        if (!user) {
          setToastState({
            variant: 'add',
            message: isEs
              ? 'Inicia sesión para agregar Pathd a tu estantería'
              : 'Sign in to add Pathd to your shelf',
            key: Date.now(),
          });
          scheduleEggTimer('toast', () => setToastState(null), 3400);
          break;
        }
        apiClient.get('/library/lookup', {
          params: { item_type: 'app', external_id: 'pathd' },
        }).then((lookupRes) => {
          if (lookupRes.data?.item?.id) {
            setToastState({
              variant: 'add',
              message: isEs
                ? 'Pathd ya está en tu estantería'
                : 'Pathd is already on your shelf',
              key: Date.now(),
            });
            scheduleEggTimer('toast', () => setToastState(null), 3400);
            return;
          }
          return apiClient.post('/library/', {
            item_type: 'app',
            external_id: 'pathd',
            title: 'Pathd',
            image_url: '/pathd-poster.svg',
            status: 'watching',
          }).then((res) => {
            if (res.data) {
              updateCachedShelfItem(res.data);
            }
            setToastState({
              variant: 'add',
              message: isEs
                ? '¡Pathd agregado a tu estantería!'
                : 'Pathd added to your shelf!',
              key: Date.now(),
            });
            scheduleEggTimer('toast', () => setToastState(null), 3600);
            window.dispatchEvent(new CustomEvent('library-updated', { detail: { item: res.data } }));
          });
        }).catch(() => {
          setToastState({
            variant: 'add',
            message: isEs
              ? 'Pathd ya está en tu estantería'
              : 'Pathd is already on your shelf',
            key: Date.now(),
          });
          scheduleEggTimer('toast', () => setToastState(null), 3400);
        });
        break;
      case 'haha':
        setShowHaha(true);
        setHahaKey((k) => k + 1);
        scheduleEggTimer('haha', () => setShowHaha(false), 2400);
        break;
      case 'tada':
        setConfettiOrigin(center);
        break;
      case 'aha':
        setShowTakeOnMe(true);
        break;
      case 'php':
        setToastState({
          variant: 'php',
          message: isEs
            ? '¡Cuidado! Territorio de Python, aléjate con eso.'
            : 'Caution! Python territory, step back with that.',
          key: Date.now(),
        });
        scheduleEggTimer('toast', () => setToastState(null), 3800);
        break;
      case 'app':
        setToastState({
          variant: 'app',
          message: isEs
            ? '¡Instala Pathd en tu teléfono directo desde el navegador!'
            : 'Install Pathd on your phone right from your browser!',
          key: Date.now(),
        });
        scheduleEggTimer('toast', () => setToastState(null), 3800);
        break;
      case 'data':
        setShowMatrix(true);
        break;
      case 'ahh':
        setComicAnchor({ x: rect ? rect.right : center.x, y: rect ? rect.top : center.y, key: Date.now() });
        scheduleEggTimer('ahh', () => setComicAnchor(null), 2600);
        break;
      case 'adhd':
        if (!isEs) triggerAdhdScatter();
        break;
      case 'tdah':
        if (isEs) triggerAdhdScatter();
        break;
      case 'hd': {
        const enabled = toggleLowResMode(isEs);
        setToastState({
          variant: 'hd',
          message: enabled
            ? (isEs ? 'Calidad: 144p' : 'Quality: 144p')
            : (isEs ? 'Calidad: HD' : 'Quality: HD'),
          key: Date.now(),
        });
        scheduleEggTimer('toast', () => setToastState(null), 2200);
        break;
      }
      case 'http': {
        const enabled = toggleRetro1995Mode(isEs);
        setToastState({
          variant: enabled ? 'http' : 'http-exit',
          message: enabled
            ? (isEs ? 'Modo Web 1995' : '1995 Web Mode')
            : (isEs ? 'De vuelta al presente' : 'Back to the present'),
          key: Date.now(),
        });
        scheduleEggTimer('toast', () => setToastState(null), 2600);
        break;
      }
      case 'tap':
        setShowTap(true);
        scheduleEggTimer('tap', () => setShowTap(false), 900);
        setToastState({
          variant: 'tap',
          message: isEs ? 'Toc, toc...' : 'Knock, knock...',
          key: Date.now(),
        });
        scheduleEggTimer('toast', () => setToastState(null), 2200);
        break;
    }
  }, [isEs, scheduleEggTimer, user, recordEasterEgg]);

  const recordLetterInput = useCallback((char: string) => {
    if (!enableEasterEggs) return;
    const next = (bufferRef.current + char.toLowerCase()).slice(-4);
    bufferRef.current = next;

    if (bufferResetTimerRef.current) clearTimeout(bufferResetTimerRef.current);
    bufferResetTimerRef.current = setTimeout(() => {
      bufferRef.current = '';
    }, 2200);

    for (const seq of EASTER_SEQUENCES) {
      if (seq === 'adhd' && isEs) continue;
      if (seq === 'tdah' && !isEs) continue;
      if (next.endsWith(seq)) {
        bufferRef.current = '';
        if (bufferResetTimerRef.current) {
          clearTimeout(bufferResetTimerRef.current);
          bufferResetTimerRef.current = null;
        }
        triggerEasterEgg(seq);
        break;
      }
    }
  }, [enableEasterEggs, isEs, triggerEasterEgg]);

  // Run the back-and-forth wave animation with a subtle pause on 'P'
  const runWave = () => {
    if (isHoveredRef.current) return;
    clearAllTimeouts();

    const waveTimeline: { index: number; delay: number }[] = [
      { index: 4, delay: 0 },
      { index: 3, delay: 110 },
      { index: 2, delay: 220 },
      { index: 1, delay: 330 },
      { index: 0, delay: 440 },
      { index: 1, delay: 740 },
      { index: 2, delay: 850 },
      { index: 3, delay: 960 },
      { index: 4, delay: 1070 },
    ];

    waveTimeline.forEach(({ index, delay }) => {
      const t = setTimeout(() => {
        if (!isHoveredRef.current) {
          setActiveLetter(index);
        }
      }, delay);
      timeoutsRef.current.push(t);
    });

    const settleTimeout = setTimeout(() => {
      if (!isHoveredRef.current) {
        setActiveLetter(-1);
      }
    }, 1240);
    timeoutsRef.current.push(settleTimeout);
  };

  const startPeriodicWave = () => {
    if (intervalRef.current) clearInterval(intervalRef.current);
    intervalRef.current = setInterval(() => {
      if (!isHoveredRef.current) {
        runWave();
      }
    }, 16000);
  };

  useEffect(() => {
    startPeriodicWave();
    return () => {
      clearAllTimeouts();
      if (intervalRef.current) clearInterval(intervalRef.current);
      if (bufferResetTimerRef.current) clearTimeout(bufferResetTimerRef.current);
      Object.values(eggTimersRef.current).forEach((t) => clearTimeout(t));
    };
  }, []);

  const handleMouseEnterLetter = (index: number) => {
    isHoveredRef.current = true;
    lastHoveredIndexRef.current = index;
    clearAllTimeouts();
    setActiveLetter(index);
  };

  const triggerForwardCascade = (fromIndex: number) => {
    isHoveredRef.current = false;
    lastHoveredIndexRef.current = 4;
    clearAllTimeouts();

    setActiveLetter(fromIndex);

    if (fromIndex >= 4) {
      const settleTimeout = setTimeout(() => {
        if (!isHoveredRef.current) {
          setActiveLetter(-1);
          startPeriodicWave();
        }
      }, 350);
      timeoutsRef.current.push(settleTimeout);
      return;
    }

    const forwardSteps: number[] = [];
    for (let i = fromIndex + 1; i <= 4; i++) {
      forwardSteps.push(i);
    }

    const initialHold = 180;
    const stepDelay = 115;
    forwardSteps.forEach((letterIndex, step) => {
      const t = setTimeout(() => {
        if (!isHoveredRef.current) {
          setActiveLetter(letterIndex);
        }
      }, initialHold + step * stepDelay);
      timeoutsRef.current.push(t);
    });

    const settleTimeout = setTimeout(() => {
      if (!isHoveredRef.current) {
        setActiveLetter(-1);
        startPeriodicWave();
      }
    }, initialHold + (forwardSteps.length - 1) * stepDelay + 250);
    timeoutsRef.current.push(settleTimeout);
  };

  const handleMouseLeaveLogo = () => {
    if (disableLink) return;
    isHoveredRef.current = false;
    clearAllTimeouts();

    const fromIndex = lastHoveredIndexRef.current;
    if (fromIndex >= 4) {
      setActiveLetter(-1);
      startPeriodicWave();
      return;
    }

    const forwardSteps: number[] = [];
    for (let i = fromIndex + 1; i <= 4; i++) {
      forwardSteps.push(i);
    }

    const stepDelay = 115;
    forwardSteps.forEach((letterIndex, step) => {
      const t = setTimeout(() => {
        if (!isHoveredRef.current) {
          setActiveLetter(letterIndex);
        }
      }, (step + 1) * stepDelay);
      timeoutsRef.current.push(t);
    });

    const settleTimeout = setTimeout(() => {
      if (!isHoveredRef.current) {
        setActiveLetter(-1);
        startPeriodicWave();
      }
    }, (forwardSteps.length + 1) * stepDelay + 100);
    timeoutsRef.current.push(settleTimeout);
  };

  const handleClickLogo = (e: React.MouseEvent) => {
    if (disableLink) {
      e.preventDefault();
      e.stopPropagation();
      triggerForwardCascade(0);
    }
  };

  const handleClickLetter = (e: React.MouseEvent, idx: number) => {
    const ch = LETTERS[idx].char.toLowerCase();
    if (clickedLetterTimerRef.current) clearTimeout(clickedLetterTimerRef.current);
    setClickedLetter(idx);
    clickedLetterTimerRef.current = setTimeout(() => {
      setClickedLetter(-1);
      clickedLetterTimerRef.current = null;
    }, 220);

    if (disableLink) {
      e.preventDefault();
      e.stopPropagation();
      triggerForwardCascade(idx);
      recordLetterInput(ch);
      return;
    }

    if (enableEasterEggs) {
      e.preventDefault();
      e.stopPropagation();
      recordLetterInput(ch);
    }
  };

  const laughWords = isEs ? ['JA!', 'JAJA', 'JEJE', 'JAJA!', 'JIJI'] : ['HA!', 'HAHA', 'HEHE', 'HAHA!', 'LOL'];

  const [isChristmas, setIsChristmas] = useState<boolean>(() => isChristmasSeason());
  const [isNewYear, setIsNewYear] = useState<boolean>(() => isNewYearsDay());

  useEffect(() => {
    const syncSeasonal = () => {
      const now = new Date();
      setIsChristmas(isChristmasSeason(now));
      setIsNewYear(isNewYearsDay(now));
    };
    syncSeasonal();
    const timer = window.setInterval(syncSeasonal, 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const lettersContent = LETTERS.map((letter, idx) => {
    const isDynamicActive = activeLetter === idx;
    const isIdleD = activeLetter === -1 && idx === 4;
    const isColored = isDynamicActive || isIdleD;
    const isLifted = clickedLetter === idx;

    return (
      <span
        key={letter.char}
        className={showHaha ? 'easter-haha-letter' : undefined}
        onMouseEnter={() => {
          if (!disableLink) {
            handleMouseEnterLetter(idx);
          }
        }}
        onClick={(e) => handleClickLetter(e, idx)}
        style={{
          position: 'relative',
          display: 'inline-block',
          cursor: 'pointer',
          color: isColored ? letter.colorVar : 'var(--text-primary)',
          textShadow: isDynamicActive ? `0 0 16px ${letter.glow}` : 'none',
          transform: isLifted ? 'translateY(-4px)' : 'translateY(0)',
          animationDelay: showHaha ? `${idx * 65}ms` : undefined,
          transition: 'color 0.18s cubic-bezier(0.4, 0, 0.2, 1), transform 0.2s cubic-bezier(0.4, 0, 0.2, 1), text-shadow 0.18s cubic-bezier(0.4, 0, 0.2, 1)',
        }}
      >
        {/* h-a-t: anchored directly on top of the lowercase "a" */}
        {showHat && idx === 1 && (
          isChristmas ? (
            <svg
              className="easter-hat-svg"
              viewBox="0 0 48 36"
              aria-hidden="true"
              style={{
                position: 'absolute',
                bottom: '48%',
                left: '52%',
                width: '1.1em',
                height: '0.82em',
                transform: 'translateX(-46%) rotate(-10deg)',
                transformOrigin: '40% 85%',
                pointerEvents: 'none',
                zIndex: 5,
                filter: 'drop-shadow(0 2px 4px rgba(0,0,0,0.45))',
              }}
            >
              {/* Red Santa hat body curving to the right */}
              <path
                d="M 8 27 C 10 11 22 4 36 10 C 39 11.5 41 14 40 16 C 35 13 30 14 27 19 C 30 21 32 24 33 27 Z"
                fill="#dc2626"
                stroke="#991b1b"
                strokeWidth="1.1"
                strokeLinejoin="round"
              />
              {/* Subtle highlight on the red fabric */}
              <path
                d="M 13 24 C 15 13 23 8 33 11"
                fill="none"
                stroke="rgba(255,255,255,0.28)"
                strokeWidth="1.6"
                strokeLinecap="round"
              />
              {/* Fluffy white brim */}
              <rect
                x="5"
                y="24.5"
                width="31"
                height="6.5"
                rx="3.25"
                fill="#f8fafc"
                stroke="#cbd5e1"
                strokeWidth="1"
              />
              {/* White pom-pom */}
              <circle
                cx="41.5"
                cy="15.5"
                r="4.2"
                fill="#ffffff"
                stroke="#cbd5e1"
                strokeWidth="1"
              />
            </svg>
          ) : (
            <svg
              className="easter-hat-svg"
              viewBox="0 0 44 34"
              aria-hidden="true"
              style={{
                position: 'absolute',
                bottom: '50%',
                left: '50%',
                width: '0.98em',
                height: '0.75em',
                transform: 'translateX(-50%) rotate(-12deg)',
                transformOrigin: '50% 85%',
                pointerEvents: 'none',
                zIndex: 5,
                filter: 'drop-shadow(0 2px 4px rgba(0,0,0,0.45))',
              }}
            >
              <ellipse cx="22" cy="28" rx="20" ry="4.5" fill="#1e293b" stroke="#f59e0b" strokeWidth="1.2" />
              <path d="M11 26 L13 6 C13 4 31 4 31 6 L33 26 Z" fill="#0f172a" stroke="#334155" strokeWidth="1.2" />
              <rect x="12" y="21" width="20" height="4.2" rx="1.5" fill="#f59e0b" />
            </svg>
          )
        )}
        {letter.char}
      </span>
    );
  });

  const commonStyle: React.CSSProperties = {
    display: 'inline-flex',
    alignItems: 'center',
    textDecoration: 'none',
    userSelect: 'none',
    WebkitUserSelect: 'none',
    WebkitTapHighlightColor: 'transparent',
    fontSize,
    fontWeight: 800,
    letterSpacing: '-0.5px',
    lineHeight: 1,
    background: 'none',
    border: 'none',
    padding: 0,
    cursor: 'pointer',
    position: 'relative',
    zIndex: 2,
  };

  const logoElement = disableLink ? (
    <button
      type="button"
      className={`brand-logo-text ${showPat ? 'easter-pat-title' : ''}`}
      key={showPat ? `pat-${patKey}` : 'logo-btn'}
      title="Pathd"
      aria-label="Pathd"
      onClick={handleClickLogo}
      style={commonStyle}
    >
      {lettersContent}
    </button>
  ) : (
    <Link
      to="/"
      className={`brand-logo-text ${showPat ? 'easter-pat-title' : ''}`}
      key={showPat ? `pat-${patKey}` : 'logo-link'}
      title="Pathd"
      onMouseLeave={handleMouseLeaveLogo}
      style={commonStyle}
    >
      {lettersContent}
    </Link>
  );

  return (
    <span
      ref={logoWrapRef}
      className={showTap ? 'easter-tap-knock' : undefined}
      style={{
        position: 'relative',
        display: 'inline-flex',
        alignItems: 'center',
        overflow: 'visible',
      }}
    >
      {/* p-a-t: Cute patting hand SVG above the title */}
      {showPat && (
        <span
          key={`hand-${patKey}`}
          className="easter-pat-hand"
          aria-hidden="true"
          style={{
            position: 'absolute',
            top: '-8px',
            left: '50%',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: 'var(--accent-primary, #f59e0b)',
            pointerEvents: 'none',
            zIndex: 6,
            filter: 'drop-shadow(0 2px 5px rgba(0,0,0,0.45))',
          }}
        >
          <Hand size={22} strokeWidth={2.2} style={{ transform: 'rotate(140deg)' }} />
        </span>
      )}

      {/* h-a-h-a: Floating laugh text particles */}
      {showHaha && (
        <span
          key={`haha-${hahaKey}`}
          aria-hidden="true"
          style={{
            position: 'absolute',
            inset: 0,
            pointerEvents: 'none',
            zIndex: 6,
            overflow: 'visible',
          }}
        >
          {laughWords.map((word, idx) => {
            const dx = (idx - 2) * 20;
            const rot = (idx % 2 === 0 ? -1 : 1) * (8 + idx * 3);
            return (
              <span
                key={idx}
                className="easter-laugh-particle"
                style={{
                  position: 'absolute',
                  left: `${12 + idx * 18}%`,
                  top: '-4px',
                  fontSize: '0.78rem',
                  fontWeight: 900,
                  color: LETTERS[idx % LETTERS.length].colorVar,
                  textShadow: '0 2px 6px rgba(0,0,0,0.45)',
                  animationDelay: `${idx * 140}ms`,
                  ['--laugh-dx' as any]: `${dx}px`,
                  ['--laugh-rot' as any]: `${rot}deg`,
                }}
              >
                {word}
              </span>
            );
          })}
        </span>
      )}

      {logoElement}

      {/* Seasonal Christmas decoration (Dec 8 – Jan 6 inclusive, local time): string lights + sparkles/snowflakes */}
      {isChristmas && (
        <span
          aria-hidden="true"
          style={{
            position: 'absolute',
            inset: 0,
            fontSize,
            pointerEvents: 'none',
            userSelect: 'none',
            zIndex: 4,
            overflow: 'visible',
          }}
        >
          {/* Delicate string of Christmas lights draping along the top of "Pathd" */}
          <svg
            viewBox="0 0 110 26"
            preserveAspectRatio="none"
            style={{
              position: 'absolute',
              top: '-0.38em',
              left: '-0.12em',
              width: 'calc(100% + 0.24em)',
              height: '0.78em',
              overflow: 'visible',
              pointerEvents: 'none',
            }}
          >
            <path
              d="M 2 9 Q 20 17 38 10 Q 56 17 74 10 Q 92 17 108 9"
              fill="none"
              stroke="rgba(148, 163, 184, 0.55)"
              strokeWidth="1.25"
              strokeLinecap="round"
            />
            {[
              { cx: 14, cy: 13.5, color: '#ef4444', glow: 'rgba(239, 68, 68, 0.85)', delay: '0s' },
              { cx: 34, cy: 12.2, color: '#fbbf24', glow: 'rgba(251, 191, 36, 0.85)', delay: '0.45s' },
              { cx: 55, cy: 14.2, color: '#22c55e', glow: 'rgba(34, 197, 94, 0.85)', delay: '0.9s' },
              { cx: 76, cy: 12.2, color: '#38bdf8', glow: 'rgba(56, 189, 248, 0.85)', delay: '1.35s' },
              { cx: 96, cy: 13.5, color: '#f43f5e', glow: 'rgba(244, 63, 94, 0.85)', delay: '1.8s' },
            ].map((b, i) => (
              <g key={i} className="pathd-xmas-bulb" style={{ animationDelay: b.delay }}>
                <rect x={b.cx - 1.1} y={b.cy - 2.6} width="2.2" height="2" rx="0.5" fill="#475569" />
                <ellipse
                  cx={b.cx}
                  cy={b.cy + 1.2}
                  rx="2.3"
                  ry="3.1"
                  fill={b.color}
                  style={{ filter: `drop-shadow(0 0 3px ${b.glow})` }}
                />
                <circle cx={b.cx - 0.7} cy={b.cy + 0.3} r="0.7" fill="rgba(255,255,255,0.75)" />
              </g>
            ))}
          </svg>

          {/* Subtle snowflakes & sparkles around the title */}
          <svg
            viewBox="0 0 120 44"
            style={{
              position: 'absolute',
              top: '-0.32em',
              left: '-0.42em',
              width: 'calc(100% + 0.84em)',
              height: 'calc(100% + 0.5em)',
              overflow: 'visible',
              pointerEvents: 'none',
            }}
          >
            {/* Tiny snowflake top-left */}
            <g className="pathd-xmas-sparkle" style={{ animationDelay: '0.2s' }} stroke="#e0f2fe" strokeWidth="1.1" strokeLinecap="round">
              <line x1="6" y1="6" x2="6" y2="14" />
              <line x1="2" y1="10" x2="10" y2="10" />
              <line x1="3.2" y1="7.2" x2="8.8" y2="12.8" />
              <line x1="8.8" y1="7.2" x2="3.2" y2="12.8" />
            </g>
            {/* 4-point gold sparkle top-right */}
            <path
              className="pathd-xmas-sparkle"
              style={{ animationDelay: '1.1s', filter: 'drop-shadow(0 0 2px rgba(251, 191, 36, 0.8))' }}
              d="M 114 4 L 115.2 7.8 L 119 9 L 115.2 10.2 L 114 14 L 112.8 10.2 L 109 9 L 112.8 7.8 Z"
              fill="#fde68a"
            />
            {/* Tiny snowflake bottom-right */}
            <g className="pathd-xmas-sparkle" style={{ animationDelay: '1.9s' }} stroke="#bae6fd" strokeWidth="1" strokeLinecap="round">
              <line x1="112" y1="31" x2="112" y2="37" />
              <line x1="109" y1="34" x2="115" y2="34" />
              <line x1="110" y1="32" x2="114" y2="36" />
              <line x1="114" y1="32" x2="110" y2="36" />
            </g>
            {/* Tiny 4-point ice sparkle bottom-left */}
            <path
              className="pathd-xmas-sparkle"
              style={{ animationDelay: '2.4s' }}
              d="M 10 33 L 10.8 35.4 L 13.2 36.2 L 10.8 37 L 10 39.4 L 9.2 37 L 6.8 36.2 L 9.2 35.4 Z"
              fill="#e0f2fe"
            />
          </svg>
        </span>
      )}

      {/* Seasonal New Year's Day fireworks (Jan 1 inclusive, local device time) */}
      {isNewYear && (
        <span
          aria-hidden="true"
          style={{
            position: 'absolute',
            inset: 0,
            pointerEvents: 'none',
            overflow: 'visible',
            zIndex: 6,
          }}
        >
          <svg
            viewBox="0 0 120 44"
            style={{
              position: 'absolute',
              top: '-0.5em',
              left: '-0.55em',
              width: 'calc(100% + 1.1em)',
              height: 'calc(100% + 0.8em)',
              overflow: 'visible',
              pointerEvents: 'none',
            }}
          >
            {[
              { cx: 12, cy: 10, r: 9, color: '#facc15', delay: '0s' },
              { cx: 60, cy: 2, r: 8.5, color: '#38bdf8', delay: '0.9s' },
              { cx: 110, cy: 9, r: 9.5, color: '#fb7185', delay: '1.8s' },
            ].map((fw, i) => (
              <g
                key={i}
                className="brand-newyear-firework"
                style={{
                  transformOrigin: `${fw.cx}px ${fw.cy}px`,
                  animationDelay: fw.delay,
                }}
                stroke={fw.color}
                strokeWidth="1.35"
                strokeLinecap="round"
              >
                {[0, 45, 90, 135, 180, 225, 270, 315].map((deg) => {
                  const rad = (deg * Math.PI) / 180;
                  const x1 = fw.cx + Math.cos(rad) * (fw.r * 0.35);
                  const y1 = fw.cy + Math.sin(rad) * (fw.r * 0.35);
                  const x2 = fw.cx + Math.cos(rad) * fw.r;
                  const y2 = fw.cy + Math.sin(rad) * fw.r;
                  return <line key={deg} x1={x1} y1={y1} x2={x2} y2={y2} />;
                })}
                <circle cx={fw.cx} cy={fw.cy} r="1.4" fill="#ffffff" stroke="none" />
              </g>
            ))}
          </svg>
        </span>
      )}

      {/* Fullscreen / Portal Easter Eggs */}
      {confettiOrigin && (
        <ConfettiOverlay origin={confettiOrigin} onDone={() => setConfettiOrigin(null)} />
      )}
      {showMatrix && <MatrixOverlay onDone={() => setShowMatrix(false)} />}
      {showTakeOnMe && <TakeOnMeFilter onDismiss={() => setShowTakeOnMe(false)} />}
      {toastState && (
        <EasterToast key={toastState.key} variant={toastState.variant} message={toastState.message} />
      )}
      {comicAnchor && (
        <ComicAhhBubble
          key={comicAnchor.key}
          anchor={{ x: comicAnchor.x, y: comicAnchor.y }}
          text={isEs ? '¡AHH!' : 'AHH!'}
        />
      )}
    </span>
  );
};
