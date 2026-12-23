import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { getCategoryColor, getCategoryIcon, getCategorySingularLabel } from '../utils/categoryOrder';

export interface EditManualItemModalProps {
  isOpen: boolean;
  initialTitle: string;
  initialDescription: string;
  initialItemType: string;
  language: string;
  isLight: boolean;
  onCancel: () => void;
  onSave: (data: { title: string; description: string; itemType: string }) => void;
}

export const EditManualItemModal: React.FC<EditManualItemModalProps> = ({
  isOpen,
  initialTitle,
  initialDescription,
  initialItemType,
  language,
  isLight,
  onCancel,
  onSave,
}) => {
  const [title, setTitle] = useState(initialTitle);
  const [description, setDescription] = useState(initialDescription);
  const [itemType, setItemType] = useState(initialItemType || 'custom');

  useEffect(() => {
    if (isOpen) {
      setTitle(initialTitle);
      setDescription(initialDescription);
      setItemType(initialItemType || 'custom');
    }
  }, [isOpen, initialTitle, initialDescription, initialItemType]);

  if (!isOpen) return null;

  const isMobile = typeof window !== 'undefined' && window.innerWidth <= 768;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedTitle = title.trim();
    if (!trimmedTitle) return;
    onSave({
      title: trimmedTitle,
      description: description.trim(),
      itemType: itemType || 'custom',
    });
  };

  return createPortal(
    <div
      className="modal-overlay"
      onClick={onCancel}
      style={{
        position: 'fixed',
        top: isMobile ? 'calc(56px + env(safe-area-inset-top, 0px))' : 0,
        bottom: isMobile ? 'calc(56px + env(safe-area-inset-bottom, 0px))' : 0,
        left: isMobile ? 0 : '250px',
        right: 0,
        background: 'rgba(0, 0, 0, 0.55)',
        backdropFilter: 'blur(4px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '1rem',
        zIndex: 1200,
      }}
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: '400px',
          background: isLight ? '#ffffff' : '#0f121a',
          border: '1px solid var(--border-color)',
          borderRadius: '14px',
          padding: '1.15rem',
          boxShadow: '0 16px 40px rgba(0, 0, 0, 0.5)',
          display: 'flex',
          flexDirection: 'column',
          gap: '0.95rem',
        }}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
          <label style={{ fontSize: '0.92rem', fontWeight: 700, color: 'var(--text-primary)' }}>
            {language === 'es' ? 'Tipo de obra' : 'Media type'} <span style={{ color: 'var(--accent-primary)' }}>*</span>
          </label>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem' }}>
            {(['movie', 'series', 'anime', 'book', 'comic', 'manga', 'game', 'custom'] as const).map((cat) => {
              const active = itemType === cat;
              const catColor = cat === 'custom' ? '#14b8a6' : getCategoryColor(cat);
              const catLabel = cat === 'custom'
                ? (language === 'es' ? 'Otro' : 'Custom')
                : getCategorySingularLabel(cat, language as 'es' | 'en');
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setItemType(cat)}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.35rem',
                    padding: '0.35rem 0.72rem',
                    borderRadius: '999px',
                    border: active ? `1px solid ${catColor}` : '1px solid var(--border-color)',
                    background: active ? `color-mix(in srgb, ${catColor} 18%, transparent)` : 'rgba(255,255,255,0.03)',
                    color: active ? catColor : 'var(--text-secondary)',
                    fontSize: '0.82rem',
                    fontWeight: 600,
                    cursor: 'pointer',
                    transition: 'all 0.15s ease',
                  }}
                >
                  {cat !== 'custom' && (
                    <span style={{ color: catColor, display: 'inline-flex', alignItems: 'center' }}>
                      {getCategoryIcon(cat, { size: 13 })}
                    </span>
                  )}
                  <span>{catLabel}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
          <label style={{ fontSize: '0.92rem', fontWeight: 700, color: 'var(--text-primary)' }}>
            {language === 'es' ? 'Título del Elemento' : 'Element Title'} <span style={{ color: 'var(--accent-primary)' }}>*</span>
          </label>
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={language === 'es' ? 'Ej. Mi Serie Favorita' : 'e.g. My Favorite Series'}
            required
            autoFocus
            style={{
              width: '100%',
              padding: '0.7rem 0.85rem',
              borderRadius: '10px',
              border: '1px solid var(--border-color)',
              background: isLight ? 'var(--bg-secondary)' : '#151b28',
              color: 'var(--text-primary)',
              fontSize: '0.92rem',
              boxSizing: 'border-box',
            }}
          />
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
          <label style={{ fontSize: '0.92rem', fontWeight: 700, color: 'var(--text-primary)' }}>
            {language === 'es' ? 'Descripción (Opcional)' : 'Description (Optional)'}
          </label>
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder={language === 'es' ? 'Detalles sobre este elemento...' : 'Details about this element...'}
            rows={7}
            style={{
              width: '100%',
              padding: '0.75rem 0.85rem',
              borderRadius: '10px',
              border: '1px solid var(--border-color)',
              background: isLight ? 'var(--bg-secondary)' : '#151b28',
              color: 'var(--text-primary)',
              fontSize: '0.9rem',
              resize: 'vertical',
              boxSizing: 'border-box',
            }}
          />
        </div>

        <div style={{ display: 'flex', gap: '0.65rem', marginTop: '0.2rem' }}>
          <button
            type="button"
            className="btn-secondary"
            onClick={onCancel}
            style={{ flex: 1, padding: '0.7rem 0.9rem', fontSize: '0.9rem', fontWeight: 600, borderRadius: '10px' }}
          >
            {language === 'es' ? 'Cancelar' : 'Cancel'}
          </button>
          <button
            type="submit"
            className="btn-primary"
            disabled={!title.trim()}
            style={{ flex: 1, padding: '0.7rem 0.9rem', fontSize: '0.9rem', fontWeight: 700, borderRadius: '10px' }}
          >
            {language === 'es' ? 'Guardar' : 'Save'}
          </button>
        </div>
      </form>
    </div>,
    document.body
  );
};
