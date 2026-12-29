import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import {
  Upload,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Search,
  BarChart3,
  Layers,
  XCircle,
  FileSpreadsheet,
  RefreshCw,
  ChevronDown,
  Check,
} from 'lucide-react';
import { apiClient } from '../api/client';
import { useTranslation } from '../context/LanguageContext';
import { useDocumentMeta } from '../hooks/useDocumentMeta';
import { getCategoryColor, getCategoryIcon, getCategoryLabel } from '../utils/categoryOrder';
import { setCachedShelfItems } from '../utils/shelfCache';

interface PreviewSample {
  title: string;
  item_type: string;
  status: string;
  year?: number | null;
  rating?: number | null;
  episodes_count?: number;
}

interface PreviewData {
  preview_token: string;
  detected_source: string;
  total_items: number;
  truncated: boolean;
  max_items: number;
  by_category: Record<string, number>;
  with_ratings: number;
  with_reconsumptions: number;
  with_episodes: number;
  csv_headers: string[];
  sample_items: PreviewSample[];
}

interface FailedImportItem {
  title: string;
  item_type: string;
  year?: number | null;
  reason: string;
}

interface ImportJobState {
  id: number;
  source: string;
  conflict_mode: string;
  status: 'pending' | 'running' | 'completed' | 'cancelled' | 'failed';
  total_items: number;
  processed_items: number;
  imported_count: number;
  updated_count: number;
  skipped_count: number;
  failed_count: number;
  current_item_title?: string | null;
  cancel_requested?: boolean;
  error_message?: string | null;
  by_category: Record<string, number>;
  failed_items: FailedImportItem[];
}

const SOURCE_OPTIONS = [
  { id: 'auto', labelEs: 'Detección automática (recomendado)', labelEn: 'Auto-detect (recommended)' },
  { id: 'tvtime', labelEs: 'TV Time (ZIP GDPR o CSV)', labelEn: 'TV Time (GDPR ZIP or CSV)' },
  { id: 'trakt', labelEs: 'Trakt (JSON o ZIP)', labelEn: 'Trakt (JSON or ZIP)' },
  { id: 'letterboxd', labelEs: 'Letterboxd (ZIP o CSV)', labelEn: 'Letterboxd (ZIP or CSV)' },
  { id: 'imdb', labelEs: 'IMDb (CSV)', labelEn: 'IMDb (CSV)' },
  { id: 'mal', labelEs: 'MyAnimeList (XML / .xml.gz)', labelEn: 'MyAnimeList (XML / .xml.gz)' },
  { id: 'anilist', labelEs: 'AniList (JSON)', labelEn: 'AniList (JSON)' },
  { id: 'goodreads', labelEs: 'Goodreads (CSV)', labelEn: 'Goodreads (CSV)' },
  { id: 'storygraph', labelEs: 'The StoryGraph (CSV)', labelEn: 'The StoryGraph (CSV)' },
  { id: 'locg', labelEs: 'League of Comic Geeks (CSV)', labelEn: 'League of Comic Geeks (CSV)' },
  { id: 'clz', labelEs: 'CLZ Comics (CSV)', labelEn: 'CLZ Comics (CSV)' },
  { id: 'backloggd', labelEs: 'Juegos: Playnite / HLTB / Steam (CSV)', labelEn: 'Games: Playnite / HLTB / Steam (CSV)' },
  { id: 'generic_csv', labelEs: 'CSV genérico (cualquier app)', labelEn: 'Generic CSV (any app)' },
];

const SOURCE_DISPLAY: Record<string, string> = {
  tvtime: 'TV Time',
  trakt: 'Trakt',
  letterboxd: 'Letterboxd',
  imdb: 'IMDb',
  mal: 'MyAnimeList',
  anilist: 'AniList',
  goodreads: 'Goodreads',
  storygraph: 'The StoryGraph',
  locg: 'League of Comic Geeks',
  clz: 'CLZ Comics',
  backloggd: 'Playnite / HLTB / Games CSV',
  generic_csv: 'CSV Genérico',
};

interface PickerOption {
  value: string;
  label: string;
  icon?: React.ReactNode;
}

