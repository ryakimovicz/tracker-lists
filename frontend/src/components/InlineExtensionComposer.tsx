import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Puzzle,
  Trash2,
  Save,
  X,
  Search as SearchIcon,
  Globe,
  Link2,
  Lock,
  ChevronUp,
  ChevronDown,
  ChevronRight,
  Loader2,
  MapPin,
  Copy,
  Scissors,
  ClipboardPaste,
  Check,
  GripVertical,
} from 'lucide-react';
import { useTranslation } from '../context/LanguageContext';
import { useTheme } from '../context/ThemeContext';
import { getCategoryColor, getCategorySingularLabel } from '../utils/categoryOrder';
import { getGuideImportanceStyle } from '../utils/guideImportance';
import { GuideWorkSearchModal } from './GuideWorkSearchModal';
import type { ExtensionFlowPatch } from '../utils/guideExtensions';

export interface InlineDraftItem {
  client_id: string;
  id?: number;
  item_type: string;
  external_id?: string | null;
  title: string;
  image_url?: string | null;
  custom_notes?: string | null;
  importance_rank?: number | null;
  metadata_label?: string | null;
}

export const genExtId = (prefix: string) =>
  `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

/**
 * Local-state input that avoids re-rendering ViewGuide on every keystroke.
 */
interface BufferedInputProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'> {
  value: string;
  onCommit: (nextVal: string) => void;
}

const BufferedInput: React.FC<BufferedInputProps> = ({ value, onCommit, ...rest }) => {
  const [localVal, setLocalVal] = useState(value);
  const isFocusedRef = useRef(false);
  const latestCommitRef = useRef(onCommit);
  latestCommitRef.current = onCommit;

  useEffect(() => {
    if (!isFocusedRef.current) {
      setLocalVal(value);
    }
  }, [value]);

  const handleFocus = (e: React.FocusEvent<HTMLInputElement>) => {
    isFocusedRef.current = true;
    if (rest.onFocus) rest.onFocus(e);
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setLocalVal(e.target.value);
  };

  const handleBlur = (e: React.FocusEvent<HTMLInputElement>) => {
    isFocusedRef.current = false;
    latestCommitRef.current(localVal);
    if (rest.onBlur) rest.onBlur(e);
  };

  return <input {...rest} value={localVal} onFocus={handleFocus} onChange={handleChange} onBlur={handleBlur} />;
};

/** Exact same ElementActionBar as CreateGuide.tsx */
const ElementActionBar: React.FC<{
  checked: boolean;
  checkboxDisabled: boolean;
  onToggleSelect: () => void;
  onCopy: () => void;
  onCut: () => void;
  onDelete: () => void;
  selectTitle: string;
  copyTitle: string;
  cutTitle: string;
  deleteTitle: string;
}> = ({
  checked,
  checkboxDisabled,
  onToggleSelect,
  onCopy,
  onCut,
  onDelete,
  selectTitle,
  copyTitle,
  cutTitle,
  deleteTitle,
}) => (
  <div className="create-guide-action-bar">
    <button
      type="button"
      disabled={checkboxDisabled}
      onClick={onToggleSelect}
      className={`create-guide-action-bar-btn create-guide-action-select ${checked ? 'is-checked' : ''}`}
      title={selectTitle}
      aria-label={selectTitle}
      aria-pressed={checked}
    >
      <span className={`create-guide-custom-checkbox ${checked ? 'is-checked' : ''}`}>
        {checked && <Check size={11} strokeWidth={3} />}
      </span>
    </button>
    <button
      type="button"
      onClick={onCopy}
      className="create-guide-action-bar-btn is-copy"
      title={copyTitle}
      aria-label={copyTitle}
    >
      <Copy size={14} />
    </button>
    <button
      type="button"
      onClick={onCut}
      className="create-guide-action-bar-btn is-cut"
      title={cutTitle}
      aria-label={cutTitle}
    >
      <Scissors size={14} />
    </button>
    <button
      type="button"
      onClick={onDelete}
      className="create-guide-action-bar-btn is-delete"
      title={deleteTitle}
      aria-label={deleteTitle}
    >
      <Trash2 size={14} />
    </button>
  </div>
);

interface TopBarProps {
  isEditMode: boolean;
  title: string;
  setTitle: (v: string) => void;
  description: string;
  setDescription: (v: string) => void;
  visibility: 'public' | 'unlisted' | 'private';
  setVisibility: (v: 'public' | 'unlisted' | 'private') => void;
  canUsePrivateVisibility?: boolean;
  onRequestPremium?: () => void;
  isPrivateLocked: boolean;
  externalAdoptersCount: number;
  patch: ExtensionFlowPatch | null;
  isRelocating: boolean;
  onToggleRelocate: () => void;
  saving: boolean;
  errorMsg: string | null;
  onSave: () => void;
  onCancel: () => void;
}

export const InlineExtensionTopBar: React.FC<TopBarProps> = ({
  isEditMode,
  title,
  setTitle,
  description,
  setDescription,
  visibility,
  setVisibility,
  canUsePrivateVisibility = true,
  onRequestPremium,
  isPrivateLocked,
  externalAdoptersCount,
  patch,
  isRelocating,
  onToggleRelocate,
  saving,
  errorMsg,
  onSave,
  onCancel,
}) => {
  const { language } = useTranslation();
  const isEs = language === 'es';
  const [isCollapsed, setIsCollapsed] = useState(false);

  if (isRelocating) {
    return (
      <div
        className="ext-composer-bar is-relocating"
        style={{
          width: '100%',
          boxSizing: 'border-box',
          padding: '0.75rem 0.95rem',
          borderRadius: 14,
          background: 'color-mix(in srgb, var(--bg-secondary) 96%, transparent)',
          backdropFilter: 'blur(12px)',
          WebkitBackdropFilter: 'blur(12px)',
          border: '1.5px solid var(--accent-primary)',
          boxShadow: '0 8px 24px rgba(0, 0, 0, 0.35)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '0.65rem',
          flexWrap: 'wrap',
        }}
      >
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem', fontSize: '0.84rem', color: 'var(--accent-primary)', fontWeight: 600, minWidth: 0, flex: '1 1 200px' }}>
          <MapPin size={16} style={{ flexShrink: 0 }} />
          <span>
            {isEs
              ? 'Elige la nueva ubicación abajo en la guía (tu contenido se conserva)'
              : 'Pick the new location in the guide below (your content is preserved)'}
          </span>
        </span>
        <button
          type="button"
          className="btn-secondary ext-relocate-cancel-btn"
          onClick={onToggleRelocate}
          style={{
            fontSize: '0.8rem',
            padding: '0.4rem 0.85rem',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '0.32rem',
            borderColor: 'var(--accent-primary)',
            color: 'var(--accent-primary)',
            flexShrink: 0,
          }}
        >
          <X size={14} />
          {isEs ? 'Cancelar reubicación' : 'Cancel move'}
        </button>
      </div>
    );
  }

  return (
    <div
      className="ext-composer-bar"
      style={{
        width: '100%',
        boxSizing: 'border-box',
        padding: isCollapsed ? '0.7rem 0.95rem' : '1rem 1.1rem',
        borderRadius: 16,
        background: 'color-mix(in srgb, var(--bg-secondary) 94%, transparent)',
        backdropFilter: 'blur(14px)',
        WebkitBackdropFilter: 'blur(14px)',
        border: '1.5px solid var(--accent-primary)',
        boxShadow: '0 8px 24px rgba(0, 0, 0, 0.25)',
        display: 'flex',
        flexDirection: 'column',
        gap: isCollapsed ? '0.45rem' : '0.8rem',
      }}
    >
      <div className="ext-topbar-header" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.6rem', flexWrap: 'wrap' }}>
        <button
          type="button"
          onClick={() => setIsCollapsed((v) => !v)}
          title={isCollapsed ? (isEs ? 'Expandir panel' : 'Expand panel') : isEs ? 'Contraer panel' : 'Collapse panel'}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '0.45rem',
            color: 'var(--accent-primary)',
            fontWeight: 700,
            fontSize: '0.94rem',
            minWidth: 0,
            background: 'transparent',
            border: 'none',
            padding: 0,
            cursor: 'pointer',
            textAlign: 'left',
          }}
        >
          <Puzzle size={17} style={{ flexShrink: 0 }} />
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {isCollapsed && title.trim()
              ? title.trim()
              : isEditMode
              ? isEs ? 'Editando extensión' : 'Editing extension'
              : isEs ? 'Nueva extensión' : 'New extension'}
          </span>
          <span style={{ color: 'var(--text-secondary)', display: 'inline-flex', alignItems: 'center', marginLeft: '0.1rem' }}>
            {isCollapsed ? <ChevronDown size={16} /> : <ChevronUp size={16} />}
          </span>
        </button>
      </div>

      {errorMsg && (
        <div style={{ padding: '0.45rem 0.7rem', borderRadius: 10, background: 'rgba(239,68,68,0.14)', border: '1px solid rgba(239,68,68,0.4)', color: '#ef4444', fontSize: '0.8rem', fontWeight: 600 }}>
          {errorMsg}
        </div>
      )}

      {!isCollapsed && (
        <>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '0.6rem' }}>
            <input
              type="text"
              className="input-field"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={60}
              placeholder={isEs ? 'Título de la extensión * (ej. Cómics tie-in)' : 'Extension title * (e.g., Tie-in comics)'}
              style={{ width: '100%', fontSize: '0.86rem' }}
            />
            <BufferedInput
              type="text"
              className="input-field"
              value={description}
              onCommit={setDescription}
              maxLength={240}
              placeholder={isEs ? 'Descripción breve (opcional)...' : 'Short description (optional)...'}
              style={{ width: '100%', fontSize: '0.84rem' }}
            />
          </div>

          <div className="ext-topbar-header" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.6rem', flexWrap: 'wrap' }}>
            <div className="ext-topbar-vis-group" style={{ display: 'inline-flex', gap: '0.35rem', flexWrap: 'wrap' }}>
              {[
                { val: 'public' as const, icon: <Globe size={13} />, label: isEs ? 'Pública' : 'Public', disabled: false, premiumLocked: false },
                {
                  val: 'unlisted' as const,
                  icon: <Link2 size={13} />,
                  label: isEs ? 'No listada' : 'Unlisted',
                  disabled: false,
                  premiumLocked: !canUsePrivateVisibility && visibility !== 'unlisted',
                },
                {
                  val: 'private' as const,
                  icon: <Lock size={13} />,
                  label: isPrivateLocked
                    ? isEs ? `Privada (${externalAdoptersCount} activos)` : `Private (${externalAdoptersCount} active)`
                    : isEs ? 'Privada' : 'Private',
                  disabled: isPrivateLocked,
                  premiumLocked: !canUsePrivateVisibility && visibility !== 'private',
                },
              ].map((opt) => {
                const active = visibility === opt.val;
                return (
                  <button
                    key={opt.val}
                    type="button"
                    disabled={opt.disabled}
                    onClick={() => {
                      if (opt.premiumLocked) {
                        onRequestPremium?.();
                        return;
                      }
                      setVisibility(opt.val);
                    }}
                    title={opt.premiumLocked ? (isEs ? 'Disponible con Pathd Premium' : 'Available with Pathd Premium') : undefined}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '0.3rem',
                      fontSize: '0.76rem',
                      fontWeight: active ? 700 : 500,
                      padding: '0.3rem 0.65rem',
                      borderRadius: 999,
                      border: active ? '1px solid var(--accent-primary)' : '1px solid var(--border-color)',
                      background: active ? 'color-mix(in srgb, var(--accent-primary) 16%, transparent)' : 'var(--bg-primary)',
                      color: active ? 'var(--accent-primary)' : 'var(--text-secondary)',
                      opacity: opt.disabled || opt.premiumLocked ? 0.55 : 1,
                      cursor: opt.disabled ? 'not-allowed' : 'pointer',
                    }}
                  >
                    {opt.icon}
                    {opt.label}
                    {opt.premiumLocked && <Lock size={11} style={{ color: '#f59e0b' }} />}
                  </button>
                );
              })}
            </div>

            {!patch && (
              <span style={{ fontSize: '0.78rem', color: 'var(--accent-primary)', fontWeight: 600 }}>
                {isEs
                  ? '↓ Elige un punto abajo en la guía para insertar tu extensión'
                  : '↓ Pick a spot in the guide below to insert your extension'}
              </span>
            )}
          </div>
        </>
      )}

      <div className="ext-topbar-actions" style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: '0.5rem', flexWrap: 'wrap', paddingTop: isCollapsed ? 0 : '0.2rem', borderTop: isCollapsed ? 'none' : '1px solid var(--border-color)' }}>
        {patch && (
          <button
            type="button"
            className="btn-secondary"
            onClick={onToggleRelocate}
            style={{
              fontSize: '0.78rem',
              padding: '0.38rem 0.75rem',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '0.3rem',
            }}
          >
            <MapPin size={14} />
            {isEs ? 'Cambiar ubicación' : 'Move'}
          </button>
        )}
        <button
          type="button"
          className="btn-secondary"
          onClick={onCancel}
          style={{
            fontSize: '0.78rem',
            padding: '0.38rem 0.75rem',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '0.3rem',
          }}
        >
          <X size={14} />
          {isEs ? 'Cancelar' : 'Cancel'}
        </button>
        <button
          type="button"
          className="btn-primary ext-topbar-save-btn"
          disabled={saving || !title.trim()}
          title={!title.trim() ? (isEs ? 'Escribe un título para publicar' : 'Enter a title to publish') : undefined}
          onMouseDown={() => {
            if (document.activeElement instanceof HTMLElement) {
              document.activeElement.blur();
            }
          }}
          onClick={onSave}
          style={{
            fontSize: '0.82rem',
            padding: '0.4rem 0.95rem',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '0.35rem',
            opacity: (saving || !title.trim()) ? 0.45 : 1,
            cursor: (saving || !title.trim()) ? 'not-allowed' : 'pointer',
          }}
        >
          {saving ? <Loader2 size={14} className="spin" /> : <Save size={14} />}
          {isEditMode
            ? isEs ? 'Guardar' : 'Save'
            : isEs ? 'Publicar' : 'Publish'}
        </button>
      </div>
    </div>
  );
};

interface ClipboardState {
  mode: 'copy' | 'cut';
  kind: 'block' | 'subblock' | 'item';
  sourceKey: string;
  sourceBlockId?: string;
  sourceSubblockId?: string;
  sourceIsAfter?: boolean;
  payloads: any[];
  sourceIds: string[];
}

interface SelectionState {
  kind: 'block' | 'subblock' | 'item' | null;
  containerKey: string;
  ids: string[];
}

interface PointerDragState {
  dragType: 'block' | 'subblock' | 'item';
  containerKey: string;
  sourceBlockId?: string;
  sourceSubblockId?: string;
  sourceIsAfter?: boolean;
  sourceIndex: number;
  title: string;
  currentX: number;
  currentY: number;
}

interface PatchEditorProps {
  patch: ExtensionFlowPatch;
  onChangePatch: (next: ExtensionFlowPatch) => void;
  itemsMap: Record<string, InlineDraftItem>;
  setItemsMap: React.Dispatch<React.SetStateAction<Record<string, InlineDraftItem>>>;
  baseExternalIds: Set<string>;
  importanceLabels: Record<string, string>;
}

export const InlineExtensionPatchEditor: React.FC<PatchEditorProps> = ({
  patch,
  onChangePatch,
  itemsMap,
  setItemsMap,
  baseExternalIds,
}) => {
  const { language, t } = useTranslation();
  const { resolvedTheme } = useTheme();
  const isLight = resolvedTheme === 'light';
  const isEs = language === 'es';

  const [searchTarget, setSearchTarget] = useState<{
    blockId?: string;
    subblockId?: string;
    isAfterSubblock?: boolean;
  } | null>(null);
  const [modalSuccessMsg, setModalSuccessMsg] = useState<string | null>(null);
  const [clipboard, setClipboard] = useState<ClipboardState | null>(null);
  const [selection, setSelection] = useState<SelectionState>({ kind: null, containerKey: '', ids: [] });
  const [collapsedMap, setCollapsedMap] = useState<Record<string, boolean>>({});
  const [importanceSheet, setImportanceSheet] = useState<{
    title: string;
    value: number | null;
    allowNone: boolean;
    onSelect: (val: number | null) => void;
  } | null>(null);

  // Pointer drag state (matches CreateGuide's grab-and-drag reorder)
  const [pointerDrag, setPointerDrag] = useState<PointerDragState | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);

  const el = patch.element;
  const latestElRef = useRef(el);
  latestElRef.current = el;
  const latestPatchRef = useRef(patch);
  latestPatchRef.current = patch;

  const updateEl = (updater: (cur: any) => any) => {
    onChangePatch({ ...latestPatchRef.current, element: updater(latestElRef.current) });
  };

  // Global pointer listeners for drag-to-reorder
  useEffect(() => {
    if (!pointerDrag) return;

    const handleMove = (e: PointerEvent) => {
      setPointerDrag((prev) => (prev ? { ...prev, currentX: e.clientX, currentY: e.clientY } : null));
      const nodes = document.querySelectorAll<HTMLElement>(
        `[data-ext-drag-container="${pointerDrag.containerKey}"][data-ext-drag-index]`
      );
      let targetIdx = pointerDrag.sourceIndex;
      nodes.forEach((node) => {
        const rect = node.getBoundingClientRect();
        const idx = parseInt(node.getAttribute('data-ext-drag-index') || '0', 10);
        if (e.clientY >= rect.top && e.clientY <= rect.bottom) {
          targetIdx = e.clientY > rect.top + rect.height / 2 ? idx + 1 : idx;
        }
      });
      setDragOverIndex(targetIdx);
    };

    const handleUp = () => {
      if (dragOverIndex !== null && dragOverIndex !== pointerDrag.sourceIndex) {
        const reorder = (arr: any[]) => {
          const next = [...arr];
          const [moved] = next.splice(pointerDrag.sourceIndex, 1);
          const insertAt = dragOverIndex > pointerDrag.sourceIndex ? dragOverIndex - 1 : dragOverIndex;
          next.splice(Math.max(0, Math.min(next.length, insertAt)), 0, moved);
          return next;
        };

        if (pointerDrag.dragType === 'block') {
          updateEl((cur) => ({ ...cur, blocks: reorder(cur.blocks || []) }));
        } else if (pointerDrag.dragType === 'subblock') {
          if (pointerDrag.sourceBlockId) {
            updateEl((cur) => ({
              ...cur,
              blocks: (cur.blocks || []).map((b: any) =>
                b.id === pointerDrag.sourceBlockId ? { ...b, subblocks: reorder(b.subblocks || []) } : b
              ),
            }));
          } else {
            updateEl((cur) => ({ ...cur, subblocks: reorder(cur.subblocks || []) }));
          }
        } else if (pointerDrag.dragType === 'item') {
          mutateItemsList(reorder, pointerDrag.sourceBlockId, pointerDrag.sourceSubblockId, pointerDrag.sourceIsAfter);
        }
      }
      setPointerDrag(null);
      setDragOverIndex(null);
    };

    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    window.addEventListener('pointercancel', handleUp);
    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      window.removeEventListener('pointercancel', handleUp);
    };
  }, [pointerDrag, dragOverIndex]);

  // Exact importance helpers from CreateGuide.tsx
  const getImportanceOptionLabel = (rank: number | null | undefined, allowNone: boolean): string => {
    if (!rank) return allowNone ? (isEs ? 'Sin importancia' : 'No importance') : (isEs ? '3 - Recomendado' : '3 - Recommended');
    const st = getGuideImportanceStyle(rank, language, isLight);
    return st ? `${rank} - ${st.label}` : `${rank}`;
  };

  const getImportanceControlStyle = (rank: number | null | undefined): React.CSSProperties => {
    const st = getGuideImportanceStyle(rank, language, isLight);
    if (!st) {
      return {
        background: 'var(--bg-secondary)',
        border: '1px solid var(--border-color)',
        color: 'var(--text-secondary)',
        fontWeight: 500,
      };
    }
    return {
      background: st.bg,
      border: `1px solid ${st.border}`,
      color: st.color,
      fontWeight: 700,
    };
  };

  const getImportanceDotColor = (rank: number | null | undefined): string =>
    getGuideImportanceStyle(rank, language, isLight)?.color || 'var(--text-muted)';

  const renderImportanceOptions = (allowNone: boolean) => {
    const optBg = isLight ? '#ffffff' : '#111827';
    return (
      <>
        {allowNone && (
          <option value="" style={{ color: isLight ? '#64748b' : '#94a3b8', backgroundColor: optBg, fontWeight: 500 }}>
            {isEs ? 'Sin importancia' : 'No importance'}
          </option>
        )}
        {[1, 2, 3, 4, 5].map((rank) => {
          const st = getGuideImportanceStyle(rank, language, isLight);
          return (
            <option
              key={rank}
              value={String(rank)}
              style={{ color: st?.color || 'inherit', backgroundColor: optBg, fontWeight: 600 }}
            >
              {getImportanceOptionLabel(rank, false)}
            </option>
          );
        })}
      </>
    );
  };

  const addedIds = useMemo(() => {
    const ids: string[] = [];
    Object.values(itemsMap).forEach((it) => {
      if (it.external_id) ids.push(String(it.external_id));
    });
    return ids;
  }, [itemsMap]);

  const cloneItemEntry = (item: InlineDraftItem): { cid: string; draft: InlineDraftItem } => {
    const cid = genExtId('item');
    return { cid, draft: { ...item, id: undefined, client_id: cid } };
  };

  const toggleSelect = (kind: 'block' | 'subblock' | 'item', containerKey: string, id: string) => {
    setSelection((prev) => {
      if (prev.kind !== kind || prev.containerKey !== containerKey) {
        return { kind, containerKey, ids: [id] };
      }
      const exists = prev.ids.includes(id);
      const nextIds = exists ? prev.ids.filter((x) => x !== id) : [...prev.ids, id];
      return nextIds.length === 0 ? { kind: null, containerKey: '', ids: [] } : { kind, containerKey, ids: nextIds };
    });
  };

  const handleSelectMediaItem = (media: any) => {
    if (!searchTarget) return;
    const cid = genExtId('item');
    const itemType = media.item_type === 'manual' ? 'custom' : media.item_type || 'custom';
    const metaParts: string[] = [];
    if (media.metadata_label) {
      metaParts.push(media.metadata_label);
    } else {
      if (media.author || media.director || media.network || media.publisher || media.developer) {
        metaParts.push(media.author || media.director || media.network || media.publisher || media.developer);
      }
      if (media.release_year || media.year) {
        metaParts.push(String(media.release_year || media.year));
      }
    }

    // Inherit importance from the target subblock (if inside subblock) or block
    let inheritedImportance: number = latestElRef.current.importance_rank ?? 3;
    if (latestElRef.current.type === 'section' && searchTarget.blockId) {
      const targetBlk = (latestElRef.current.blocks || []).find((b: any) => b.id === searchTarget.blockId);
      if (targetBlk) {
        inheritedImportance = targetBlk.importance_rank ?? inheritedImportance;
        if (searchTarget.subblockId && !searchTarget.isAfterSubblock) {
          const targetSub = (targetBlk.subblocks || []).find((s: any) => s.id === searchTarget.subblockId);
          if (targetSub && targetSub.importance_rank != null) {
            inheritedImportance = targetSub.importance_rank;
          }
        }
      }
    } else if (searchTarget.subblockId && !searchTarget.isAfterSubblock) {
      const targetSub = (latestElRef.current.subblocks || []).find((s: any) => s.id === searchTarget.subblockId);
      if (targetSub && targetSub.importance_rank != null) {
        inheritedImportance = targetSub.importance_rank;
      }
    }

    const draft: InlineDraftItem = {
      client_id: cid,
      item_type: itemType,
      external_id: media.external_id ? String(media.external_id) : null,
      title: media.title || (isEs ? 'Sin título' : 'Untitled'),
      image_url: media.image_url || null,
      custom_notes: media.description || null,
      importance_rank: inheritedImportance,
      metadata_label: metaParts.length > 0 ? metaParts.join(' · ') : null,
    };

    setItemsMap((prev) => ({ ...prev, [cid]: draft }));
    mutateItemsList(
      (arr) => [...arr, { id: cid, client_id: cid }],
      searchTarget.blockId,
      searchTarget.subblockId,
      searchTarget.isAfterSubblock
    );

    setModalSuccessMsg(isEs ? `Añadido: ${draft.title}` : `Added: ${draft.title}`);
    window.setTimeout(() => setModalSuccessMsg(null), 2200);
  };

  const mutateItemsList = (
    mutator: (arr: any[]) => any[],
    blockId?: string,
    subblockId?: string,
    isAfterSubblock = false
  ) => {
    const field = isAfterSubblock ? 'after_items' : 'items';
    if (latestElRef.current.type === 'section' && blockId) {
      updateEl((cur) => ({
        ...cur,
        blocks: (cur.blocks || []).map((blk: any) => {
          if (blk.id !== blockId) return blk;
          if (subblockId) {
            return {
              ...blk,
              subblocks: (blk.subblocks || []).map((s: any) =>
                s.id === subblockId ? { ...s, [field]: mutator(s[field] || []) } : s
              ),
            };
          }
          return { ...blk, items: mutator(blk.items || []) };
        }),
      }));
    } else if (subblockId) {
      updateEl((cur) => ({
        ...cur,
        subblocks: (cur.subblocks || []).map((s: any) =>
          s.id === subblockId ? { ...s, [field]: mutator(s[field] || []) } : s
        ),
      }));
    } else {
      updateEl((cur) => ({ ...cur, items: mutator(cur.items || []) }));
    }
  };

  const pasteItemsInto = (blockId?: string, subblockId?: string, isAfterSubblock = false) => {
    if (!clipboard || clipboard.kind !== 'item') return;
    const newEntries: Record<string, InlineDraftItem> = {};
    const newRefs: Array<{ id: string; client_id: string }> = [];
    for (const itemPayload of clipboard.payloads) {
      const { cid, draft } = cloneItemEntry(itemPayload);
      newEntries[cid] = draft;
      newRefs.push({ id: cid, client_id: cid });
    }
    setItemsMap((prev) => ({ ...prev, ...newEntries }));

    if (clipboard.mode === 'cut') {
      const cutSet = new Set(clipboard.sourceIds);
      mutateItemsList(
        (arr) => arr.filter((r) => !cutSet.has(String(typeof r === 'object' ? r.id : r))),
        clipboard.sourceBlockId,
        clipboard.sourceSubblockId,
        clipboard.sourceIsAfter
      );
      setClipboard(null);
    }
    mutateItemsList((arr) => [...arr, ...newRefs], blockId, subblockId, isAfterSubblock);
  };

  const cloneSubblockWithItems = (sub: any) => {
    const added: Record<string, InlineDraftItem> = {};
    const newItems = (sub.items || []).map((r: any) => {
      const k = String(typeof r === 'object' ? r.id : r);
      const src = itemsMap[k];
      if (!src) return r;
      const { cid, draft } = cloneItemEntry(src);
      added[cid] = draft;
      return { id: cid, client_id: cid };
    });
    if (Object.keys(added).length > 0) setItemsMap((prev) => ({ ...prev, ...added }));
    return { ...sub, id: genExtId('sub'), items: newItems };
  };

  const cloneBlockWithItems = (blk: any) => {
    const added: Record<string, InlineDraftItem> = {};
    const remapRefs = (arr: any[]) =>
      (arr || []).map((r: any) => {
        const k = String(typeof r === 'object' ? r.id : r);
        const src = itemsMap[k];
        if (!src) return r;
        const { cid, draft } = cloneItemEntry(src);
        added[cid] = draft;
        return { id: cid, client_id: cid };
      });
    const nextBlk = {
      ...blk,
      id: genExtId('blk'),
      items: remapRefs(blk.items || []),
      subblocks: (blk.subblocks || []).map((s: any) => ({
        ...s,
        id: genExtId('sub'),
        items: remapRefs(s.items || []),
      })),
    };
    if (Object.keys(added).length > 0) setItemsMap((prev) => ({ ...prev, ...added }));
    return nextBlk;
  };

  const renderImportanceControl = (
    rank: number | null | undefined,
    allowNone: boolean,
    sheetTitle: string,
    onChangeRank: (val: number | null) => void,
    isItem = false
  ) => (
    <div
      className={`create-guide-importance-wrap${isItem ? ' create-guide-item-importance-wrap' : ''}`}
      style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', flexShrink: 0 }}
    >
      <span className="create-guide-importance-label-desktop" style={{ fontSize: isItem ? '0.72rem' : '0.8rem', color: 'var(--text-secondary)' }}>
        {isEs ? 'Importancia:' : 'Importance:'}
      </span>
      <select
        className="create-guide-importance-select"
        value={rank ?? (allowNone ? '' : 3)}
        onChange={(e) => onChangeRank(e.target.value ? parseInt(e.target.value, 10) : null)}
        style={{
          padding: isItem ? '0.14rem 0.4rem' : '0.25rem 0.5rem',
          fontSize: isItem ? '0.72rem' : '0.8rem',
          borderRadius: isItem ? '5px' : '6px',
          ...getImportanceControlStyle(rank),
        }}
      >
        {renderImportanceOptions(allowNone)}
      </select>
      <button
        type="button"
        className="create-guide-importance-mobile-btn"
        style={getImportanceControlStyle(rank)}
        onClick={() =>
          setImportanceSheet({
            title: sheetTitle,
            value: rank ?? (allowNone ? null : 3),
            allowNone,
            onSelect: onChangeRank,
          })
        }
      >
        <span className="create-guide-importance-dot" style={{ background: getImportanceDotColor(rank) }} />
        <span>{getImportanceOptionLabel(rank, allowNone)}</span>
      </button>
    </div>
  );

  const renderItemsList = (
    refs: any[],
    parentImportance: number | null | undefined,
    blockId?: string,
    subblockId?: string,
    compactBtn = false,
    hideAddButton = false,
    isAfterSubblock = false
  ) => {
    const containerKey = `items_${blockId || 'root'}_${subblockId || 'none'}_${isAfterSubblock ? 'after' : 'main'}`;
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem', marginTop: '0.5rem' }}>
        {(refs || []).map((ref, itemIndex) => {
          const key = String(typeof ref === 'object' ? ref.id : ref);
          const item = itemsMap[key];
          if (!item) return null;
          const isDup = Boolean(item.external_id && baseExternalIds.has(`${item.item_type}:${item.external_id}`));
          const isBeingDragged =
            pointerDrag?.dragType === 'item' &&
            pointerDrag.containerKey === containerKey &&
            pointerDrag.sourceIndex === itemIndex;
          const isItemCut =
            clipboard?.mode === 'cut' &&
            clipboard.kind === 'item' &&
            clipboard.sourceIds.includes(key);
          const epMatch = (item.title || '').match(/^(.*?)\s*-\s*S(\d+)E(\d+)(.*)$/i);
          const effectiveRank = item.importance_rank ?? parentImportance ?? 3;

          return (
            <React.Fragment key={key}>
              {pointerDrag?.dragType === 'item' &&
                pointerDrag.containerKey === containerKey &&
                dragOverIndex === itemIndex && (
                  <div style={{ height: 42, borderRadius: 8, border: '2px dashed var(--accent-primary)', background: 'rgba(129,140,248,0.14)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--accent-primary)', fontSize: '0.82rem', fontWeight: 600 }}>
                    {isEs ? '⬇ Soltar aquí' : '⬇ Drop here'}
                  </div>
                )}

              <div
                data-ext-drag-container={containerKey}
                data-ext-drag-index={itemIndex}
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.65rem',
                  background: isItemCut
                    ? 'rgba(245, 158, 11, 0.08)'
                    : isBeingDragged
                    ? 'rgba(30, 41, 59, 0.4)'
                    : 'var(--bg-secondary)',
                  padding: '0.65rem 0.85rem',
                  borderRadius: '10px',
                  border: isItemCut
                    ? '1px dashed #f59e0b'
                    : isBeingDragged
                    ? '1px dashed var(--accent-primary)'
                    : '1px solid var(--border-color)',
                  opacity: isBeingDragged || isItemCut ? 0.4 : 1,
                  transform: isBeingDragged ? 'scale(0.98)' : 'none',
                  transition: 'all 0.15s ease',
                }}
              >
                {/* Top row: ElementActionBar on LEFT + Importance selector on RIGHT (exact CreateGuide layout) */}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%', gap: '0.5rem', flexWrap: 'wrap' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                    <ElementActionBar
                      checked={selection.kind === 'item' && selection.containerKey === containerKey && selection.ids.includes(key)}
                      checkboxDisabled={selection.ids.length > 0 && (selection.kind !== 'item' || selection.containerKey !== containerKey)}
                      onToggleSelect={() => toggleSelect('item', containerKey, key)}
                      onCopy={() => setClipboard({ mode: 'copy', kind: 'item', sourceKey: containerKey, sourceBlockId: blockId, sourceSubblockId: subblockId, sourceIsAfter: isAfterSubblock, payloads: [item], sourceIds: [key] })}
                      onCut={() => setClipboard({ mode: 'cut', kind: 'item', sourceKey: containerKey, sourceBlockId: blockId, sourceSubblockId: subblockId, sourceIsAfter: isAfterSubblock, payloads: [item], sourceIds: [key] })}
                      onDelete={() => mutateItemsList((arr) => arr.filter((r) => String(typeof r === 'object' ? r.id : r) !== key), blockId, subblockId, isAfterSubblock)}
                      selectTitle={isEs ? 'Seleccionar' : 'Select'}
                      copyTitle={isEs ? 'Copiar' : 'Copy'}
                      cutTitle={isEs ? 'Cortar' : 'Cut'}
                      deleteTitle={isEs ? 'Eliminar' : 'Delete'}
                    />
                    {isItemCut && (
                      <span style={{ fontSize: '0.72rem', fontWeight: 700, color: '#f59e0b', background: 'rgba(245, 158, 11, 0.15)', padding: '0.1rem 0.4rem', borderRadius: 4, display: 'inline-flex', alignItems: 'center', gap: '0.2rem' }}>
                        <Scissors size={11} />
                        {isEs ? 'Cortado' : 'Cut'}
                      </span>
                    )}
                  </div>

                  {renderImportanceControl(
                    effectiveRank,
                    false,
                    item.title || (isEs ? 'Importancia de la obra' : 'Item importance'),
                    (nextRank) =>
                      setItemsMap((prev) => ({
                        ...prev,
                        [key]: { ...prev[key], importance_rank: nextRank ?? 3 },
                      })),
                    true
                  )}
                </div>

                {/* Main row: Drag Handle (<Menu />) on LEFT, Thumbnail, and Info */}
                <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center', width: '100%' }}>
                  <div
                    onPointerDown={(e) => {
                      if (e.button !== 0) return;
                      e.preventDefault();
                      e.stopPropagation();
                      setPointerDrag({
                        dragType: 'item',
                        containerKey,
                        sourceBlockId: blockId,
                        sourceSubblockId: subblockId,
                        sourceIsAfter: isAfterSubblock,
                        sourceIndex: itemIndex,
                        title: item.title,
                        currentX: e.clientX,
                        currentY: e.clientY,
                      });
                    }}
                    title={isEs ? 'Arrastrar para reordenar' : 'Drag to reorder'}
                    style={{
                      cursor: 'grab',
                      color: 'var(--text-secondary)',
                      opacity: 0.65,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      padding: '0.2rem 0.25rem',
                      borderRadius: 4,
                      flexShrink: 0,
                      touchAction: 'none',
                    }}
                  >
                    <GripVertical size={18} />
                  </div>

                  {item.image_url ? (
                    <img
                      src={item.image_url}
                      alt={item.title}
                      style={{ width: 36, height: 52, objectFit: 'cover', borderRadius: 4, flexShrink: 0 }}
                    />
                  ) : (
                    <div style={{ width: 36, height: 52, borderRadius: 4, background: 'var(--bg-tertiary)', flexShrink: 0 }} />
                  )}

                  <div style={{ flex: 1, minWidth: 0 }}>
                    {epMatch ? (
                      <div style={{ display: 'flex', flexDirection: 'column' }}>
                        <span style={{ fontSize: '0.9rem', fontWeight: 700, color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {epMatch[1].trim()}
                        </span>
                        <span style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--accent-primary)', marginTop: '0.1rem' }}>
                          {isEs ? `T${epMatch[2]} | E${epMatch[3]}` : `S${epMatch[2]} | E${epMatch[3]}`}
                        </span>
                        {epMatch[4].replace(/^\s*-\s*/, '').trim() && (
                          <span style={{ fontSize: '0.8rem', fontWeight: 500, color: 'var(--text-secondary)', marginTop: '0.1rem' }}>
                            {epMatch[4].replace(/^\s*-\s*/, '').trim()}
                          </span>
                        )}
                      </div>
                    ) : (
                      <div className="ext-topbar-actions" style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
                        <h5 style={{ margin: 0, fontSize: '0.9rem', fontWeight: 600 }}>{item.title}</h5>
                        {isDup && (
                          <span style={{ fontSize: '0.67rem', padding: '0.08rem 0.4rem', borderRadius: 99, background: 'rgba(245,158,11,0.16)', color: '#f59e0b', fontWeight: 600 }}>
                            {isEs ? 'Ya en guía base' : 'In base guide'}
                          </span>
                        )}
                      </div>
                    )}

                    {item.metadata_label && (
                      <span style={{ fontSize: '0.73rem', color: 'var(--text-secondary)', display: 'block', marginTop: '0.12rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {item.metadata_label}
                      </span>
                    )}
                    <span style={{ fontSize: '0.7rem', color: getCategoryColor(item.item_type), fontWeight: 600, display: 'block', marginTop: '0.12rem' }}>
                      {getCategorySingularLabel(item.item_type, language)}
                    </span>
                  </div>
                </div>
              </div>
            </React.Fragment>
          );
        })}

        {(!hideAddButton || (clipboard && clipboard.kind === 'item')) && (
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
            {!hideAddButton && (
              <button
                type="button"
                onClick={() => setSearchTarget({ blockId, subblockId, isAfterSubblock })}
                className={`btn-primary create-guide-add-work-btn${compactBtn ? ' create-guide-add-work-btn-sm' : ''}`}
                title={isEs ? 'Buscar y añadir obra' : 'Search & add item'}
              >
                <SearchIcon size={15} />
                <span>{isEs ? 'Buscar y añadir obra' : 'Search & add item'}</span>
              </button>
            )}

            {clipboard && clipboard.kind === 'item' && (
              <button
                type="button"
                onClick={() => pasteItemsInto(blockId, subblockId, isAfterSubblock)}
                className="btn-primary"
                style={{ padding: '0.3rem 0.65rem', display: 'inline-flex', alignItems: 'center', gap: '0.3rem', fontSize: '0.8rem', borderRadius: 8 }}
              >
                <ClipboardPaste size={13} />
                {isEs ? 'Pegar' : 'Paste'}
              </button>
            )}
          </div>
        )}
      </div>
    );
  };

  const renderSubblocksList = (subblocks: any[], parentBlockImportance: number | null | undefined, blockId?: string) => {
    const containerKey = `subs_${blockId || 'root'}`;
    const updateSubs = (updater: (subs: any[]) => any[]) => {
      if (blockId) {
        updateEl((cur) => ({
          ...cur,
          blocks: (cur.blocks || []).map((b: any) => (b.id === blockId ? { ...b, subblocks: updater(b.subblocks || []) } : b)),
        }));
      } else {
        updateEl((cur) => ({ ...cur, subblocks: updater(cur.subblocks || []) }));
      }
    };

    return (
      <div style={{ marginTop: '0.75rem', paddingLeft: '0.85rem', borderLeft: '2px dashed var(--border-color)', display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
        {subblocks.map((sub, subIdx) => {
          const isSubCollapsed = Boolean(collapsedMap[sub.id]);
          const isSubCut = clipboard?.mode === 'cut' && clipboard.kind === 'subblock' && clipboard.sourceIds.includes(sub.id);
          const isBeingDragged =
            pointerDrag?.dragType === 'subblock' &&
            pointerDrag.containerKey === containerKey &&
            pointerDrag.sourceIndex === subIdx;

          return (
            <React.Fragment key={sub.id}>
              {pointerDrag?.dragType === 'subblock' &&
                pointerDrag.containerKey === containerKey &&
                dragOverIndex === subIdx && (
                  <div style={{ height: 42, borderRadius: 8, border: '2px dashed var(--accent-primary)', background: 'rgba(129,140,248,0.14)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--accent-primary)', fontSize: '0.82rem', fontWeight: 600 }}>
                    {isEs ? '⬇ Soltar segmento aquí' : '⬇ Drop segment here'}
                  </div>
                )}

              <div
                data-ext-drag-container={containerKey}
                data-ext-drag-index={subIdx}
                style={{
                  padding: '0.75rem 0.85rem',
                  borderRadius: 10,
                  background: isSubCut ? 'rgba(245, 158, 11, 0.08)' : 'var(--bg-primary)',
                  border: isSubCut ? '1px dashed #f59e0b' : '1px solid var(--border-color)',
                  opacity: isBeingDragged || isSubCut ? 0.4 : 1,
                }}
              >
                {/* Top row: ElementActionBar on LEFT + Collapse on RIGHT */}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', marginBottom: '0.45rem' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                    <ElementActionBar
                      checked={selection.kind === 'subblock' && selection.containerKey === containerKey && selection.ids.includes(sub.id)}
                      checkboxDisabled={selection.ids.length > 0 && (selection.kind !== 'subblock' || selection.containerKey !== containerKey)}
                      onToggleSelect={() => toggleSelect('subblock', containerKey, sub.id)}
                      onCopy={() => setClipboard({ mode: 'copy', kind: 'subblock', sourceKey: containerKey, sourceBlockId: blockId, payloads: [sub], sourceIds: [sub.id] })}
                      onCut={() => setClipboard({ mode: 'cut', kind: 'subblock', sourceKey: containerKey, sourceBlockId: blockId, payloads: [sub], sourceIds: [sub.id] })}
                      onDelete={() => updateSubs((subs) => subs.filter((s) => s.id !== sub.id))}
                      selectTitle={isEs ? 'Seleccionar' : 'Select'}
                      copyTitle={isEs ? 'Copiar' : 'Copy'}
                      cutTitle={isEs ? 'Cortar' : 'Cut'}
                      deleteTitle={isEs ? 'Eliminar' : 'Delete'}
                    />
                    {isSubCut && (
                      <span style={{ fontSize: '0.72rem', fontWeight: 700, color: '#f59e0b', background: 'rgba(245,158,11,0.15)', padding: '0.1rem 0.4rem', borderRadius: 4, display: 'inline-flex', alignItems: 'center', gap: '0.2rem' }}>
                        <Scissors size={11} /> {isEs ? 'Cortado' : 'Cut'}
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    className="create-guide-collapse-btn"
                    onClick={() => setCollapsedMap((prev) => ({ ...prev, [sub.id]: !prev[sub.id] }))}
                  >
                    {isSubCollapsed ? <ChevronRight size={16} /> : <ChevronDown size={16} />}
                  </button>
                </div>

                {/* Title row with Drag Handle (<Menu />) on LEFT + Importance on RIGHT */}
                <div className="create-guide-title-row">
                  <div style={{ display: 'flex', gap: '0.55rem', alignItems: 'center', flex: 1, minWidth: 0 }}>
                    <div
                      onPointerDown={(e) => {
                        if (e.button !== 0) return;
                        e.preventDefault();
                        e.stopPropagation();
                        setPointerDrag({
                          dragType: 'subblock',
                          containerKey,
                          sourceBlockId: blockId,
                          sourceIndex: subIdx,
                          title: sub.title || (isEs ? 'Segmento' : 'Segment'),
                          currentX: e.clientX,
                          currentY: e.clientY,
                        });
                      }}
                      title={isEs ? 'Arrastrar para reordenar segmento' : 'Drag to reorder segment'}
                      style={{ cursor: 'grab', color: 'var(--text-secondary)', opacity: 0.7, display: 'flex', alignItems: 'center', padding: '0.2rem', touchAction: 'none', flexShrink: 0 }}
                    >
                      <GripVertical size={16} />
                    </div>
                    <BufferedInput
                      type="text"
                      className="create-guide-inline-input"
                      value={sub.title || ''}
                      onCommit={(val) => updateSubs((subs) => subs.map((s) => (s.id === sub.id ? { ...s, title: val } : s)))}
                      placeholder={isEs ? 'Título del segmento' : 'Segment title'}
                      style={{ color: 'var(--text-primary)', fontSize: '0.96rem', fontWeight: 700, flex: 1, minWidth: 0 }}
                    />
                  </div>
                  {renderImportanceControl(
                    sub.importance_rank ?? null,
                    true,
                    sub.title || (isEs ? 'Importancia del segmento' : 'Segment importance'),
                    (nextRank) => updateSubs((subs) => subs.map((s) => (s.id === sub.id ? { ...s, importance_rank: nextRank } : s)))
                  )}
                </div>

                {!isSubCollapsed && renderItemsList(sub.items || [], sub.importance_rank ?? parentBlockImportance, blockId, sub.id, true)}
              </div>

              {/* Block-level items placed BELOW this subblock (outside subblock, inside block — matches CreateGuide) */}
              <div style={{ marginLeft: '-0.85rem' }}>
                {renderItemsList(
                  sub.after_items || [],
                  parentBlockImportance,
                  blockId,
                  sub.id,
                  false,
                  false,
                  true
                )}
              </div>
            </React.Fragment>
          );
        })}

        <div style={{ display: 'flex', justifyContent: 'center', gap: '0.45rem', flexWrap: 'wrap', width: '100%' }}>
          <button
            type="button"
            className="ext-insert-btn"
            onClick={() => updateSubs((subs) => [...subs, { id: genExtId('sub'), title: '', importance_rank: parentBlockImportance ?? 3, items: [] }])}
            style={{ fontSize: '0.75rem', fontWeight: 600, padding: '0.24rem 0.65rem', borderRadius: 99, border: '1px dashed var(--accent-primary)', background: 'transparent', color: 'var(--accent-primary)', cursor: 'pointer' }}
          >
            {isEs ? '+ Segmento' : '+ Segment'}
          </button>
          {clipboard && clipboard.kind === 'subblock' && (
            <button
              type="button"
              onClick={() => {
                const clonedList = clipboard.payloads.map(cloneSubblockWithItems);
                if (clipboard.mode === 'cut') {
                  const cutSet = new Set(clipboard.sourceIds);
                  if (clipboard.sourceBlockId) {
                    updateEl((cur) => ({
                      ...cur,
                      blocks: (cur.blocks || []).map((b: any) =>
                        b.id === clipboard.sourceBlockId
                          ? { ...b, subblocks: (b.subblocks || []).filter((s: any) => !cutSet.has(s.id)) }
                          : b
                      ),
                    }));
                  } else {
                    updateEl((cur) => ({
                      ...cur,
                      subblocks: (cur.subblocks || []).filter((s: any) => !cutSet.has(s.id)),
                    }));
                  }
                  setClipboard(null);
                }
                updateSubs((subs) => [...subs, ...clonedList]);
              }}
              className="btn-primary"
              style={{ padding: '0.25rem 0.6rem', display: 'inline-flex', alignItems: 'center', gap: '0.28rem', fontSize: '0.76rem', borderRadius: 8 }}
            >
              <ClipboardPaste size={12} /> {isEs ? 'Pegar segmento' : 'Paste segment'}
            </button>
          )}
        </div>
      </div>
    );
  };

  return (
    <div
      className="glass-card"
      style={{
        padding: '1rem 1.1rem',
        borderRadius: 12,
        border: '1.5px dashed var(--accent-primary)',
        margin: '0.5rem 0',
      }}
    >
      {/* Bulk selection toolbar (when items/subblocks/blocks are selected) */}
      {selection.ids.length > 0 && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '0.5rem',
            flexWrap: 'wrap',
            padding: '0.5rem 0.75rem',
            borderRadius: 10,
            marginBottom: '0.75rem',
            background: 'color-mix(in srgb, var(--accent-primary) 14%, var(--bg-primary))',
            border: '1px solid var(--accent-primary)',
          }}
        >
          <span style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--accent-primary)' }}>
            {selection.ids.length} {isEs ? 'seleccionados' : 'selected'}
          </span>
          <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn-secondary"
              style={{ fontSize: '0.75rem', padding: '0.25rem 0.55rem' }}
              onClick={() => setSelection({ kind: null, containerKey: '', ids: [] })}
            >
              {isEs ? 'Deseleccionar' : 'Clear'}
            </button>
            <button
              type="button"
              className="btn-secondary"
              style={{ fontSize: '0.75rem', padding: '0.25rem 0.55rem', color: '#ef4444', borderColor: '#ef4444' }}
              onClick={() => {
                const idSet = new Set(selection.ids);
                if (selection.kind === 'block') {
                  updateEl((cur) => ({ ...cur, blocks: (cur.blocks || []).filter((b: any) => !idSet.has(b.id)) }));
                } else if (selection.kind === 'subblock') {
                  const blkId = selection.containerKey.replace(/^subs_/, '');
                  if (blkId && blkId !== 'root') {
                    updateEl((cur) => ({
                      ...cur,
                      blocks: (cur.blocks || []).map((b: any) =>
                        b.id === blkId ? { ...b, subblocks: (b.subblocks || []).filter((s: any) => !idSet.has(s.id)) } : b
                      ),
                    }));
                  } else {
                    updateEl((cur) => ({ ...cur, subblocks: (cur.subblocks || []).filter((s: any) => !idSet.has(s.id)) }));
                  }
                } else if (selection.kind === 'item') {
                  const parts = selection.containerKey.replace(/^items_/, '').split('_');
                  const bId = parts[0] === 'root' ? undefined : parts[0];
                  const sId = parts[1] === 'none' ? undefined : parts.slice(1).join('_');
                  mutateItemsList((arr) => arr.filter((r) => !idSet.has(String(typeof r === 'object' ? r.id : r))), bId, sId);
                }
                setSelection({ kind: null, containerKey: '', ids: [] });
              }}
            >
              {isEs ? 'Eliminar' : 'Delete'}
            </button>
          </div>
        </div>
      )}

      {/* SECTION header matching CreateGuide */}
      {el.type === 'section' && (
        <div style={{ borderBottom: '1px solid var(--border-color)', paddingBottom: '0.65rem', marginBottom: '0.85rem' }}>
          <BufferedInput
            type="text"
            value={el.title || ''}
            onCommit={(val) => updateEl((cur) => ({ ...cur, title: val }))}
            className="create-guide-inline-input"
            placeholder={isEs ? 'NOMBRE DE LA SECCIÓN' : 'SECTION NAME'}
            style={{
              width: '100%',
              color: 'var(--accent-primary)',
              fontSize: '1.2rem',
              fontWeight: 800,
              textTransform: 'uppercase',
            }}
          />
          <BufferedInput
            type="text"
            value={el.description || ''}
            onCommit={(val) => updateEl((cur) => ({ ...cur, description: val }))}
            className="create-guide-inline-input"
            placeholder={isEs ? 'Descripción de la sección (opcional)...' : 'Section description (optional)...'}
            style={{
              width: '100%',
              color: 'var(--text-secondary)',
              fontSize: '0.88rem',
              fontStyle: 'italic',
              marginTop: '0.25rem',
            }}
          />
        </div>
      )}

      {/* STANDALONE BLOCK or SUBBLOCK header matching CreateGuide */}
      {(el.type === 'block' || el.type === 'subblock') && (
        <div style={{ marginBottom: '0.55rem' }}>
          <div className="create-guide-title-row">
            <BufferedInput
              type="text"
              value={el.title || ''}
              onCommit={(val) => updateEl((cur) => ({ ...cur, title: val }))}
              className="create-guide-inline-input create-guide-block-title"
              placeholder={
                el.type === 'subblock'
                  ? isEs ? 'Título del segmento' : 'Segment title'
                  : isEs ? 'Título del bloque' : 'Block title'
              }
              style={{ color: 'var(--text-primary)', flex: 1, minWidth: 0 }}
            />
            {renderImportanceControl(
              el.importance_rank ?? null,
              true,
              el.title || (el.type === 'subblock' ? (isEs ? 'Importancia del segmento' : 'Segment importance') : isEs ? 'Importancia del bloque' : 'Block importance'),
              (nextRank) => updateEl((cur) => ({ ...cur, importance_rank: nextRank }))
            )}
          </div>
          <BufferedInput
            type="text"
            value={el.description || ''}
            onCommit={(val) => updateEl((cur) => ({ ...cur, description: val }))}
            className="create-guide-inline-input"
            placeholder={isEs ? 'Descripción opcional...' : 'Optional description...'}
            style={{ width: '100%', color: 'var(--text-secondary)', fontSize: '0.84rem', marginTop: '0.25rem' }}
          />
        </div>
      )}

      {/* SECTION nested blocks (with CreateGuide ElementActionBar + Drag handle + Importance) */}
      {el.type === 'section' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
          {(el.blocks || []).map((blk, blkIdx) => {
            const isBlockCollapsed = Boolean(collapsedMap[blk.id]);
            const isBlockCut = clipboard?.mode === 'cut' && clipboard.kind === 'block' && clipboard.sourceIds.includes(blk.id);
            const isBeingDragged =
              pointerDrag?.dragType === 'block' &&
              pointerDrag.containerKey === 'section_blocks' &&
              pointerDrag.sourceIndex === blkIdx;

            return (
              <React.Fragment key={blk.id}>
                {pointerDrag?.dragType === 'block' &&
                  pointerDrag.containerKey === 'section_blocks' &&
                  dragOverIndex === blkIdx && (
                    <div style={{ height: 48, borderRadius: 8, border: '2px dashed var(--accent-primary)', background: 'rgba(129,140,248,0.14)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--accent-primary)', fontSize: '0.84rem', fontWeight: 600 }}>
                      {isEs ? '⬇ Soltar bloque aquí' : '⬇ Drop block here'}
                    </div>
                  )}

                <div
                  data-ext-drag-container="section_blocks"
                  data-ext-drag-index={blkIdx}
                  style={{
                    padding: '0.85rem 0.95rem',
                    borderRadius: 12,
                    background: isBlockCut ? 'rgba(245, 158, 11, 0.08)' : 'rgba(255,255,255,0.02)',
                    border: isBlockCut ? '1px dashed #f59e0b' : '1px solid var(--border-color)',
                    opacity: isBeingDragged || isBlockCut ? 0.4 : 1,
                  }}
                >
                  {/* Top row: ElementActionBar on LEFT + Collapse on RIGHT */}
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', marginBottom: '0.5rem' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                      <ElementActionBar
                        checked={selection.kind === 'block' && selection.ids.includes(blk.id)}
                        checkboxDisabled={selection.ids.length > 0 && selection.kind !== 'block'}
                        onToggleSelect={() => toggleSelect('block', 'section_blocks', blk.id)}
                        onCopy={() => setClipboard({ mode: 'copy', kind: 'block', sourceKey: 'section_blocks', payloads: [blk], sourceIds: [blk.id] })}
                        onCut={() => setClipboard({ mode: 'cut', kind: 'block', sourceKey: 'section_blocks', payloads: [blk], sourceIds: [blk.id] })}
                        onDelete={() => updateEl((cur) => ({ ...cur, blocks: (cur.blocks || []).filter((b: any) => b.id !== blk.id) }))}
                        selectTitle={isEs ? 'Seleccionar' : 'Select'}
                        copyTitle={isEs ? 'Copiar' : 'Copy'}
                        cutTitle={isEs ? 'Cortar' : 'Cut'}
                        deleteTitle={isEs ? 'Eliminar' : 'Delete'}
                      />
                      {isBlockCut && (
                        <span style={{ fontSize: '0.72rem', fontWeight: 700, color: '#f59e0b', background: 'rgba(245,158,11,0.15)', padding: '0.12rem 0.45rem', borderRadius: 4, display: 'inline-flex', alignItems: 'center', gap: '0.2rem' }}>
                          <Scissors size={11} /> {isEs ? 'Bloque cortado' : 'Block cut'}
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      className="create-guide-collapse-btn"
                      onClick={() => setCollapsedMap((prev) => ({ ...prev, [blk.id]: !prev[blk.id] }))}
                    >
                      {isBlockCollapsed ? <ChevronRight size={17} /> : <ChevronDown size={17} />}
                    </button>
                  </div>

                  {/* Title row: Drag Handle (<Menu />) on LEFT + Title + Importance */}
                  <div className="create-guide-title-row">
                    <div style={{ display: 'flex', gap: '0.6rem', alignItems: 'center', flex: 1, minWidth: 0 }}>
                      <div
                        onPointerDown={(e) => {
                          if (e.button !== 0) return;
                          e.preventDefault();
                          e.stopPropagation();
                          setPointerDrag({
                            dragType: 'block',
                            containerKey: 'section_blocks',
                            sourceIndex: blkIdx,
                            title: blk.title || (isEs ? 'Bloque' : 'Block'),
                            currentX: e.clientX,
                            currentY: e.clientY,
                          });
                        }}
                        title={isEs ? 'Arrastrar para reordenar bloque' : 'Drag to reorder block'}
                        style={{ cursor: 'grab', color: 'var(--text-secondary)', opacity: 0.7, display: 'flex', alignItems: 'center', padding: '0.2rem', touchAction: 'none', flexShrink: 0 }}
                      >
                        <GripVertical size={18} />
                      </div>
                      <BufferedInput
                        type="text"
                        className="create-guide-inline-input create-guide-block-title"
                        value={blk.title || ''}
                        onCommit={(val) =>
                          updateEl((cur) => ({
                            ...cur,
                            blocks: (cur.blocks || []).map((b: any) => (b.id === blk.id ? { ...b, title: val } : b)),
                          }))
                        }
                        placeholder={isEs ? 'Título del bloque' : 'Block title'}
                        style={{ color: 'var(--text-primary)', flex: 1, minWidth: 0 }}
                      />
                    </div>
                    {renderImportanceControl(
                      blk.importance_rank ?? null,
                      true,
                      blk.title || (isEs ? 'Importancia del bloque' : 'Block importance'),
                      (nextRank) =>
                        updateEl((cur) => ({
                          ...cur,
                          blocks: (cur.blocks || []).map((b: any) => (b.id === blk.id ? { ...b, importance_rank: nextRank } : b)),
                        }))
                    )}
                  </div>

                  {!isBlockCollapsed && (
                    <>
                      {renderItemsList(blk.items || [], blk.importance_rank, blk.id, undefined, false, (blk.subblocks || []).length > 0)}
                      {renderSubblocksList(blk.subblocks || [], blk.importance_rank, blk.id)}
                    </>
                  )}
                </div>
              </React.Fragment>
            );
          })}

          <div style={{ display: 'flex', justifyContent: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
            <button
              type="button"
              className="ext-insert-btn"
              onClick={() =>
                updateEl((cur) => ({
                  ...cur,
                  blocks: [
                    ...(cur.blocks || []),
                    { id: genExtId('blk'), type: 'block', title: '', importance_rank: 3, items: [], subblocks: [] },
                  ],
                }))
              }
              style={{ fontSize: '0.78rem', fontWeight: 600, padding: '0.28rem 0.8rem', borderRadius: 99, border: '1px solid var(--border-color)', background: 'var(--bg-secondary)', color: 'var(--accent-primary)', cursor: 'pointer' }}
            >
              {isEs ? '+ Bloque' : '+ Block'}
            </button>
            {clipboard && clipboard.kind === 'block' && (
              <button
                type="button"
                onClick={() => {
                  const clonedBlocks = clipboard.payloads.map(cloneBlockWithItems);
                  if (clipboard.mode === 'cut') {
                    const cutSet = new Set(clipboard.sourceIds);
                    updateEl((cur) => ({
                      ...cur,
                      blocks: [...(cur.blocks || []).filter((b: any) => !cutSet.has(b.id)), ...clonedBlocks],
                    }));
                    setClipboard(null);
                  } else {
                    updateEl((cur) => ({ ...cur, blocks: [...(cur.blocks || []), ...clonedBlocks] }));
                  }
                }}
                className="btn-primary"
                style={{ padding: '0.28rem 0.7rem', display: 'inline-flex', alignItems: 'center', gap: '0.3rem', fontSize: '0.78rem', borderRadius: 8 }}
              >
                <ClipboardPaste size={13} /> {isEs ? 'Pegar bloque' : 'Paste block'}
              </button>
            )}
          </div>
        </div>
      )}

      {/* STANDALONE BLOCK items + subblocks */}
      {el.type === 'block' && (
        <>
          {renderItemsList(el.items || [], el.importance_rank, undefined, undefined, false, (el.subblocks || []).length > 0)}
          {renderSubblocksList(el.subblocks || [], el.importance_rank)}
        </>
      )}

      {/* SUBBLOCK or DIRECT ITEMS */}
      {(el.type === 'subblock' || el.type === 'items') &&
        renderItemsList(el.items || [], el.importance_rank, undefined, undefined, el.type === 'subblock')}

      {/* Floating Drag Ghost */}
      {pointerDrag &&
        createPortal(
          <div
            style={{
              position: 'fixed',
              left: pointerDrag.currentX + 12,
              top: pointerDrag.currentY - 18,
              zIndex: 3500,
              pointerEvents: 'none',
              padding: '0.45rem 0.85rem',
              borderRadius: 10,
              background: 'var(--bg-secondary)',
              border: '1.5px solid var(--accent-primary)',
              color: 'var(--text-primary)',
              fontSize: '0.84rem',
              fontWeight: 700,
              boxShadow: '0 8px 24px rgba(0,0,0,0.45)',
              maxWidth: 260,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {pointerDrag.title}
          </div>,
          document.body
        )}

      {/* Mobile Importance Bottom Sheet (exact CreateGuide layout) */}
      {importanceSheet &&
        createPortal(
          <div
            style={{
              position: 'fixed',
              inset: 0,
              zIndex: 3200,
              background: 'rgba(0,0,0,0.55)',
              backdropFilter: 'blur(3px)',
              display: 'flex',
              alignItems: 'flex-end',
              justifyContent: 'center',
            }}
            onClick={() => setImportanceSheet(null)}
          >
            <div
              className="create-guide-importance-sheet"
              onClick={(e) => e.stopPropagation()}
              style={{
                width: '100%',
                maxWidth: 520,
                background: 'var(--bg-secondary)',
                borderTopLeftRadius: 18,
                borderTopRightRadius: 18,
                border: '1px solid var(--border-color)',
                padding: '1rem 1rem 1.4rem',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.75rem',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem', paddingBottom: '0.4rem', borderBottom: '1px solid var(--border-color)' }}>
                <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
                  <span style={{ fontSize: '0.72rem', fontWeight: 600, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                    {isEs ? 'Importancia' : 'Importance'}
                  </span>
                  <span style={{ fontSize: '0.95rem', fontWeight: 700, color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {importanceSheet.title}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setImportanceSheet(null)}
                  style={{ width: 32, height: 32, borderRadius: 8, border: '1px solid var(--border-color)', background: 'var(--bg-tertiary)', color: 'var(--text-primary)', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
                >
                  <X size={16} />
                </button>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                {[
                  ...(importanceSheet.allowNone ? [{ value: null as number | null, label: isEs ? 'Sin importancia' : 'No importance' }] : []),
                  { value: 1 as number | null, label: `1 - Extra` },
                  { value: 2 as number | null, label: `2 - ${isEs ? 'Opcional' : 'Optional'}` },
                  { value: 3 as number | null, label: `3 - ${isEs ? 'Recomendado' : 'Recommended'}` },
                  { value: 4 as number | null, label: `4 - ${isEs ? 'Importante' : 'Important'}` },
                  { value: 5 as number | null, label: `5 - ${isEs ? 'Esencial' : 'Essential'}` },
                ].map((opt) => {
                  const isSelected = importanceSheet.value === opt.value;
                  const optStyle = getGuideImportanceStyle(opt.value, language, isLight);
                  return (
                    <button
                      key={String(opt.value)}
                      type="button"
                      onClick={() => {
                        importanceSheet.onSelect(opt.value);
                        setImportanceSheet(null);
                      }}
                      style={{
                        width: '100%',
                        padding: '0.75rem 1rem',
                        borderRadius: 11,
                        border: isSelected
                          ? `1.5px solid ${optStyle?.border || 'var(--accent-primary)'}`
                          : `1px solid ${optStyle ? optStyle.border : 'var(--border-color)'}`,
                        background: optStyle ? optStyle.bg : 'var(--bg-primary)',
                        color: optStyle ? optStyle.color : 'var(--text-secondary)',
                        fontSize: '0.92rem',
                        fontWeight: isSelected ? 700 : 600,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        cursor: 'pointer',
                        textAlign: 'left',
                        boxShadow: isSelected && optStyle?.glow ? optStyle.glow : undefined,
                      }}
                    >
                      <span>{opt.label}</span>
                      {isSelected && <Check size={16} />}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* Shared Work Search Modal (identical to CreateGuide, with history.state & Escape) */}
      <GuideWorkSearchModal
        isOpen={Boolean(searchTarget)}
        onClose={() => setSearchTarget(null)}
        language={language}
        t={t}
        addedIds={addedIds}
        onSelectItem={handleSelectMediaItem}
        successMsg={modalSuccessMsg}
      />
    </div>
  );
};
