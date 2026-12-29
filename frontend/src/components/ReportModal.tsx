import React, { useEffect, useRef, useState } from 'react';
import ReactDOM from 'react-dom';
import { Flag, X, CheckCircle2, AlertCircle } from 'lucide-react';
import { useTranslation } from '../context/LanguageContext';

export interface ReportModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (reason: string) => Promise<void>;
  targetLabel?: string;
  includeSpoilerOption?: boolean;
}

const PRESET_REASONS = [
  { id: 'spam', es: 'Spam o publicidad', en: 'Spam or advertising' },
  { id: 'spoiler', es: 'Spoilers sin marcar', en: 'Unmarked spoilers', reviewOnly: true },
  { id: 'harassment', es: 'Acoso o lenguaje ofensivo', en: 'Harassment or offensive language' },
  { id: 'inappropriate', es: 'Contenido inapropiado', en: 'Inappropriate content' },
  { id: 'other', es: 'Otro motivo', en: 'Other reason' },
] as const;

export const ReportModal: React.FC<ReportModalProps> = ({
  isOpen,
  onClose,
  onSubmit,
  targetLabel,
  includeSpoilerOption = false
}) => {
  const { language } = useTranslation();
  const isEs = language === 'es';
  const visiblePresets = PRESET_REASONS.filter(
    (p) => !('reviewOnly' in p && p.reviewOnly) || includeSpoilerOption
  );

  const [selectedPreset, setSelectedPreset] = useState<string>('spam');
  const [extraDetails, setExtraDetails] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);

  const pushedHistoryRef = useRef(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!isOpen) {
      setSelectedPreset('spam');
      setExtraDetails('');
      setSubmitting(false);
      setErrorMsg(null);
      setSubmitted(false);
      return;
    }

    if (!pushedHistoryRef.current) {
      window.history.pushState(
        { ...(window.history.state || {}), reportModal: true },
        ''
      );
      pushedHistoryRef.current = true;
    }

    const handlePopState = () => {
      if (pushedHistoryRef.current && !window.history.state?.reportModal) {
        pushedHistoryRef.current = false;
        onCloseRef.current();
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        if (pushedHistoryRef.current && window.history.state?.reportModal) {
          pushedHistoryRef.current = false;
          window.history.back();
        }
        onCloseRef.current();
      }
    };

    window.addEventListener('popstate', handlePopState);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('popstate', handlePopState);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  const handleClose = () => {
    if (pushedHistoryRef.current && window.history.state?.reportModal) {
      pushedHistoryRef.current = false;
      window.history.back();
    }
    onClose();
  };

  if (!isOpen) return null;

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const preset = PRESET_REASONS.find((p) => p.id === selectedPreset);
    const detailsTrimmed = extraDetails.trim();

    if (selectedPreset === 'other' && !detailsTrimmed) {
      setErrorMsg(isEs ? 'Por favor, describe el motivo del reporte.' : 'Please describe the reason for the report.');
      return;
    }

    const presetText = preset ? (isEs ? preset.es : preset.en) : '';
    const finalReason =
      selectedPreset === 'other'
        ? detailsTrimmed
        : detailsTrimmed
          ? `${presetText}: ${detailsTrimmed}`
          : presetText;

    setSubmitting(true);
    try {
      await onSubmit(finalReason.slice(0, 250));
      setSubmitted(true);
      setTimeout(() => {
        handleClose();
      }, 1100);
    } catch (err: any) {
      const detail = err?.response?.data?.detail;
      if (typeof detail === 'string' && detail.trim()) {
        if (detail.toLowerCase().includes('already reported')) {
          setErrorMsg(isEs ? 'Ya habías reportado este contenido.' : 'You have already reported this content.');
        } else if (detail.toLowerCase().includes('rating-only')) {
          setErrorMsg(isEs ? 'Solo se pueden reportar reseñas que incluyan texto.' : 'Rating-only reviews without text cannot be reported.');
        } else {
          setErrorMsg(detail);
        }
      } else {
        setErrorMsg(isEs ? 'No se pudo enviar el reporte. Inténtalo nuevamente.' : 'Could not submit the report. Please try again.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const modalNode = (
    <div
      className="content-modal-overlay replace-favorite-modal-overlay report-modal-overlay"
      onClick={handleClose}
      style={{ zIndex: 95 }}
    >
      <div
        className="modal-card report-modal-card"
        style={{
          maxWidth: '440px',
          width: '100%',
          display: 'flex',
          flexDirection: 'column',
          gap: '1rem',
          position: 'relative',
          padding: '1.35rem 1.4rem'
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          className="report-modal-close-btn"
          onClick={handleClose}
          aria-label={isEs ? 'Cerrar' : 'Close'}
          style={{
            position: 'absolute',
            top: '0.9rem',
            right: '0.9rem',
            background: 'transparent',
            border: 'none',
            color: 'var(--text-muted)',
            cursor: 'pointer',
            padding: '0.25rem'
          }}
        >
          <X size={19} />
        </button>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', paddingRight: '1.5rem' }}>
          <div
            style={{
              width: '32px',
              height: '32px',
              borderRadius: '8px',
              background: 'rgba(239, 68, 68, 0.14)',
              color: '#ef4444',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0
            }}
          >
            <Flag size={16} />
          </div>
          <div>
            <h3 style={{ margin: 0, fontSize: '1.08rem', color: 'var(--text-primary)' }}>
              {targetLabel
                ? (isEs ? `Reportar ${targetLabel}` : `Report ${targetLabel}`)
                : (isEs ? 'Reportar contenido' : 'Report content')}
            </h3>
            <p style={{ margin: '0.15rem 0 0', fontSize: '0.8rem', color: 'var(--text-muted)' }}>
              {isEs ? 'Indícanos qué ocurre para que el equipo de moderación lo revise.' : 'Tell us what is wrong so our moderation team can review it.'}
            </p>
          </div>
        </div>

        {submitted ? (
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: '0.5rem',
              padding: '1.25rem 0.5rem',
              textAlign: 'center',
              color: '#10b981'
            }}
          >
            <CheckCircle2 size={32} />
            <div style={{ fontWeight: 700, fontSize: '0.96rem', color: 'var(--text-primary)' }}>
              {isEs ? 'Reporte enviado' : 'Report submitted'}
            </div>
            <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
              {isEs ? 'Gracias por ayudarnos a mantener la comunidad cuidada.' : 'Thank you for helping keep the community safe.'}
            </div>
          </div>
        ) : (
          <form onSubmit={handleFormSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
              {visiblePresets.map((preset) => {
                const active = selectedPreset === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    className="report-modal-option"
                    onClick={() => {
                      setSelectedPreset(preset.id);
                      setErrorMsg(null);
                    }}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '0.6rem 0.8rem',
                      borderRadius: '9px',
                      border: active ? '1.5px solid #ef4444' : '1px solid var(--border-color)',
                      background: active ? 'rgba(239, 68, 68, 0.1)' : 'var(--bg-secondary)',
                      color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                      fontSize: '0.86rem',
                      fontWeight: active ? 600 : 500,
                      cursor: 'pointer',
                      textAlign: 'left',
                      transition: 'all 0.15s ease'
                    }}
                  >
                    <span>{isEs ? preset.es : preset.en}</span>
                    <span
                      style={{
                        width: '14px',
                        height: '14px',
                        borderRadius: '50%',
                        border: active ? '4px solid #ef4444' : '1.5px solid var(--text-muted)',
                        boxSizing: 'border-box',
                        flexShrink: 0
                      }}
                    />
                  </button>
                );
              })}
            </div>

            <div>
              <textarea
                className="report-modal-textarea"
                value={extraDetails}
                onChange={(e) => setExtraDetails(e.target.value)}
                maxLength={200}
                rows={2}
                placeholder={
                  selectedPreset === 'other'
                    ? (isEs ? 'Describe brevemente el motivo...' : 'Briefly describe the reason...')
                    : (isEs ? 'Detalles adicionales (opcional)...' : 'Additional details (optional)...')
                }
                style={{
                  width: '100%',
                  resize: 'vertical',
                  padding: '0.6rem 0.75rem',
                  borderRadius: '8px',
                  border: '1px solid var(--border-color)',
                  background: 'var(--bg-secondary)',
                  color: 'var(--text-primary)',
                  fontSize: '0.84rem',
                  fontFamily: 'inherit',
                  boxSizing: 'border-box'
                }}
              />
            </div>

            {errorMsg && (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.45rem',
                  padding: '0.55rem 0.75rem',
                  borderRadius: '8px',
                  background: 'rgba(239, 68, 68, 0.12)',
                  border: '1px solid rgba(239, 68, 68, 0.35)',
                  color: '#ef4444',
                  fontSize: '0.82rem'
                }}
              >
                <AlertCircle size={15} style={{ flexShrink: 0 }} />
                <span>{errorMsg}</span>
              </div>
            )}

            <div className="report-modal-actions" style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.6rem', marginTop: '0.2rem' }}>
              <button
                type="button"
                onClick={handleClose}
                disabled={submitting}
                className="btn-secondary report-modal-btn"
                style={{ padding: '0.52rem 1rem', fontSize: '0.85rem' }}
              >
                {isEs ? 'Cancelar' : 'Cancel'}
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="btn-primary report-modal-btn"
                style={{
                  padding: '0.52rem 1.15rem',
                  fontSize: '0.85rem',
                  background: '#ef4444',
                  borderColor: '#ef4444',
                  color: '#fff',
                  '--btn-bg': '#ef4444',
                  '--btn-hover-bg': '#dc2626',
                  '--btn-glow': 'rgba(239, 68, 68, 0.3)',
                  '--btn-glow-hover': 'rgba(239, 68, 68, 0.5)'
                } as React.CSSProperties}
              >
                {submitting ? (isEs ? 'Enviando...' : 'Sending...') : (isEs ? 'Enviar reporte' : 'Submit report')}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );

  return ReactDOM.createPortal(modalNode, document.body);
};

export default ReportModal;
