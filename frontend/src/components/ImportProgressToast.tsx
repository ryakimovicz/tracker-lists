import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocation, useNavigate } from 'react-router-dom';
import { CheckCircle2, Loader2, X } from 'lucide-react';
import { apiClient } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useTranslation } from '../context/LanguageContext';
import { setCachedShelfItems } from '../utils/shelfCache';

interface FloatingImportJob {
  id: number;
  status: 'pending' | 'running' | 'completed' | 'failed' | 'cancelled';
  total_items: number;
  processed_items: number;
  imported_count: number;
}

export const ImportProgressToast: React.FC = () => {
  const { isAuthenticated, user } = useAuth();
  const { language } = useTranslation();
  const location = useLocation();
  const navigate = useNavigate();
  const isEs = language === 'es';

  const [job, setJob] = useState<FloatingImportJob | null>(null);
  const [showCompleted, setShowCompleted] = useState(false);
  const wasActiveRef = useRef(false);
  const pollRef = useRef<number | null>(null);
  const hideTimerRef = useRef<number | null>(null);

  const isOnImportPage = location.pathname === '/import';
  const isSuspended = Boolean(user?.is_suspended);
  const isActive = job?.status === 'pending' || job?.status === 'running';

  const stopPolling = () => {
    if (pollRef.current !== null) {
      window.clearInterval(pollRef.current);
      pollRef.current = null;
    }
  };

  // Initial check once per authenticated session + listen to start/update events from ImportLibrary
  useEffect(() => {
    if (!isAuthenticated || isSuspended) {
      setJob(null);
      setShowCompleted(false);
      wasActiveRef.current = false;
      stopPolling();
      return;
    }

    let cancelled = false;
    apiClient
      .get('/import/jobs/latest')
      .then((res) => {
        if (cancelled) return;
        const latest = res.data?.job as FloatingImportJob | null;
        if (latest && (latest.status === 'pending' || latest.status === 'running')) {
          wasActiveRef.current = true;
          setShowCompleted(false);
          setJob(latest);
        }
      })
      .catch(() => {});

    const handleImportStarted = (e: Event) => {
      const detail = (e as CustomEvent<FloatingImportJob | null>).detail;
      if (detail && (detail.status === 'pending' || detail.status === 'running')) {
        wasActiveRef.current = true;
        setShowCompleted(false);
        setJob(detail);
      }
    };

    const handleImportUpdated = (e: Event) => {
      const detail = (e as CustomEvent<FloatingImportJob | null>).detail;
      if (!detail) {
        setJob(null);
        setShowCompleted(false);
        wasActiveRef.current = false;
        return;
      }
      setJob(detail);
      if (detail.status === 'pending' || detail.status === 'running') {
        wasActiveRef.current = true;
        setShowCompleted(false);
      } else {
        wasActiveRef.current = false;
        setShowCompleted(false);
      }
    };

    window.addEventListener('pathd-import-started', handleImportStarted);
    window.addEventListener('pathd-import-updated', handleImportUpdated);
    return () => {
      cancelled = true;
      window.removeEventListener('pathd-import-started', handleImportStarted);
      window.removeEventListener('pathd-import-updated', handleImportUpdated);
      stopPolling();
      if (hideTimerRef.current !== null) {
        window.clearTimeout(hideTimerRef.current);
      }
    };
  }, [isAuthenticated, isSuspended]);

  // Poll only while active and NOT on /import (ImportLibrary handles its own polling there)
  useEffect(() => {
    stopPolling();
    if (!isAuthenticated || isSuspended || isOnImportPage || !isActive || !job?.id) {
      return;
    }

    const fetchStatus = async () => {
      try {
        const res = await apiClient.get(`/import/jobs/${job.id}`);
        const updated = res.data as FloatingImportJob;
        setJob(updated);
        if (updated.status !== 'pending' && updated.status !== 'running') {
          stopPolling();
          if (updated.status === 'completed' && wasActiveRef.current) {
            wasActiveRef.current = false;
            setShowCompleted(true);
            setCachedShelfItems([]);
            window.dispatchEvent(new CustomEvent('library-updated'));
            if (hideTimerRef.current !== null) window.clearTimeout(hideTimerRef.current);
            hideTimerRef.current = window.setTimeout(() => {
              setShowCompleted(false);
            }, 6000);
          } else {
            wasActiveRef.current = false;
          }
        }
      } catch {
        // Ignore transient network errors
      }
    };

    // Fetch immediately on leaving /import so numbers are fresh right away
    fetchStatus();
    pollRef.current = window.setInterval(fetchStatus, 2500);

    return () => stopPolling();
  }, [isAuthenticated, isSuspended, isOnImportPage, isActive, job?.id]);

  // If user enters /import while completed toast is showing, clear it
  useEffect(() => {
    if (isOnImportPage && showCompleted) {
      setShowCompleted(false);
    }
  }, [isOnImportPage, showCompleted]);

  if (!isAuthenticated || isSuspended || isOnImportPage || typeof document === 'undefined') {
    return null;
  }
  if (!job || (!isActive && !showCompleted)) {
    return null;
  }

  const total = Math.max(0, job.total_items || 0);
  const processed = Math.min(total, Math.max(0, job.processed_items || 0));
  const percent = total > 0 ? Math.min(100, Math.round((processed / total) * 100)) : 0;

  const content = (
    <div
      role="status"
      aria-live="polite"
      className="import-floating-pill"
      onClick={() => navigate('/import')}
      title={isEs ? 'Ver progreso de la importación' : 'View import progress'}
    >
      <div className="import-floating-pill-row">
        {isActive ? (
          <Loader2 size={16} className="spin" color="var(--accent-primary)" style={{ flexShrink: 0 }} />
        ) : (
          <CheckCircle2 size={16} color="#10b981" style={{ flexShrink: 0 }} />
        )}

        <div className="import-floating-pill-text">
          {isActive ? (
            <>
              <span className="import-floating-pill-label">
                {isEs ? 'Importando' : 'Importing'}
              </span>
              <span className="import-floating-pill-stats">
                {processed}/{total} · {percent}%
              </span>
            </>
          ) : (
            <>
              <span className="import-floating-pill-label">
                {isEs ? 'Importación lista' : 'Import complete'}
              </span>
              <span className="import-floating-pill-stats">
                +{job.imported_count}
              </span>
            </>
          )}
        </div>

        {!isActive && (
          <button
            type="button"
            className="import-floating-pill-close"
            onClick={(e) => {
              e.stopPropagation();
              setShowCompleted(false);
            }}
            aria-label={isEs ? 'Cerrar aviso' : 'Close notice'}
          >
            <X size={14} />
          </button>
        )}
      </div>

      {isActive && (
        <div className="import-floating-pill-bar-track">
          <div
            className="import-floating-pill-bar-fill"
            style={{ width: `${percent}%` }}
          />
        </div>
      )}
    </div>
  );

  return createPortal(content, document.body);
};

export default ImportProgressToast;