const OptionBottomSheet: React.FC<{
  isOpen: boolean;
  title: string;
  options: PickerOption[];
  selectedValue: string;
  onSelect: (val: string) => void;
  onClose: () => void;
}> = ({ isOpen, title, options, selectedValue, onSelect, onClose }) => {
  const [dragY, setDragY] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const startYRef = useRef<number | null>(null);
  const startTimeRef = useRef<number>(0);
  const pushedHistoryRef = useRef<boolean>(false);

  const closeSheet = (fromPopState = false) => {
    setDragY(0);
    setIsDragging(false);
    startYRef.current = null;
    if (!fromPopState && pushedHistoryRef.current) {
      pushedHistoryRef.current = false;
      window.history.back();
    }
    onClose();
  };

  useEffect(() => {
    if (!isOpen) return;
    setDragY(0);
    setIsDragging(false);

    // Push a lightweight history entry so mobile Back button closes the sheet instead of navigating away
    try {
      window.history.pushState({ importSheetOpen: true }, '');
      pushedHistoryRef.current = true;
    } catch (_) {}

    const handlePopState = () => {
      if (pushedHistoryRef.current) {
        pushedHistoryRef.current = false;
        closeSheet(true);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeSheet(false);
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    window.addEventListener('popstate', handlePopState);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('popstate', handlePopState);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const handleDragStart = (clientY: number) => {
    startYRef.current = clientY;
    startTimeRef.current = Date.now();
    setIsDragging(true);
  };

  const handleDragMove = (clientY: number) => {
    if (startYRef.current === null) return;
    const delta = clientY - startYRef.current;
    setDragY(delta > 0 ? delta : 0);
  };

  const handleDragEnd = () => {
    if (startYRef.current === null) return;
    const elapsed = Math.max(1, Date.now() - startTimeRef.current);
    const velocity = dragY / elapsed;
    startYRef.current = null;
    setIsDragging(false);
    if (dragY > 80 || (dragY > 30 && velocity > 0.45)) {
      closeSheet(false);
    } else {
      setDragY(0);
    }
  };

  const backdropAlpha = Math.max(0.15, 0.58 * (1 - dragY / 360));

  return createPortal(
    <div
      onClick={() => closeSheet(false)}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 10050,
        background: `rgba(0, 0, 0, ${backdropAlpha.toFixed(2)})`,
        backdropFilter: 'blur(4px)',
        WebkitBackdropFilter: 'blur(4px)',
        display: 'flex',
        alignItems: 'flex-end',
        justifyContent: 'center',
        transition: isDragging ? 'none' : 'background 0.2s ease',
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: '480px',
          maxHeight: '78vh',
          background: 'color-mix(in srgb, var(--bg-card-solid, var(--bg-primary)) 94%, transparent)',
          backdropFilter: 'blur(18px)',
          WebkitBackdropFilter: 'blur(18px)',
          border: '1px solid var(--border-color)',
          borderBottom: 'none',
          borderRadius: '18px 18px 0 0',
          padding: '0 1rem calc(1.25rem + env(safe-area-inset-bottom, 0px)) 1rem',
          display: 'flex',
          flexDirection: 'column',
          gap: '0.6rem',
          boxShadow: '0 -12px 36px rgba(0, 0, 0, 0.5)',
          transform: `translateY(${dragY}px)`,
          transition: isDragging ? 'none' : 'transform 0.22s cubic-bezier(0.22, 1, 0.36, 1)',
        }}
      >
        {/* Drag Handle Zone */}
        <div
          onPointerDown={(e) => {
            if (e.button !== 0) return;
            (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
            handleDragStart(e.clientY);
          }}
          onPointerMove={(e) => {
            if (isDragging) handleDragMove(e.clientY);
          }}
          onPointerUp={() => handleDragEnd()}
          onPointerCancel={() => handleDragEnd()}
          style={{
            padding: '0.75rem 0 0.35rem 0',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: '0.55rem',
            cursor: 'grab',
            touchAction: 'none',
          }}
        >
          <div style={{ width: '40px', height: '4px', borderRadius: '999px', background: 'var(--border-color)' }} />
          <div style={{ width: '100%', fontSize: '0.95rem', fontWeight: 700, color: 'var(--text-primary)', textAlign: 'left' }}>
            {title}
          </div>
        </div>

        {/* Scrollable options list */}
        <div style={{ overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '0.35rem', paddingBottom: '0.25rem' }}>
          {options.map((opt) => {
            const isSelected = opt.value === selectedValue;
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => {
                  onSelect(opt.value);
                  closeSheet(false);
                }}
                style={{
                  width: '100%',
                  textAlign: 'left',
                  padding: '0.72rem 0.9rem',
                  borderRadius: '10px',
                  border: isSelected ? '1px solid var(--accent-primary)' : '1px solid transparent',
                  background: isSelected ? 'color-mix(in srgb, var(--accent-primary) 14%, var(--bg-secondary))' : 'var(--bg-secondary)',
                  color: 'var(--text-primary)',
                  fontSize: '0.88rem',
                  fontWeight: isSelected ? 700 : 500,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '0.6rem',
                }}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem', minWidth: 0 }}>
                  {opt.icon}
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{opt.label}</span>
                </span>
                {isSelected && <Check size={16} color="var(--accent-primary)" style={{ flexShrink: 0 }} />}
              </button>
            );
          })}
        </div>
      </div>
    </div>,
    document.body
  );
};

const ImportLibrary: React.FC = () => {
  const { language } = useTranslation();
  const isEs = language === 'es';
  const navigate = useNavigate();

  useDocumentMeta({
    title: isEs ? 'Importar biblioteca · Pathd' : 'Import library · Pathd',
    description: isEs
      ? 'Migra gratis tu historial de TV Time, Trakt, Letterboxd, IMDb, MyAnimeList, AniList, Goodreads, Cómics y Juegos a Pathd.'
      : 'Import your history for free from TV Time, Trakt, Letterboxd, IMDb, MyAnimeList, AniList, Goodreads, Comics, and Games into Pathd.',
  });

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [sourceHint, setSourceHint] = useState<string>('auto');
  const [defaultType, setDefaultType] = useState<string>('movie');
  const [openSheet, setOpenSheet] = useState<'source' | 'defaultType' | null>(null);
  const [openCsvFieldSheet, setOpenCsvFieldSheet] = useState<{ key: string; label: string } | null>(null);
  const [conflictMode, setConflictMode] = useState<'skip' | 'merge'>('merge');
  const [isDragging, setIsDragging] = useState(false);

  const [isPreviewLoading, setIsPreviewLoading] = useState(false);
  const [preview, setPreview] = useState<PreviewData | null>(null);
  const [columnMapping, setColumnMapping] = useState<Record<string, string>>({});
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [isStarting, setIsStarting] = useState(false);
  const [activeJob, setActiveJob] = useState<ImportJobState | null>(null);
  const [reviewedItems, setReviewedItems] = useState<Record<string, boolean>>({});
  const pollTimerRef = useRef<number | null>(null);
  const prevStatusRef = useRef<string | null>(null);

  const VIEWING_JOB_STORAGE_KEY = 'pathd_import_viewing_job_id';

  const persistViewingJob = (jobId: number | null) => {
    try {
      if (jobId != null) {
        sessionStorage.setItem(VIEWING_JOB_STORAGE_KEY, String(jobId));
      } else {
        sessionStorage.removeItem(VIEWING_JOB_STORAGE_KEY);
      }
    } catch (_) {}
  };

  const loadReviewedForJob = (jobId: number) => {
    try {
      const raw = sessionStorage.getItem(`pathd_import_reviewed_${jobId}`);
      setReviewedItems(raw ? JSON.parse(raw) : {});
    } catch (_) {
      setReviewedItems({});
    }
  };

  const markItemReviewed = (jobId: number, itemKey: string) => {
    setReviewedItems((prev) => {
      const next = { ...prev, [itemKey]: true };
      try {
        sessionStorage.setItem(`pathd_import_reviewed_${jobId}`, JSON.stringify(next));
      } catch (_) {}
      return next;
    });
  };

  const stopPolling = () => {
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  };

  const invalidateAppLibraryCaches = () => {
    try {
      setCachedShelfItems([]);
      localStorage.removeItem('pathd_lib_cache');
      sessionStorage.removeItem('pathd_lib_cache');
    } catch (_) {}
    window.dispatchEvent(new Event('library-updated'));
  };

  const startPollingJob = (jobId: number) => {
    stopPolling();
    pollTimerRef.current = window.setInterval(async () => {
      try {
        const res = await apiClient.get(`/import/jobs/${jobId}`);
        const job: ImportJobState = res.data;
        setActiveJob(job);
        window.dispatchEvent(new CustomEvent('pathd-import-updated', { detail: job }));
        if (!['pending', 'running'].includes(job.status)) {
          stopPolling();
          if (prevStatusRef.current && ['pending', 'running'].includes(prevStatusRef.current)) {
            invalidateAppLibraryCaches();
          }
        }
        prevStatusRef.current = job.status;
      } catch (e) {
        console.error('Failed to poll import job', e);
      }
    }, 1500);
  };

  // On mount, restore either an active import job OR the completed job the user was reviewing
  // (so pressing Back after searching an unmatched item returns to the manual-review list).
  useEffect(() => {
    let mounted = true;
    apiClient
      .get('/import/jobs/latest')
      .then((res) => {
        if (!mounted) return;
        const job: ImportJobState | null = res.data?.job || null;
        if (!job) return;
        let savedViewingId: string | null = null;
        try {
          savedViewingId = sessionStorage.getItem(VIEWING_JOB_STORAGE_KEY);
        } catch (_) {}
        const isRunning = ['pending', 'running'].includes(job.status);
        const isReturningToReview = savedViewingId === String(job.id);
        if (isRunning || isReturningToReview) {
          setActiveJob(job);
          persistViewingJob(job.id);
          loadReviewedForJob(job.id);
          prevStatusRef.current = job.status;
          if (isRunning) {
            startPollingJob(job.id);
          }
        }
      })
      .catch(() => {});
    return () => {
      mounted = false;
      stopPolling();
    };
  }, []);

  const runPreview = async (file: File, nextSource = sourceHint, nextDefaultType = defaultType, nextMapping?: Record<string, string>) => {
    setErrorMsg(null);
    setIsPreviewLoading(true);
    try {
      const form = new FormData();
      form.append('file', file);
      if (nextSource && nextSource !== 'auto') {
        form.append('source', nextSource);
      }
      form.append('default_type', nextDefaultType);
      const mapToUse = nextMapping || columnMapping;
      if (Object.keys(mapToUse).length > 0 && nextSource === 'generic_csv') {
        form.append('column_mapping', JSON.stringify(mapToUse));
      }
      const res = await apiClient.post('/import/preview', form, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      setPreview(res.data);
    } catch (err: any) {
      setPreview(null);
      setErrorMsg(
        err?.response?.data?.detail ||
          (isEs ? 'No se pudo leer el archivo. Verifica que sea un CSV, JSON, XML o ZIP válido.' : 'Could not parse file. Please check that it is a valid CSV, JSON, XML, or ZIP export.')
      );
    } finally {
      setIsPreviewLoading(false);
    }
  };

  const handleFileChosen = (file: File | null) => {
    if (!file) return;
    setSelectedFile(file);
    setPreview(null);
    setColumnMapping({});
    runPreview(file, sourceHint, defaultType, {});
  };

  const handleStartImport = async () => {
    if (!preview?.preview_token) return;
    setErrorMsg(null);
    setIsStarting(true);
    try {
      const res = await apiClient.post('/import/start', {
        preview_token: preview.preview_token,
        conflict_mode: conflictMode,
      });
      const job: ImportJobState = res.data;
      setActiveJob(job);
      persistViewingJob(job.id);
      setReviewedItems({});
      setPreview(null);
      prevStatusRef.current = job.status;
      window.dispatchEvent(new CustomEvent('pathd-import-started', { detail: job }));
      startPollingJob(job.id);
    } catch (err: any) {
      setErrorMsg(
        err?.response?.data?.detail ||
          (isEs ? 'No se pudo iniciar la importación.' : 'Could not start import.')
      );
    } finally {
      setIsStarting(false);
    }
  };

  const handleCancelJob = async () => {
    if (!activeJob) return;
    try {
      const res = await apiClient.post(`/import/jobs/${activeJob.id}/cancel`);
      setActiveJob(res.data);
      window.dispatchEvent(new CustomEvent('pathd-import-updated', { detail: res.data }));
    } catch (e) {
      console.error(e);
    }
  };

  const resetForNewImport = () => {
    stopPolling();
    persistViewingJob(null);
    setActiveJob(null);
    setReviewedItems({});
    setPreview(null);
    setSelectedFile(null);
    setErrorMsg(null);
    setColumnMapping({});
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const pct =
    activeJob && activeJob.total_items > 0
      ? Math.min(100, Math.round((activeJob.processed_items / activeJob.total_items) * 100))
      : 0;

  return (
    <div style={{ maxWidth: '860px', margin: '0 auto', padding: '1.5rem 1rem 4rem 1rem', display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
      {/* Header */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
        <h1 style={{ margin: 0, fontSize: '1.55rem', fontWeight: 800, color: 'var(--text-primary)' }}>
          {isEs ? 'Importar biblioteca' : 'Import library'}
        </h1>
        <p style={{ margin: 0, fontSize: '0.88rem', color: 'var(--text-secondary)' }}>
          {isEs
            ? 'Trae gratis tu historial, episodios, calificaciones y reconsumos desde otras apps. Sin llenar el feed social.'
            : 'Bring your history, episodes, ratings, and re-consumptions from other apps for free — without spamming your social feed.'}
        </p>
      </div>

      {errorMsg && (
        <div
          style={{
            padding: '0.85rem 1rem',
            borderRadius: '10px',
            background: 'rgba(239, 68, 68, 0.1)',
            border: '1px solid rgba(239, 68, 68, 0.35)',
            color: '#f87171',
            display: 'flex',
            alignItems: 'center',
            gap: '0.55rem',
            fontSize: '0.86rem',
          }}
        >
          <AlertCircle size={17} style={{ flexShrink: 0 }} />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Active or Finished Job View */}
      {activeJob ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.15rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '1rem', flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
              {['pending', 'running'].includes(activeJob.status) ? (
                <Loader2 size={22} className="spin" color="var(--accent-primary)" />
              ) : activeJob.status === 'completed' ? (
                <CheckCircle2 size={22} color="#10b981" />
              ) : (
                <XCircle size={22} color="#f59e0b" />
              )}
              <div>
                <h2 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 700 }}>
                  {['pending', 'running'].includes(activeJob.status)
                    ? (isEs ? 'Importando en segundo plano...' : 'Importing in background...')
                    : activeJob.status === 'completed'
                    ? (isEs ? '¡Importación completada!' : 'Import completed!')
                    : activeJob.status === 'cancelled'
                    ? (isEs ? 'Importación cancelada' : 'Import cancelled')
                    : (isEs ? 'Importación finalizada con errores' : 'Import finished with errors')}
                </h2>
                <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                  {SOURCE_DISPLAY[activeJob.source] || activeJob.source} · {activeJob.processed_items}/{activeJob.total_items} ({pct}%)
                </span>
              </div>
            </div>

            {['pending', 'running'].includes(activeJob.status) && (
              <button
                type="button"
                className="btn-secondary"
                disabled={activeJob.cancel_requested}
                onClick={handleCancelJob}
                style={{ fontSize: '0.82rem', padding: '0.45rem 0.85rem' }}
              >
                {activeJob.cancel_requested
                  ? (isEs ? 'Cancelando...' : 'Cancelling...')
                  : (isEs ? 'Cancelar' : 'Cancel')}
              </button>
            )}
          </div>

          {/* Progress Bar */}
          <div style={{ width: '100%', height: '10px', borderRadius: '999px', background: 'var(--bg-tertiary)', overflow: 'hidden' }}>
            <div
              style={{
                width: `${pct}%`,
                height: '100%',
                background: activeJob.status === 'completed' ? '#10b981' : 'var(--accent-primary)',
                transition: 'width 0.35s ease',
              }}
            />
          </div>

          {['pending', 'running'].includes(activeJob.status) && activeJob.current_item_title && (
            <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
              {isEs ? 'Procesando:' : 'Processing:'} <strong>{activeJob.current_item_title}</strong>
              <span style={{ display: 'block', marginTop: '0.25rem', fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                {isEs
                  ? 'Puedes cerrar esta pestaña o seguir usando Pathd; el progreso se guarda automáticamente.'
                  : 'You can close this tab or keep using Pathd; progress is saved automatically.'}
              </span>
            </div>
          )}

          {/* Counters */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: '0.65rem' }}>
            <div style={{ padding: '0.75rem', borderRadius: '10px', background: 'var(--bg-tertiary)' }}>
              <div style={{ fontSize: '1.3rem', fontWeight: 800, color: '#10b981' }}>{activeJob.imported_count}</div>
              <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)' }}>{isEs ? 'Importadas' : 'Imported'}</div>
            </div>
            {activeJob.updated_count > 0 && (
              <div style={{ padding: '0.75rem', borderRadius: '10px', background: 'var(--bg-tertiary)' }}>
                <div style={{ fontSize: '1.3rem', fontWeight: 800, color: 'var(--accent-primary)' }}>{activeJob.updated_count}</div>
                <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)' }}>{isEs ? 'Actualizadas' : 'Updated'}</div>
              </div>
            )}
            <div style={{ padding: '0.75rem', borderRadius: '10px', background: 'var(--bg-tertiary)' }}>
              <div style={{ fontSize: '1.3rem', fontWeight: 800, color: 'var(--text-primary)' }}>{activeJob.skipped_count}</div>
              <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)' }}>{isEs ? 'Ya existentes' : 'Skipped'}</div>
            </div>
            <div style={{ padding: '0.75rem', borderRadius: '10px', background: 'var(--bg-tertiary)' }}>
              <div style={{ fontSize: '1.3rem', fontWeight: 800, color: activeJob.failed_count > 0 ? '#f59e0b' : 'var(--text-muted)' }}>
                {activeJob.failed_count}
              </div>
              <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)' }}>{isEs ? 'Sin coincidencia' : 'Unmatched'}</div>
            </div>
          </div>

          {/* Action buttons once finished */}
          {!['pending', 'running'].includes(activeJob.status) && (
            <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn-primary"
                onClick={() => navigate('/profile?tab=stats')}
                style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem' }}
              >
                <BarChart3 size={16} />
                <span>{isEs ? 'Ver mis estadísticas' : 'View my stats'}</span>
              </button>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => navigate('/profile')}
                style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem' }}
              >
                <Layers size={16} />
                <span>{isEs ? 'Ir a mi estantería' : 'Go to my shelf'}</span>
              </button>
              <button
                type="button"
                className="btn-secondary"
                onClick={resetForNewImport}
                style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem' }}
              >
                <RefreshCw size={15} />
                <span>{isEs ? 'Importar otro archivo' : 'Import another file'}</span>
              </button>
            </div>
          )}

          {/* Unmatched items list */}
          {!['pending', 'running'].includes(activeJob.status) && activeJob.failed_items?.length > 0 && (
            <div style={{ borderTop: '1px solid var(--border-color)', paddingTop: '1rem', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
              <h3 style={{ margin: 0, fontSize: '0.95rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                {isEs
                  ? `Requieren revisión manual (${activeJob.failed_items.length})`
                  : `Need manual review (${activeJob.failed_items.length})`}
              </h3>
              <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                {isEs
                  ? 'No se agregaron para evitar errores. Puedes buscarlas directamente en Explorar:'
                  : 'Skipped to avoid wrong matches. You can search them directly in Explore:'}
              </p>
              <div style={{ maxHeight: '280px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                {activeJob.failed_items.map((fi, idx) => {
                  const reviewKey = `${fi.title}::${fi.item_type}::${fi.year || ''}`;
                  const isReviewed = Boolean(reviewedItems[reviewKey]);
                  // For TV Time / Trakt series that may actually be anime, search 'all' so both Series and Anime show up
                  const searchTypeParam = fi.item_type === 'series' ? 'all' : fi.item_type;
                  return (
                    <div
                      key={`${fi.title}-${idx}`}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '0.75rem',
                        padding: '0.5rem 0.75rem',
                        borderRadius: '8px',
                        background: 'var(--bg-secondary)',
                        border: '1px solid var(--border-color)',
                        fontSize: '0.84rem',
                        opacity: isReviewed ? 0.65 : 1,
                      }}
                    >
                      <div style={{ minWidth: 0, overflow: 'hidden' }}>
                        <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{fi.title}</span>
                        {fi.year && <span style={{ color: 'var(--text-muted)', marginLeft: '0.4rem' }}>({fi.year})</span>}
                        <span style={{ color: getCategoryColor(fi.item_type), marginLeft: '0.5rem', fontSize: '0.75rem', fontWeight: 600 }}>
                          {getCategoryLabel(fi.item_type, isEs)}
                        </span>
                        {isReviewed && (
                          <span style={{ color: '#10b981', marginLeft: '0.5rem', fontSize: '0.72rem', fontWeight: 600 }}>
                            ✓ {isEs ? 'Buscada' : 'Searched'}
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        className="btn-secondary"
                        style={{ padding: '0.3rem 0.65rem', fontSize: '0.76rem', display: 'inline-flex', alignItems: 'center', gap: '0.3rem', flexShrink: 0 }}
                        onClick={() => {
                          persistViewingJob(activeJob.id);
                          markItemReviewed(activeJob.id, reviewKey);
                          navigate(`/search?q=${encodeURIComponent(fi.title)}&type=${encodeURIComponent(searchTypeParam)}`);
                        }}
                      >
                        <Search size={13} />
                        <span>{isEs ? 'Buscar' : 'Search'}</span>
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      ) : (
        <>
          {/* Step 1: Upload & Mode Selection */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1.1rem' }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '0.85rem' }}>

              {(sourceHint === 'generic_csv' || preview?.detected_source === 'generic_csv') && (
                <div>
                  <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '0.35rem' }}>
                    {isEs ? 'Categoría por defecto (si el CSV no tiene columna de tipo)' : 'Default category (if CSV has no type column)'}
                  </label>
                  <button
                    type="button"
                    className="input-field"
                    onClick={() => setOpenSheet('defaultType')}
                    style={{
                      width: '100%',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '0.5rem',
                      cursor: 'pointer',
                      textAlign: 'left',
                    }}
                  >
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem' }}>
                      {getCategoryIcon(defaultType, { size: 15, color: getCategoryColor(defaultType) })}
                      <span>{getCategoryLabel(defaultType, isEs)}</span>
                    </span>
                    <ChevronDown size={16} color="var(--text-muted)" style={{ flexShrink: 0 }} />
                  </button>
                </div>
              )}
            </div>

            {/* Drag & Drop Zone */}
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragging(false);
                const f = e.dataTransfer.files?.[0];
                if (f) handleFileChosen(f);
              }}
              onClick={() => fileInputRef.current?.click()}
              style={{
                border: `2px dashed ${isDragging ? 'var(--accent-primary)' : 'var(--border-color)'}`,
                borderRadius: '12px',
                padding: '2rem 1.25rem',
                textAlign: 'center',
                cursor: 'pointer',
                background: isDragging ? 'color-mix(in srgb, var(--accent-primary) 8%, transparent)' : 'var(--bg-secondary)',
                transition: 'border-color 0.2s ease, background 0.2s ease',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: '0.55rem',
              }}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept=".csv,.json,.xml,.gz,.zip"
                style={{ display: 'none' }}
                onChange={(e) => handleFileChosen(e.target.files?.[0] || null)}
              />
              {isPreviewLoading ? (
                <Loader2 size={30} className="spin" color="var(--accent-primary)" />
              ) : (
                <Upload size={30} color="var(--accent-primary)" />
              )}
              <div style={{ fontWeight: 700, fontSize: '0.95rem', color: 'var(--text-primary)' }}>
                {selectedFile
                  ? selectedFile.name
                  : isEs
                  ? 'Arrastra tu archivo aquí o haz clic para seleccionarlo'
                  : 'Drag your export file here or click to browse'}
              </div>
              <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                {isEs
                  ? 'Formatos admitidos: ZIP, CSV, JSON, XML / XML.GZ · Máximo 10 MB (hasta 2.000 obras por archivo)'
                  : 'Supported formats: ZIP, CSV, JSON, XML / XML.GZ · Max 10 MB (up to 2,000 items per file)'}
              </div>
            </div>

            {/* Supported platforms summary chips (deduplicated, with category icons) */}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem', fontSize: '0.75rem', color: 'var(--text-muted)' }}>
              {[
                { name: 'Letterboxd', cats: ['movie'] },
                { name: 'Trakt', cats: ['movie', 'series'] },
                { name: 'IMDb', cats: ['movie', 'series'] },
                { name: 'TV Time', cats: ['series', 'anime'] },
                { name: 'MyAnimeList', cats: ['anime', 'manga'] },
                { name: 'AniList', cats: ['anime', 'manga'] },
                { name: 'Goodreads', cats: ['book'] },
                { name: 'The StoryGraph', cats: ['book'] },
                { name: 'League of Comic Geeks', cats: ['comic'] },
                { name: 'CLZ Comics', cats: ['comic'] },
                { name: 'Playnite · HLTB · CSV', cats: ['game'] },
              ].map((platform) => (
                <span
                  key={platform.name}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.3rem',
                    padding: '0.25rem 0.55rem',
                    borderRadius: '999px',
                    background: 'var(--bg-tertiary)',
                    border: '1px solid var(--border-color)',
                  }}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.2rem' }}>
                    {platform.cats.map((cat) => (
                      <React.Fragment key={cat}>
                        {getCategoryIcon(cat, { size: 13, color: getCategoryColor(cat) })}
                      </React.Fragment>
                    ))}
                  </span>
                  <span>{platform.name}</span>
                </span>
              ))}
            </div>
          </div>

          {/* Step 2: Preview & Start */}
          {preview && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1.15rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.75rem' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem' }}>
                  <FileSpreadsheet size={20} color="var(--accent-primary)" />
                  <div>
                    <h2 style={{ margin: 0, fontSize: '1.1rem', fontWeight: 700 }}>
                      {isEs ? 'Vista previa de importación' : 'Import preview'}
                    </h2>
                    <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                      {isEs ? 'Origen detectado:' : 'Detected source:'}{' '}
                      <strong style={{ color: 'var(--text-primary)' }}>
                        {SOURCE_DISPLAY[preview.detected_source] || preview.detected_source}
                      </strong>{' '}
                      · {preview.total_items} {isEs ? 'obras' : 'items'}
                    </span>
                  </div>
                </div>
              </div>

              {/* Category breakdown pills */}
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
                {Object.entries(preview.by_category).map(([cat, count]) => (
                  <span
                    key={cat}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '0.35rem',
                      padding: '0.35rem 0.7rem',
                      borderRadius: '999px',
                      background: 'var(--bg-tertiary)',
                      border: `1px solid color-mix(in srgb, ${getCategoryColor(cat)} 40%, var(--border-color))`,
                      fontSize: '0.82rem',
                      fontWeight: 600,
                    }}
                  >
                    {getCategoryIcon(cat, { size: 14, color: getCategoryColor(cat) })}
                    <span>{getCategoryLabel(cat, isEs)}</span>
                    <span style={{ color: getCategoryColor(cat) }}>{count}</span>
                  </span>
                ))}
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '1rem', fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                {preview.with_episodes > 0 && (
                  <span>• {preview.with_episodes} {isEs ? 'series/animes con episodios' : 'shows with episodes'}</span>
                )}
                {preview.with_ratings > 0 && (
                  <span>• {preview.with_ratings} {isEs ? 'con calificación' : 'with ratings'}</span>
                )}
                {preview.with_reconsumptions > 0 && (
                  <span>• {preview.with_reconsumptions} {isEs ? 'con reconsumos' : 'with re-consumptions'}</span>
                )}
              </div>

              {/* Generic CSV column mapper (optional) */}
              {preview.detected_source === 'generic_csv' && preview.csv_headers.length > 0 && (
                <div style={{ padding: '0.85rem', borderRadius: '10px', background: 'var(--bg-secondary)', border: '1px solid var(--border-color)' }}>
                  <div style={{ fontSize: '0.82rem', fontWeight: 600, marginBottom: '0.55rem' }}>
                    {isEs ? 'Mapeo opcional de columnas CSV' : 'Optional CSV column mapping'}
                  </div>
                  <div className="import-csv-mapping-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '0.5rem' }}>
                    {[
                      { key: 'title', label: isEs ? 'Título' : 'Title' },
                      { key: 'item_type', label: isEs ? 'Tipo' : 'Type' },
                      { key: 'status', label: isEs ? 'Estado' : 'Status' },
                      { key: 'year', label: isEs ? 'Año' : 'Year' },
                      { key: 'rating', label: isEs ? 'Calificación' : 'Rating' },
                    ].map((f) => (
                      <div key={f.key}>
                        <label style={{ display: 'block', fontSize: '0.72rem', color: 'var(--text-muted)', marginBottom: '0.2rem' }}>{f.label}</label>
                        <button
                          type="button"
                          className="input-field import-csv-mapping-select"
                          onClick={() => setOpenCsvFieldSheet({ key: f.key, label: f.label })}
                          style={{
                            width: '100%',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: '0.5rem',
                            cursor: 'pointer',
                            textAlign: 'left',
                            padding: '0.45rem 0.65rem',
                            fontSize: '0.8rem',
                          }}
                        >
                          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {columnMapping[f.key] || (isEs ? 'Automático' : 'Auto')}
                          </span>
                          <ChevronDown size={15} color="var(--text-muted)" style={{ flexShrink: 0 }} />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Sample items */}
              {preview.sample_items.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
                  <div style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-muted)' }}>
                    {isEs ? 'Muestra de las primeras obras detectadas:' : 'Sample of detected items:'}
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))', gap: '0.45rem' }}>
                    {preview.sample_items.map((s, idx) => (
                      <div
                        key={`${s.title}-${idx}`}
                        style={{
                          padding: '0.5rem 0.7rem',
                          borderRadius: '8px',
                          background: 'var(--bg-secondary)',
                          border: '1px solid var(--border-color)',
                          fontSize: '0.8rem',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '0.15rem',
                        }}
                      >
                        <div style={{ fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={s.title}>
                          {s.title} {s.year ? `(${s.year})` : ''}
                        </div>
                        <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                          <span style={{ color: getCategoryColor(s.item_type), fontWeight: 600 }}>{getCategoryLabel(s.item_type, isEs)}</span>
                          <span>· {s.status}</span>
                          {s.rating ? <span>· ★ {s.rating}</span> : null}
                          {s.episodes_count ? <span>· {s.episodes_count} ep</span> : null}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Conflict mode */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                <label style={{ fontSize: '0.84rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
                  {isEs ? 'Si una obra del archivo ya está en tu estantería:' : 'If an item from the file is already in your shelf:'}
                </label>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '0.65rem' }}>
                  <button
                    type="button"
                    onClick={() => setConflictMode('merge')}
                    style={{
                      textAlign: 'left',
                      padding: '0.8rem 0.95rem',
                      borderRadius: '10px',
                      cursor: 'pointer',
                      border: conflictMode === 'merge' ? '2px solid var(--accent-primary)' : '1px solid var(--border-color)',
                      background: conflictMode === 'merge' ? 'color-mix(in srgb, var(--accent-primary) 12%, var(--bg-secondary))' : 'var(--bg-secondary)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '0.25rem',
                      transition: 'all 0.15s ease',
                    }}
                  >
                    <span style={{ fontSize: '0.86rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                      {isEs ? 'Completar datos faltantes (Recomendado)' : 'Fill in missing data (Recommended)'}
                    </span>
                    <span style={{ fontSize: '0.76rem', color: 'var(--text-secondary)', lineHeight: 1.35 }}>
                      {isEs
                        ? 'Agrega calificaciones, reseñas, episodios vistos o fechas del archivo a obras que ya tienes, sin borrar ni pisar tu progreso.'
                        : 'Adds ratings, reviews, watched episodes, or dates from the file to existing items without overwriting your progress.'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setConflictMode('skip')}
                    style={{
                      textAlign: 'left',
                      padding: '0.8rem 0.95rem',
                      borderRadius: '10px',
                      cursor: 'pointer',
                      border: conflictMode === 'skip' ? '2px solid var(--accent-primary)' : '1px solid var(--border-color)',
                      background: conflictMode === 'skip' ? 'color-mix(in srgb, var(--accent-primary) 12%, var(--bg-secondary))' : 'var(--bg-secondary)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '0.25rem',
                      transition: 'all 0.15s ease',
                    }}
                  >
                    <span style={{ fontSize: '0.86rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                      {isEs ? 'No modificar las que ya tengo' : 'Keep existing unchanged'}
                    </span>
                    <span style={{ fontSize: '0.76rem', color: 'var(--text-secondary)', lineHeight: 1.35 }}>
                      {isEs
                        ? 'Solo importa obras nuevas. Las que ya están en tu estantería quedan intactas.'
                        : 'Only imports new items. Anything already in your shelf stays untouched.'}
                    </span>
                  </button>
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem', flexWrap: 'wrap' }}>
                <button type="button" className="btn-secondary" onClick={resetForNewImport}>
                  {isEs ? 'Limpiar' : 'Clear'}
                </button>
                <button
                  type="button"
                  className="btn-primary"
                  disabled={isStarting || preview.total_items === 0}
                  onClick={handleStartImport}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem' }}
                >
                  {isStarting ? <Loader2 size={16} className="spin" /> : <Upload size={16} />}
                  <span>
                    {isEs ? `Importar ${preview.total_items} obras` : `Import ${preview.total_items} items`}
                  </span>
                </button>
              </div>
            </div>
          )}
        </>
      )}

      <p
        style={{
          margin: '0.25rem 0 0',
          fontSize: '0.73rem',
          color: 'var(--text-muted)',
          textAlign: 'center',
          lineHeight: 1.45,
          opacity: 0.85,
        }}
      >
        {isEs
          ? 'Los nombres de las plataformas mencionadas pertenecen a sus respectivos propietarios y se indican únicamente para describir compatibilidad de exportación.'
          : 'Mentioned platform names belong to their respective owners and are listed solely to describe export format compatibility.'}
      </p>

      <OptionBottomSheet
        isOpen={openSheet === 'source'}
        title={isEs ? 'Plataforma de origen' : 'Source platform'}
        selectedValue={sourceHint}
        options={SOURCE_OPTIONS.map((opt) => ({
          value: opt.id,
          label: isEs ? opt.labelEs : opt.labelEn,
        }))}
        onSelect={(nextSrc) => {
          setSourceHint(nextSrc);
          if (selectedFile) runPreview(selectedFile, nextSrc, defaultType, {});
        }}
        onClose={() => setOpenSheet(null)}
      />

      <OptionBottomSheet
        isOpen={openSheet === 'defaultType'}
        title={isEs ? 'Categoría por defecto' : 'Default category'}
        selectedValue={defaultType}
        options={['movie', 'series', 'anime', 'book', 'comic', 'manga', 'game'].map((cat) => ({
          value: cat,
          label: getCategoryLabel(cat, isEs),
          icon: getCategoryIcon(cat, { size: 16, color: getCategoryColor(cat) }),
        }))}
        onSelect={(nextT) => {
          setDefaultType(nextT);
          if (selectedFile) runPreview(selectedFile, sourceHint, nextT);
        }}
        onClose={() => setOpenSheet(null)}
      />

      <OptionBottomSheet
        isOpen={openCsvFieldSheet !== null}
        title={
          openCsvFieldSheet
            ? (isEs ? `Columna para ${openCsvFieldSheet.label}` : `Column for ${openCsvFieldSheet.label}`)
            : ''
        }
        selectedValue={openCsvFieldSheet ? (columnMapping[openCsvFieldSheet.key] || '') : ''}
        options={[
          { value: '', label: isEs ? 'Automático' : 'Auto' },
          ...(preview?.csv_headers || []).map((h) => ({ value: h, label: h })),
        ]}
        onSelect={(val) => {
          if (!openCsvFieldSheet) return;
          const updated = { ...columnMapping };
          if (!val) {
            delete updated[openCsvFieldSheet.key];
          } else {
            updated[openCsvFieldSheet.key] = val;
          }
          setColumnMapping(updated);
          if (selectedFile) runPreview(selectedFile, 'generic_csv', defaultType, updated);
          setOpenCsvFieldSheet(null);
        }}
        onClose={() => setOpenCsvFieldSheet(null)}
      />
    </div>
  );
};

export default ImportLibrary;
