import React, { useEffect, useRef } from 'react';
import ReactDOM from 'react-dom';
import { useTranslation } from '../context/LanguageContext';
import { MediaPoster } from './MediaPoster';
import { ArrowRight, Crown } from 'lucide-react';

interface LibraryItem {
  id: number;
  external_id?: string | null;
  title: string;
  item_type: string;
  image_url?: string | null;
}


interface ReplaceFavoriteModalProps {
  isOpen: boolean;
  onClose: () => void;
  newItem: LibraryItem | null;
  currentFavorites: LibraryItem[];
  isPro: boolean;
  onConfirmReplace: (itemToReplaceId: number, newItemId: number) => Promise<void>;
  onOpenProModal: () => void;
}

export const ReplaceFavoriteModal: React.FC<ReplaceFavoriteModalProps> = ({
  isOpen,
  onClose,
  newItem,
  currentFavorites,
  isPro,
  onConfirmReplace,
  onOpenProModal
}) => {
  const { language, t } = useTranslation();
  const isEs = language === 'es';
  const pushedHistoryRef = useRef(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const handleClose = () => {
    if (typeof window !== 'undefined' && pushedHistoryRef.current) {
      pushedHistoryRef.current = false;
      if (window.history.state?.replaceFavoriteModal) {
        window.history.back();
        return;
      }
    }
    onCloseRef.current();
  };

  useEffect(() => {
    if (!isOpen || !newItem || typeof window === 'undefined') return;

    if (!pushedHistoryRef.current) {
      const nextState = { ...(window.history.state || {}), replaceFavoriteModal: true };
      window.history.pushState(nextState, '', window.location.href);
      pushedHistoryRef.current = true;
    }

    const handlePopState = () => {
      if (!window.history.state?.replaceFavoriteModal) {
        pushedHistoryRef.current = false;
        onCloseRef.current();
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') handleClose();
    };

    const prevBodyOverflow = document.body.style.overflow;
    const prevHtmlOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';

    window.addEventListener('popstate', handlePopState);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = prevBodyOverflow;
      document.documentElement.style.overflow = prevHtmlOverflow;
      window.removeEventListener('popstate', handlePopState);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, newItem]);

  if (!isOpen || !newItem) return null;

  const handleSelectToReplace = async (itemToReplaceId: number) => {
    await onConfirmReplace(itemToReplaceId, newItem.id);
    handleClose();
  };

  const currentActive = currentFavorites[0];

  const modalNode = (
    <div 
      className="replace-favorite-modal-overlay" 
      style={{
        position: 'fixed',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        background: 'rgba(0, 0, 0, 0.78)',
        backdropFilter: 'blur(6px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '1rem',
        overscrollBehavior: 'contain',
        zIndex: 3500
      }} 
      onClick={handleClose}
    >
      <div 
        className="modal-card" 
        style={{ 
          maxWidth: isPro ? '640px' : '480px', 
          width: '100%', 
          maxHeight: '90vh', 
          overflowY: 'auto',
          overscrollBehavior: 'contain',
          display: 'flex',
          flexDirection: 'column',
          gap: '1.5rem',
          position: 'relative',
          '--accent-primary': `var(--color-${newItem.item_type || 'movie'})`,
          '--accent-hover': `var(--color-${newItem.item_type || 'movie'})`,
          '--accent-text': `var(--color-text-${newItem.item_type || 'movie'}, #ffffff)`,
          '--accent-text-hover': `var(--color-text-${newItem.item_type || 'movie'}, #ffffff)`,
        } as React.CSSProperties}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div>
          <h3 style={{ margin: '0 0 0.5rem 0', fontSize: '1.25rem' }}>
            {isPro
              ? (isEs ? 'Límite de 10 favoritos alcanzado' : '10 Favorites Limit Reached')
              : (isEs ? 'Límite de 3 favoritos alcanzado' : '3 Favorites Limit Reached')
            }
          </h3>
          <p style={{ margin: 0, fontSize: '0.9rem', color: 'var(--text-secondary)' }}>
            {isPro
              ? (isEs
                  ? `Ya tienes 10 ${t('media' + newItem.item_type.charAt(0).toUpperCase() + newItem.item_type.slice(1))} en favoritos. Selecciona cuál deseas reemplazar por "${newItem.title}":`
                  : `You already have 10 favorites in this category. Choose which one to replace with "${newItem.title}":`)
              : (isEs
                  ? `En el plan gratuito puedes tener hasta 3 favoritos por categoría. Selecciona cuál deseas reemplazar por "${newItem.title}":`
                  : `Free plan allows up to 3 favorites per category. Choose which one to replace with "${newItem.title}":`)
            }
          </p>
        </div>

        {/* Body: Selectable favorites grid for both Free (3/3) and Pro (10/10) */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(130px, 1fr))', gap: '1rem', maxHeight: '420px', overflowY: 'auto', padding: '0.5rem 0' }}>
            {currentFavorites.map((fav) => (
              <div
                key={fav.id}
                className="glass-card"
                style={{
                  padding: '0.75rem',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: '0.5rem',
                  textAlign: 'center',
                  borderRadius: '10px'
                }}
              >
                <div style={{
                  width: '80px',
                  height: fav.item_type === 'music' && fav.external_id?.startsWith('artist:') ? '80px' : '115px',
                  borderRadius: fav.item_type === 'music' && fav.external_id?.startsWith('artist:') ? '50%' : '6px',
                  overflow: 'hidden'
                }}>
                  <MediaPoster
                    src={fav.image_url}
                    title={fav.title}
                    itemType={fav.item_type}
                    height="100%"
                    width="100%"
                    borderRadius={fav.item_type === 'music' && fav.external_id?.startsWith('artist:') ? '50%' : '6px'}
                  />
                </div>
                <span style={{ fontSize: '0.8rem', fontWeight: 600, maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={fav.title}>
                  {fav.title}
                </span>
                <button
                  onClick={() => handleSelectToReplace(fav.id)}
                  className="btn-secondary"
                  style={{ fontSize: '0.75rem', padding: '0.3rem 0.5rem', width: '100%', borderColor: 'var(--accent-primary)', color: 'var(--accent-primary)' }}
                >
                  {isEs ? 'Reemplazar' : 'Replace'}
                </button>
              </div>
            ))}
          </div>

          {!isPro && (
            <div
              onClick={() => {
                onOpenProModal();
              }}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '0.75rem',
                padding: '0.85rem 1rem',
                background: 'linear-gradient(135deg, rgba(245, 158, 11, 0.12), rgba(124, 58, 237, 0.12))',
                borderRadius: '10px',
                border: '1px solid rgba(245, 158, 11, 0.3)',
                cursor: 'pointer'
              }}
            >
              <Crown size={20} color="#f59e0b" style={{ flexShrink: 0 }} />
              <div style={{ fontSize: '0.82rem', textAlign: 'left', lineHeight: 1.3 }}>
                <strong style={{ color: '#f59e0b' }}>{isEs ? '¿Quieres guardar más?' : 'Want to save more?'}</strong>
                <span style={{ color: 'var(--text-secondary)', display: 'block' }}>
                  {isEs ? 'Activa Pathd Premium para guardar hasta 10 favoritos por categoría.' : 'Upgrade to Pathd Premium to save up to 10 favorites per category.'}
                </span>
              </div>
            </div>
          )}

          <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '0.5rem' }}>
            <button onClick={handleClose} className="btn-secondary" style={{ padding: '0.6rem 1.25rem' }}>
              {isEs ? 'Cancelar' : 'Cancel'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );

  return ReactDOM.createPortal(modalNode, document.body);
};
export default ReplaceFavoriteModal;
