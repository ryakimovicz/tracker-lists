import React, { useEffect, useRef } from 'react';
import ReactDOM from 'react-dom';
import { useTranslation } from '../context/LanguageContext';
import { MediaPoster } from './MediaPoster';
import { ArrowRight, Crown, X } from 'lucide-react';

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

    window.addEventListener('popstate', handlePopState);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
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
        {/* Close Button */}
        <button
          onClick={handleClose}
          style={{
            position: 'absolute',
            top: '1rem',
            right: '1rem',
            background: 'transparent',
            border: 'none',
            color: 'var(--text-muted)',
            cursor: 'pointer',
            padding: '0.25rem'
          }}
        >
          <X size={20} />
        </button>

        {/* Header */}
        <div>
          <h3 style={{ margin: '0 0 0.5rem 0', fontSize: '1.25rem' }}>
            {isPro 
              ? (isEs ? 'Límite de 10 favoritos alcanzado' : '10 Favorites Limit Reached')
              : (isEs ? '¿Reemplazar obra favorita?' : 'Replace Favorite?')
            }
          </h3>
          <p style={{ margin: 0, fontSize: '0.9rem', color: 'var(--text-secondary)' }}>
            {isPro
              ? (isEs 
                  ? `Ya tienes 10 ${t('media' + newItem.item_type.charAt(0).toUpperCase() + newItem.item_type.slice(1))} en favoritos. Selecciona cuál deseas reemplazar por "${newItem.title}":`
                  : `You already have 10 favorites in this category. Choose which one to replace with "${newItem.title}":`)
              : (isEs 
                  ? `En el plan gratuito puedes tener 1 favorito por categoría. Si continúas, se actualizará tu favorito en tu perfil.`
                  : `Free plan allows 1 favorite per category. If you continue, your profile favorite will be updated.`)
            }
          </p>
        </div>

        {/* Body for Free Users: Side-by-Side visual comparison */}
        {!isPro && currentActive && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
            <div style={{ 
              display: 'flex', 
              alignItems: 'center', 
              justifyContent: 'space-between', 
              gap: '1rem',
              background: 'var(--bg-secondary)',
              padding: '1.25rem',
              borderRadius: '12px',
              border: '1px solid var(--border-color)'
            }}>
              {/* Current Active Favorite */}
              <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', gap: '0.5rem' }}>
                <span style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase' }}>
                  {isEs ? 'Actual' : 'Current'}
                </span>
                <div style={{
                  width: currentActive.item_type === 'music' && currentActive.external_id?.startsWith('artist:') ? '100px' : '90px',
                  height: currentActive.item_type === 'music' && currentActive.external_id?.startsWith('artist:') ? '100px' : '130px',
                  borderRadius: currentActive.item_type === 'music' && currentActive.external_id?.startsWith('artist:') ? '50%' : '8px',
                  overflow: 'hidden'
                }}>
                  <MediaPoster
                    src={currentActive.image_url}
                    title={currentActive.title}
                    itemType={currentActive.item_type}
                    height="100%"
                    width="100%"
                    borderRadius={currentActive.item_type === 'music' && currentActive.external_id?.startsWith('artist:') ? '50%' : '8px'}
                  />
                </div>
                <span style={{ fontSize: '0.85rem', fontWeight: 600, maxWidth: '110px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={currentActive.title}>
                  {currentActive.title}
                </span>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--accent-primary)' }}>
                <ArrowRight size={24} />
              </div>

              {/* New Favorite To Feature */}
              <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', gap: '0.5rem' }}>
                <span style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--accent-primary)', textTransform: 'uppercase' }}>
                  {isEs ? 'Nuevo' : 'New'}
                </span>
                <div style={{
                  width: newItem.item_type === 'music' && newItem.external_id?.startsWith('artist:') ? '100px' : '90px',
                  height: newItem.item_type === 'music' && newItem.external_id?.startsWith('artist:') ? '100px' : '130px',
                  borderRadius: newItem.item_type === 'music' && newItem.external_id?.startsWith('artist:') ? '50%' : '8px',
                  overflow: 'hidden',
                  border: '2px solid var(--accent-primary)'
                }}>
                  <MediaPoster
                    src={newItem.image_url}
                    title={newItem.title}
                    itemType={newItem.item_type}
                    height="100%"
                    width="100%"
                    borderRadius={newItem.item_type === 'music' && newItem.external_id?.startsWith('artist:') ? '50%' : '8px'}
                  />
                </div>
                <span style={{ fontSize: '0.85rem', fontWeight: 600, maxWidth: '110px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={newItem.title}>
                  {newItem.title}
                </span>
              </div>
            </div>

            {/* Pro Upsell Callout */}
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
                <strong style={{ color: '#f59e0b' }}>{isEs ? '¿Quieres mantener ambas?' : 'Want to keep both?'}</strong>
                <span style={{ color: 'var(--text-secondary)', display: 'block' }}>
                  {isEs ? 'Activa un pack o Pathd Premium para guardar hasta 10 favoritos en esta categoría.' : 'Upgrade to a pack or Pathd Premium to save up to 10 favorites in this category.'}
                </span>
              </div>
            </div>

            {/* Action Buttons */}
            <div style={{ display: 'flex', gap: '0.75rem', justifyContent: 'flex-end' }}>
              <button onClick={handleClose} className="btn-secondary" style={{ padding: '0.6rem 1.25rem' }}>
                {isEs ? 'Cancelar' : 'Cancel'}
              </button>
              <button onClick={() => handleSelectToReplace(currentActive.id)} className="btn-primary" style={{ padding: '0.6rem 1.5rem' }}>
                {isEs ? 'Confirmar y reemplazar' : 'Confirm & Replace'}
              </button>
            </div>
          </div>
        )}

        {/* Body for Pro Users (10/10 slots full): List to choose which one to replace */}
        {isPro && (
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
                    width: fav.item_type === 'music' && fav.external_id?.startsWith('artist:') ? '80px' : '80px',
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

            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '0.5rem' }}>
              <button onClick={handleClose} className="btn-secondary" style={{ padding: '0.6rem 1.25rem' }}>
                {isEs ? 'Cancelar' : 'Cancel'}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );

  return ReactDOM.createPortal(modalNode, document.body);
};
export default ReplaceFavoriteModal;
