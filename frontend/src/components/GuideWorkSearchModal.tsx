import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Plus, X, CheckCircle } from 'lucide-react';
import { SearchPanel } from './SearchPanel';

export interface GuideWorkSearchModalProps {
  isOpen: boolean;
  onClose: () => void;
  language: string;
  t: (key: string) => string;
  addedIds: string[];
  onSelectItem: (item: any) => void;
  setZoomedImage?: (url: string) => void;
  successMsg?: string | null;
}

export const GuideWorkSearchModal: React.FC<GuideWorkSearchModalProps> = ({
  isOpen,
  onClose,
  language,
  t,
  addedIds,
  onSelectItem,
  setZoomedImage,
  successMsg,
}) => {
  const [searchPanels, setSearchPanels] = useState<string[]>(['initial']);
  const [activeSearchPanelId, setActiveSearchPanelId] = useState<string>('initial');
  const pushedHistoryRef = useRef(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  // Reset panels whenever modal opens, and wire history.state + popstate + Escape
  useEffect(() => {
    if (!isOpen) return;

    setSearchPanels(['initial']);
    setActiveSearchPanelId('initial');

    if (!window.history.state?.guideWorkSearchModal) {
      window.history.pushState(
        { ...(window.history.state || {}), guideWorkSearchModal: true },
        '',
        window.location.href
      );
      pushedHistoryRef.current = true;
    }

    const handlePopState = () => {
      if (!window.history.state?.guideWorkSearchModal) {
        pushedHistoryRef.current = false;
        onCloseRef.current();
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        requestClose();
      }
    };

    window.addEventListener('popstate', handlePopState);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('popstate', handlePopState);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  const requestClose = () => {
    if (pushedHistoryRef.current && window.history.state?.guideWorkSearchModal) {
      pushedHistoryRef.current = false;
      window.history.back();
    } else {
      pushedHistoryRef.current = false;
      onClose();
    }
  };

  if (!isOpen) return null;

  return createPortal(
    <div
      className="create-guide-search-overlay"
      onClick={requestClose}
      style={{
        position: 'fixed',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        background: 'rgba(0,0,0,0.6)',
        backdropFilter: 'blur(4px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 2000,
        overscrollBehavior: 'contain',
      }}
    >
      <div
        className="glass-card create-guide-search-modal"
        style={{ transform: 'none' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="create-guide-search-header"
          style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.65rem' }}
        >
          <h3 style={{ margin: 0, fontSize: '1.1rem', flex: 1, minWidth: 0 }}>
            {language === 'es' ? 'Añadir obra' : 'Add Item'}
          </h3>
          <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexShrink: 0 }}>
            <button
              type="button"
              onClick={() => {
                if (searchPanels.length < 10) {
                  const newId = `panel-${Date.now()}`;
                  setSearchPanels((prev) => [...prev, newId]);
                  setActiveSearchPanelId(newId);
                }
              }}
              disabled={searchPanels.length >= 10}
              className="btn-primary create-guide-add-search-btn"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.35rem',
                padding: '0.4rem 0.8rem',
                opacity: searchPanels.length >= 10 ? 0.5 : 1,
              }}
            >
              <Plus size={14} /> <span>{language === 'es' ? 'Nueva búsqueda' : 'New Search'}</span>
            </button>
            <button
              type="button"
              className="create-guide-search-close-btn"
              onClick={requestClose}
              title={language === 'es' ? 'Cerrar' : 'Close'}
              aria-label={language === 'es' ? 'Cerrar' : 'Close'}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                width: '36px',
                height: '36px',
                borderRadius: '10px',
                border: '1px solid var(--border-color)',
                background: 'var(--bg-tertiary)',
                color: 'var(--text-primary)',
                cursor: 'pointer',
                padding: 0,
                flexShrink: 0,
              }}
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {searchPanels.length > 1 && (
          <div className="create-guide-search-tabs-mobile">
            {searchPanels.map((panelId, pIdx) => {
              const isActive =
                activeSearchPanelId === panelId ||
                (!searchPanels.includes(activeSearchPanelId) && pIdx === 0);
              return (
                <div
                  key={panelId}
                  className={`create-guide-search-tab-pill ${isActive ? 'active' : ''}`}
                  onClick={() => setActiveSearchPanelId(panelId)}
                >
                  <span>{language === 'es' ? `Búsqueda ${pIdx + 1}` : `Search ${pIdx + 1}`}</span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setSearchPanels((prev) => {
                        const next = prev.filter((p) => p !== panelId);
                        if (activeSearchPanelId === panelId && next.length > 0) {
                          setActiveSearchPanelId(next[Math.max(0, pIdx - 1)]);
                        }
                        return next;
                      });
                    }}
                    aria-label={language === 'es' ? 'Cerrar búsqueda' : 'Close search'}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      background: 'transparent',
                      border: 'none',
                      color: 'inherit',
                      cursor: 'pointer',
                      padding: '2px',
                      opacity: 0.75,
                    }}
                  >
                    <X size={13} />
                  </button>
                </div>
              );
            })}
          </div>
        )}

        {successMsg &&
          createPortal(
            <div
              className="create-guide-toast"
              style={{
                position: 'fixed',
                bottom: '1.5rem',
                left: '50%',
                transform: 'translateX(-50%)',
                zIndex: 2500,
                background: 'rgba(15, 23, 42, 0.96)',
                border: '1px solid rgba(16, 185, 129, 0.55)',
                color: '#10b981',
                padding: '0.6rem 1.15rem',
                borderRadius: '999px',
                boxShadow: '0 8px 24px rgba(0, 0, 0, 0.45)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '0.45rem',
                fontSize: '0.88rem',
                fontWeight: 600,
                pointerEvents: 'none',
                width: 'max-content',
                maxWidth: 'calc(100vw - 2rem)',
                boxSizing: 'border-box',
                textAlign: 'center',
              }}
            >
              <CheckCircle size={16} style={{ flexShrink: 0 }} />
              <span>{successMsg}</span>
            </div>,
            document.body
          )}

        <div
          className="create-guide-search-panels-wrap"
          style={{
            display: 'flex',
            gap: '1rem',
            overflowX: 'auto',
            overflowY: 'auto',
            padding: '0.5rem 0',
            flexWrap: 'wrap',
            justifyContent: 'center',
            overscrollBehavior: 'contain',
            flex: 1,
            minHeight: 0,
          }}
        >
          {searchPanels.map((panelId, pIdx) => {
            const isActiveOnMobile =
              activeSearchPanelId === panelId ||
              (!searchPanels.includes(activeSearchPanelId) && pIdx === 0);
            return (
              <div
                key={panelId}
                className={`create-guide-search-panel-slot ${isActiveOnMobile ? 'is-mobile-active' : ''}`}
              >
                <SearchPanel
                  id={panelId}
                  onRemove={(id) => {
                    setSearchPanels((prev) => {
                      const next = prev.filter((p) => p !== id);
                      if (activeSearchPanelId === id && next.length > 0) {
                        setActiveSearchPanelId(next[Math.max(0, pIdx - 1)]);
                      }
                      return next;
                    });
                  }}
                  canRemove={searchPanels.length > 1}
                  language={language}
                  t={t}
                  addedIds={addedIds}
                  onSelectItem={onSelectItem}
                  setZoomedImage={setZoomedImage || (() => {})}
                />
              </div>
            );
          })}
        </div>
      </div>
    </div>,
    document.body
  );
};
