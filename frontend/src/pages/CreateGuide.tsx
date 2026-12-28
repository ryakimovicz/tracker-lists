import React, { useState, useEffect, useRef, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { useTranslation } from '../context/LanguageContext';
import { apiClient } from '../api/client';
import { SearchPanel } from '../components/SearchPanel';
import { GuideWorkSearchModal } from '../components/GuideWorkSearchModal';
import { GuideScrollFab } from '../components/GuideScrollFab';
import { EditManualItemModal } from '../components/EditManualItemModal';
import { GuideBannerPicker } from '../components/GuideBannerPicker';
import { GuideBackgroundPicker } from '../components/GuideBackgroundPicker';
import { GuideAccentColorPicker } from '../components/GuideAccentColorPicker';
import { BannerSelectorModal } from '../components/BannerSelectorModal';
import { BackgroundSelectorModal } from '../components/BackgroundSelectorModal';
import { RepositionableBanner } from '../components/RepositionableBanner';
import { ProfileBackgroundRepositionModal } from '../components/ProfileArtworkRepositioner';
import { resolveResponsivePosition } from '../utils/artworkPosition';
import { useTheme } from '../context/ThemeContext';
import { getProfileTheme } from '../utils/profileThemes';
import { canCustomizeColor, shouldBlurGuideItemCover } from '../utils/planPermissions';
import { getGuideImportanceStyle } from '../utils/guideImportance';
import {
  ArrowRight,
  PlusCircle,
  EyeOff,
  AlertCircle,
  CheckCircle,
  FolderPlus,
  Trash2,
  Search as SearchIcon,
  BookOpen,
  LayoutGrid,
  Save,
  Lock,
  Plus,
  Scissors,
  ClipboardPaste,
  Copy,
  GripVertical,
  Eye,
  Crown,
  Sparkles,
  Compass,
  Image as ImageIcon,
  Move,
  X,
  ChevronDown,
  ChevronRight,
  SlidersHorizontal,
  Check,
  Undo2,
  RotateCcw,
  Pencil
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { ProModal } from '../components/ProModal';
import { canCreatePrivateGuides, getUserPlanTier } from '../utils/planPermissions';
import { AdBanner } from '../components/AdBanner';
import { GuideSeriesAccordion } from '../components/GuideSeriesAccordion';
import type { GuideEpisodeConfig } from '../utils/guideSeriesEpisodes';
import { getCategoryColor, getCategorySingularLabel } from '../utils/categoryOrder';

// ============================================================================
// FEATURE FLAG: SECCIÓN EN DESARROLLO
// Cambiar a `false` cuando se desee habilitar "Crear Guía" para todos los usuarios.
// Si está en `true`, solo los administradores pueden acceder y crear guías.
// ============================================================================
export const IS_CREATE_GUIDE_IN_DEVELOPMENT = false;


interface CreatedGuide {
  id: number;
  title: string;
  description: string;
  visibility: string;
  can_edit?: boolean;
  external_followers_count?: number;
  importance_labels: Record<string, string>;
  section_importances: Record<string, number>;
  section_descriptions: any; // Will store the rich document JSON structure
  items: any[];
}


interface DocElement {
  id: string;
  type: 'section' | 'block' | 'subblock';
  title: string;
  description: string;
  banner_url?: string | null;
  banner_position?: string | null;
  importance_rank?: number | null;
  items?: any[]; // For blocks/subblocks containing media items
  after_items?: any[]; // Block-level items placed immediately after a subblock
  subblocks?: DocElement[]; // Nested subblocks (only inside blocks)
}

const isAfterSubblockKey = (key?: string): boolean => Boolean(key && key.startsWith('after:'));
const stripAfterSubblockKey = (key: string): string => key.slice(6);

interface ClipboardState {
  action: 'cut' | 'copy';
  type: 'section' | 'block' | 'subblock' | 'item';
  items: Array<{
    data: any;
    sourceId: string | number;
    sourceIds?: (string | number)[];
    sourceParentId?: string;
    sourceGrandparentId?: string;
  }>;
}

interface SelectedElementsState {
  parentId: string | null; // null if selecting root sections
  type: 'section' | 'block' | 'subblock' | 'item' | null;
  ids: (string | number)[];
}

interface AutoResizeTextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  minRows?: number;
}

const AutoResizeTextarea: React.FC<AutoResizeTextareaProps> = ({
  minRows = 1,
  value,
  style,
  className,
  onChange,
  ...rest
}) => {
  const ref = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const syncHeight = () => {
      el.style.height = 'auto';
      el.style.height = `${el.scrollHeight}px`;
    };
    syncHeight();
    const rafId = window.requestAnimationFrame(syncHeight);
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(syncHeight);
      ro.observe(el);
    }
    window.addEventListener('resize', syncHeight);
    return () => {
      window.cancelAnimationFrame(rafId);
      ro?.disconnect();
      window.removeEventListener('resize', syncHeight);
    };
  }, [value]);

  return (
    <textarea
      ref={ref}
      rows={minRows}
      value={value}
      onChange={(e) => {
        const el = e.currentTarget;
        el.style.height = 'auto';
        el.style.height = `${el.scrollHeight}px`;
        onChange?.(e);
      }}
      className={className}
      style={{ overflow: 'hidden', resize: 'none', ...style }}
      {...rest}
    />
  );
};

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

const MobileBottomSheet: React.FC<{
  onClose: () => void;
  zIndex: number;
  className?: string;
  accentVars?: React.CSSProperties;
  respectMobileNavbar?: boolean;
  children: React.ReactNode;
}> = ({ onClose, zIndex, className, accentVars, respectMobileNavbar = false, children }) => {
  const [dragY, setDragY] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const startYRef = useRef<number | null>(null);
  const startTimeRef = useRef<number>(0);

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
    const velocity = dragY / elapsed; // px per ms
    startYRef.current = null;
    setIsDragging(false);
    if (dragY > 85 || (dragY > 35 && velocity > 0.45)) {
      onClose();
    } else {
      setDragY(0);
    }
  };

  const backdropAlpha = Math.max(0.15, 0.58 * (1 - dragY / 360));

  return createPortal(
    <div
      className="create-guide-sheet-backdrop"
      onClick={onClose}
      style={{
        ...accentVars,
        position: 'fixed',
        top: 0,
        left: 0,
        right: 0,
        bottom: respectMobileNavbar ? 'calc(60px + env(safe-area-inset-bottom, 0px))' : 0,
        zIndex,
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
        className={className}
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: '460px',
          background: 'color-mix(in srgb, var(--bg-card-solid, var(--bg-primary)) 86%, transparent)',
          backdropFilter: 'blur(18px)',
          WebkitBackdropFilter: 'blur(18px)',
          border: '1px solid var(--border-color)',
          borderBottom: 'none',
          borderRadius: '18px 18px 0 0',
          padding: respectMobileNavbar ? '0 1rem 1.1rem 1rem' : '0 1rem calc(1.25rem + env(safe-area-inset-bottom, 0px)) 1rem',
          display: 'flex',
          flexDirection: 'column',
          gap: '0.85rem',
          boxShadow: '0 -12px 36px rgba(0, 0, 0, 0.5)',
          transform: `translateY(${dragY}px)`,
          transition: isDragging ? 'none' : 'transform 0.22s cubic-bezier(0.22, 1, 0.36, 1)',
          willChange: 'transform',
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
          onPointerUp={handleDragEnd}
          onPointerCancel={handleDragEnd}
          style={{
            padding: '0.75rem 0 0.35rem 0',
            display: 'flex',
            justifyContent: 'center',
            alignItems: 'center',
            cursor: isDragging ? 'grabbing' : 'grab',
            touchAction: 'none',
            userSelect: 'none',
          }}
        >
          <div
            style={{
              width: '44px',
              height: '4.5px',
              borderRadius: '999px',
              background: 'color-mix(in srgb, var(--text-secondary) 45%, transparent)',
            }}
          />
        </div>
        {children}
      </div>
    </div>,
    document.body
  );
};

const PasteZone = ({ 
  targetId, 
  index, 
  label, 
  actionTargetType,
  canPaste,
  handlePaste,
  indent = false
}: { 
  type: 'section' | 'block' | 'subblock' | 'item', 
  targetId?: string, 
  index?: number, 
  label: string, 
  actionTargetType: 'root' | 'section' | 'block' | 'subblock',
  canPaste: boolean,
  handlePaste: (targetType: 'root' | 'section' | 'block' | 'subblock', targetId?: string, insertIndex?: number) => void,
  indent?: boolean
}) => {
  const [isHovered, setIsHovered] = useState(false);

  if (!canPaste) return null;

  return (
    <div 
      className={`create-guide-paste-zone ${isHovered ? 'is-hovered' : ''} ${indent ? 'is-indented' : ''}`}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      onClick={() => handlePaste(actionTargetType, targetId, index)}
      style={{
        height: isHovered ? '32px' : '12px',
        width: indent ? 'calc(100% - 2.5rem)' : '100%',
        marginLeft: indent ? '2.5rem' : '0',
        boxSizing: 'border-box',
        display: 'flex',
        justifyContent: 'center',
        alignItems: 'center',
        transition: 'all 0.2s ease',
        cursor: 'pointer',
        background: isHovered ? 'rgba(124, 58, 237, 0.1)' : 'transparent',
        borderRadius: '6px',
        margin: indent ? '0.2rem 0 0.2rem 2.5rem' : '0.2rem 0',
        border: isHovered ? '1px dashed var(--accent-primary)' : '1px solid transparent'
      }}
    >
      <span
        className="create-guide-paste-label"
        style={{
          fontSize: '0.8rem',
          fontWeight: 600,
          color: 'var(--accent-primary)',
          display: isHovered ? 'flex' : 'none',
          alignItems: 'center',
          gap: '0.4rem'
        }}
      >
        <ClipboardPaste size={14} /> {label}
      </span>
    </div>
  );
};

const InsertZone = ({
  onAddSection,
  onAddBlock,
  language
}: {
  onAddSection: () => void;
  onAddBlock: () => void;
  language: string;
}) => {
  const [isHovered, setIsHovered] = useState(false);
  const [hoveredBtn, setHoveredBtn] = useState<'section' | 'block' | null>(null);

  return (
    <div
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      style={{
        height: isHovered ? '46px' : '22px',
        width: '100%',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        position: 'relative',
        transition: 'all 0.18s ease',
        margin: '4px 0'
      }}
    >
      <div
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          top: '50%',
          height: '1px',
          background: 'rgba(148, 163, 184, 0.28)',
          opacity: isHovered ? 0 : 0.7,
          transition: 'all 0.18s ease',
          pointerEvents: 'none'
        }}
      />
      {!isHovered ? (
        <span
          className="create-guide-insert-dot"
          onClick={() => setIsHovered(true)}
          style={{
            position: 'relative',
            zIndex: 1,
            width: '20px',
            height: '20px',
            borderRadius: '999px',
            background: 'var(--bg-secondary, #1e293b)',
            border: '1px solid rgba(148, 163, 184, 0.35)',
            color: 'var(--text-secondary)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            opacity: 0.65,
            cursor: 'pointer'
          }}
        >
          <Plus size={12} />
        </span>
      ) : (
        <div
          style={{
            position: 'relative',
            zIndex: 1,
            display: 'flex',
            alignItems: 'center',
            gap: '0.5rem'
          }}
        >
          <button
            type="button"
            onClick={onAddSection}
            onMouseEnter={() => setHoveredBtn('section')}
            onMouseLeave={() => setHoveredBtn(null)}
            style={{
              fontSize: '0.86rem',
              fontWeight: 600,
              padding: '0.45rem 1.05rem',
              display: 'flex',
              alignItems: 'center',
              gap: '0.38rem',
              borderRadius: '999px',
              border: '1.5px solid var(--accent-primary)',
              boxShadow: hoveredBtn === 'section' ? '0 0 0 1px var(--accent-primary)' : 'none',
              background: 'color-mix(in srgb, var(--accent-primary) 10%, transparent)',
              color: 'var(--accent-primary)',
              cursor: 'pointer',
              transition: 'all 0.15s ease'
            }}
          >
            <Plus size={15} /> {language === 'es' ? 'Sección' : 'Section'}
          </button>
          <button
            type="button"
            onClick={onAddBlock}
            onMouseEnter={() => setHoveredBtn('block')}
            onMouseLeave={() => setHoveredBtn(null)}
            style={{
              fontSize: '0.86rem',
              fontWeight: 600,
              padding: '0.45rem 1.05rem',
              display: 'flex',
              alignItems: 'center',
              gap: '0.38rem',
              borderRadius: '999px',
              border: `1.5px solid ${hoveredBtn === 'block' ? 'var(--text-primary)' : 'var(--border-color)'}`,
              background: 'var(--bg-tertiary)',
              color: hoveredBtn === 'block' ? 'var(--text-primary)' : 'var(--text-secondary)',
              cursor: 'pointer',
              transition: 'all 0.15s ease'
            }}
          >
            <Plus size={15} /> {language === 'es' ? 'Bloque' : 'Block'}
          </button>
        </div>
      )}
    </div>
  );
};

const SubblockInsertZone = ({
  onAddSubblock,
  language
}: {
  onAddSubblock: () => void;
  language: string;
}) => {
  const [isHovered, setIsHovered] = useState(false);
  const [isBtnHovered, setIsBtnHovered] = useState(false);

  return (
    <div
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => { setIsHovered(false); setIsBtnHovered(false); }}
      style={{
        height: isHovered ? '46px' : '22px',
        width: '100%',
        marginTop: '0.45rem',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        position: 'relative',
        transition: 'all 0.18s ease'
      }}
    >
      <div
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          top: '50%',
          height: '1px',
          background: 'rgba(148, 163, 184, 0.28)',
          opacity: isHovered ? 0 : 0.7,
          transition: 'all 0.18s ease',
          pointerEvents: 'none'
        }}
      />
      {!isHovered ? (
        <span
          className="create-guide-insert-dot"
          onClick={() => setIsHovered(true)}
          style={{
            position: 'relative',
            zIndex: 1,
            width: '20px',
            height: '20px',
            borderRadius: '999px',
            background: 'var(--bg-secondary, #1e293b)',
            border: '1px solid rgba(148, 163, 184, 0.35)',
            color: 'var(--text-secondary)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            opacity: 0.65,
            cursor: 'pointer'
          }}
        >
          <Plus size={12} />
        </span>
      ) : (
        <button
          type="button"
          onClick={onAddSubblock}
          onMouseEnter={() => setIsBtnHovered(true)}
          onMouseLeave={() => setIsBtnHovered(false)}
          style={{
            position: 'relative',
            zIndex: 1,
            fontSize: '0.86rem',
            fontWeight: 600,
            padding: '0.45rem 1.05rem',
            display: 'flex',
            alignItems: 'center',
            gap: '0.38rem',
            borderRadius: '999px',
            border: `1.5px solid ${isBtnHovered ? 'var(--text-primary)' : 'var(--border-color)'}`,
            background: 'var(--bg-tertiary)',
            color: isBtnHovered ? 'var(--text-primary)' : 'var(--text-secondary)',
            cursor: 'pointer',
            transition: 'all 0.15s ease'
          }}
        >
          <Plus size={15} /> {language === 'es' ? 'Segmento' : 'Segment'}
        </button>
      )}
    </div>
  );
};

export const CreateGuide: React.FC = () => {
  const { t, language } = useTranslation();
  const { user: currentUser } = useAuth();
  const [revealedCovers, setRevealedCovers] = useState<Record<string, boolean>>({});
  const renderEditorItemThumb = (item: any, width = 36, height = 52, radius = 4, zoomable = true) => {
    const revealKey = String(item?.id || item?.external_id || item?.image_url);
    const isBlurred = shouldBlurGuideItemCover(currentUser, item, false) && !revealedCovers[revealKey];
    return (
      <div
        onClick={(e) => {
          if (isBlurred) {
            e.stopPropagation();
            setRevealedCovers((prev) => ({ ...prev, [revealKey]: true }));
          } else if (zoomable) {
            setZoomedImage(item.image_url);
          }
        }}
        title={isBlurred ? (language === 'es' ? 'Clic para revelar portada' : 'Click to reveal cover') : undefined}
        style={{
          position: 'relative',
          width: `${width}px`,
          height: `${height}px`,
          borderRadius: `${radius}px`,
          overflow: 'hidden',
          flexShrink: 0,
          cursor: isBlurred ? 'pointer' : (zoomable ? 'zoom-in' : 'default'),
        }}
      >
        <img
          src={item.image_url}
          alt={item.title}
          loading="lazy"
          decoding="async"
          style={{
            width: '100%',
            height: '100%',
            objectFit: 'cover',
            display: 'block',
            filter: isBlurred ? 'blur(9px)' : 'none',
            transform: isBlurred ? 'scale(1.12)' : 'scale(1)',
            transition: 'filter 0.2s ease, transform 0.2s ease',
          }}
        />
        {isBlurred && (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              background: 'rgba(0, 0, 0, 0.22)',
              pointerEvents: 'none',
            }}
          >
            <EyeOff size={13} color="#ffffff" />
          </div>
        )}
      </div>
    );
  };

  // Step 1: Create Guide state
  const [guide, setGuide] = useState<CreatedGuide | null>(null);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [visibility, setVisibility] = useState<'public' | 'private'>('public');
  const [bannerUrl, setBannerUrl] = useState<string | null>(null);
  const [bannerPosition, setBannerPosition] = useState<string>('50% 50%');
  const [bannerItemType, setBannerItemType] = useState<string | null>(null);
  const [repositioningBannerKey, setRepositioningBannerKey] = useState<string | null>(null);
  const [backgroundUrl, setBackgroundUrl] = useState<string | null>(null);
  const [backgroundPosition, setBackgroundPosition] = useState<string>('50% 50%');
  const guideCanvasRef = useRef<HTMLDivElement | null>(null);
  const [isMobileViewport, setIsMobileViewport] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth <= 768 : false
  );
  const [isRepositioningBackground, setIsRepositioningBackground] = useState<boolean>(false);
  const [showBgUnsavedPrompt, setShowBgUnsavedPrompt] = useState(false);
  const bgHasUnsavedRef = useRef(false);
  const bgPosPushedRef = useRef(false);

  useEffect(() => {
    const onResize = () => setIsMobileViewport(window.innerWidth <= 768);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  const [accentColor, setAccentColor] = useState<string | null>(() =>
    canCustomizeColor(currentUser) ? (currentUser?.profile_color || 'amber') : 'amber'
  );
  const hasUserPickedAccentRef = useRef(false);
  const { resolvedTheme } = useTheme();
  const isLight = resolvedTheme === 'light';
  const [sectionBannerTargetId, setSectionBannerTargetId] = useState<string | null>(null);

  useEffect(() => {
    if (!guide && !hasUserPickedAccentRef.current) {
      if (canCustomizeColor(currentUser)) {
        setAccentColor(currentUser?.profile_color || 'amber');
      } else {
        setAccentColor('amber');
      }
    }
  }, [guide, currentUser]);

  // Step 2: Word-style Document Flow Editor state
  const [docFlow, setDocFlow] = useState<DocElement[]>([]);

  // Real-time search modal states (inside editor)
  const [searchTarget, setSearchTarget] = useState<{ elementId: string; subblockId?: string; insertIndex?: number } | null>(null);
  const [searchPanels, setSearchPanels] = useState<string[]>(['initial']); // array of panel IDs
  const [activeSearchPanelId, setActiveSearchPanelId] = useState<string>('initial');

  // Collapse/expand state for sections, blocks, and subblocks
  const [collapsedIds, setCollapsedIds] = useState<Set<string>>(() => new Set());
  const toggleCollapse = (id: string) => {
    setCollapsedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  // Mobile Guide Settings bottom-sheet state is derived directly from ?guideOpts=1 below

  // Delete / Discard confirmation modal & quick Undo toast
  const [pendingDelete, setPendingDelete] = useState<{
    title: string;
    description: string;
    confirmLabel?: string;
    isDiscard?: boolean;
    onConfirm: () => void;
  } | null>(null);
  const pendingDeleteHistoryPushedRef = useRef(false);

  const closePendingDelete = (popHistory = true) => {
    setPendingDelete(null);
    if (popHistory && pendingDeleteHistoryPushedRef.current && typeof window !== 'undefined') {
      pendingDeleteHistoryPushedRef.current = false;
      window.history.back();
    } else if (!popHistory) {
      pendingDeleteHistoryPushedRef.current = false;
    }
  };

  useEffect(() => {
    if (!pendingDelete || typeof window === 'undefined') return;
    if (!pendingDeleteHistoryPushedRef.current) {
      window.history.pushState(
        { ...(window.history.state || {}), createGuideConfirmModal: true },
        '',
        window.location.href
      );
      pendingDeleteHistoryPushedRef.current = true;
    }
    const handlePopState = () => {
      pendingDeleteHistoryPushedRef.current = false;
      setPendingDelete(null);
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        closePendingDelete(true);
      }
    };
    window.addEventListener('popstate', handlePopState);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('popstate', handlePopState);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [Boolean(pendingDelete)]);
  const [undoToast, setUndoToast] = useState<{
    message: string;
    previousFlow: DocElement[];
  } | null>(null);
  const undoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [visibilityMenuOpen, setVisibilityMenuOpen] = useState(false);
  const visibilityMenuRef = useRef<HTMLDivElement | null>(null);
  const visibilityBtnRef = useRef<HTMLButtonElement | null>(null);
  const visibilityPortalRef = useRef<HTMLDivElement | null>(null);
  const [visibilityMenuPos, setVisibilityMenuPos] = useState<{ top: number; left: number; minWidth: number } | null>(null);
  const [visibilityToast, setVisibilityToast] = useState<string | null>(null);
  const visibilityToastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showVisibilityToast = (message: string) => {
    if (visibilityToastTimerRef.current) clearTimeout(visibilityToastTimerRef.current);
    setVisibilityToast(message);
    visibilityToastTimerRef.current = setTimeout(() => {
      setVisibilityToast(null);
      visibilityToastTimerRef.current = null;
    }, 5000);
  };

  useEffect(() => {
    if (!visibilityMenuOpen) return;
    const updatePosition = () => {
      const rect = visibilityBtnRef.current?.getBoundingClientRect();
      if (!rect) return;
      const menuWidth = Math.max(170, rect.width);
      const clampedLeft = Math.min(rect.left, window.innerWidth - menuWidth - 12);
      setVisibilityMenuPos({
        top: rect.bottom + 6,
        left: Math.max(12, clampedLeft),
        minWidth: menuWidth,
      });
    };
    updatePosition();
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        visibilityMenuRef.current && !visibilityMenuRef.current.contains(target) &&
        (!visibilityPortalRef.current || !visibilityPortalRef.current.contains(target))
      ) {
        setVisibilityMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setVisibilityMenuOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [visibilityMenuOpen]);

  const showUndoToast = (message: string, previousFlow: DocElement[]) => {
    if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
    setUndoToast({ message, previousFlow });
    undoTimerRef.current = setTimeout(() => {
      setUndoToast(null);
      undoTimerRef.current = null;
    }, 6000);
  };

  const handleUndoDelete = () => {
    if (!undoToast) return;
    if (undoTimerRef.current) {
      clearTimeout(undoTimerRef.current);
      undoTimerRef.current = null;
    }
    setDocFlow(undoToast.previousFlow);
    setUndoToast(null);
  };

  // Mobile Importance bottom-sheet state (synced with ?imp=1 so Back button closes it)
  const [importanceSheet, setImportanceSheet] = useState<{
    title: string;
    value: number | null;
    allowNone: boolean;
    onSelect: (val: number | null) => void;
  } | null>(null);

  const getImportanceOptionLabel = (rank: number | null | undefined, allowNone = false) => {
    if (!rank) return allowNone ? (language === 'es' ? 'Sin importancia' : 'No importance') : `3 - ${language === 'es' ? 'Recomendado' : 'Recommended'}`;
    switch (rank) {
      case 1: return `1 - ${language === 'es' ? 'Extra' : 'Extra'}`;
      case 2: return `2 - ${language === 'es' ? 'Opcional' : 'Optional'}`;
      case 3: return `3 - ${language === 'es' ? 'Recomendado' : 'Recommended'}`;
      case 4: return `4 - ${language === 'es' ? 'Importante' : 'Important'}`;
      case 5: return `5 - ${language === 'es' ? 'Esencial' : 'Essential'}`;
      default: return `${rank}`;
    }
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

  const getImportanceDotColor = (rank: number | null | undefined): string => {
    return getGuideImportanceStyle(rank, language, isLight)?.color || 'var(--text-muted)';
  };

  const renderImportanceOptions = (allowNone: boolean, noneLabel?: string) => {
    const optBg = isLight ? '#ffffff' : '#111827';
    return (
      <>
        {allowNone && (
          <option value="" style={{ color: isLight ? '#64748b' : '#94a3b8', backgroundColor: optBg, fontWeight: 500 }}>
            {noneLabel || (language === 'es' ? 'Sin importancia' : 'No importance')}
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

  const [clipboard, setClipboard] = useState<ClipboardState | null>(null);
  const [selectedElements, setSelectedElements] = useState<SelectedElementsState>({ parentId: null, type: null, ids: [] });

  const [modalSuccessMsg, setModalSuccessMsg] = useState('');
  const [zoomedImage, setZoomedImage] = useState<string | null>(null);

  // Feedback states
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [showProModal, setShowProModal] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isAutoSaving, setIsAutoSaving] = useState(false);
  const [lastSavedTime, setLastSavedTime] = useState<string | null>(null);
  const [publishedAppearance, setPublishedAppearance] = useState<{
    guideId: number | null;
    bannerUrl: string | null;
    bannerPosition: string;
    bannerItemType: string | null;
    backgroundUrl: string | null;
    backgroundPosition: string;
    accentColor: string | null;
  }>({
    guideId: null,
    bannerUrl: null,
    bannerPosition: '50% 50%',
    bannerItemType: null,
    backgroundUrl: null,
    backgroundPosition: '50% 50%',
    accentColor: null,
  });


  const parseError = (err: any) => {
    const detail = err.response?.data?.detail;
    if (Array.isArray(detail)) {
      return detail.map(d => `${d.loc.join('.')}: ${d.msg}`).join(', ');
    }
    return detail || err.message || 'An error occurred';
  };
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  // Mobile settings sheet & background modal managed via history.state (clean URL, Back closes)
  const [mobileSettingsOpen, setMobileSettingsOpenState] = useState(false);
  const mobileSettingsPushedRef = useRef(false);
  const setMobileSettingsOpen = (open: boolean, skipHistoryBack = false) => {
    if (open) {
      if (!mobileSettingsOpen) {
        window.history.pushState({ ...(window.history.state || {}), guideOptsOpen: true }, '');
        mobileSettingsPushedRef.current = true;
        setMobileSettingsOpenState(true);
      }
    } else if (mobileSettingsOpen) {
      setMobileSettingsOpenState(false);
      if (mobileSettingsPushedRef.current && !skipHistoryBack) {
        mobileSettingsPushedRef.current = false;
        window.history.back();
      } else {
        mobileSettingsPushedRef.current = false;
      }
    }
  };

  useEffect(() => {
    if (!mobileSettingsOpen) return;
    const onPopState = () => {
      if (window.history.state?.guideOptsOpen) return;
      mobileSettingsPushedRef.current = false;
      setMobileSettingsOpenState(false);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [mobileSettingsOpen]);

  const [mobileBgModalOpen, setMobileBgModalOpenState] = useState(false);
  const mobileBgPushedRef = useRef(false);
  const openMobileBgModal = () => {
    if (!mobileBgModalOpen) {
      window.history.pushState({ ...(window.history.state || {}), guideBgModalOpen: true }, '');
      mobileBgPushedRef.current = true;
      setMobileBgModalOpenState(true);
    }
  };
  const closeMobileBgModal = () => {
    if (!mobileBgModalOpen) return;
    setMobileBgModalOpenState(false);
    if (mobileBgPushedRef.current) {
      mobileBgPushedRef.current = false;
      window.history.back();
    }
  };

  useEffect(() => {
    if (!mobileBgModalOpen) return;
    const onPopState = () => {
      if (window.history.state?.guideBgModalOpen) return;
      mobileBgPushedRef.current = false;
      setMobileBgModalOpenState(false);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [mobileBgModalOpen]);

  useEffect(() => {
    if (!isRepositioningBackground) return;
    const onPopState = () => {
      if (window.history.state?.guideBgPosOpen) return;
      if (bgHasUnsavedRef.current) {
        window.history.pushState({ ...(window.history.state || {}), guideBgPosOpen: true }, '');
        bgPosPushedRef.current = true;
        setShowBgUnsavedPrompt(true);
        return;
      }
      bgPosPushedRef.current = false;
      bgHasUnsavedRef.current = false;
      setShowBgUnsavedPrompt(false);
      setIsRepositioningBackground(false);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [isRepositioningBackground]);

  const openBackgroundReposition = () => {
    if (!isRepositioningBackground) {
      window.history.pushState({ ...(window.history.state || {}), guideBgPosOpen: true }, '');
      bgPosPushedRef.current = true;
      setIsRepositioningBackground(true);
    }
  };

  const closeBackgroundRepositionHistory = () => {
    if (bgPosPushedRef.current) {
      bgPosPushedRef.current = false;
      window.history.back();
    }
  };

  const requestCloseBackgroundReposition = () => {
    if (bgHasUnsavedRef.current) {
      setShowBgUnsavedPrompt(true);
      return;
    }
    setShowBgUnsavedPrompt(false);
    setIsRepositioningBackground(false);
    closeBackgroundRepositionHistory();
  };

  const discardBackgroundReposition = () => {
    bgHasUnsavedRef.current = false;
    setShowBgUnsavedPrompt(false);
    setIsRepositioningBackground(false);
    closeBackgroundRepositionHistory();
  };

  const handleSaveGuideBackgroundPosition = (nextPos: string) => {
    setBackgroundPosition(nextPos);
    bgHasUnsavedRef.current = false;
    setShowBgUnsavedPrompt(false);
    setIsRepositioningBackground(false);
    closeBackgroundRepositionHistory();
  };

  // Lock background page scroll while Add Work modal, Importance sheet, or Mobile Settings sheet is open
  // (Only lock document.body, never document.documentElement, so position:sticky on .sidebar and .mobile-header stays intact)
  useEffect(() => {
    if (!searchTarget && !importanceSheet && !mobileSettingsOpen) return;
    const prevBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevBodyOverflow;
    };
  }, [searchTarget, importanceSheet, mobileSettingsOpen]);

  // ?guideOpts=1 is derived directly above (no useEffect sync needed)

  // Sync ?imp=1 query param with importanceSheet so browser/device Back closes it
  useEffect(() => {
    const hasImp = searchParams.get('imp') === '1';
    if (importanceSheet && !hasImp) {
      const next = new URLSearchParams(searchParams);
      next.set('imp', '1');
      setSearchParams(next);
    } else if (!importanceSheet && hasImp) {
      const next = new URLSearchParams(searchParams);
      next.delete('imp');
      setSearchParams(next, { replace: true });
    }
  }, [importanceSheet]);

  useEffect(() => {
    if (searchParams.get('imp') !== '1' && importanceSheet) {
      setImportanceSheet(null);
    }
  }, [searchParams]);

  useEffect(() => {
    const secCover = searchParams.get('secCover');
    if (sectionBannerTargetId && secCover !== sectionBannerTargetId) {
      const next = new URLSearchParams(searchParams);
      next.set('secCover', sectionBannerTargetId);
      setSearchParams(next);
    } else if (!sectionBannerTargetId && secCover) {
      const next = new URLSearchParams(searchParams);
      next.delete('secCover');
      setSearchParams(next, { replace: true });
    }
  }, [sectionBannerTargetId]);

  useEffect(() => {
    const secCover = searchParams.get('secCover');
    if (!secCover && sectionBannerTargetId) {
      setSectionBannerTargetId(null);
    }
  }, [searchParams]);
  const editId = searchParams.get('edit') || searchParams.get('id');
  const [isLoadingEditGuide, setIsLoadingEditGuide] = useState<boolean>(() => Boolean(editId));

  // Load existing guide if editing (fetch the draft state)
  useEffect(() => {
    if (editId) {
      setIsLoadingEditGuide(true);
      setIsSubmitting(true);
      setErrorMsg('');
      apiClient.get(`/lists/${editId}`, { params: { draft: true } })
        .then(response => {
          setGuide(response.data);
          setTitle(response.data.title);
          setDescription(response.data.description);
        })
        .catch(() => {
          setErrorMsg(language === 'es' ? 'Error al cargar la guía.' : 'Error loading guide.');
        })
        .finally(() => {
          setIsSubmitting(false);
          setIsLoadingEditGuide(false);
        });
    } else {
      setIsLoadingEditGuide(false);
    }
  }, [editId]);

  // Load document flow if it exists on the guide (hydrate only once per guide.id so auto-save never overwrites live edits)
  const hydratedGuideIdRef = useRef<number | null>(null);
  useEffect(() => {
    if (!guide) {
      hydratedGuideIdRef.current = null;
      return;
    }
    if (hydratedGuideIdRef.current === guide.id) return;
    hydratedGuideIdRef.current = guide.id;

    const savedStructure = guide.section_descriptions;
    const flowToLoad = (savedStructure && Array.isArray(savedStructure.draft_flow))
      ? savedStructure.draft_flow
      : (savedStructure && Array.isArray(savedStructure.flow) ? savedStructure.flow : []);
    setDocFlow(flowToLoad);
    setBannerUrl(savedStructure?.banner_url || null);
    setBannerPosition(savedStructure?.banner_position || '50% 50%');
    setBannerItemType(savedStructure?.banner_item_type || null);
    setBackgroundUrl(savedStructure?.background_url || null);
    setBackgroundPosition(savedStructure?.background_position || '50% 50%');
    setAccentColor(savedStructure?.accent_color || null);
    setPublishedAppearance(prev => {
      if (prev.guideId === guide.id) return prev;
      return {
        guideId: guide.id,
        bannerUrl: savedStructure?.banner_url || null,
        bannerPosition: savedStructure?.banner_position || '50% 50%',
        bannerItemType: savedStructure?.banner_item_type || null,
        backgroundUrl: savedStructure?.background_url || null,
        backgroundPosition: savedStructure?.background_position || '50% 50%',
        accentColor: savedStructure?.accent_color || null,
      };
    });
  }, [guide?.id]);

  const hasPublishableChanges = useMemo(() => {
    if (!guide) return false;
    if (guide.visibility === 'draft') return true;

    const targetVis = guide.section_descriptions?.intended_visibility || guide.visibility || 'public';
    if (targetVis !== guide.visibility) return true;
    if (title.trim() !== (guide.title || '').trim()) return true;
    if (description.trim() !== (guide.description || '').trim()) return true;

    const publishedFlow = Array.isArray(guide.section_descriptions?.flow)
      ? guide.section_descriptions.flow
      : [];
    if (JSON.stringify(docFlow) !== JSON.stringify(publishedFlow)) return true;

    if (publishedAppearance.guideId === guide.id) {
      if (
        (bannerUrl || null) !== (publishedAppearance.bannerUrl || null) ||
        (bannerPosition || '50% 50%') !== (publishedAppearance.bannerPosition || '50% 50%') ||
        (bannerItemType || null) !== (publishedAppearance.bannerItemType || null) ||
        (backgroundUrl || null) !== (publishedAppearance.backgroundUrl || null) ||
        (backgroundPosition || '50% 50%') !== (publishedAppearance.backgroundPosition || '50% 50%') ||
        (accentColor || null) !== (publishedAppearance.accentColor || null)
      ) {
        return true;
      }
    }

    return false;
  }, [
    guide,
    title,
    description,
    docFlow,
    bannerUrl,
    bannerPosition,
    bannerItemType,
    backgroundUrl,
    backgroundPosition,
    accentColor,
    publishedAppearance,
  ]);

  const getAddedExternalIds = () => {
    const ids: string[] = [];
    docFlow.forEach(el => {
      if (el.type === 'block') {
        (el.items || []).forEach(item => {
          if (item.external_id) ids.push(item.external_id);
        });
        (el.subblocks || []).forEach(sub => {
          (sub.items || []).forEach(item => {
            if (item.external_id) ids.push(item.external_id);
          });
          (sub.after_items || []).forEach(item => {
            if (item.external_id) ids.push(item.external_id);
          });
        });
      }
    });
    return ids;
  };
  const addedIds = getAddedExternalIds();


  // Debounced auto-save to database draft_flow in background
  const autoSaveSeqRef = useRef(0);
  useEffect(() => {
    if (!guide) return;

    // Prevent immediate save on initial mount
    if (!lastSavedTime && docFlow.length === 0 && title === guide.title) {
      setLastSavedTime(new Date().toLocaleTimeString());
      return;
    }

    const seq = ++autoSaveSeqRef.current;
    setIsAutoSaving(true);
    const delayDebounce = setTimeout(async () => {
      try {
        const updatedSecDesc = {
          ...guide.section_descriptions,
          draft_flow: docFlow,
          draft_title: title.trim(),
          draft_description: description.trim(),
          banner_url: bannerUrl,
          banner_position: bannerPosition,
          banner_item_type: bannerItemType,
          background_url: backgroundUrl,
          background_position: backgroundPosition,
          accent_color: accentColor
        };
        const updatePayload: any = {
          section_descriptions: updatedSecDesc
        };
        if (guide.visibility === 'draft') {
          if (title.trim()) updatePayload.title = title.trim();
          updatePayload.description = description.trim();
        }
        await apiClient.put(`/lists/${guide.id}`, updatePayload);
        if (seq !== autoSaveSeqRef.current) return;
        setGuide(prev => prev ? {
          ...prev,
          ...(guide.visibility === 'draft'
            ? { title: title.trim() || prev.title, description: description.trim() }
            : {}),
          section_descriptions: updatedSecDesc
        } : null);
        setLastSavedTime(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
      } catch (e) {
        console.error("Auto-save failed", e);
      } finally {
        if (seq === autoSaveSeqRef.current) {
          setIsAutoSaving(false);
        }
      }
    }, 1500);

    return () => clearTimeout(delayDebounce);
  }, [docFlow, title, description, bannerUrl, bannerPosition, bannerItemType, backgroundUrl, backgroundPosition, accentColor, guide?.id]);

  const handleCreateGuideSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;

    setIsSubmitting(true);
    setErrorMsg('');
    try {
      const now = Date.now();
      const initialFlow: DocElement[] = [
        {
          id: `sec-${now}-1`,
          type: 'section',
          title: '',
          description: ''
        },
        {
          id: `blk-${now}-1`,
          type: 'block',
          title: '',
          description: '',
          importance_rank: 3,
          items: [],
          subblocks: []
        },
        {
          id: `blk-${now}-2`,
          type: 'block',
          title: '',
          description: '',
          importance_rank: 3,
          items: [],
          subblocks: []
        },
        {
          id: `sec-${now}-2`,
          type: 'section',
          title: '',
          description: ''
        },
        {
          id: `blk-${now}-3`,
          type: 'block',
          title: '',
          description: '',
          importance_rank: 3,
          items: [],
          subblocks: []
        }
      ];

      const response = await apiClient.post('/lists/', {
        title,
        description,
        visibility, // Enforced as draft in backend, which saves this value in intended_visibility
        section_descriptions: {
          flow: [],
          draft_flow: initialFlow,
          draft_title: title.trim(),
          draft_description: description.trim(),
          banner_url: bannerUrl,
          banner_position: bannerPosition,
          banner_item_type: bannerItemType,
          background_url: backgroundUrl,
          background_position: backgroundPosition,
          accent_color: accentColor,
          intended_visibility: visibility
        }
      });
      const createdGuide = response.data;
      createdGuide.section_descriptions = {
        ...(createdGuide.section_descriptions || {}),
        draft_flow: createdGuide.section_descriptions?.draft_flow?.length
          ? createdGuide.section_descriptions.draft_flow
          : initialFlow,
        banner_url: createdGuide.section_descriptions?.banner_url ?? bannerUrl,
        banner_position: createdGuide.section_descriptions?.banner_position ?? bannerPosition,
        banner_item_type: createdGuide.section_descriptions?.banner_item_type ?? bannerItemType,
        background_url: createdGuide.section_descriptions?.background_url ?? backgroundUrl,
        background_position: createdGuide.section_descriptions?.background_position ?? backgroundPosition,
        accent_color: createdGuide.section_descriptions?.accent_color ?? accentColor
      };
      setGuide(createdGuide);
      setDocFlow(initialFlow);
      window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
      requestAnimationFrame(() => {
        window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
      });
      try { sessionStorage.removeItem('pathd_me_cache'); } catch (_) {}
      window.dispatchEvent(new CustomEvent('guides-updated'));
      setSuccessMsg(language === 'es' ? '¡Guía creada con éxito en modo borrador!' : 'Guide created successfully as Draft!');
      setTimeout(() => setSuccessMsg(''), 4000);
    } catch (err: any) {
      setErrorMsg(parseError(err));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handlePublishGuide = async () => {
    if (!guide) return;
    if (!title.trim()) {
      setErrorMsg(language === 'es' ? 'La guía necesita un título para poder publicarse.' : 'The guide needs a title before publishing.');
      return;
    }
    setIsSubmitting(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const targetVis = guide.section_descriptions?.intended_visibility || 'public';
      const updatedSecDesc = {
        ...guide.section_descriptions,
        flow: docFlow,
        draft_flow: docFlow,
        draft_title: title.trim(),
        draft_description: description.trim(),
        banner_url: bannerUrl,
        banner_position: bannerPosition,
        banner_item_type: bannerItemType,
        background_url: backgroundUrl,
        background_position: backgroundPosition,
        accent_color: accentColor
      };
      
      const response = await apiClient.put(`/lists/${guide.id}`, {
        title: title.trim(),
        description: description.trim(),
        visibility: targetVis,
        section_descriptions: updatedSecDesc
      });
      setGuide(response.data);
      setPublishedAppearance({
        guideId: response.data.id,
        bannerUrl: bannerUrl || null,
        bannerPosition: bannerPosition || '50% 50%',
        bannerItemType: bannerItemType || null,
        backgroundUrl: backgroundUrl || null,
        backgroundPosition: backgroundPosition || '50% 50%',
        accentColor: accentColor || null,
      });
      setSuccessMsg(language === 'es' ? '¡Cambios publicados con éxito!' : 'Guide published successfully!');
      setTimeout(() => setSuccessMsg(''), 4000);
    } catch (err: any) {
      setErrorMsg(parseError(err));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleRequestDiscardChanges = () => {
    if (!guide || guide.visibility === 'draft' || !hasPublishableChanges) return;
    setPendingDelete({
      title: language === 'es' ? '¿Descartar cambios?' : 'Discard changes?',
      description:
        language === 'es'
          ? 'Se perderán todos los cambios sin publicar y la guía volverá a su última versión publicada.'
          : 'All unpublished changes will be lost and the guide will revert to its last published version.',
      confirmLabel: language === 'es' ? 'Descartar' : 'Discard',
      isDiscard: true,
      onConfirm: async () => {
        closePendingDelete(true);
        setIsSubmitting(true);
        setErrorMsg('');
        setSuccessMsg('');
        try {
          const publishedFlow = Array.isArray(guide.section_descriptions?.flow)
            ? guide.section_descriptions.flow
            : [];
          const revertedTitle = (guide.title || '').trim();
          const revertedDesc = (guide.description || '').trim();
          const revertedBannerUrl = publishedAppearance.guideId === guide.id ? publishedAppearance.bannerUrl : (guide.section_descriptions?.banner_url || null);
          const revertedBannerPos = publishedAppearance.guideId === guide.id ? publishedAppearance.bannerPosition : (guide.section_descriptions?.banner_position || '50% 50%');
          const revertedBannerItemType = publishedAppearance.guideId === guide.id ? publishedAppearance.bannerItemType : (guide.section_descriptions?.banner_item_type || null);
          const revertedBgUrl = publishedAppearance.guideId === guide.id ? publishedAppearance.backgroundUrl : (guide.section_descriptions?.background_url || null);
          const revertedBgPos = publishedAppearance.guideId === guide.id ? publishedAppearance.backgroundPosition : (guide.section_descriptions?.background_position || '50% 50%');
          const revertedAccent = publishedAppearance.guideId === guide.id ? publishedAppearance.accentColor : (guide.section_descriptions?.accent_color || null);

          const revertedSecDesc = {
            ...guide.section_descriptions,
            flow: publishedFlow,
            draft_flow: publishedFlow,
            draft_title: revertedTitle,
            draft_description: revertedDesc,
            intended_visibility: guide.visibility,
            banner_url: revertedBannerUrl,
            banner_position: revertedBannerPos,
            banner_item_type: revertedBannerItemType,
            background_url: revertedBgUrl,
            background_position: revertedBgPos,
            accent_color: revertedAccent,
          };

          await apiClient.put(`/lists/${guide.id}`, {
            section_descriptions: revertedSecDesc,
          });

          setDocFlow(publishedFlow);
          setTitle(revertedTitle);
          setDescription(revertedDesc);
          setBannerUrl(revertedBannerUrl);
          setBannerPosition(revertedBannerPos);
          setBannerItemType(revertedBannerItemType);
          setBackgroundUrl(revertedBgUrl);
          setBackgroundPosition(revertedBgPos);
          setAccentColor(revertedAccent);
          setGuide(prev => prev ? { ...prev, section_descriptions: revertedSecDesc } : null);
          setSuccessMsg(language === 'es' ? 'Cambios descartados.' : 'Changes discarded.');
          setTimeout(() => setSuccessMsg(''), 3500);
        } catch (err: any) {
          setErrorMsg(parseError(err));
        } finally {
          setIsSubmitting(false);
        }
      },
    });
  };

  const handleRequestDeleteGuide = () => {
    if (!guide) return;
    setPendingDelete({
      title: language === 'es' ? '¿Eliminar esta guía?' : 'Delete this guide?',
      description:
        language === 'es'
          ? 'Esta acción eliminará la guía y sus elementos de forma permanente.'
          : 'This action will permanently delete this guide and its items.',
      onConfirm: async () => {
        closePendingDelete(false);
        setIsSubmitting(true);
        setErrorMsg('');
        try {
          await apiClient.delete(`/lists/${guide.id}`);
          window.dispatchEvent(new Event('guides-updated'));
          navigate('/guides', { replace: true });
        } catch (err: any) {
          setErrorMsg(parseError(err));
        } finally {
          setIsSubmitting(false);
        }
      },
    });
  };

  // Document actions
  const addSection = (insertIndex?: number) => {
    const newSec: DocElement = {
      id: `sec-${Date.now()}`,
      type: 'section',
      title: '',
      description: ''
    };
    setDocFlow(prev => {
      if (typeof insertIndex === 'number') {
        const next = [...prev];
        next.splice(insertIndex, 0, newSec);
        return next;
      }
      return [...prev, newSec];
    });
  };

  const addBlock = (insertIndex?: number) => {
    const newBlk: DocElement = {
      id: `blk-${Date.now()}`,
      type: 'block',
      title: '',
      description: '',
      importance_rank: 3,
      items: [],
      subblocks: []
    };
    setDocFlow(prev => {
      if (typeof insertIndex === 'number') {
        const next = [...prev];
        next.splice(insertIndex, 0, newBlk);
        return next;
      }
      return [...prev, newBlk];
    });
  };

  const [editingManualItem, setEditingManualItem] = useState<{
    blockId: string;
    subblockId?: string;
    itemId: number;
    title: string;
    description: string;
    itemType: string;
  } | null>(null);
  const editManualPushedRef = useRef(false);

  const closeEditManualModal = (fromPopState = false) => {
    setEditingManualItem(null);
    if (!fromPopState && editManualPushedRef.current && window.history.state?.editManualItem) {
      editManualPushedRef.current = false;
      window.history.back();
    } else {
      editManualPushedRef.current = false;
    }
  };

  useEffect(() => {
    if (!editingManualItem) return;
    if (!editManualPushedRef.current) {
      window.history.pushState(
        { ...(window.history.state || {}), editManualItem: true },
        ''
      );
      editManualPushedRef.current = true;
    }
    const onPopState = () => {
      if (editManualPushedRef.current && !window.history.state?.editManualItem) {
        closeEditManualModal(true);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        closeEditManualModal(false);
      }
    };
    window.addEventListener('popstate', onPopState);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('popstate', onPopState);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [Boolean(editingManualItem)]);

  const handleSaveManualItemEdit = (data: { title: string; description: string; itemType: string }) => {
    if (!editingManualItem) return;
    const trimmedTitle = data.title.trim();
    if (!trimmedTitle) return;
    const trimmedDesc = data.description.trim();
    const nextItemType = data.itemType || 'custom';
    const { blockId, subblockId, itemId } = editingManualItem;

    setDocFlow((prev) =>
      prev.map((el) => {
        if (el.id !== blockId || el.type !== 'block') return el;
        if (!subblockId) {
          return {
            ...el,
            items: (el.items || []).map((it) =>
              it.id === itemId ? { ...it, title: trimmedTitle, custom_notes: trimmedDesc, item_type: nextItemType } : it
            ),
          };
        }
        const isAfter = isAfterSubblockKey(subblockId);
        const actualSubId = isAfter ? stripAfterSubblockKey(subblockId) : subblockId;
        return {
          ...el,
          subblocks: (el.subblocks || []).map((sub) => {
            if (sub.id !== actualSubId) return sub;
            if (isAfter) {
              return {
                ...sub,
                after_items: (sub.after_items || []).map((it) =>
                  it.id === itemId ? { ...it, title: trimmedTitle, custom_notes: trimmedDesc, item_type: nextItemType } : it
                ),
              };
            }
            return {
              ...sub,
              items: (sub.items || []).map((it) =>
                it.id === itemId ? { ...it, title: trimmedTitle, custom_notes: trimmedDesc, item_type: nextItemType } : it
              ),
            };
          }),
        };
      })
    );
    closeEditManualModal(false);
  };

  const [cascadeImpPrompt, setCascadeImpPrompt] = useState<{
    blockId: string;
    subblockId?: string;
    nextRank: number | null;
    hasSubblocks: boolean;
  } | null>(null);
  const cascadeImpPushedRef = useRef(false);

  const closeCascadeImpPrompt = (fromPopState = false) => {
    setCascadeImpPrompt(null);
    if (!fromPopState && cascadeImpPushedRef.current && window.history.state?.cascadeImpPrompt) {
      cascadeImpPushedRef.current = false;
      window.history.back();
    } else {
      cascadeImpPushedRef.current = false;
    }
  };

  useEffect(() => {
    if (!cascadeImpPrompt) return;
    if (!cascadeImpPushedRef.current) {
      window.history.pushState(
        { ...(window.history.state || {}), cascadeImpPrompt: true },
        ''
      );
      cascadeImpPushedRef.current = true;
    }
    const onPopState = () => {
      if (cascadeImpPushedRef.current && !window.history.state?.cascadeImpPrompt) {
        closeCascadeImpPrompt(true);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        closeCascadeImpPrompt(false);
      }
    };
    window.addEventListener('popstate', onPopState);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('popstate', onPopState);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [Boolean(cascadeImpPrompt)]);

  const handleRequestContainerImportanceChange = (
    blockId: string,
    nextRank: number | null,
    subblockId?: string
  ) => {
    const blk = docFlow.find((el) => el.id === blockId && el.type === 'block');
    if (!blk) {
      updateDocElement(blockId, { importance_rank: nextRank }, subblockId);
      return;
    }
    if (subblockId) {
      const sub = (blk.subblocks || []).find((s) => s.id === subblockId);
      const hasItems = Boolean(sub && (sub.items || []).length > 0);
      if (!hasItems) {
        updateDocElement(blockId, { importance_rank: nextRank }, subblockId);
        return;
      }
      setCascadeImpPrompt({ blockId, subblockId, nextRank, hasSubblocks: false });
    } else {
      const hasSubblocks = (blk.subblocks || []).length > 0;
      const hasAnyItems =
        (blk.items || []).length > 0 ||
        (blk.subblocks || []).some((s) => (s.items || []).length > 0 || (s.after_items || []).length > 0);
      if (!hasSubblocks && !hasAnyItems) {
        updateDocElement(blockId, { importance_rank: nextRank });
        return;
      }
      setCascadeImpPrompt({ blockId, nextRank, hasSubblocks });
    }
  };

  const applyContainerImportance = (applyToChildren: boolean) => {
    if (!cascadeImpPrompt) return;
    const { blockId, subblockId, nextRank } = cascadeImpPrompt;
    closeCascadeImpPrompt(false);
    if (!applyToChildren) {
      updateDocElement(blockId, { importance_rank: nextRank }, subblockId);
      return;
    }
    setDocFlow((prev) =>
      prev.map((el) => {
        if (el.id !== blockId || el.type !== 'block') return el;
        if (subblockId) {
          return {
            ...el,
            subblocks: (el.subblocks || []).map((sub) => {
              if (sub.id !== subblockId) return sub;
              return {
                ...sub,
                importance_rank: nextRank,
                items: (sub.items || []).map((it) => ({ ...it, importance_rank: nextRank })),
              };
            }),
          };
        }
        return {
          ...el,
          importance_rank: nextRank,
          items: (el.items || []).map((it) => ({ ...it, importance_rank: nextRank })),
          subblocks: (el.subblocks || []).map((sub) => ({
            ...sub,
            importance_rank: nextRank,
            items: (sub.items || []).map((it) => ({ ...it, importance_rank: nextRank })),
            after_items: (sub.after_items || []).map((it) => ({ ...it, importance_rank: nextRank })),
          })),
        };
      })
    );
  };

  const [itemContextMenu, setItemContextMenu] = useState<{
    x: number;
    y: number;
    blockId: string;
    afterKey?: string;
    itemIndex: number;
  } | null>(null);
  const longPressTimerRef = useRef<any>(null);

  const insertSubblockAroundItem = (
    blockId: string,
    afterKey: string | undefined,
    itemIndex: number,
    position: 'above' | 'below'
  ) => {
    const splitIndex = position === 'above' ? itemIndex : itemIndex + 1;
    setDocFlow(prev => prev.map(el => {
      if (el.id !== blockId || el.type !== 'block') return el;
      const newSub: DocElement = {
        id: `sub-${Date.now()}`,
        type: 'subblock',
        title: '',
        description: '',
        importance_rank: el.importance_rank ?? 3,
        items: []
      };
      if (!afterKey) {
        const currentItems = el.items || [];
        const beforeItems = currentItems.slice(0, splitIndex);
        const afterItems = currentItems.slice(splitIndex);
        return {
          ...el,
          items: beforeItems,
          subblocks: [{ ...newSub, after_items: afterItems }, ...(el.subblocks || [])],
        };
      } else {
        const rawSubId = stripAfterSubblockKey(afterKey);
        const currentSubs = el.subblocks || [];
        const subIdx = currentSubs.findIndex(s => s.id === rawSubId);
        const targetSub = subIdx >= 0 ? currentSubs[subIdx] : null;
        const list = targetSub?.after_items || [];
        const beforeItems = list.slice(0, splitIndex);
        const afterItems = list.slice(splitIndex);
        const updatedSubs = currentSubs.map((s, idx) =>
          idx === subIdx ? { ...s, after_items: beforeItems } : s
        );
        const insertSubIdx = subIdx >= 0 ? subIdx + 1 : updatedSubs.length;
        const nextSubs = [
          ...updatedSubs.slice(0, insertSubIdx),
          { ...newSub, after_items: afterItems },
          ...updatedSubs.slice(insertSubIdx)
        ];
        return {
          ...el,
          subblocks: nextSubs,
        };
      }
    }));
    setItemContextMenu(null);
  };

  const addSubblock = (blockId: string) => {
    setDocFlow(prev => prev.map(el => {
      if (el.id === blockId && el.type === 'block') {
        const newSub: DocElement = {
          id: `sub-${Date.now()}`,
          type: 'subblock',
          title: '',
          description: '',
          importance_rank: el.importance_rank ?? 3,
          items: []
        };
        return {
          ...el,
          subblocks: [...(el.subblocks || []), newSub]
        };
      }
      return el;
    }));
  };

  const updateMediaItemConfig = (
    blockId: string,
    itemId: number,
    nextConfig: GuideEpisodeConfig,
    subblockId?: string
  ) => {
    setDocFlow(prev => prev.map(el => {
      if (el.id !== blockId || el.type !== 'block') return el;
      if (subblockId) {
        const isAfter = isAfterSubblockKey(subblockId);
        const actualSubId = isAfter ? stripAfterSubblockKey(subblockId) : subblockId;
        return {
          ...el,
          subblocks: (el.subblocks || []).map(sub => {
            if (sub.id !== actualSubId) return sub;
            if (isAfter) {
              return {
                ...sub,
                after_items: (sub.after_items || []).map(item =>
                  item.id === itemId ? { ...item, ...nextConfig } : item
                )
              };
            }
            return {
              ...sub,
              items: (sub.items || []).map(item =>
                item.id === itemId ? { ...item, ...nextConfig } : item
              )
            };
          })
        };
      }
      return {
        ...el,
        items: (el.items || []).map(item =>
          item.id === itemId ? { ...item, ...nextConfig } : item
        )
      };
    }));
  };

  const updateItemImportance = (blockId: string, itemId: number, rank: number | null, subblockId?: string) => {
    setDocFlow(prev => prev.map(el => {
      if (subblockId) {
        if (el.id === blockId && el.type === 'block') {
          const isAfter = isAfterSubblockKey(subblockId);
          const actualSubId = isAfter ? stripAfterSubblockKey(subblockId) : subblockId;
          return {
            ...el,
            subblocks: (el.subblocks || []).map(sub => {
              if (sub.id === actualSubId) {
                if (isAfter) {
                  return {
                    ...sub,
                    after_items: (sub.after_items || []).map(item =>
                      item.id === itemId ? { ...item, importance_rank: rank } : item
                    )
                  };
                }
                return {
                  ...sub,
                  items: (sub.items || []).map(item =>
                    item.id === itemId ? { ...item, importance_rank: rank } : item
                  )
                };
              }
              return sub;
            })
          };
        }
      } else {
        if (el.id === blockId && el.type === 'block') {
          return {
            ...el,
            items: (el.items || []).map(item => {
              if (item.id === itemId) {
                return { ...item, importance_rank: rank };
              }
              return item;
            })
          };
        }
      }
      return el;
    }));
  };

  const updateDocElement = (id: string, fields: Partial<DocElement>, subblockId?: string) => {
    setDocFlow(prev => prev.map(el => {
      if (subblockId) {
        // We are updating a nested subblock inside a block
        if (el.id === id && el.type === 'block') {
          return {
            ...el,
            subblocks: (el.subblocks || []).map(sub => {
              if (sub.id === subblockId) {
                return { ...sub, ...fields };
              }
              return sub;
            })
          };
        }
      } else {
        // We are updating a main block/section
        if (el.id === id) {
          return { ...el, ...fields };
        }
      }
      return el;
    }));
  };

  const executeRemoveDocElement = (id: string, subblockId?: string, labelOverride?: string) => {
    const snapshot = docFlow;
    const targetEl = docFlow.find(el => el.id === id);
    const defaultLabel = subblockId
      ? (language === 'es' ? 'Segmento eliminado' : 'Segment deleted')
      : targetEl?.type === 'section'
        ? (language === 'es' ? 'Sección eliminada' : 'Section deleted')
        : (language === 'es' ? 'Bloque eliminado' : 'Block deleted');

    setDocFlow(prev => {
      if (subblockId) {
        return prev.map(el => {
          if (el.id === id && el.type === 'block') {
            const subs = el.subblocks || [];
            const subIdx = subs.findIndex(s => s.id === subblockId);
            const removedSub = subIdx >= 0 ? subs[subIdx] : null;
            const trailing = removedSub?.after_items || [];
            const nextSubs = subs.filter(sub => sub.id !== subblockId);
            // Preserve block-level items that were placed below the deleted subblock
            if (trailing.length > 0) {
              if (subIdx > 0 && nextSubs[subIdx - 1]) {
                nextSubs[subIdx - 1] = {
                  ...nextSubs[subIdx - 1],
                  after_items: [...(nextSubs[subIdx - 1].after_items || []), ...trailing]
                };
                return { ...el, subblocks: nextSubs };
              }
              return {
                ...el,
                items: [...(el.items || []), ...trailing],
                subblocks: nextSubs
              };
            }
            return {
              ...el,
              subblocks: nextSubs
            };
          }
          return el;
        });
      } else {
        return prev.filter(el => el.id !== id);
      }
    });
    showUndoToast(labelOverride || defaultLabel, snapshot);
  };

  const removeDocElement = (id: string, subblockId?: string) => {
    const targetEl = docFlow.find(el => el.id === id);
    if (!targetEl) return;

    if (subblockId) {
      const sub = (targetEl.subblocks || []).find(s => s.id === subblockId);
      const itemsCount = (sub?.items || []).length;
      if (itemsCount > 0) {
        const subName = sub?.title?.trim() || (language === 'es' ? 'este segmento' : 'this segment');
        setPendingDelete({
          title: language === 'es' ? `¿Eliminar "${subName}"?` : `Delete "${subName}"?`,
          description: language === 'es'
            ? `Este segmento contiene ${itemsCount} ${itemsCount === 1 ? 'obra' : 'obras'}.`
            : `This subblock contains ${itemsCount} ${itemsCount === 1 ? 'item' : 'items'}.`,
          onConfirm: () => {
            executeRemoveDocElement(id, subblockId);
            closePendingDelete(true);
          }
        });
        return;
      }
      executeRemoveDocElement(id, subblockId);
      return;
    }

    if (targetEl.type === 'block') {
      const directItems = (targetEl.items || []).length;
      const subItems = (targetEl.subblocks || []).reduce((acc, s) => acc + (s.items || []).length + (s.after_items || []).length, 0);
      const totalWorks = directItems + subItems;
      const subCount = (targetEl.subblocks || []).length;
      if (totalWorks > 0 || subCount > 0) {
        const blockName = targetEl.title?.trim() || (language === 'es' ? 'este bloque' : 'this block');
        setPendingDelete({
          title: language === 'es' ? `¿Eliminar "${blockName}"?` : `Delete "${blockName}"?`,
          description: language === 'es'
            ? `Este bloque contiene ${totalWorks} ${totalWorks === 1 ? 'obra' : 'obras'}${subCount > 0 ? ` y ${subCount} ${subCount === 1 ? 'segmento' : 'segmentos'}` : ''}.`
            : `This block contains ${totalWorks} ${totalWorks === 1 ? 'item' : 'items'}${subCount > 0 ? ` and ${subCount} ${subCount === 1 ? 'subblock' : 'subblocks'}` : ''}.`,
          onConfirm: () => {
            executeRemoveDocElement(id);
            closePendingDelete(true);
          }
        });
        return;
      }
    } else if (targetEl.type === 'section') {
      const idx = docFlow.findIndex(el => el.id === id);
      let blocksUnder = 0;
      for (let i = idx + 1; i < docFlow.length && docFlow[i].type !== 'section'; i++) {
        if (docFlow[i].type === 'block') blocksUnder++;
      }
      if (blocksUnder > 0 || targetEl.title?.trim() || targetEl.banner_url) {
        const secName = targetEl.title?.trim() || (language === 'es' ? 'esta sección' : 'this section');
        setPendingDelete({
          title: language === 'es' ? `¿Eliminar sección "${secName}"?` : `Delete section "${secName}"?`,
          description: blocksUnder > 0
            ? (language === 'es'
                ? `Se eliminará el encabezado de la sección. Los ${blocksUnder} ${blocksUnder === 1 ? 'bloque' : 'bloques'} debajo permanecerán en la guía.`
                : `The section header will be removed. The ${blocksUnder} ${blocksUnder === 1 ? 'block' : 'blocks'} below will stay in the guide.`)
            : (language === 'es'
                ? 'Se eliminará esta sección de la guía.'
                : 'This section will be removed from the guide.'),
          onConfirm: () => {
            executeRemoveDocElement(id);
            closePendingDelete(true);
          }
        });
        return;
      }
    }

    executeRemoveDocElement(id);
  };

  const regenerateIds = (element: DocElement): DocElement => {
    const newId = `${element.type}-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
    const newElement = { ...element, id: newId };
    if (newElement.subblocks) {
      newElement.subblocks = newElement.subblocks.map(regenerateIds);
    }
    return newElement;
  };

  const toggleSelection = (type: 'section' | 'block' | 'subblock' | 'item', id: string | number, parentId: string | null = null) => {
    setSelectedElements(prev => {
      // If something is already selected and this is a different type or parent, ignore the click (it should be disabled in UI)
      if (prev.ids.length > 0 && (prev.type !== type || prev.parentId !== parentId)) {
        return prev;
      }
      if (prev.type !== type || prev.parentId !== parentId) {
        return { type, parentId, ids: [id] };
      }
      if (prev.ids.includes(id as never)) {
        const nextIds = prev.ids.filter(i => i !== id);
        if (nextIds.length === 0) return { parentId: null, type: null, ids: [] };
        return { ...prev, ids: nextIds };
      }
      return { ...prev, ids: [...prev.ids, id] };
    });
  };

  const handleDeleteMulti = () => {
    if (selectedElements.ids.length === 0 || !selectedElements.type) return;

    setDocFlow(prev => {
      let newFlow = JSON.parse(JSON.stringify(prev)) as DocElement[];
      
      selectedElements.ids.forEach(selId => {
        if (selectedElements.type === 'item') {
          docFlow.forEach(el => {
            if (el.id === selectedElements.parentId && el.items) {
              const block = newFlow.find(b => b.id === el.id);
              if (block && block.items) {
                block.items = block.items.filter(i => i.id !== selId);
              }
            } else if (el.subblocks) {
              el.subblocks.forEach(sub => {
                const isAfterSel = isAfterSubblockKey(selectedElements.parentId || undefined);
                const actualSubId = isAfterSel && selectedElements.parentId ? stripAfterSubblockKey(selectedElements.parentId) : selectedElements.parentId;
                if (sub.id === actualSubId) {
                  const block = newFlow.find(b => b.id === el.id);
                  if (block && block.subblocks) {
                    const newSub = block.subblocks.find(s => s.id === sub.id);
                    if (newSub) {
                      if (isAfterSel && newSub.after_items) {
                        newSub.after_items = newSub.after_items.filter(i => i.id !== selId);
                      } else if (!isAfterSel && newSub.items) {
                        newSub.items = newSub.items.filter(i => i.id !== selId);
                      }
                    }
                  }
                }
              });
            }
          });
        } else if (selectedElements.type === 'subblock') {
          const block = newFlow.find(el => el.id === selectedElements.parentId);
          if (block && block.subblocks) {
            block.subblocks = block.subblocks.filter(s => s.id !== selId);
          }
        } else {
          newFlow = newFlow.filter(el => el.id !== selId);
        }
      });
      return newFlow;
    });

    setSelectedElements({ parentId: null, type: null, ids: [] });
  };

  const getSectionChunkElements = (flow: DocElement[], sectionId: string): DocElement[] => {
    const elements: DocElement[] = [];
    const idx = flow.findIndex(el => el.id === sectionId);
    if (idx === -1) return elements;
    elements.push(flow[idx]);
    for (let i = idx + 1; i < flow.length; i++) {
      if (flow[i].type === 'section') break;
      elements.push(flow[i]);
    }
    return elements;
  };

  const handleCopyMulti = () => {
    if (selectedElements.ids.length === 0 || !selectedElements.type) return;

    let itemsToCopy: any[] = [];
    const selSet = new Set(selectedElements.ids);
    
    if (selectedElements.type === 'item') {
      docFlow.forEach(el => {
        if (el.id === selectedElements.parentId && el.items) {
          el.items.forEach(item => {
            if (selSet.has(item.id)) {
              itemsToCopy.push({ data: JSON.parse(JSON.stringify(item)), sourceId: item.id });
            }
          });
        } else if (el.subblocks) {
          el.subblocks.forEach(sub => {
            if (sub.id === selectedElements.parentId && sub.items) {
              sub.items.forEach(item => {
                if (selSet.has(item.id)) {
                  itemsToCopy.push({ data: JSON.parse(JSON.stringify(item)), sourceId: item.id });
                }
              });
            }
          });
        }
      });
    } else if (selectedElements.type === 'subblock') {
      docFlow.forEach(el => {
        if (el.id === selectedElements.parentId && el.subblocks) {
          el.subblocks.forEach(sub => {
            if (selSet.has(sub.id)) {
              itemsToCopy.push({ data: JSON.parse(JSON.stringify(sub)), sourceId: sub.id });
            }
          });
        }
      });
    } else if (selectedElements.type === 'section') {
      docFlow.forEach(el => {
        if (selSet.has(el.id) && el.type === 'section') {
          const chunk = getSectionChunkElements(docFlow, el.id);
          itemsToCopy.push({ data: JSON.parse(JSON.stringify(chunk)), sourceId: el.id });
        }
      });
    } else if (selectedElements.type === 'block') {
      docFlow.forEach(el => {
        if (selSet.has(el.id)) {
          itemsToCopy.push({ data: JSON.parse(JSON.stringify(el)), sourceId: el.id });
        }
      });
    }

    setClipboard({
      action: 'copy',
      type: selectedElements.type,
      items: itemsToCopy
    });
    setSelectedElements({ parentId: null, type: null, ids: [] });
  };

  const handleCutMulti = () => {
    if (selectedElements.ids.length === 0 || !selectedElements.type) return;

    let itemsToCut: any[] = [];
    const selSet = new Set(selectedElements.ids);
    
    if (selectedElements.type === 'item') {
      docFlow.forEach(el => {
        if (el.id === selectedElements.parentId && el.items) {
          el.items.forEach(item => {
            if (selSet.has(item.id)) {
              itemsToCut.push({ data: item, sourceId: item.id, sourceParentId: el.id });
            }
          });
        } else if (el.subblocks) {
          el.subblocks.forEach(sub => {
            if (sub.id === selectedElements.parentId && sub.items) {
              sub.items.forEach(item => {
                if (selSet.has(item.id)) {
                  itemsToCut.push({ data: item, sourceId: item.id, sourceParentId: el.id, sourceGrandparentId: sub.id });
                }
              });
            }
          });
        }
      });
    } else if (selectedElements.type === 'subblock') {
      docFlow.forEach(el => {
        if (el.id === selectedElements.parentId && el.subblocks) {
          el.subblocks.forEach(sub => {
            if (selSet.has(sub.id)) {
              itemsToCut.push({ data: sub, sourceId: sub.id, sourceParentId: el.id });
            }
          });
        }
      });
    } else if (selectedElements.type === 'section') {
      docFlow.forEach(el => {
        if (selSet.has(el.id) && el.type === 'section') {
          const chunk = getSectionChunkElements(docFlow, el.id);
          itemsToCut.push({ data: chunk, sourceId: el.id, sourceIds: chunk.map(c => c.id) });
        }
      });
    } else if (selectedElements.type === 'block') {
      docFlow.forEach(el => {
        if (selSet.has(el.id)) {
          itemsToCut.push({ data: el, sourceId: el.id });
        }
      });
    }

    setClipboard({
      action: 'cut',
      type: selectedElements.type,
      items: itemsToCut
    });
    setSelectedElements({ parentId: null, type: null, ids: [] });
  };

  const [pointerDrag, setPointerDrag] = useState<{
    dragType: 'section' | 'block' | 'subblock' | 'item';
    item: any;
    sourceParentId: string;
    sourceGrandparentId?: string;
    sourceIndex: number;
    currentX: number;
    currentY: number;
  } | null>(null);
  const [dragOverTarget, setDragOverTarget] = useState<{ parentId: string; grandparentId?: string; index: number; targetSectionId?: string; isAfter?: boolean } | null>(null);

  const pointerDragRef = useRef<typeof pointerDrag>(null);
  const dragOverTargetRef = useRef<typeof dragOverTarget>(null);

  useEffect(() => {
    pointerDragRef.current = pointerDrag;
  }, [pointerDrag]);

  useEffect(() => {
    dragOverTargetRef.current = dragOverTarget;
  }, [dragOverTarget]);

  // Pointer-based Drag & Drop with full native mouse wheel support for sections, blocks, subblocks, and items
  useEffect(() => {
    if (!pointerDrag) return;

    document.body.style.userSelect = 'none';
    document.body.style.cursor = 'grabbing';

    const updateTarget = (clientX: number, clientY: number) => {
      const elements = document.elementsFromPoint(clientX, clientY);

      if (pointerDrag.dragType === 'section') {
        const secEl = elements.map(el => el.closest('[data-section-element-id]')).find(Boolean) as HTMLElement | undefined;
        if (secEl) {
          const secId = secEl.getAttribute('data-section-element-id') || '';
          const rect = secEl.getBoundingClientRect();
          const isAfter = clientY > rect.top + rect.height / 2;

          setDragOverTarget(prev => {
            if (prev && prev.parentId === 'section-root' && prev.targetSectionId === secId && prev.isAfter === isAfter) return prev;
            return { parentId: 'section-root', targetSectionId: secId, isAfter, index: 0 };
          });
        }
      } else if (pointerDrag.dragType === 'block') {
        const rootEl = elements.map(el => el.closest('[data-root-element-id]')).find(Boolean) as HTMLElement | undefined;
        if (rootEl) {
          const cIdx = parseInt(rootEl.getAttribute('data-root-index') || '0', 10);
          const rect = rootEl.getBoundingClientRect();
          const isAfter = clientY > rect.top + rect.height / 2;
          const targetIdx = isAfter ? cIdx + 1 : cIdx;

          setDragOverTarget(prev => {
            if (prev && prev.parentId === 'root' && prev.index === targetIdx) return prev;
            return { parentId: 'root', index: targetIdx };
          });
        }
      } else if (pointerDrag.dragType === 'subblock') {
        const subEl = elements.map(el => el.closest('[data-subblock-id]')).find(Boolean) as HTMLElement | undefined;
        if (subEl) {
          const pId = subEl.getAttribute('data-subblock-parent-id') || '';
          const cIdx = parseInt(subEl.getAttribute('data-subblock-index') || '0', 10);
          const rect = subEl.getBoundingClientRect();
          const isAfter = clientY > rect.top + rect.height / 2;
          const targetIdx = isAfter ? cIdx + 1 : cIdx;

          setDragOverTarget(prev => {
            if (prev && prev.parentId === pId && prev.grandparentId === 'subblock-container' && prev.index === targetIdx) return prev;
            return { parentId: pId, grandparentId: 'subblock-container', index: targetIdx };
          });
        }
      } else {
        const cardEl = elements.map(el => el.closest('[data-card-item-id]')).find(Boolean) as HTMLElement | undefined;
        if (cardEl) {
          const pId = cardEl.getAttribute('data-card-parent-id') || '';
          const gpId = cardEl.getAttribute('data-card-grandparent-id') || undefined;
          const cIdx = parseInt(cardEl.getAttribute('data-card-index') || '0', 10);
          const rect = cardEl.getBoundingClientRect();
          const isAfter = clientY > rect.top + rect.height / 2;
          const targetIdx = isAfter ? cIdx + 1 : cIdx;

          setDragOverTarget(prev => {
            if (prev && prev.parentId === pId && prev.grandparentId === gpId && prev.index === targetIdx) {
              return prev;
            }
            return { parentId: pId, grandparentId: gpId, index: targetIdx };
          });
        } else {
          // Support dropping an item into any block/subblock/post-subblock drop zone (even when empty)
          const zoneEl = elements.map(el => el.closest('[data-drop-zone-parent-id]')).find(Boolean) as HTMLElement | undefined;
          if (zoneEl) {
            const pId = zoneEl.getAttribute('data-drop-zone-parent-id') || '';
            const gpId = zoneEl.getAttribute('data-drop-zone-grandparent-id') || undefined;
            const zIdx = parseInt(zoneEl.getAttribute('data-drop-zone-index') || '0', 10);

            setDragOverTarget(prev => {
              if (prev && prev.parentId === pId && prev.grandparentId === gpId && prev.index === zIdx) {
                return prev;
              }
              return { parentId: pId, grandparentId: gpId, index: zIdx };
            });
          }
        }
      }
    };

    const latestPointer = {
      x: pointerDragRef.current?.currentX ?? 0,
      y: pointerDragRef.current?.currentY ?? 0,
    };

    const handlePointerMove = (e: PointerEvent) => {
      latestPointer.x = e.clientX;
      latestPointer.y = e.clientY;
      setPointerDrag(prev => prev ? { ...prev, currentX: e.clientX, currentY: e.clientY } : null);
      updateTarget(e.clientX, e.clientY);
    };

    const handleTouchMove = (e: TouchEvent) => {
      if (pointerDragRef.current) {
        e.preventDefault();
      }
    };

    let autoScrollRaf = 0;
    let lastFrameTime = performance.now();
    const autoScrollStep = (now: number) => {
      const dt = Math.min(40, now - lastFrameTime);
      lastFrameTime = now;
      if (pointerDragRef.current) {
        const isMobile = window.innerWidth <= 768;
        const topEdge = isMobile ? 125 : 95;
        const bottomEdge = window.innerHeight - (isMobile ? 135 : 95);
        const ramp = isMobile ? 80 : 95;
        const scale = dt / 16.67;
        let deltaY = 0;

        if (latestPointer.y < topEdge) {
          deltaY = -Math.max(3, Math.min(1, (topEdge - latestPointer.y) / ramp) * 16) * scale;
        } else if (latestPointer.y > bottomEdge) {
          deltaY = Math.max(3, Math.min(1, (latestPointer.y - bottomEdge) / ramp) * 16) * scale;
        }

        if (deltaY !== 0) {
          const prevY = window.scrollY;
          window.scrollBy(0, deltaY);
          if (window.scrollY !== prevY) {
            updateTarget(latestPointer.x, latestPointer.y);
          }
        }
      }
      autoScrollRaf = requestAnimationFrame(autoScrollStep);
    };
    autoScrollRaf = requestAnimationFrame(autoScrollStep);

    const handleWheel = () => {
      requestAnimationFrame(() => {
        if (pointerDragRef.current) {
          updateTarget(pointerDragRef.current.currentX, pointerDragRef.current.currentY);
        }
      });
    };

    const handlePointerUp = () => {
      const currentDrag = pointerDragRef.current;
      const target = dragOverTargetRef.current;

      if (currentDrag && target) {
        if (currentDrag.dragType === 'section' && target.parentId === 'section-root' && target.targetSectionId) {
          handleReorderSection(currentDrag.item.id, target.targetSectionId, !!target.isAfter);
        } else if (currentDrag.dragType === 'block' && target.parentId === 'root') {
          setDocFlow(prev => {
            let newFlow = [...prev];
            const [moved] = newFlow.splice(currentDrag.sourceIndex, 1);
            let targetIdx = target.index;
            if (currentDrag.sourceIndex < targetIdx) {
              targetIdx = targetIdx - 1;
            }
            newFlow.splice(Math.min(Math.max(0, targetIdx), newFlow.length), 0, moved);
            return newFlow;
          });
        } else if (currentDrag.dragType === 'subblock' && target.grandparentId === 'subblock-container') {
          setDocFlow(prev => prev.map(el => {
            if (el.id === currentDrag.sourceParentId && el.subblocks) {
              let newSubs = [...el.subblocks];
              const [moved] = newSubs.splice(currentDrag.sourceIndex, 1);
              let targetIdx = target.index;
              if (currentDrag.sourceIndex < targetIdx) {
                targetIdx = targetIdx - 1;
              }
              newSubs.splice(Math.min(Math.max(0, targetIdx), newSubs.length), 0, moved);
              return { ...el, subblocks: newSubs };
            }
            return el;
          }));
        } else if (currentDrag.dragType === 'item') {
          const src = {
            id: currentDrag.item.id,
            parentId: currentDrag.sourceParentId,
            grandparentId: currentDrag.sourceGrandparentId
          };
          handleReorderItem(src, target.parentId, target.grandparentId, target.index);
        }
      }

      setPointerDrag(null);
      setDragOverTarget(null);
      document.body.style.userSelect = '';
      document.body.style.cursor = '';
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerUp);
    window.addEventListener('touchmove', handleTouchMove, { passive: false });
    window.addEventListener('wheel', handleWheel, { passive: true });

    return () => {
      cancelAnimationFrame(autoScrollRaf);
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerUp);
      window.removeEventListener('touchmove', handleTouchMove);
      window.removeEventListener('wheel', handleWheel);
      document.body.style.userSelect = '';
      document.body.style.cursor = '';
    };
  }, [!!pointerDrag]);

  const handleCopy = (
    type: 'section' | 'block' | 'subblock' | 'item',
    data: any
  ) => {
    if (type === 'section') {
      const chunk = getSectionChunkElements(docFlow, data.id);
      setClipboard({
        action: 'copy',
        type: 'section',
        items: [{ data: JSON.parse(JSON.stringify(chunk)), sourceId: data.id }]
      });
      return;
    }

    setClipboard({
      action: 'copy',
      type,
      items: [{ data: JSON.parse(JSON.stringify(data)), sourceId: data.id }]
    });
  };

  const handleCut = (
    type: 'section' | 'block' | 'subblock' | 'item',
    data: any,
    sourceId: string | number,
    sourceParentId?: string,
    sourceGrandparentId?: string
  ) => {
    if (type === 'section') {
      const chunk = getSectionChunkElements(docFlow, sourceId as string);
      setClipboard({
        action: 'cut',
        type: 'section',
        items: [{ data: chunk, sourceId, sourceIds: chunk.map(c => c.id) }]
      });
      return;
    }

    setClipboard({
      action: 'cut',
      type,
      items: [{ data, sourceId, sourceParentId, sourceGrandparentId }]
    });
  };

  const handleReorderSection = (sourceSectionId: string, targetSectionId: string, isAfter: boolean) => {
    setDocFlow(prev => {
      let unsectioned: DocElement[] = [];
      let chunks: Array<{ sectionId: string; elements: DocElement[] }> = [];
      let currentChunk: { sectionId: string; elements: DocElement[] } | null = null;

      for (const el of prev) {
        if (el.type === 'section') {
          if (currentChunk) chunks.push(currentChunk);
          currentChunk = { sectionId: el.id, elements: [el] };
        } else {
          if (currentChunk) {
            currentChunk.elements.push(el);
          } else {
            unsectioned.push(el);
          }
        }
      }
      if (currentChunk) chunks.push(currentChunk);

      const srcIdx = chunks.findIndex(c => c.sectionId === sourceSectionId);
      let tgtIdx = chunks.findIndex(c => c.sectionId === targetSectionId);

      if (srcIdx === -1 || tgtIdx === -1) return prev;

      const [movedChunk] = chunks.splice(srcIdx, 1);
      tgtIdx = chunks.findIndex(c => c.sectionId === targetSectionId);
      const insertIdx = isAfter ? tgtIdx + 1 : tgtIdx;

      chunks.splice(insertIdx, 0, movedChunk);

      let result: DocElement[] = [...unsectioned];
      for (const c of chunks) {
        result.push(...c.elements);
      }
      return result;
    });
  };

  const handleReorderItem = (
    source: { id: string | number; parentId: string; grandparentId?: string },
    targetParentId: string,
    targetGrandparentId: string | undefined,
    targetIndex: number
  ) => {
    setDocFlow(prev => {
      let newFlow = JSON.parse(JSON.stringify(prev)) as DocElement[];
      let finalTargetIndex = targetIndex;
      
      // 1. Find and extract source item
      let movedItem: any = null;
      if (source.grandparentId) {
        const block = newFlow.find(b => b.id === source.parentId);
        if (block && block.subblocks) {
          const isSrcAfter = isAfterSubblockKey(source.grandparentId);
          const actualSrcSubId = isSrcAfter ? stripAfterSubblockKey(source.grandparentId) : source.grandparentId;
          const sub = block.subblocks.find(s => s.id === actualSrcSubId);
          const srcArr = isSrcAfter ? sub?.after_items : sub?.items;
          if (srcArr) {
            const idx = srcArr.findIndex(i => i.id === source.id);
            if (idx !== -1) {
              [movedItem] = srcArr.splice(idx, 1);
              if (source.parentId === targetParentId && source.grandparentId === targetGrandparentId && idx < finalTargetIndex) {
                finalTargetIndex = finalTargetIndex - 1;
              }
            }
          }
        }
      } else {
        const block = newFlow.find(b => b.id === source.parentId);
        if (block && block.items) {
          const idx = block.items.findIndex(i => i.id === source.id);
          if (idx !== -1) {
            [movedItem] = block.items.splice(idx, 1);
            if (source.parentId === targetParentId && !targetGrandparentId && idx < finalTargetIndex) {
              finalTargetIndex = finalTargetIndex - 1;
            }
          }
        }
      }

      if (!movedItem) return prev;

      // 2. Insert into target
      if (targetGrandparentId) {
        const block = newFlow.find(b => b.id === targetParentId);
        if (block && block.subblocks) {
          const isTgtAfter = isAfterSubblockKey(targetGrandparentId);
          const actualTgtSubId = isTgtAfter ? stripAfterSubblockKey(targetGrandparentId) : targetGrandparentId;
          const sub = block.subblocks.find(s => s.id === actualTgtSubId);
          if (sub) {
            if (isTgtAfter) {
              if (!sub.after_items) sub.after_items = [];
              const safeIdx = Math.min(Math.max(0, finalTargetIndex), sub.after_items.length);
              sub.after_items.splice(safeIdx, 0, movedItem);
            } else {
              if (!sub.items) sub.items = [];
              const safeIdx = Math.min(Math.max(0, finalTargetIndex), sub.items.length);
              sub.items.splice(safeIdx, 0, movedItem);
            }
          }
        }
      } else {
        const block = newFlow.find(b => b.id === targetParentId);
        if (block) {
          if (!block.items) block.items = [];
          const safeIdx = Math.min(Math.max(0, finalTargetIndex), block.items.length);
          block.items.splice(safeIdx, 0, movedItem);
        }
      }

      return newFlow;
    });
  };

  const handlePasteSection = (targetSectionId?: string, position: 'before' | 'after' = 'after') => {
    if (!clipboard || clipboard.type !== 'section') return;

    setDocFlow(prev => {
      let unsectioned: DocElement[] = [];
      let chunks: Array<{ sectionId: string; elements: DocElement[] }> = [];
      let currentChunk: { sectionId: string; elements: DocElement[] } | null = null;

      for (const el of prev) {
        if (el.type === 'section') {
          if (currentChunk) chunks.push(currentChunk);
          currentChunk = { sectionId: el.id, elements: [el] };
        } else {
          if (currentChunk) {
            currentChunk.elements.push(el);
          } else {
            unsectioned.push(el);
          }
        }
      }
      if (currentChunk) chunks.push(currentChunk);

      let movedChunks: Array<{ sectionId: string; elements: DocElement[] }> = [];
      const cutIds = new Set(clipboard.items.map((i: any) => i.sourceId));

      if (clipboard.action === 'cut') {
        const remainingChunks: Array<{ sectionId: string; elements: DocElement[] }> = [];
        for (const c of chunks) {
          if (cutIds.has(c.sectionId)) {
            movedChunks.push(c);
          } else {
            remainingChunks.push(c);
          }
        }
        chunks = remainingChunks;
      } else {
        clipboard.items.forEach((clipboardItem: any) => {
          const rawEls = Array.isArray(clipboardItem.data) ? clipboardItem.data : [clipboardItem.data];
          const newEls = rawEls.map((el: DocElement) => regenerateIds(el));
          const secEl = newEls.find((el: DocElement) => el.type === 'section') || newEls[0];
          movedChunks.push({ sectionId: secEl.id, elements: newEls });
        });
      }

      if (movedChunks.length === 0) return prev;

      if (targetSectionId) {
        const tgtIdx = chunks.findIndex(c => c.sectionId === targetSectionId);
        if (tgtIdx !== -1) {
          const insertIdx = position === 'after' ? tgtIdx + 1 : tgtIdx;
          chunks.splice(insertIdx, 0, ...movedChunks);
        } else {
          chunks.push(...movedChunks);
        }
      } else {
        chunks.push(...movedChunks);
      }

      let result: DocElement[] = [...unsectioned];
      for (const c of chunks) {
        result.push(...c.elements);
      }
      return result;
    });

    setClipboard(null);
  };

  const handlePaste = (targetType: 'root' | 'section' | 'block' | 'subblock', targetId?: string, insertIndex?: number) => {
    if (!clipboard) return;

    if (clipboard.type === 'section') {
      // Direct section paste with chunks
      setDocFlow(prev => {
        let unsectioned: DocElement[] = [];
        let chunks: Array<{ sectionId: string; elements: DocElement[] }> = [];
        let currentChunk: { sectionId: string; elements: DocElement[] } | null = null;

        for (const el of prev) {
          if (el.type === 'section') {
            if (currentChunk) chunks.push(currentChunk);
            currentChunk = { sectionId: el.id, elements: [el] };
          } else {
            if (currentChunk) {
              currentChunk.elements.push(el);
            } else {
              unsectioned.push(el);
            }
          }
        }
        if (currentChunk) chunks.push(currentChunk);

        let movedChunks: Array<{ sectionId: string; elements: DocElement[] }> = [];
        const cutIds = new Set(clipboard.items.map((i: any) => i.sourceId));

        if (clipboard.action === 'cut') {
          const remainingChunks: Array<{ sectionId: string; elements: DocElement[] }> = [];
          for (const c of chunks) {
            if (cutIds.has(c.sectionId)) {
              movedChunks.push(c);
            } else {
              remainingChunks.push(c);
            }
          }
          chunks = remainingChunks;
        } else {
          clipboard.items.forEach((clipboardItem: any) => {
            const rawEls = Array.isArray(clipboardItem.data) ? clipboardItem.data : [clipboardItem.data];
            const newEls = rawEls.map((el: DocElement) => regenerateIds(el));
            const secEl = newEls.find((el: DocElement) => el.type === 'section') || newEls[0];
            movedChunks.push({ sectionId: secEl.id, elements: newEls });
          });
        }

        if (movedChunks.length === 0) return prev;

        if (insertIndex !== undefined) {
          let targetChunkIdx = chunks.length;
          let currentOffset = unsectioned.length;
          for (let ci = 0; ci < chunks.length; ci++) {
            if (currentOffset >= insertIndex) {
              targetChunkIdx = ci;
              break;
            }
            currentOffset += chunks[ci].elements.length;
          }
          chunks.splice(targetChunkIdx, 0, ...movedChunks);
        } else {
          chunks.push(...movedChunks);
        }

        let result: DocElement[] = [...unsectioned];
        for (const c of chunks) {
          result.push(...c.elements);
        }
        return result;
      });

      setClipboard(null);
      return;
    }

    setDocFlow(prev => {
      let newFlow = JSON.parse(JSON.stringify(prev)) as DocElement[];

      // 1. Remove from source (only when cutting)
      if (clipboard.action === 'cut') {
        clipboard.items.forEach(clipboardItem => {
          if (clipboard.type === 'item') {
            if (clipboardItem.sourceGrandparentId) {
              const block = newFlow.find(el => el.id === clipboardItem.sourceParentId);
              if (block && block.subblocks) {
                const isSrcAfter = isAfterSubblockKey(clipboardItem.sourceGrandparentId);
                const actualSubId = isSrcAfter ? stripAfterSubblockKey(clipboardItem.sourceGrandparentId) : clipboardItem.sourceGrandparentId;
                const sub = block.subblocks.find(s => s.id === actualSubId);
                if (sub) {
                  if (isSrcAfter && sub.after_items) {
                    sub.after_items = sub.after_items.filter(item => item.id !== clipboardItem.sourceId);
                  } else if (!isSrcAfter && sub.items) {
                    sub.items = sub.items.filter(item => item.id !== clipboardItem.sourceId);
                  }
                }
              }
            } else {
              const block = newFlow.find(el => el.id === clipboardItem.sourceParentId);
              if (block && block.items) {
                block.items = block.items.filter(item => item.id !== clipboardItem.sourceId);
              }
            }
          } else {
            if (clipboardItem.sourceParentId) {
              const block = newFlow.find(el => el.id === clipboardItem.sourceParentId);
              if (block && block.subblocks) {
                const subIdx = block.subblocks.findIndex(s => s.id === clipboardItem.sourceId);
                if (subIdx !== -1) {
                  const removedSub = block.subblocks[subIdx];
                  const trailing = removedSub?.after_items || [];
                  block.subblocks.splice(subIdx, 1);
                  if (trailing.length > 0) {
                    if (subIdx > 0 && block.subblocks[subIdx - 1]) {
                      block.subblocks[subIdx - 1].after_items = [
                        ...(block.subblocks[subIdx - 1].after_items || []),
                        ...trailing,
                      ];
                    } else {
                      block.items = [...(block.items || []), ...trailing];
                    }
                  }
                }
              }
            } else {
              newFlow = newFlow.filter(el => el.id !== clipboardItem.sourceId);
            }
          }
        });
      }

      // 2. Prepare data to paste
      const pasteDatas = clipboard.items.map(clipboardItem => {
        if (clipboard.type === 'item') {
          if (clipboard.action === 'copy') {
            return { ...clipboardItem.data, id: Date.now() + Math.floor(Math.random() * 10000) };
          }
          return { ...clipboardItem.data };
        } else {
          const pData = regenerateIds(clipboardItem.data);
          if (clipboard.type === 'subblock') {
            pData.after_items = [];
          }
          if (targetType === 'section' && clipboard.type === 'subblock') {
            pData.type = 'block';
          }
          return pData;
        }
      });

      // Helper to safely insert at index or push
      const insertOrPush = (arr: any[], dataArray: any[], idx?: number) => {
        if (idx !== undefined && idx >= 0 && idx <= arr.length) {
          arr.splice(idx, 0, ...dataArray);
        } else {
          arr.push(...dataArray);
        }
      };

      // 3. Insert into target with index offset compensation for cut operations
      if (targetType === 'root' && clipboard.type === 'block') {
        let finalInsertIndex = insertIndex;
        if (insertIndex !== undefined && clipboard.action === 'cut') {
          const cutRootIds = new Set(clipboard.items.filter((i: any) => !i.sourceParentId).map((i: any) => i.sourceId));
          let removedCount = 0;
          for (let i = 0; i < Math.min(insertIndex, prev.length); i++) {
            if (cutRootIds.has(prev[i].id)) removedCount++;
          }
          finalInsertIndex = Math.max(0, insertIndex - removedCount);
        }
        insertOrPush(newFlow, pasteDatas, finalInsertIndex);
      } else if (targetType === 'section' && (clipboard.type === 'block' || clipboard.type === 'subblock')) {
        let insertPos = -1;
        if (insertIndex !== undefined) {
           let sectionFound = false;
           let relativeIdx = 0;
           for (let i = 0; i < newFlow.length; i++) {
             if (newFlow[i].id === targetId) {
               sectionFound = true;
               if (insertIndex === 0) { insertPos = i + 1; break; }
             } else if (sectionFound) {
               if (newFlow[i].type === 'section') {
                 insertPos = i; break;
               }
               relativeIdx++;
               if (relativeIdx === insertIndex) {
                 insertPos = i + 1; break;
               }
             }
           }
           if (sectionFound && insertPos === -1) insertPos = newFlow.length;
        } else {
           insertPos = newFlow.findIndex(el => el.id === targetId) + 1;
        }

        if (insertPos !== -1) {
          newFlow.splice(insertPos, 0, ...pasteDatas);
        }
      } else if (targetType === 'block' && clipboard.type === 'subblock') {
        if (targetId && targetId.startsWith('split-items:')) {
          const actualBlockId = targetId.slice('split-items:'.length);
          const block = newFlow.find(el => el.id === actualBlockId);
          if (block) {
            if (!block.items) block.items = [];
            if (!block.subblocks) block.subblocks = [];
            const splitIdx = Math.min(Math.max(0, insertIndex ?? 0), block.items.length);
            const beforeItems = block.items.slice(0, splitIdx);
            const trailingItems = block.items.slice(splitIdx);
            block.items = beforeItems;
            if (pasteDatas.length > 0 && trailingItems.length > 0) {
              const lastPasted = pasteDatas[pasteDatas.length - 1];
              lastPasted.after_items = [...(lastPasted.after_items || []), ...trailingItems];
            }
            block.subblocks.splice(0, 0, ...pasteDatas);
          }
        } else if (targetId && targetId.startsWith('split-after:')) {
          const rest = targetId.slice('split-after:'.length);
          const sepIdx = rest.indexOf(':');
          const actualBlockId = sepIdx !== -1 ? rest.slice(0, sepIdx) : rest;
          const anchorSubId = sepIdx !== -1 ? rest.slice(sepIdx + 1) : '';
          const block = newFlow.find(el => el.id === actualBlockId);
          if (block) {
            if (!block.subblocks) block.subblocks = [];
            const anchorIdx = block.subblocks.findIndex(s => s.id === anchorSubId);
            if (anchorIdx !== -1) {
              const anchorSub = block.subblocks[anchorIdx];
              const existingAfter = anchorSub.after_items || [];
              const splitIdx = Math.min(Math.max(0, insertIndex ?? 0), existingAfter.length);
              const beforeAfter = existingAfter.slice(0, splitIdx);
              const trailingAfter = existingAfter.slice(splitIdx);
              anchorSub.after_items = beforeAfter;
              if (pasteDatas.length > 0 && trailingAfter.length > 0) {
                const lastPasted = pasteDatas[pasteDatas.length - 1];
                lastPasted.after_items = [...(lastPasted.after_items || []), ...trailingAfter];
              }
              block.subblocks.splice(anchorIdx + 1, 0, ...pasteDatas);
            } else {
              block.subblocks.push(...pasteDatas);
            }
          }
        } else {
          const block = newFlow.find(el => el.id === targetId);
          if (block) {
            if (!block.subblocks) block.subblocks = [];
            let finalInsertIndex = insertIndex;
            if (insertIndex !== undefined && clipboard.action === 'cut') {
              const prevBlock = prev.find(el => el.id === targetId);
              if (prevBlock && prevBlock.subblocks) {
                const cutIds = new Set(clipboard.items.filter((i: any) => i.sourceParentId === targetId).map((i: any) => i.sourceId));
                let removedCount = 0;
                for (let i = 0; i < Math.min(insertIndex, prevBlock.subblocks.length); i++) {
                  if (cutIds.has(prevBlock.subblocks[i].id)) removedCount++;
                }
                finalInsertIndex = Math.max(0, insertIndex - removedCount);
              }
            }
            insertOrPush(block.subblocks, pasteDatas, finalInsertIndex);
          }
        }
      } else if (targetType === 'block' && clipboard.type === 'item') {
        const block = newFlow.find(el => el.id === targetId);
        if (block) {
          if (!block.items) block.items = [];
          let finalInsertIndex = insertIndex;
          if (insertIndex !== undefined && clipboard.action === 'cut') {
            const prevBlock = prev.find(el => el.id === targetId);
            if (prevBlock && prevBlock.items) {
              const cutIds = new Set(clipboard.items.filter((i: any) => i.sourceParentId === targetId && !i.sourceGrandparentId).map((i: any) => i.sourceId));
              let removedCount = 0;
              for (let i = 0; i < Math.min(insertIndex, prevBlock.items.length); i++) {
                if (cutIds.has(prevBlock.items[i].id)) removedCount++;
              }
              finalInsertIndex = Math.max(0, insertIndex - removedCount);
            }
          }
          insertOrPush(block.items, pasteDatas, finalInsertIndex);
        }
      } else if (targetType === 'subblock' && clipboard.type === 'item') {
        for (const block of newFlow) {
          if (block.type === 'block' && block.subblocks) {
            const isAfter = isAfterSubblockKey(targetId);
            const actualSubId = isAfter && targetId ? stripAfterSubblockKey(targetId) : targetId;
            const sub = block.subblocks.find(s => s.id === actualSubId);
            if (sub) {
              if (isAfter) {
                if (!sub.after_items) sub.after_items = [];
              } else {
                if (!sub.items) sub.items = [];
              }
              const targetArr = isAfter ? sub.after_items! : sub.items!;
              let finalInsertIndex = insertIndex;
              if (insertIndex !== undefined && clipboard.action === 'cut') {
                let prevSub: any = null;
                for (const pb of prev) {
                  if (pb.subblocks) {
                    const found = pb.subblocks.find(s => s.id === actualSubId);
                    if (found) { prevSub = found; break; }
                  }
                }
                const prevArr = isAfter ? prevSub?.after_items : prevSub?.items;
                if (prevArr) {
                  const cutIds = new Set(clipboard.items.filter((i: any) => i.sourceGrandparentId === targetId).map((i: any) => i.sourceId));
                  let removedCount = 0;
                  for (let i = 0; i < Math.min(insertIndex, prevArr.length); i++) {
                    if (cutIds.has(prevArr[i].id)) removedCount++;
                  }
                  finalInsertIndex = Math.max(0, insertIndex - removedCount);
                }
              }
              insertOrPush(targetArr, pasteDatas, finalInsertIndex);
              break;
            }
          }
        }
      }

      return newFlow;
    });

    setClipboard(null);
  };

  // Media API search handlers
  const openSearchModal = (elementId: string, subblockId?: string, insertIndex?: number) => {
    setSearchTarget({ elementId, subblockId, insertIndex });
  };

  const handleSelectMediaItem = async (media: any) => {
    if (!guide || !searchTarget) return;

    setErrorMsg('');
    setSuccessMsg('');
    try {
      const targetBlock = docFlow.find(b => b.id === searchTarget.elementId);
      const isAfterSub = isAfterSubblockKey(searchTarget.subblockId);
      const actualSubId = searchTarget.subblockId
        ? (isAfterSub ? stripAfterSubblockKey(searchTarget.subblockId) : searchTarget.subblockId)
        : undefined;
      let targetImportance = targetBlock?.importance_rank ?? 3;
      if (actualSubId && !isAfterSub && targetBlock && targetBlock.subblocks) {
        const targetSub = targetBlock.subblocks.find(s => s.id === actualSubId);
        targetImportance = targetSub?.importance_rank ?? targetImportance;
      }
      if (typeof media.importance_rank === 'number') {
        targetImportance = media.importance_rank;
      }

      const reqInsertIdx = searchTarget.insertIndex;

      const creatorPart = typeof media.creator === 'string' ? media.creator.trim() : '';
      const rawDate = media.release_date != null ? String(media.release_date).trim() : '';
      const yearMatch = rawDate.match(/\b(19|20)\d{2}\b/);
      const yearPart = yearMatch ? yearMatch[0] : '';
      const metadataParts = [creatorPart, yearPart].filter(Boolean);
      const metadataLabel = metadataParts.length > 0 ? metadataParts.join(' · ').slice(0, 240) : null;

      // Create ListItem in backend database
      const response = await apiClient.post(`/lists/${guide.id}/items`, {
        item_type: media.item_type,
        external_id: media.external_id,
        title: media.title,
        image_url: media.image_url,
        custom_notes: media.description,
        section: null,
        importance_rank: targetImportance,
        metadata_label: metadataLabel,
        order_index: 0
      });

      const newItem = {
        ...response.data,
        importance_rank: targetImportance,
        metadata_label: response.data.metadata_label ?? metadataLabel,
        ...(media?.completes_book ? { completes_book: true } : {}),
        ...(media?.total_chapters ? { total_chapters: media.total_chapters } : {}),
      };

      const insertAt = <T,>(arr: T[], val: T, idx?: number): T[] => {
        if (typeof idx === 'number' && idx >= 0 && idx <= arr.length) {
          return [...arr.slice(0, idx), val, ...arr.slice(idx)];
        }
        return [...arr, val];
      };

      // Insert item into the correct block/subblock/post-subblock in docFlow state
      const newChMatch = String(newItem.external_id || '').match(/^(book|manga)-ch-(.+)-(\d+(?:\.\d+)?)$/);
      const newChParentKey = newChMatch ? `${newChMatch[1]}:${newChMatch[2]}` : null;
      const newChNum = newChMatch ? parseFloat(newChMatch[3]) : NaN;
      const clearStaleCompletes = (list?: any[]) => {
        if (!Array.isArray(list)) return list || [];
        if (!newChParentKey || !Number.isFinite(newChNum)) return list;
        return list.map(it => {
          const m = String(it?.external_id || '').match(/^(book|manga)-ch-(.+)-(\d+(?:\.\d+)?)$/);
          if (m && `${m[1]}:${m[2]}` === newChParentKey && parseFloat(m[3]) < newChNum && it.completes_book) {
            return { ...it, completes_book: false };
          }
          return it;
        });
      };

      setDocFlow(prev => prev.map(el => {
        if (el.type !== 'block') return el;
        const baseItems = clearStaleCompletes(el.items);
        const baseSubblocks = (el.subblocks || []).map(sub => ({
          ...sub,
          items: clearStaleCompletes(sub.items),
          after_items: clearStaleCompletes(sub.after_items),
        }));
        if (actualSubId && el.id === searchTarget.elementId) {
          return {
            ...el,
            items: baseItems,
            subblocks: baseSubblocks.map(sub => {
              if (sub.id === actualSubId) {
                if (isAfterSub) {
                  return {
                    ...sub,
                    after_items: insertAt(sub.after_items || [], newItem, reqInsertIdx)
                  };
                }
                return {
                  ...sub,
                  items: insertAt(sub.items || [], newItem, reqInsertIdx)
                };
              }
              return sub;
            })
          };
        }
        if (!actualSubId && el.id === searchTarget.elementId) {
          return {
            ...el,
            items: insertAt(baseItems, newItem, reqInsertIdx),
            subblocks: baseSubblocks,
          };
        }
        if (newChParentKey) {
          return {
            ...el,
            items: baseItems,
            subblocks: baseSubblocks,
          };
        }
        return el;
      }));

      if (typeof reqInsertIdx === 'number') {
        setSearchTarget(prev => (prev ? { ...prev, insertIndex: reqInsertIdx + 1 } : prev));
      }

      setModalSuccessMsg(language === 'es' ? `¡${media.title} añadido!` : `${media.title} added!`);
      setTimeout(() => setModalSuccessMsg(''), 3000);
    } catch (err: any) {
      setErrorMsg(language === 'es' ? 'No se pudo guardar el elemento.' : 'Failed to save element.');
    }
  };

  const removeMediaItem = (blockId: string, itemId: number, subblockId?: string) => {
    const snapshot = docFlow;
    setDocFlow(prev => prev.map(el => {
      if (subblockId) {
        if (el.id === blockId && el.type === 'block') {
          const isAfter = isAfterSubblockKey(subblockId);
          const actualSubId = isAfter ? stripAfterSubblockKey(subblockId) : subblockId;
          return {
            ...el,
            subblocks: (el.subblocks || []).map(sub => {
              if (sub.id === actualSubId) {
                if (isAfter) {
                  return {
                    ...sub,
                    after_items: (sub.after_items || []).filter(item => item.id !== itemId)
                  };
                }
                return {
                  ...sub,
                  items: (sub.items || []).filter(item => item.id !== itemId)
                };
              }
              return sub;
            })
          };
        }
      } else {
        if (el.id === blockId && el.type === 'block') {
          return {
            ...el,
            items: (el.items || []).filter(item => item.id !== itemId)
          };
        }
      }
      return el;
    }));
    showUndoToast(language === 'es' ? 'Obra eliminada' : 'Item removed', snapshot);
  };



  if (IS_CREATE_GUIDE_IN_DEVELOPMENT && !currentUser?.is_admin) {
    return (
      <div style={{ maxWidth: '640px', margin: '4rem auto', padding: '0 1rem', textAlign: 'center' }}>
        <div 
          className="glass-card" 
          style={{ 
            padding: '3.5rem 2rem', 
            display: 'flex', 
            flexDirection: 'column', 
            alignItems: 'center', 
            gap: '1.5rem',
            borderRadius: '16px'
          }}
        >
          <div style={{
            width: '72px',
            height: '72px',
            borderRadius: '50%',
            background: 'linear-gradient(135deg, rgba(124, 58, 237, 0.2), rgba(245, 158, 11, 0.2))',
            border: '1px solid rgba(245, 158, 11, 0.4)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: '#f59e0b'
          }}>
            <BookOpen size={36} />
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
            <span style={{ 
              fontSize: '0.8rem', 
              fontWeight: 700, 
              color: '#f59e0b', 
              textTransform: 'uppercase', 
              letterSpacing: '0.08em',
              background: 'rgba(245, 158, 11, 0.12)',
              padding: '0.3rem 0.8rem',
              borderRadius: '20px',
              alignSelf: 'center'
            }}>
              {language === 'es' ? 'Próximamente' : 'Coming Soon'}
            </span>
            <h2 style={{ margin: '0.5rem 0 0 0', fontSize: '1.75rem', fontWeight: 800 }}>
              {language === 'es' ? 'Sección en desarrollo' : 'Section in Development'}
            </h2>
            <p style={{ margin: 0, fontSize: '0.95rem', color: 'var(--text-secondary)', lineHeight: 1.5, maxWidth: '480px' }}>
              {language === 'es' 
                ? 'Estamos perfeccionando la herramienta de creación de guías interactivas para que tengas la mejor experiencia. ¡Muy pronto disponible para toda la comunidad de Pathd!'
                : 'We are perfecting the interactive guide creator to give you the best experience. It will be available to all Pathd users very soon!'}
            </p>
          </div>

          <div style={{ display: 'flex', gap: '1rem', marginTop: '1rem', justifyContent: 'center' }}>
            <button 
              onClick={() => navigate('/')} 
              className="btn-primary" 
              style={{ padding: '0.75rem 2rem' }}
            >
              {language === 'es' ? 'Volver al inicio' : 'Back to Home'}
            </button>
          </div>
        </div>
      </div>
    );
  }


  const lastChapterItemIdSet = useMemo(() => {
    const bestByParent = new Map<string, { num: number; id: number }>();
    const visit = (list?: any[]) => {
      if (!Array.isArray(list)) return;
      for (const it of list) {
        const ext = String(it?.external_id || '');
        const m = ext.match(/^(book|manga)-ch-(.+)-(\d+(?:\.\d+)?)$/);
        if (!m) continue;
        const parentKey = `${m[1]}:${m[2]}`;
        const num = parseFloat(m[3]);
        if (!Number.isFinite(num)) continue;
        const prev = bestByParent.get(parentKey);
        if (!prev || num >= prev.num) {
          bestByParent.set(parentKey, { num, id: it.id });
        }
      }
    };
    for (const el of docFlow) {
      if (el.type === 'block') {
        visit(el.items);
        for (const sub of el.subblocks || []) {
          visit(sub.items);
          visit(sub.after_items);
        }
      }
    }
    const ids = new Set<number>();
    bestByParent.forEach((v) => ids.add(v.id));
    return ids;
  }, [docFlow]);

  const activeGuideAccentTheme = getProfileTheme(
    (accentColor && canCustomizeColor(currentUser)) ? accentColor : 'turquoise',
    isLight
  );
  const activeGuideAccentVars = activeGuideAccentTheme.cssVariables;

  return (
    <div className={`create-guide-page ${guide ? 'is-editor' : ''}`} style={{ ...(activeGuideAccentVars || {}) }}>
      <style>{`:root, html, body { --scrollbar-thumb: color-mix(in srgb, ${activeGuideAccentTheme.accent} 72%, transparent) !important; --scrollbar-thumb-hover: ${activeGuideAccentTheme.accent} !important; }`}</style>

      
      {errorMsg && (
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', background: 'rgba(239, 68, 68, 0.1)', color: '#ef4444', padding: '0.75rem', borderRadius: 8, fontSize: '0.9rem' }}>
          <AlertCircle size={18} />
          <span>{errorMsg}</span>
        </div>
      )}

      {successMsg && createPortal(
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

      {backgroundUrl && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 0,
            backgroundImage: `url(${backgroundUrl})`,
            backgroundSize: 'cover',
            backgroundPosition: resolveResponsivePosition(backgroundPosition, isMobileViewport),
            backgroundAttachment: 'fixed',
            opacity: isLight ? 0.24 : 0.14,
            pointerEvents: 'none'
          }}
        />
      )}
      {/* STEP 1: CREATE GUIDE DETAILS FORM */}
      {!guide && (isLoadingEditGuide || (Boolean(editId) && !errorMsg)) ? (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '5rem 1rem', color: 'var(--text-secondary)', fontSize: '0.95rem' }}>
          {language === 'es' ? 'Cargando guía...' : 'Loading guide...'}
        </div>
      ) : !guide ? (
        <form onSubmit={handleCreateGuideSubmit} className="create-guide-form">
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
            <h2 style={{ margin: 0, fontSize: '1.5rem', fontWeight: 800, color: 'var(--text-primary)' }}>
              {language === 'es' ? 'Crear nueva guía' : 'Create New Guide'}
            </h2>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem' }}>
              <label style={{ fontSize: '0.9rem', fontWeight: 600, color: 'var(--text-primary)' }}>
                {language === 'es' ? 'Título de la guía' : 'Guide Title'}
              </label>
              <span style={{ fontSize: '0.75rem', color: title.length > 68 ? '#f59e0b' : 'var(--text-muted)' }}>
                {title.length}/80
              </span>
            </div>
            <input
              type="text"
              required
              maxLength={80}
              className="input-field"
              style={{ fontSize: '1rem', padding: '0.7rem 0.9rem' }}
              placeholder={language === 'es' ? 'Ej. Batman: Orden de lectura completo...' : 'e.g. Batman complete reading order...'}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem' }}>
              <label style={{ fontSize: '0.9rem', fontWeight: 600, color: 'var(--text-primary)' }}>
                {language === 'es' ? 'Descripción' : 'Description'}
                <span style={{ fontWeight: 400, color: 'var(--text-muted)', marginLeft: '0.35rem', fontSize: '0.8rem' }}>
                  ({language === 'es' ? 'opcional' : 'optional'})
                </span>
              </label>
              {description.length > 0 && (
                <span style={{ fontSize: '0.75rem', color: description.length > 900 ? '#f59e0b' : 'var(--text-muted)' }}>
                  {description.length}/1000
                </span>
              )}
            </div>
            <AutoResizeTextarea
              minRows={3}
              maxLength={1000}
              className="input-field"
              style={{ fontSize: '0.94rem', lineHeight: 1.5, padding: '0.7rem 0.9rem', minHeight: '88px' }}
              placeholder={language === 'es' ? 'De qué se trata esta guía, qué abarca o para quién está pensada...' : 'What this guide is about, what it covers, or who it is for...'}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>

          {/* Unified Premium Section */}
          <div style={{ borderTop: '1px solid var(--border-color)', paddingTop: '1.15rem', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <span style={{ fontSize: '0.95rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                {language === 'es' ? 'Personalización y privacidad' : 'Customization & Privacy'}
              </span>
              <span style={{ fontSize: '0.65rem', background: 'rgba(245, 158, 11, 0.15)', color: '#f59e0b', padding: '0.15rem 0.45rem', borderRadius: '4px', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
                <Crown size={13} />
                PREMIUM
              </span>
            </div>

            <GuideBannerPicker
              bannerUrl={bannerUrl}
              bannerPosition={bannerPosition}
              onPositionChange={setBannerPosition}
              onChange={(url, itemType) => {
                setBannerUrl(url);
                setBannerPosition('50% 50%');
                setBannerItemType(itemType || null);
              }}
              currentUser={currentUser}
              language={language}
              variant="cover"
              hidePremiumBadge
            />

            <div className="create-guide-two-col-pickers">
              <GuideBackgroundPicker
                backgroundUrl={backgroundUrl}
                onChange={(url) => {
                  setBackgroundUrl(url);
                  setBackgroundPosition('50% 50%');
                }}
                onReposition={openBackgroundReposition}
                currentUser={currentUser}
                language={language}
                variant="card"
                hidePremiumBadge
              />
              <GuideAccentColorPicker
                accentColor={accentColor}
                onChange={(colorId) => {
                  hasUserPickedAccentRef.current = true;
                  setAccentColor(colorId);
                }}
                currentUser={currentUser}
                language={language}
                variant="card"
                onRequirePro={() => setShowProModal(true)}
                hidePremiumBadge
              />
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
              <label style={{ fontSize: '0.9rem', fontWeight: 600, color: 'var(--text-primary)' }}>
                {language === 'es' ? 'Visibilidad' : 'Visibility'}
              </label>
              <div className="create-guide-visibility-grid">
                {[
                  { value: 'public', label: language === 'es' ? 'Pública' : 'Public', locked: false },
                  { value: 'unlisted', label: language === 'es' ? 'No Listada' : 'Unlisted', locked: !canCreatePrivateGuides(currentUser) },
                  { value: 'private', label: language === 'es' ? 'Privada' : 'Private', locked: !canCreatePrivateGuides(currentUser) },
                ].map((opt) => {
                  const isSelected = visibility === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => {
                        if (opt.locked) {
                          setShowProModal(true);
                          return;
                        }
                        setVisibility(opt.value as any);
                      }}
                      className={`create-guide-visibility-option ${isSelected ? 'active' : ''}`}
                      style={{
                        opacity: opt.locked ? 0.65 : 1,
                      }}
                    >
                      {opt.locked && <Lock size={13} />}
                      <span>{opt.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="create-guide-form-actions">
            <button type="submit" disabled={isSubmitting || !title.trim()} className="btn-primary create-guide-submit-btn">
              {language === 'es' ? 'Crear guía' : 'Create Guide'} <ArrowRight size={18} />
            </button>
          </div>
          <AdBanner style={{ marginTop: '0.75rem' }} />
        </form>
      ) : (
        /* STEP 2: RICH DOCUMENT-STYLE EDITOR CANVAS */
        <div style={{ display: 'flex', flexDirection: 'column', gap: '2rem' }}>
          
          {guide && guide.can_edit === false && (
            <div 
              style={{
                background: 'linear-gradient(135deg, rgba(245, 158, 11, 0.15), rgba(124, 58, 237, 0.15))',
                border: '1px solid rgba(245, 158, 11, 0.4)',
                borderRadius: '12px',
                padding: '1rem 1.5rem',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '1rem',
                flexWrap: 'wrap'
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                <Crown size={24} color="#f59e0b" style={{ flexShrink: 0 }} />
                <div>
                  <h4 style={{ margin: '0 0 0.25rem 0', color: '#f59e0b', fontSize: '0.95rem' }}>
                    {language === 'es' ? 'Guía en modo solo lectura' : 'Read-Only Guide'}
                  </h4>
                  <p style={{ margin: 0, fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                    {language === 'es' 
                      ? 'En el plan gratuito puedes editar tus 2 primeras guías creadas. Pasa a Pathd Premium para editar todas tus guías.' 
                      : 'Free plan allows editing your first 2 created guides. Upgrade to Pathd Premium to edit all your guides.'}
                  </p>
                </div>
              </div>
              <button onClick={() => setShowProModal(true)} className="btn-primary" style={{ padding: '0.5rem 1rem', fontSize: '0.85rem' }}>
                {language === 'es' ? 'Desbloquear con Premium' : 'Unlock with Premium'}
              </button>
            </div>
          )}

          {/* Editor Header Tools */}
          <div
            className="create-guide-toolbar"
            style={{
              opacity: isRepositioningBackground ? 0 : ((pointerDrag || guide?.can_edit === false) ? 0.75 : 1),
              pointerEvents: (isRepositioningBackground || pointerDrag || guide?.can_edit === false) ? 'none' : 'auto',
              visibility: isRepositioningBackground ? 'hidden' : 'visible',
              transition: 'opacity 0.2s ease'
            }}
          >
            <div className="create-guide-toolbar-inner">

            {/* Mobile Compact Bar */}
            <div className="create-guide-toolbar-mobile-bar">
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem', width: '100%' }}>
                <button
                  type="button"
                  onClick={() => setMobileSettingsOpen(true)}
                  className="btn-secondary"
                  title={language === 'es' ? 'Ajustes de la guía' : 'Guide settings'}
                  aria-label={language === 'es' ? 'Ajustes de la guía' : 'Guide settings'}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    width: '38px',
                    height: '38px',
                    padding: 0,
                    borderRadius: '10px',
                    flexShrink: 0,
                  }}
                >
                  <SlidersHorizontal size={17} />
                </button>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexShrink: 0 }}>
                  {guide && (
                    <button
                      type="button"
                      onClick={() => navigate(`/guide/${guide.id}`)}
                      className="btn-secondary"
                      title={language === 'es' ? 'Ver guía' : 'View guide'}
                      aria-label={language === 'es' ? 'Ver guía' : 'View guide'}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        width: '38px',
                        height: '38px',
                        padding: 0,
                        borderRadius: '10px',
                      }}
                    >
                      <Eye size={17} />
                    </button>
                  )}
                  {guide && (
                    <button
                      type="button"
                      onClick={handleRequestDeleteGuide}
                      disabled={isSubmitting}
                      className="btn-secondary"
                      title={language === 'es' ? 'Eliminar guía' : 'Delete guide'}
                      aria-label={language === 'es' ? 'Eliminar guía' : 'Delete guide'}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        width: '38px',
                        height: '38px',
                        padding: 0,
                        borderRadius: '10px',
                        color: '#ef4444',
                        borderColor: 'rgba(239, 68, 68, 0.32)',
                      }}
                    >
                      <Trash2 size={16} />
                    </button>
                  )}
                  {guide && guide.visibility !== 'draft' && hasPublishableChanges && (
                    <button
                      type="button"
                      onClick={handleRequestDiscardChanges}
                      disabled={isSubmitting}
                      className="btn-secondary"
                      title={language === 'es' ? 'Descartar cambios' : 'Discard changes'}
                      aria-label={language === 'es' ? 'Descartar cambios' : 'Discard changes'}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        width: '38px',
                        height: '38px',
                        padding: 0,
                        borderRadius: '10px',
                        color: '#f59e0b',
                        borderColor: 'rgba(245, 158, 11, 0.35)',
                      }}
                    >
                      <RotateCcw size={16} />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handlePublishGuide}
                    disabled={isSubmitting || !hasPublishableChanges || !title.trim()}
                    title={!title.trim()
                      ? (language === 'es' ? 'Escribe un título para publicar' : 'Enter a title to publish')
                      : !hasPublishableChanges
                        ? (language === 'es' ? 'No hay cambios para publicar' : 'No changes to publish')
                        : undefined}
                    className="btn-primary create-guide-mobile-publish-btn"
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '0.4rem',
                      height: '38px',
                      padding: '0 1rem',
                      borderRadius: '10px',
                      fontSize: '0.86rem',
                      fontWeight: 600,
                      opacity: (!hasPublishableChanges || !title.trim()) ? 0.45 : 1,
                      cursor: isSubmitting || !hasPublishableChanges || !title.trim() ? 'not-allowed' : 'pointer',
                    }}
                  >
                    <Save size={15} />
                    <span>{isSubmitting ? '...' : language === 'es' ? 'Publicar' : 'Publish'}</span>
                  </button>
                </div>
              </div>
              {(isAutoSaving || lastSavedTime) && (
                <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', paddingLeft: '0.15rem', lineHeight: 1.2 }}>
                  {isAutoSaving
                    ? (language === 'es' ? 'Guardando...' : 'Saving...')
                    : (language === 'es' ? `Guardado ${lastSavedTime}` : `Saved ${lastSavedTime}`)}
                </div>
              )}
            </div>

            {/* Top Row (Desktop): Auto-save status & Main Actions (Appearance, Visibility, View Guide, Publish Changes) */}
            <div className="create-guide-toolbar-row">
              {/* Left: Auto-save status indicator */}
              <div className="create-guide-toolbar-left">
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.8rem', color: 'var(--text-secondary)', minWidth: 0 }}>
                  {isAutoSaving ? (
                    <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {language === 'es' ? 'Guardando...' : 'Saving...'}
                    </span>
                  ) : lastSavedTime ? (
                    <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {language === 'es' ? `Guardado ${lastSavedTime}` : `Saved ${lastSavedTime}`}
                    </span>
                  ) : null}
                </div>
              </div>

              {/* Right: View Guide, Delete, Discard & Publish actions */}
              <div className="create-guide-toolbar-actions">
                <div className="create-guide-toolbar-cta-row">
                  {guide && (
                    <button
                      type="button"
                      onClick={() => navigate(`/guide/${guide.id}`)}
                      className="btn-secondary create-guide-view-btn"
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '0.45rem',
                        height: '38px',
                        padding: '0.5rem 0.9rem',
                        fontSize: '0.84rem',
                      }}
                      title={language === 'es' ? 'Ver guía' : 'View guide'}
                    >
                      <Eye size={16} /> <span>{language === 'es' ? 'Ver guía' : 'View Guide'}</span>
                    </button>
                  )}
                  {guide && (
                    <button
                      type="button"
                      onClick={handleRequestDeleteGuide}
                      disabled={isSubmitting}
                      className="btn-secondary"
                      title={language === 'es' ? 'Eliminar guía' : 'Delete guide'}
                      aria-label={language === 'es' ? 'Eliminar guía' : 'Delete guide'}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        width: '38px',
                        height: '38px',
                        padding: 0,
                        color: '#ef4444',
                        borderColor: 'rgba(239, 68, 68, 0.32)',
                        flexShrink: 0,
                      }}
                    >
                      <Trash2 size={16} />
                    </button>
                  )}
                  {guide && guide.visibility !== 'draft' && hasPublishableChanges && (
                    <button
                      type="button"
                      onClick={handleRequestDiscardChanges}
                      disabled={isSubmitting}
                      className="btn-secondary"
                      title={language === 'es' ? 'Descartar cambios' : 'Discard changes'}
                      aria-label={language === 'es' ? 'Descartar cambios' : 'Discard changes'}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '0.4rem',
                        height: '38px',
                        padding: '0 0.85rem',
                        fontSize: '0.84rem',
                        color: '#f59e0b',
                        borderColor: 'rgba(245, 158, 11, 0.35)',
                        flexShrink: 0,
                      }}
                    >
                      <RotateCcw size={15} /> <span>{language === 'es' ? 'Descartar' : 'Discard'}</span>
                    </button>
                  )}
                  <button
                    onClick={handlePublishGuide}
                    disabled={isSubmitting || !hasPublishableChanges || !title.trim()}
                    title={!title.trim()
                      ? (language === 'es' ? 'Escribe un título para publicar' : 'Enter a title to publish')
                      : !hasPublishableChanges
                        ? (language === 'es' ? 'No hay cambios para publicar' : 'No changes to publish')
                        : undefined}
                    className="btn-primary create-guide-publish-btn"
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '0.45rem',
                      padding: '0.5rem 1.15rem',
                      height: '38px',
                      fontSize: '0.85rem',
                      opacity: !hasPublishableChanges ? 0.45 : 1,
                      cursor: isSubmitting || !hasPublishableChanges ? 'not-allowed' : 'pointer',
                    }}
                  >
                    <Save size={16} /> <span>{isSubmitting ? '...' : language === 'es' ? 'Publicar' : 'Publish'}</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Bottom Row: Pegar Sección (solo cuando hay sección en portapapeles) */}
            {clipboard && clipboard.type === 'section' && (
              <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center', flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                  <button onClick={() => handlePasteSection()} className="btn-primary" style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.85rem', padding: '0.45rem 1rem' }}>
                    <ClipboardPaste size={16} /> {language === 'es' ? 'Pegar sección al final' : 'Paste Section at end'}
                  </button>
                  <button onClick={() => setClipboard(null)} className="btn-secondary" style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.85rem', padding: '0.45rem 0.85rem', color: '#ef4444' }}>
                    {language === 'es' ? 'Cancelar' : 'Cancel'}
                  </button>
                </div>
              </div>
            )}
            </div>
          </div>

          {/* Document Canvas Container */}
          <div ref={guideCanvasRef} className="create-guide-canvas" style={{ transform: 'none' }}>
            
            {/* Title Block */}
            <div style={{ borderBottom: '1px solid var(--border-color)', paddingBottom: '1.25rem', textAlign: 'left', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
              <div style={{ marginBottom: '0.25rem', display: 'flex', gap: '0.6rem', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between' }}>
                <div className="create-guide-title-pickers" style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap', alignItems: 'center' }}>
                  <GuideBannerPicker
                    bannerUrl={bannerUrl}
                    bannerPosition={bannerPosition}
                    isRepositioning={repositioningBannerKey === 'guide'}
                    onToggleReposition={() =>
                      setRepositioningBannerKey((prev) => (prev === 'guide' ? null : 'guide'))
                    }
                    onChange={(url, itemType) => {
                      setBannerUrl(url);
                      setBannerPosition('50% 50%');
                      setBannerItemType(itemType || null);
                      if (repositioningBannerKey === 'guide') {
                        setRepositioningBannerKey(null);
                      }
                    }}
                    currentUser={currentUser}
                    language={language}
                    showLabel
                  />
                  <div className="home-desktop-only" style={{ display: 'inline-flex', gap: '0.6rem', alignItems: 'center', flexWrap: 'wrap' }}>
                    <GuideBackgroundPicker
                      backgroundUrl={backgroundUrl}
                      onChange={(url) => {
                        setBackgroundUrl(url);
                        setBackgroundPosition('50% 50%');
                      }}
                      onReposition={openBackgroundReposition}
                      currentUser={currentUser}
                      language={language}
                      compact
                    />
                    <GuideAccentColorPicker
                      accentColor={accentColor}
                      onChange={(colorId) => {
                        hasUserPickedAccentRef.current = true;
                        setAccentColor(colorId);
                      }}
                      currentUser={currentUser}
                      language={language}
                      compact
                      onRequirePro={() => setShowProModal(true)}
                    />
                  </div>
                </div>

                {/* Desktop custom visibility dropdown */}
                {(() => {
                  const currentVis = (guide?.section_descriptions?.intended_visibility || 'public') as 'public' | 'unlisted' | 'private';
                  const hasPremiumVis = canCreatePrivateGuides(currentUser);
                  const followersCount = guide?.external_followers_count || 0;
                  const isPrivateBlockedByFollowers =
                    (guide?.visibility === 'public' || guide?.visibility === 'unlisted') && followersCount > 0;

                  const visOptions: Array<{
                    value: 'public' | 'unlisted' | 'private';
                    label: string;
                    needsPremium: boolean;
                    blockedByFollowers: boolean;
                  }> = [
                    { value: 'public', label: language === 'es' ? 'Pública' : 'Public', needsPremium: false, blockedByFollowers: false },
                    { value: 'unlisted', label: language === 'es' ? 'No Listada' : 'Unlisted', needsPremium: !hasPremiumVis, blockedByFollowers: false },
                    { value: 'private', label: language === 'es' ? 'Privada' : 'Private', needsPremium: !hasPremiumVis, blockedByFollowers: hasPremiumVis && isPrivateBlockedByFollowers },
                  ];

                  const activeOption = visOptions.find((o) => o.value === currentVis) || visOptions[0];

                  const handleSelectVis = (opt: typeof visOptions[number]) => {
                    setVisibilityMenuOpen(false);
                    if (opt.needsPremium) {
                      setShowProModal(true);
                      return;
                    }
                    if (opt.blockedByFollowers) {
                      showVisibilityToast(
                        language === 'es'
                          ? `No puedes hacer privada esta guía porque ${followersCount} ${followersCount === 1 ? 'usuario la sigue' : 'usuarios la siguen'} actualmente.`
                          : `You can't make this guide private because ${followersCount} ${followersCount === 1 ? 'user is' : 'users are'} currently following it.`
                      );
                      return;
                    }
                    setGuide((prev: any) => {
                      if (!prev) return null;
                      return {
                        ...prev,
                        section_descriptions: {
                          ...prev.section_descriptions,
                          intended_visibility: opt.value
                        }
                      };
                    });
                  };

                  return (
                    <div
                      ref={visibilityMenuRef}
                      className="create-guide-visibility-select home-desktop-only"
                      style={{ position: 'relative' }}
                    >
                      <button
                        ref={visibilityBtnRef}
                        type="button"
                        onClick={() => setVisibilityMenuOpen((prev) => !prev)}
                        aria-haspopup="listbox"
                        aria-expanded={visibilityMenuOpen}
                        style={{
                          minWidth: '126px',
                          height: '38px',
                          padding: '0 0.7rem',
                          borderRadius: '10px',
                          border: visibilityMenuOpen ? '1px solid var(--accent-primary)' : '1px solid var(--border-color)',
                          background: 'var(--bg-tertiary)',
                          color: 'var(--text-primary)',
                          fontSize: '0.82rem',
                          fontWeight: 600,
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: '0.45rem',
                          cursor: 'pointer',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        <span>{activeOption.label}</span>
                        <ChevronDown size={14} style={{ color: 'var(--text-secondary)', transform: visibilityMenuOpen ? 'rotate(180deg)' : 'none', transition: 'transform 0.15s ease' }} />
                      </button>

                      {visibilityMenuOpen && visibilityMenuPos && createPortal(
                        <div
                          ref={visibilityPortalRef}
                          role="listbox"
                          style={{
                            ...activeGuideAccentVars,
                            position: 'fixed',
                            top: `${visibilityMenuPos.top}px`,
                            left: `${visibilityMenuPos.left}px`,
                            minWidth: `${visibilityMenuPos.minWidth}px`,
                            background: 'var(--bg-card-solid, var(--bg-primary))',
                            border: '1px solid var(--border-color)',
                            borderRadius: '11px',
                            padding: '0.35rem',
                            boxShadow: '0 12px 32px rgba(0, 0, 0, 0.55)',
                            zIndex: 2500,
                            display: 'flex',
                            flexDirection: 'column',
                            gap: '0.18rem',
                          }}
                        >
                          {visOptions.map((opt) => {
                            const isSelected = currentVis === opt.value;
                            const isRestricted = opt.needsPremium || opt.blockedByFollowers;
                            return (
                              <button
                                key={opt.value}
                                type="button"
                                role="option"
                                aria-selected={isSelected}
                                onClick={() => handleSelectVis(opt)}
                                style={{
                                  width: '100%',
                                  padding: '0.5rem 0.65rem',
                                  borderRadius: '8px',
                                  border: 'none',
                                  background: isSelected ? 'color-mix(in srgb, var(--accent-primary) 16%, transparent)' : 'transparent',
                                  color: isSelected ? 'var(--accent-primary)' : (isRestricted ? 'var(--text-secondary)' : 'var(--text-primary)'),
                                  fontSize: '0.82rem',
                                  fontWeight: isSelected ? 700 : 500,
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'space-between',
                                  gap: '0.5rem',
                                  cursor: 'pointer',
                                  textAlign: 'left',
                                }}
                              >
                                <span>{opt.label}</span>
                                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem', flexShrink: 0 }}>
                                  {isSelected && <Check size={14} />}
                                  {opt.needsPremium && <Crown size={13} color="#f59e0b" />}
                                  {opt.blockedByFollowers && <Lock size={12} color="#f59e0b" />}
                                </span>
                              </button>
                            );
                          })}
                        </div>,
                        document.body
                      )}
                    </div>
                  );
                })()}
              </div>
              {bannerUrl && (
                <RepositionableBanner
                  src={bannerUrl}
                  alt="Guide banner"
                  position={bannerPosition}
                  isRepositioning={repositioningBannerKey === 'guide'}
                  onChangePosition={setBannerPosition}
                  onDone={() => setRepositioningBannerKey(null)}
                  language={language}
                  style={{ width: '100%', aspectRatio: '3 / 1', borderRadius: '12px', marginBottom: '0.5rem', border: '1px solid var(--border-color)' }}
                />
              )}
              <AutoResizeTextarea
                minRows={1}
                maxLength={80}
                value={title}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    (e.currentTarget as HTMLTextAreaElement).blur();
                  }
                }}
                onChange={(e) => {
                  const cleanVal = e.target.value.replace(/[\r\n]+/g, ' ');
                  setTitle(cleanVal);
                  if (guide) {
                    setGuide({ ...guide, title: cleanVal });
                  }
                }}
                className="create-guide-inline-textarea create-guide-doc-title"
                placeholder={language === 'es' ? 'Título de la guía' : 'Guide Title'}
              />
              <AutoResizeTextarea
                minRows={2}
                maxLength={1000}
                value={description}
                onChange={(e) => {
                  setDescription(e.target.value);
                  if (guide) {
                    setGuide({ ...guide, description: e.target.value });
                  }
                }}
                className="create-guide-inline-textarea create-guide-doc-desc"
                placeholder={language === 'es' ? 'Escribe la descripción general de la guía...' : 'Write guide general description...'}
              />
            </div>

            {/* Document Flow Elements */}
            {docFlow.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '5rem 0', color: 'var(--text-secondary)', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '1.25rem' }}>
                <BookOpen size={48} style={{ strokeWidth: 1, color: 'var(--text-muted)' }} />
                <p style={{ margin: 0, fontSize: '1.05rem' }}>
                  {language === 'es' ? 'Tu documento está vacío. Agrega una sección o un bloque para empezar.' : 'Your document is empty. Add a Section or a Block to get started.'}
                </p>
                <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center', justifyContent: 'center' }}>
                  <button
                    type="button"
                    onClick={() => addSection(0)}
                    onMouseEnter={(e) => { e.currentTarget.style.boxShadow = '0 0 0 1px var(--accent-primary)'; }}
                    onMouseLeave={(e) => { e.currentTarget.style.boxShadow = 'none'; }}
                    style={{
                      fontSize: '0.85rem',
                      padding: '0.4rem 0.95rem',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.35rem',
                      borderRadius: '999px',
                      border: '1px solid var(--accent-primary)',
                      background: 'transparent',
                      color: 'var(--accent-primary)',
                      cursor: 'pointer',
                      transition: 'all 0.15s ease'
                    }}
                  >
                    <Plus size={14} /> {language === 'es' ? 'Sección' : 'Section'}
                  </button>
                  <button
                    type="button"
                    onClick={() => addBlock(0)}
                    onMouseEnter={(e) => {
                      e.currentTarget.style.borderColor = 'var(--text-primary)';
                      e.currentTarget.style.color = 'var(--text-primary)';
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.borderColor = 'var(--border-color)';
                      e.currentTarget.style.color = 'var(--text-secondary)';
                    }}
                    style={{
                      fontSize: '0.85rem',
                      padding: '0.4rem 0.95rem',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.35rem',
                      borderRadius: '999px',
                      border: '1px solid var(--border-color)',
                      background: 'transparent',
                      color: 'var(--text-secondary)',
                      cursor: 'pointer',
                      transition: 'all 0.15s ease'
                    }}
                  >
                    <Plus size={14} /> {language === 'es' ? 'Bloque' : 'Block'}
                  </button>
                </div>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
                {!pointerDrag && !clipboard && (
                  <InsertZone
                    onAddSection={() => addSection(0)}
                    onAddBlock={() => addBlock(0)}
                    language={language}
                  />
                )}
                {(() => {
                  type IndexedElement = { element: DocElement; index: number };
                  type EditorBucket =
                    | { kind: 'orphan'; blocks: IndexedElement[] }
                    | { kind: 'section'; section: IndexedElement; blocks: IndexedElement[] };

                  const editorBuckets: EditorBucket[] = [];
                  let currentBucket: EditorBucket | null = null;
                  docFlow.forEach((el, idx) => {
                    if (el.type === 'section') {
                      currentBucket = { kind: 'section', section: { element: el, index: idx }, blocks: [] };
                      editorBuckets.push(currentBucket);
                    } else if (el.type === 'block') {
                      if (!currentBucket) {
                        currentBucket = { kind: 'orphan', blocks: [] };
                        editorBuckets.push(currentBucket);
                      }
                      currentBucket.blocks.push({ element: el, index: idx });
                    }
                  });

                  const isSectionCutting = Boolean(clipboard && clipboard.action === 'cut' && clipboard.type === 'section');

                  const renderFlowItem = (element: DocElement, index: number, renderTrailingInsertZone = true) => {
                    const rootPasteZone = (
                    <PasteZone 
                      type={element.type === 'section' ? 'section' : 'block'} 
                      actionTargetType="root" 
                      index={index} 
                      label={language === 'es' ? 'Pegar aquí' : 'Paste Here'} 
                      canPaste={clipboard?.type === 'section' || clipboard?.type === 'block'} 
                      handlePaste={(tType, tId, idx) => {
                        if (clipboard?.type === 'section' && element.type === 'section') {
                          handlePasteSection(element.id, 'before');
                        } else {
                          handlePaste(tType, tId, idx);
                        }
                      }} 
                      indent={index > 0 && docFlow[index - 1]?.type === 'section' && clipboard?.type === 'block'}
                    />
                  );
                  
                  // SECTION ELEMENT RENDER
                  if (element.type === 'section') {
                    const isSectionCut = clipboard && clipboard.action === 'cut' && clipboard.type === 'section' && clipboard.items.some((i: any) => i.sourceId === element.id || i.id === element.id || i.data?.id === element.id || (i.sourceIds && i.sourceIds.includes(element.id)));
                    const isSectionCutActive = clipboard && clipboard.action === 'cut' && clipboard.type === 'section';
                    const isSectionCollapsed = collapsedIds.has(element.id);
                    let sectionBlockCount = 0;
                    for (let bi = index + 1; bi < docFlow.length && docFlow[bi].type !== 'section'; bi++) {
                      if (docFlow[bi].type === 'block') sectionBlockCount++;
                    }

                    return (
                      <React.Fragment key={element.id}>
                        {rootPasteZone}
                        {/* Animated Drop Slot before section (when dragging a section) */}
                        {pointerDrag?.dragType === 'section' && dragOverTarget?.parentId === 'section-root' && dragOverTarget.targetSectionId === element.id && !dragOverTarget.isAfter && pointerDrag?.item.id !== element.id && (
                          <div style={{
                            height: '52px',
                            borderRadius: '8px',
                            border: '2px dashed var(--accent-primary)',
                            background: 'rgba(129, 140, 248, 0.15)',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            color: 'var(--accent-primary)',
                            fontSize: '0.9rem',
                            fontWeight: 600,
                            margin: '0.5rem 0',
                            transition: 'all 0.15s ease'
                          }}>
                            <span>{language === 'es' ? '⬇ Soltar sección aquí' : '⬇ Drop section here'}</span>
                          </div>
                        )}

                        {/* Animated Drop Slot before section (when dragging a block) */}
                        {pointerDrag?.dragType === 'block' && dragOverTarget?.parentId === 'root' && dragOverTarget.index === index && pointerDrag?.item.id !== element.id && (
                          <div style={{
                            height: '52px',
                            borderRadius: '8px',
                            border: '2px dashed var(--accent-primary)',
                            background: 'rgba(129, 140, 248, 0.15)',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            color: 'var(--accent-primary)',
                            fontSize: '0.9rem',
                            fontWeight: 600,
                            margin: '0.5rem 0',
                            transition: 'all 0.15s ease'
                          }}>
                            <span>{language === 'es' ? '⬇ Soltar bloque aquí' : '⬇ Drop block here'}</span>
                          </div>
                        )}

                        <div 
                          data-root-element-id={element.id}
                          data-root-index={index}
                          className="document-section-block create-guide-section" 
                          style={{ 
                            background: 'transparent',
                            borderLeft: 'none',
                            borderBottom: (isSectionCollapsed || pointerDrag?.dragType === 'section' || isSectionCutting) ? 'none' : '1px solid var(--border-color)',
                            position: 'relative', 
                            display: 'flex', 
                            flexDirection: 'column', 
                            gap: '0.75rem', 
                            borderRadius: 0,
                            padding: 0,
                            paddingBottom: (isSectionCollapsed || pointerDrag?.dragType === 'section' || isSectionCutting) ? 0 : '0.85rem',
                            transition: 'opacity 0.2s ease'
                          }}
                        >
                        
                        {/* Top row: Left-aligned control actions */}
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%', flexWrap: 'nowrap', gap: '0.4rem' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                            <ElementActionBar
                              checked={selectedElements.type === 'section' && selectedElements.ids.includes(element.id)}
                              checkboxDisabled={selectedElements.ids.length > 0 && (selectedElements.type !== 'section' || selectedElements.parentId !== null)}
                              onToggleSelect={() => toggleSelection('section', element.id)}
                              onCopy={() => handleCopy('section', element)}
                              onCut={() => handleCut('section', element, element.id)}
                              onDelete={() => removeDocElement(element.id)}
                              selectTitle={language === 'es' ? 'Seleccionar sección' : 'Select section'}
                              copyTitle={language === 'es' ? 'Copiar sección' : 'Copy section'}
                              cutTitle={language === 'es' ? 'Cortar sección' : 'Cut section'}
                              deleteTitle={language === 'es' ? 'Eliminar sección' : 'Delete section'}
                            />
                            {clipboard && (clipboard.type === 'block' || clipboard.type === 'subblock') && (
                              <button onClick={() => handlePaste('section', element.id)} className="btn-primary" style={{ padding: '0.2rem 0.55rem', display: 'flex', alignItems: 'center', gap: '0.25rem', fontSize: '0.8rem', height: '30px', borderRadius: '8px' }}>
                                <ClipboardPaste size={13} /> {language === 'es' ? 'Pegar' : 'Paste'}
                              </button>
                            )}
                          </div>
                          
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                            {isSectionCutActive && !isSectionCut && (
                              <>
                                <button 
                                  type="button" 
                                  onClick={() => handlePasteSection(element.id, 'before')} 
                                  className="btn-primary" 
                                  style={{ padding: '0.25rem 0.6rem', display: 'flex', alignItems: 'center', gap: '0.3rem', fontSize: '0.78rem' }}
                                >
                                  <ClipboardPaste size={13} /> {language === 'es' ? 'Pegar antes' : 'Paste before'}
                                </button>
                                <button 
                                  type="button" 
                                  onClick={() => handlePasteSection(element.id, 'after')} 
                                  className="btn-primary" 
                                  style={{ padding: '0.25rem 0.6rem', display: 'flex', alignItems: 'center', gap: '0.3rem', fontSize: '0.78rem' }}
                                >
                                  <ClipboardPaste size={13} /> {language === 'es' ? 'Pegar después' : 'Paste after'}
                                </button>
                              </>
                            )}
                            <button
                              type="button"
                              onClick={() => toggleCollapse(element.id)}
                              className="create-guide-collapse-btn"
                              title={isSectionCollapsed ? (language === 'es' ? 'Expandir sección' : 'Expand section') : (language === 'es' ? 'Contraer sección' : 'Collapse section')}
                              aria-label={isSectionCollapsed ? (language === 'es' ? 'Expandir sección' : 'Expand section') : (language === 'es' ? 'Contraer sección' : 'Collapse section')}
                            >
                              {isSectionCollapsed ? <ChevronRight size={17} /> : <ChevronDown size={17} />}
                            </button>
                          </div>
                        </div>

                        {isSectionCollapsed && sectionBlockCount > 0 && (
                          <span style={{ alignSelf: 'flex-start', fontSize: '0.72rem', fontWeight: 600, color: 'var(--text-secondary)', background: 'var(--bg-tertiary)', border: '1px solid var(--border-color)', borderRadius: '999px', padding: '0.12rem 0.5rem', whiteSpace: 'nowrap' }}>
                            {sectionBlockCount} {sectionBlockCount === 1 ? (language === 'es' ? 'bloque' : 'block') : (language === 'es' ? 'bloques' : 'blocks')}
                          </span>
                        )}

                        {!isSectionCollapsed && (
                        <>
                        <div
                          className="guide-bg-picker-group"
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            alignSelf: 'flex-start',
                            height: '34px',
                            borderRadius: '9px',
                            border: '1px solid var(--border-color)',
                            background: 'var(--bg-tertiary)',
                            overflow: 'hidden',
                          }}
                        >
                          <button
                            type="button"
                            onClick={() => setSectionBannerTargetId(element.id)}
                            className="guide-bg-picker-btn"
                            title={element.banner_url
                              ? (language === 'es' ? 'Cambiar portada de sección' : 'Change section cover')
                              : (language === 'es' ? 'Portada de sección' : 'Section cover')}
                            aria-label={element.banner_url
                              ? (language === 'es' ? 'Cambiar portada de sección' : 'Change section cover')
                              : (language === 'es' ? 'Portada de sección' : 'Section cover')}
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              width: '36px',
                              height: '100%',
                              padding: 0,
                              color: '#8b5cf6',
                              background: 'transparent',
                              border: 'none',
                              cursor: 'pointer',
                            }}
                          >
                            <ImageIcon size={17} />
                          </button>
                          {element.banner_url && (
                            <button
                              type="button"
                              onClick={() =>
                                setRepositioningBannerKey((prev) => (prev === element.id ? null : element.id))
                              }
                              className="guide-bg-picker-btn"
                              title={repositioningBannerKey === element.id
                                ? (language === 'es' ? 'Terminar encuadre' : 'Finish repositioning')
                                : (language === 'es' ? 'Reposicionar portada' : 'Reposition cover')}
                              aria-label={repositioningBannerKey === element.id
                                ? (language === 'es' ? 'Terminar encuadre' : 'Finish repositioning')
                                : (language === 'es' ? 'Reposicionar portada' : 'Reposition cover')}
                              aria-pressed={repositioningBannerKey === element.id}
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                width: '36px',
                                height: '100%',
                                padding: 0,
                                color: repositioningBannerKey === element.id ? '#ffffff' : 'var(--text-primary)',
                                background: repositioningBannerKey === element.id ? '#8b5cf6' : 'transparent',
                                border: 'none',
                                borderLeft: '1px solid var(--border-color)',
                                cursor: 'pointer',
                              }}
                            >
                              <Move size={16} />
                            </button>
                          )}
                          {element.banner_url && (
                            <button
                              type="button"
                              onClick={() => {
                                updateDocElement(element.id, { banner_url: null, banner_position: null });
                                if (repositioningBannerKey === element.id) {
                                  setRepositioningBannerKey(null);
                                }
                              }}
                              className="guide-bg-picker-delete-btn"
                              title={language === 'es' ? 'Quitar portada' : 'Remove cover'}
                              aria-label={language === 'es' ? 'Quitar portada' : 'Remove cover'}
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                width: '36px',
                                height: '100%',
                                padding: 0,
                                color: '#ef4444',
                                background: 'transparent',
                                border: 'none',
                                borderLeft: '1px solid var(--border-color)',
                                cursor: 'pointer',
                              }}
                            >
                              <Trash2 size={17} />
                            </button>
                          )}
                        </div>

                        {element.banner_url && (
                          <RepositionableBanner
                            src={element.banner_url}
                            alt={element.title || 'Section cover'}
                            position={element.banner_position}
                            isRepositioning={repositioningBannerKey === element.id}
                            onChangePosition={(nextPos) => updateDocElement(element.id, { banner_position: nextPos })}
                            onDone={() => setRepositioningBannerKey(null)}
                            language={language}
                            loading="lazy"
                            style={{ width: '100%', aspectRatio: '3 / 1', borderRadius: '10px', border: '1px solid var(--border-color)' }}
                          />
                        )}
                        </>
                        )}

                        {/* Title Row with Drag Handle at Left */}
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', width: '100%' }}>
                          <div 
                            onPointerDown={(e) => {
                              if (e.button !== 0) return;
                              e.preventDefault();
                              e.stopPropagation();
                              setPointerDrag({
                                dragType: 'section',
                                item: element,
                                sourceParentId: 'root',
                                sourceIndex: index,
                                currentX: e.clientX,
                                currentY: e.clientY
                              });
                            }}
                            style={{ 
                              cursor: 'grab', 
                              color: 'var(--text-secondary)', 
                              opacity: 0.7, 
                              display: 'flex', 
                              alignItems: 'center', 
                              justifyContent: 'center',
                              padding: '0.2rem',
                              borderRadius: '4px',
                              flexShrink: 0,
                              touchAction: 'none',
                              transition: 'opacity 0.2s ease, color 0.2s ease'
                            }}
                            title={language === 'es' ? 'Arrastrar para reordenar sección' : 'Drag to reorder section'}
                            onMouseEnter={(e) => { (e.currentTarget as HTMLElement).style.opacity = '1'; (e.currentTarget as HTMLElement).style.color = 'var(--accent-primary)'; }}
                            onMouseLeave={(e) => { (e.currentTarget as HTMLElement).style.opacity = '0.7'; (e.currentTarget as HTMLElement).style.color = 'var(--text-secondary)'; }}
                          >
                            <GripVertical size={18} />
                          </div>
                          <input
                            type="text"
                            value={element.title}
                            onChange={(e) => updateDocElement(element.id, { title: e.target.value })}
                            className="create-guide-inline-input create-guide-section-title"
                            style={{ color: 'var(--accent-primary)', flex: 1, minWidth: 0 }}
                            placeholder={language === 'es' ? 'Nueva sección' : 'New section'}
                          />
                        </div>

                        {/* Description Input */}
                        {!isSectionCollapsed && (
                          <AutoResizeTextarea
                            minRows={1}
                            value={element.description}
                            onChange={(e) => updateDocElement(element.id, { description: e.target.value })}
                            className="create-guide-inline-textarea"
                            style={{ fontSize: '0.94rem', color: 'var(--text-secondary)', fontStyle: 'italic', lineHeight: 1.5 }}
                            placeholder={language === 'es' ? 'Escribe la descripción de esta sección...' : 'Write description for this section...'}
                          />
                        )}
                      </div>

                      {/* Animated Drop Slot after section (when dragging a section) */}
                      {pointerDrag?.dragType === 'section' && dragOverTarget?.parentId === 'section-root' && dragOverTarget.targetSectionId === element.id && dragOverTarget.isAfter && pointerDrag?.item.id !== element.id && (
                        <div style={{
                          height: '52px',
                          borderRadius: '8px',
                          border: '2px dashed var(--accent-primary)',
                          background: 'rgba(129, 140, 248, 0.15)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          color: 'var(--accent-primary)',
                          fontSize: '0.9rem',
                          fontWeight: 600,
                          margin: '0.5rem 0',
                          transition: 'all 0.15s ease'
                        }}>
                          <span>{language === 'es' ? '⬇ Soltar sección aquí' : '⬇ Drop section here'}</span>
                        </div>
                      )}
                      {renderTrailingInsertZone && !pointerDrag && !clipboard && (
                        <InsertZone
                          onAddSection={() => addSection(index + 1)}
                          onAddBlock={() => addBlock(index + 1)}
                          language={language}
                        />
                      )}
                      </React.Fragment>
                    );
                  }

                  // BLOCK ELEMENT RENDER
                  if (element.type === 'block') {
                    const isFirstBlockOfSection = index > 0 && docFlow[index - 1]?.type === 'section';
                    // When dragging a section, or cutting a section, hide all blocks to show only a compact list of sections
                    const isSectionCutting = clipboard && clipboard.action === 'cut' && clipboard.type === 'section';
                    if (pointerDrag?.dragType === 'section' || isSectionCutting) {
                      return null;
                    }
                    // Hide blocks belonging to a collapsed section (unless dragging/pasting a block)
                    let owningSectionId: string | null = null;
                    for (let si = index - 1; si >= 0; si--) {
                      if (docFlow[si].type === 'section') {
                        owningSectionId = docFlow[si].id;
                        break;
                      }
                    }
                    if (owningSectionId && collapsedIds.has(owningSectionId) && !pointerDrag && !clipboard) {
                      return null;
                    }
                    const isBlockCollapsed = collapsedIds.has(element.id) || pointerDrag?.dragType === 'block';
                    const blockTotalWorks = (element.items || []).length + (element.subblocks || []).reduce((acc, s) => acc + (s.items || []).length, 0);
                    return (
                      <React.Fragment key={element.id}>
                        {rootPasteZone}
                        {/* Animated Drop Slot before block (when dragging a block) */}
                        {pointerDrag?.dragType === 'block' && dragOverTarget?.parentId === 'root' && dragOverTarget.index === index && pointerDrag?.item.id !== element.id && (
                          <div style={{
                            height: '52px',
                            borderRadius: '8px',
                            border: '2px dashed var(--accent-primary)',
                            background: 'rgba(129, 140, 248, 0.15)',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            color: 'var(--accent-primary)',
                            fontSize: '0.9rem',
                            fontWeight: 600,
                            margin: '0.5rem 0',
                            marginLeft: isFirstBlockOfSection ? '2.5rem' : '0',
                            width: isFirstBlockOfSection ? 'calc(100% - 2.5rem)' : '100%',
                            boxSizing: 'border-box',
                            transition: 'all 0.15s ease'
                          }}>
                            <span>{language === 'es' ? '⬇ Soltar bloque aquí' : '⬇ Drop block here'}</span>
                          </div>
                        )}

                      {(() => {
                        const isBlockCut = clipboard && clipboard.action === 'cut' && clipboard.type === 'block' && clipboard.items.some((i: any) => i.sourceId === element.id || i.id === element.id || i.data?.id === element.id);

                        return (
                          <div 
                            data-root-element-id={element.id}
                            data-root-index={index}
                            className="create-guide-block"
                            style={{ 
                              border: isBlockCut ? '1px dashed #f59e0b' : '1px solid var(--border-color)', 
                              borderLeft: isBlockCut ? '4px dashed #f59e0b' : '1px solid var(--border-color)',
                              borderRadius: '12px', 
                              background: isBlockCut ? 'rgba(245, 158, 11, 0.05)' : 'var(--bg-primary)', 
                              position: 'relative', 
                              display: 'flex', 
                              flexDirection: 'column', 
                              gap: '1rem',
                              opacity: (pointerDrag?.item.id === element.id || isBlockCut) ? 0.35 : 1,
                              transition: 'opacity 0.2s ease, background 0.2s ease, border 0.2s ease'
                            }}
                          >
                            
                            {/* Top row: Left-aligned control actions */}
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%', flexWrap: 'nowrap', gap: '0.4rem' }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                                <ElementActionBar
                                  checked={selectedElements.type === 'block' && selectedElements.ids.includes(element.id)}
                                  checkboxDisabled={selectedElements.ids.length > 0 && (selectedElements.type !== 'block' || selectedElements.parentId !== null)}
                                  onToggleSelect={() => toggleSelection('block', element.id)}
                                  onCopy={() => handleCopy('block', element)}
                                  onCut={() => handleCut('block', element, element.id)}
                                  onDelete={() => removeDocElement(element.id)}
                                  selectTitle={language === 'es' ? 'Seleccionar bloque' : 'Select block'}
                                  copyTitle={language === 'es' ? 'Copiar bloque' : 'Copy block'}
                                  cutTitle={language === 'es' ? 'Cortar bloque' : 'Cut block'}
                                  deleteTitle={language === 'es' ? 'Eliminar bloque' : 'Delete block'}
                                />
                                {clipboard && (clipboard.type === 'subblock' || clipboard.type === 'item') && (
                                  <button onClick={() => handlePaste('block', element.id)} className="btn-primary" style={{ padding: '0.2rem 0.55rem', display: 'flex', alignItems: 'center', gap: '0.25rem', fontSize: '0.8rem', height: '30px', borderRadius: '8px' }}>
                                    <ClipboardPaste size={13} /> {language === 'es' ? 'Pegar' : 'Paste'}
                                  </button>
                                )}
                              </div>

                              <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                                {isBlockCut && (
                                  <span style={{ fontSize: '0.75rem', fontWeight: 700, color: '#f59e0b', background: 'rgba(245, 158, 11, 0.15)', padding: '0.15rem 0.5rem', borderRadius: '4px', display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
                                    <Scissors size={12} />
                                    {language === 'es' ? 'Bloque cortado' : 'Block cut'}
                                  </span>
                                )}
                                <button
                                  type="button"
                                  onClick={() => toggleCollapse(element.id)}
                                  className="create-guide-collapse-btn"
                                  title={isBlockCollapsed ? (language === 'es' ? 'Expandir bloque' : 'Expand block') : (language === 'es' ? 'Contraer bloque' : 'Collapse block')}
                                  aria-label={isBlockCollapsed ? (language === 'es' ? 'Expandir bloque' : 'Expand block') : (language === 'es' ? 'Contraer bloque' : 'Collapse block')}
                                >
                                  {isBlockCollapsed ? <ChevronRight size={17} /> : <ChevronDown size={17} />}
                                </button>
                              </div>
                            </div>

                            {isBlockCollapsed && blockTotalWorks > 0 && (
                              <span style={{ alignSelf: 'flex-start', fontSize: '0.72rem', fontWeight: 600, color: 'var(--text-secondary)', background: 'var(--bg-tertiary)', border: '1px solid var(--border-color)', borderRadius: '999px', padding: '0.12rem 0.5rem', whiteSpace: 'nowrap' }}>
                                {blockTotalWorks} {blockTotalWorks === 1 ? (language === 'es' ? 'obra' : 'item') : (language === 'es' ? 'obras' : 'items')}
                              </span>
                            )}

                         {/* Title Row with Drag Handle at Left */}
                        <div className="create-guide-title-row">
                          <div style={{ display: 'flex', gap: '0.6rem', alignItems: 'center', flex: 1, minWidth: 0 }}>
                            <div 
                              onPointerDown={(e) => {
                                if (e.button !== 0) return;
                                e.preventDefault();
                                e.stopPropagation();
                                setPointerDrag({
                                  dragType: 'block',
                                  item: element,
                                  sourceParentId: 'root',
                                  sourceIndex: index,
                                  currentX: e.clientX,
                                  currentY: e.clientY
                                });
                              }}
                              style={{ 
                                cursor: 'grab', 
                                color: 'var(--text-secondary)', 
                                opacity: 0.7, 
                                display: 'flex', 
                                alignItems: 'center', 
                                justifyContent: 'center',
                                padding: '0.2rem',
                                borderRadius: '4px',
                                flexShrink: 0,
                                touchAction: 'none',
                                transition: 'opacity 0.2s ease, color 0.2s ease'
                              }}
                              title={language === 'es' ? 'Arrastrar para reordenar bloque' : 'Drag to reorder block'}
                              onMouseEnter={(e) => { (e.currentTarget as HTMLElement).style.opacity = '1'; (e.currentTarget as HTMLElement).style.color = 'var(--accent-primary)'; }}
                              onMouseLeave={(e) => { (e.currentTarget as HTMLElement).style.opacity = '0.7'; (e.currentTarget as HTMLElement).style.color = 'var(--text-secondary)'; }}
                            >
                              <GripVertical size={18} />
                            </div>
                            <input
                              type="text"
                              value={element.title}
                              onChange={(e) => updateDocElement(element.id, { title: e.target.value })}
                              className="create-guide-inline-input create-guide-block-title"
                              style={{ color: 'var(--text-primary)', flex: 1, minWidth: 0 }}
                              placeholder={language === 'es' ? 'Nuevo bloque' : 'New block'}
                            />
                          </div>

                          {/* Importance scale */}
                          <div className="create-guide-importance-wrap" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexShrink: 0 }}>
                            <span className="create-guide-importance-label-desktop" style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>{language === 'es' ? 'Importancia:' : 'Importance:'}</span>
                            <select
                              className="create-guide-importance-select"
                              value={element.importance_rank || ''}
                              onChange={(e) => handleRequestContainerImportanceChange(element.id, e.target.value ? parseInt(e.target.value) : null)}
                              style={{ padding: '0.25rem 0.5rem', fontSize: '0.8rem', borderRadius: '6px', ...getImportanceControlStyle(element.importance_rank) }}
                            >
                              {renderImportanceOptions(true)}
                            </select>
                            <button
                              type="button"
                              className="create-guide-importance-mobile-btn"
                              style={getImportanceControlStyle(element.importance_rank)}
                              onClick={() => setImportanceSheet({
                                title: element.title || (language === 'es' ? 'Importancia del bloque' : 'Block importance'),
                                value: element.importance_rank ?? null,
                                allowNone: true,
                                onSelect: (val) => handleRequestContainerImportanceChange(element.id, val),
                              })}
                            >
                              <span className="create-guide-importance-dot" style={{ background: getImportanceDotColor(element.importance_rank) }} />
                              <span>{getImportanceOptionLabel(element.importance_rank, true)}</span>
                            </button>
                          </div>
                        </div>

                        {!isBlockCollapsed && (
                        <>
                        {/* Description */}
                        <AutoResizeTextarea
                          minRows={1}
                          value={element.description}
                          onChange={(e) => updateDocElement(element.id, { description: e.target.value })}
                          className="create-guide-inline-textarea"
                          style={{ fontSize: '0.9rem', color: 'var(--text-secondary)', lineHeight: 1.45 }}
                          placeholder={language === 'es' ? 'Escribe la descripción de este bloque...' : 'Write description for this block...'}
                        />

                        {/* List of Media items in Block */}
                        <div
                          data-drop-zone-parent-id={element.id}
                          data-drop-zone-index={(element.items || []).length}
                          style={{
                            display: 'flex',
                            flexDirection: 'column',
                            gap: '0.5rem',
                            ...(pointerDrag?.dragType === 'item' && (element.items || []).length === 0 && (element.subblocks || []).length > 0
                              ? { minHeight: '28px', justifyContent: 'center' }
                              : {}),
                          }}
                        >
                          {pointerDrag?.dragType === 'item' &&
                            (element.items || []).length === 0 &&
                            (element.subblocks || []).length > 0 &&
                            !(dragOverTarget?.parentId === element.id && !dragOverTarget.grandparentId) && (
                              <div
                                style={{
                                  height: '26px',
                                  borderRadius: '8px',
                                  border: '1.5px dashed color-mix(in srgb, var(--accent-primary) 42%, transparent)',
                                  background: 'color-mix(in srgb, var(--accent-primary) 6%, transparent)',
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  color: 'var(--text-muted)',
                                  fontSize: '0.75rem',
                                  fontWeight: 500,
                                }}
                              >
                                {language === 'es' ? 'Soltar obra aquí' : 'Drop item here'}
                              </div>
                            )}
                          {(element.items || []).map((item, itemIndex) => {
                            const isDropTargetTop = dragOverTarget?.parentId === element.id && !dragOverTarget.grandparentId && dragOverTarget.index === itemIndex;
                            const isBeingDragged = pointerDrag?.item.id === item.id;

                            return (
                              <React.Fragment key={item.id}>
                                <PasteZone 
                                  type="item" 
                                  actionTargetType="block" 
                                  targetId={element.id} 
                                  index={itemIndex} 
                                  label={language === 'es' ? 'Pegar aquí' : 'Paste Here'} 
                                  canPaste={clipboard?.type === 'item'} 
                                  handlePaste={handlePaste} 
                                />
                                <PasteZone
                                  type="subblock"
                                  actionTargetType="block"
                                  targetId={`split-items:${element.id}`}
                                  index={itemIndex}
                                  label={language === 'es' ? 'Pegar aquí' : 'Paste Here'}
                                  canPaste={clipboard?.type === 'subblock'}
                                  handlePaste={handlePaste}
                                />

                                {/* Animated Drop Slot before this item */}
                                {isDropTargetTop && !isBeingDragged && (
                                  <div 
                                    style={{
                                      height: '48px',
                                      borderRadius: '8px',
                                      border: '2px dashed var(--accent-primary)',
                                      background: 'rgba(129, 140, 248, 0.15)',
                                      display: 'flex',
                                      alignItems: 'center',
                                      justifyContent: 'center',
                                      color: 'var(--accent-primary)',
                                      fontSize: '0.85rem',
                                      fontWeight: 600,
                                      margin: '0.2rem 0',
                                      transition: 'all 0.15s ease'
                                    }}
                                  >
                                    <span>{language === 'es' ? '⬇ Soltar aquí' : '⬇ Drop here'}</span>
                                  </div>
                                )}

                              {(() => {
                                const isItemCut = clipboard && clipboard.action === 'cut' && clipboard.type === 'item' && clipboard.items.some((i: any) => i.sourceId === item.id || i.id === item.id || i.data?.id === item.id);

                                return (
                                  <div 
                                    data-card-item-id={item.id}
                                    data-card-parent-id={element.id}
                                    data-card-grandparent-id=""
                                    data-card-index={itemIndex}
                                    style={{ 
                                      display: 'flex', 
                                      flexDirection: 'column',
                                      gap: '0.75rem',
                                      background: isItemCut ? 'rgba(245, 158, 11, 0.08)' : (isBeingDragged ? 'rgba(30, 41, 59, 0.4)' : 'var(--bg-secondary)'), 
                                      padding: '0.65rem 0.85rem', 
                                      borderRadius: '10px', 
                                      border: isItemCut ? '1px dashed #f59e0b' : (isBeingDragged ? '1px dashed var(--accent-primary)' : '1px solid var(--border-color)'),
                                      opacity: (isBeingDragged || isItemCut) ? 0.35 : 1,
                                      transform: isBeingDragged ? 'scale(0.98)' : 'none',
                                      transition: 'all 0.15s ease'
                                    }}
                                    onContextMenu={(e) => {
                                      e.preventDefault();
                                      e.stopPropagation();
                                      setItemContextMenu({ x: e.clientX + window.scrollX, y: e.clientY + window.scrollY, blockId: element.id, afterKey: undefined, itemIndex });
                                    }}
                                    onTouchStart={(e) => {
                                      const touch = e.touches[0];
                                      if (!touch) return;
                                      const cx = touch.clientX + window.scrollX;
                                      const cy = touch.clientY + window.scrollY;
                                      if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
                                      longPressTimerRef.current = setTimeout(() => {
                                        setItemContextMenu({ x: cx, y: cy, blockId: element.id, afterKey: undefined, itemIndex });
                                      }, 260);
                                    }}
                                    onTouchEnd={() => {
                                      if (longPressTimerRef.current) {
                                        clearTimeout(longPressTimerRef.current);
                                        longPressTimerRef.current = null;
                                      }
                                    }}
                                    onTouchMove={() => {
                                      if (longPressTimerRef.current) {
                                        clearTimeout(longPressTimerRef.current);
                                        longPressTimerRef.current = null;
                                      }
                                    }}
                                  >
                                    {/* Top row: Action buttons, checkbox, and item importance selector */}
                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%', gap: '0.5rem', flexWrap: 'wrap' }}>
                                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                                        <ElementActionBar
                                          checked={selectedElements.type === 'item' && selectedElements.ids.includes(item.id)}
                                          checkboxDisabled={selectedElements.ids.length > 0 && (selectedElements.type !== 'item' || selectedElements.parentId !== element.id)}
                                          onToggleSelect={() => toggleSelection('item', item.id, element.id)}
                                          onCopy={() => handleCopy('item', item)}
                                          onCut={() => handleCut('item', item, item.id, element.id)}
                                          onDelete={() => removeMediaItem(element.id, item.id)}
                                          selectTitle={language === 'es' ? 'Seleccionar' : 'Select'}
                                          copyTitle={language === 'es' ? 'Copiar' : 'Copy'}
                                          cutTitle={language === 'es' ? 'Cortar' : 'Cut'}
                                          deleteTitle={language === 'es' ? 'Eliminar' : 'Delete'}
                                        />
                                        {String(item.external_id || '').startsWith('manual-') && (
                                          <button
                                            type="button"
                                            onClick={() => setEditingManualItem({
                                              blockId: element.id,
                                              itemId: item.id,
                                              title: item.title || '',
                                              description: item.custom_notes || '',
                                              itemType: item.item_type || 'custom',
                                            })}
                                            title={language === 'es' ? 'Editar obra manual' : 'Edit manual item'}
                                            style={{
                                              display: 'inline-flex',
                                              alignItems: 'center',
                                              justifyContent: 'center',
                                              width: '26px',
                                              height: '26px',
                                              borderRadius: '6px',
                                              border: '1px solid var(--border-color)',
                                              background: 'transparent',
                                              color: 'var(--text-secondary)',
                                              cursor: 'pointer',
                                            }}
                                          >
                                            <Pencil size={13} />
                                          </button>
                                        )}
                                        {isItemCut && (
                                          <span style={{ fontSize: '0.72rem', fontWeight: 700, color: '#f59e0b', background: 'rgba(245, 158, 11, 0.15)', padding: '0.1rem 0.4rem', borderRadius: '4px', display: 'inline-flex', alignItems: 'center', gap: '0.2rem' }}>
                                            <Scissors size={11} />
                                            {language === 'es' ? 'Cortado' : 'Cut'}
                                          </span>
                                        )}
                                      </div>

                                  {/* Importance rank selector */}
                                  <div className="create-guide-importance-wrap create-guide-item-importance-wrap" style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                                    <span className="create-guide-importance-label-desktop" style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>
                                      {language === 'es' ? 'Importancia:' : 'Importance:'}
                                    </span>
                                    <select
                                      className="create-guide-importance-select"
                                      value={item.importance_rank ?? element.importance_rank ?? 3}
                                      onChange={(e) => updateItemImportance(element.id, item.id, e.target.value ? parseInt(e.target.value) : null)}
                                      style={{
                                        padding: '0.14rem 0.4rem',
                                        fontSize: '0.72rem',
                                        borderRadius: '5px',
                                        ...getImportanceControlStyle(item.importance_rank ?? element.importance_rank ?? 3),
                                      }}
                                    >
                                      {renderImportanceOptions(false)}
                                    </select>
                                    <button
                                      type="button"
                                      className={`create-guide-importance-mobile-btn ${(item.importance_rank && item.importance_rank !== (element.importance_rank ?? 3)) ? 'is-custom' : ''}`}
                                      style={getImportanceControlStyle(item.importance_rank ?? element.importance_rank ?? 3)}
                                      onClick={() => setImportanceSheet({
                                        title: item.title || (language === 'es' ? 'Importancia de la obra' : 'Item importance'),
                                        value: item.importance_rank ?? element.importance_rank ?? 3,
                                        allowNone: false,
                                        onSelect: (val) => updateItemImportance(element.id, item.id, val),
                                      })}
                                    >
                                      <span className="create-guide-importance-dot" style={{ background: getImportanceDotColor(item.importance_rank ?? element.importance_rank ?? 3) }} />
                                      <span>{getImportanceOptionLabel(item.importance_rank ?? element.importance_rank ?? 3, false)}</span>
                                    </button>
                                  </div>
                                </div>

                                {/* Main row: Drag handle (left), Thumbnail, and Info */}
                                <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center', width: '100%' }}>
                                  <div 
                                    onPointerDown={(e) => {
                                      if (e.button !== 0) return;
                                      e.preventDefault();
                                      e.stopPropagation();
                                      setPointerDrag({
                                        dragType: 'item',
                                        item,
                                        sourceParentId: element.id,
                                        sourceGrandparentId: undefined,
                                        sourceIndex: itemIndex,
                                        currentX: e.clientX,
                                        currentY: e.clientY
                                      });
                                    }}
                                    style={{ 
                                      cursor: 'grab', 
                                      color: 'var(--text-secondary)', 
                                      opacity: 0.6, 
                                      display: 'flex', 
                                      alignItems: 'center', 
                                      justifyContent: 'center',
                                      padding: '0.2rem 0.3rem',
                                      borderRadius: '4px',
                                      flexShrink: 0,
                                      touchAction: 'none',
                                      transition: 'opacity 0.2s ease, color 0.2s ease'
                                    }}
                                    title={language === 'es' ? 'Arrastrar para reordenar' : 'Drag to reorder'}
                                    onMouseEnter={(e) => { (e.currentTarget as HTMLElement).style.opacity = '1'; (e.currentTarget as HTMLElement).style.color = 'var(--accent-primary)'; }}
                                    onMouseLeave={(e) => { (e.currentTarget as HTMLElement).style.opacity = '0.6'; (e.currentTarget as HTMLElement).style.color = 'var(--text-secondary)'; }}
                                  >
                                    <GripVertical size={18} />
                                  </div>

                                  {item.image_url && renderEditorItemThumb(item, 36, 52, 4, true)}

                                  <div style={{ flex: 1, minWidth: 0 }}>
                                    {(() => {
                                      const match = (item.title || '').match(/^(.*?)\s*-\s*S(\d+)E(\d+)(.*)$/i);
                                      if (match) {
                                        const series = match[1].trim();
                                        const s = match[2];
                                        const e = match[3];
                                        const epName = match[4].replace(/^\s*-\s*/, '').trim();
                                        const formattedSE = language === 'es' ? `T${s} | E${e}` : `S${s} | E${e}`;
                                        return (
                                          <div style={{ display: 'flex', flexDirection: 'column' }}>
                                            <span style={{ fontSize: '0.9rem', fontWeight: 700, color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{series}</span>
                                            <span style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--accent-primary)', marginTop: '0.1rem' }}>{formattedSE}</span>
                                            {epName && <span style={{ fontSize: '0.8rem', fontWeight: 500, color: 'var(--text-secondary)', marginTop: '0.1rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{epName}</span>}
                                          </div>
                                        );
                                      }
                                      return <h5 style={{ margin: 0, fontSize: '0.9rem', fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{String(item.title || '').replace(/\s*-\s*(Temporada|Season)\s+(\d+)$/i, ` - ${language === 'es' ? 'Temporada' : 'Season'} $2`)}</h5>;
                                    })()}
                                    {item.metadata_label && (
                                      <span style={{ fontSize: '0.73rem', color: 'var(--text-secondary)', display: 'block', marginTop: '0.12rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={item.metadata_label}>
                                        {item.metadata_label}
                                      </span>
                                    )}
                                    {String(item.external_id || '').startsWith('manual-') && item.custom_notes && (
                                      <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', display: 'block', marginTop: '0.14rem', lineHeight: 1.35, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
                                        {item.custom_notes}
                                      </span>
                                    )}
                                    <span style={{ fontSize: '0.7rem', color: getCategoryColor(item.item_type), fontWeight: 600, display: 'block', marginTop: '0.15rem' }}>{getCategorySingularLabel(item.item_type, language)}</span>
                                  </div>
                                </div>
                                <GuideSeriesAccordion
                                  item={item}
                                  mode="editor"
                                  language={language}
                                  isLastChapterOfParent={lastChapterItemIdSet.has(item.id)}
                                  onUpdateConfig={(cfg) => updateMediaItemConfig(element.id, item.id, cfg)}
                                />
                              </div>
                            );
                          })()}
                            </React.Fragment>
                          );
                        })}

                        {/* Animated Drop Slot at bottom of block items */}
                        {pointerDrag?.dragType === 'item' && dragOverTarget?.parentId === element.id && !dragOverTarget.grandparentId && dragOverTarget.index === (element.items || []).length && (
                          <div 
                            style={{
                              height: '48px',
                              borderRadius: '8px',
                              border: '2px dashed var(--accent-primary)',
                              background: 'rgba(129, 140, 248, 0.15)',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              color: 'var(--accent-primary)',
                              fontSize: '0.85rem',
                              fontWeight: 600,
                              margin: '0.25rem 0',
                              transition: 'all 0.15s ease'
                            }}
                          >
                            <span>{language === 'es' ? '⬇ Soltar aquí' : '⬇ Drop here'}</span>
                          </div>
                        )}

                          <PasteZone 
                            type="item" 
                            actionTargetType="block" 
                            targetId={element.id} 
                            index={(element.items || []).length} 
                            label={language === 'es' ? 'Pegar aquí' : 'Paste Here'} 
                            canPaste={clipboard?.type === 'item'} 
                            handlePaste={handlePaste} 
                          />

                          {(element.subblocks || []).length === 0 && (
                            <button
                              type="button"
                              onClick={() => openSearchModal(element.id)}
                              className="btn-primary create-guide-add-work-btn"
                              title={language === 'es' ? 'Buscar y añadir obra' : 'Search & add item'}
                            >
                              <SearchIcon size={15} />
                              <span>{language === 'es' ? 'Buscar y añadir obra' : 'Search & add item'}</span>
                            </button>
                          )}
                        </div>

                        {/* Nested Subblocks */}
                        {(element.subblocks || []).map((sub, subIndex) => (
                          <React.Fragment key={sub.id}>
                            <PasteZone 
                              type="subblock" 
                              actionTargetType="block" 
                              targetId={element.id} 
                              index={subIndex} 
                              label={language === 'es' ? 'Pegar aquí' : 'Paste Here'} 
                              canPaste={clipboard?.type === 'subblock'} 
                              handlePaste={handlePaste} 
                            />
                          {/* Drop slot before subblock */}
                          {dragOverTarget?.parentId === element.id && dragOverTarget.grandparentId === 'subblock-container' && dragOverTarget.index === subIndex && pointerDrag?.item.id !== sub.id && (
                            <div style={{
                              height: '44px',
                              borderRadius: '6px',
                              border: '2px dashed var(--accent-primary)',
                              background: 'rgba(129, 140, 248, 0.15)',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              color: 'var(--accent-primary)',
                              fontSize: '0.85rem',
                              fontWeight: 600,
                              margin: '0.3rem 0',
                              marginLeft: '2rem',
                              transition: 'all 0.15s ease'
                            }}>
                              <span>{language === 'es' ? '⬇ Soltar segmento aquí' : '⬇ Drop segment here'}</span>
                            </div>
                          )}

                          {(() => {
                            const isSubblockCut = clipboard && clipboard.action === 'cut' && clipboard.type === 'subblock' && clipboard.items.some((i: any) => i.sourceId === sub.id || i.id === sub.id || i.data?.id === sub.id);
                            const isSubCollapsed = collapsedIds.has(sub.id) || pointerDrag?.dragType === 'subblock';
                            const subItemsCount = (sub.items || []).length;

                            return (
                              <div 
                                data-subblock-id={sub.id}
                                data-subblock-parent-id={element.id}
                                data-subblock-index={subIndex}
                                className="create-guide-subblock"
                                style={{ 
                                  border: isSubblockCut ? '1px dashed #f59e0b' : undefined,
                                  borderLeft: isSubblockCut ? '3px dashed #f59e0b' : '2px dashed var(--border-color)', 
                                  borderRadius: isSubblockCut ? '8px' : undefined,
                                  background: isSubblockCut ? 'rgba(245, 158, 11, 0.05)' : 'transparent',
                                  display: 'flex', 
                                  flexDirection: 'column', 
                                  gap: '0.85rem', 
                                  position: 'relative',
                                  opacity: (pointerDrag?.item.id === sub.id || isSubblockCut) ? 0.35 : 1,
                                  transition: 'opacity 0.2s ease, background 0.2s ease, border 0.2s ease'
                                }}
                              >
                                {/* Subblock Top row: Left-aligned control actions */}
                                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%', flexWrap: 'nowrap', gap: '0.4rem' }}>
                                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                                    <ElementActionBar
                                      checked={selectedElements.type === 'subblock' && selectedElements.ids.includes(sub.id)}
                                      checkboxDisabled={selectedElements.ids.length > 0 && (selectedElements.type !== 'subblock' || selectedElements.parentId !== element.id)}
                                      onToggleSelect={() => toggleSelection('subblock', sub.id, element.id)}
                                      onCopy={() => handleCopy('subblock', sub)}
                                      onCut={() => handleCut('subblock', sub, sub.id, element.id)}
                                      onDelete={() => removeDocElement(element.id, sub.id)}
                                      selectTitle={language === 'es' ? 'Seleccionar segmento' : 'Select segment'}
                                      copyTitle={language === 'es' ? 'Copiar segmento' : 'Copy segment'}
                                      cutTitle={language === 'es' ? 'Cortar segmento' : 'Cut segment'}
                                      deleteTitle={language === 'es' ? 'Eliminar segmento' : 'Delete segment'}
                                    />
                                    {clipboard && clipboard.type === 'item' && (
                                      <button onClick={() => handlePaste('subblock', sub.id)} className="btn-primary" style={{ padding: '0.2rem 0.55rem', display: 'flex', alignItems: 'center', gap: '0.25rem', fontSize: '0.8rem', height: '30px', borderRadius: '8px' }}>
                                        <ClipboardPaste size={13} /> {language === 'es' ? 'Pegar' : 'Paste'}
                                      </button>
                                    )}
                                  </div>

                                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                                    {isSubblockCut && (
                                      <span style={{ fontSize: '0.75rem', fontWeight: 700, color: '#f59e0b', background: 'rgba(245, 158, 11, 0.15)', padding: '0.15rem 0.5rem', borderRadius: '4px', display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
                                        <Scissors size={12} />
                                        {language === 'es' ? 'Segmento cortado' : 'Segment cut'}
                                      </span>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() => toggleCollapse(sub.id)}
                                      className="create-guide-collapse-btn"
                                      title={isSubCollapsed ? (language === 'es' ? 'Expandir segmento' : 'Expand segment') : (language === 'es' ? 'Contraer segmento' : 'Collapse segment')}
                                      aria-label={isSubCollapsed ? (language === 'es' ? 'Expandir segmento' : 'Expand segment') : (language === 'es' ? 'Contraer segmento' : 'Collapse segment')}
                                    >
                                      {isSubCollapsed ? <ChevronRight size={16} /> : <ChevronDown size={16} />}
                                    </button>
                                  </div>
                                </div>

                                {isSubCollapsed && subItemsCount > 0 && (
                                  <span style={{ alignSelf: 'flex-start', fontSize: '0.7rem', fontWeight: 600, color: 'var(--text-secondary)', background: 'var(--bg-tertiary)', border: '1px solid var(--border-color)', borderRadius: '999px', padding: '0.1rem 0.45rem', whiteSpace: 'nowrap' }}>
                                    {subItemsCount} {subItemsCount === 1 ? (language === 'es' ? 'obra' : 'item') : (language === 'es' ? 'obras' : 'items')}
                                  </span>
                                )}

                            {/* Subblock Title and importance */}
                            <div className="create-guide-title-row">
                              <input
                                type="text"
                                value={sub.title}
                                onChange={(e) => updateDocElement(element.id, { title: e.target.value }, sub.id)}
                                className="create-guide-inline-input create-guide-subblock-title"
                                style={{ color: 'var(--text-primary)', flex: 1, minWidth: 0 }}
                                placeholder={language === 'es' ? 'Nuevo segmento' : 'New segment'}
                              />

                              <div className="create-guide-importance-wrap" style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexShrink: 0 }}>
                                <span className="create-guide-importance-label-desktop" style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>{language === 'es' ? 'Importancia:' : 'Importance:'}</span>
                                <select
                                  className="create-guide-importance-select"
                                  value={sub.importance_rank || ''}
                                  onChange={(e) => handleRequestContainerImportanceChange(element.id, e.target.value ? parseInt(e.target.value) : null, sub.id)}
                                  style={{ padding: '0.2rem 0.45rem', fontSize: '0.75rem', borderRadius: '6px', ...getImportanceControlStyle(sub.importance_rank) }}
                                >
                                  {renderImportanceOptions(true, '--')}
                                </select>
                                <button
                                  type="button"
                                  className="create-guide-importance-mobile-btn"
                                  style={getImportanceControlStyle(sub.importance_rank)}
                                  onClick={() => setImportanceSheet({
                                    title: sub.title || (language === 'es' ? 'Importancia del segmento' : 'Segment importance'),
                                    value: sub.importance_rank ?? null,
                                    allowNone: true,
                                    onSelect: (val) => handleRequestContainerImportanceChange(element.id, val, sub.id),
                                  })}
                                >
                                  <span className="create-guide-importance-dot" style={{ background: getImportanceDotColor(sub.importance_rank) }} />
                                  <span>{getImportanceOptionLabel(sub.importance_rank, true)}</span>
                                </button>
                              </div>
                            </div>

                            {!isSubCollapsed && (
                            <>
                            {/* Subblock Description */}
                            <AutoResizeTextarea
                              minRows={1}
                              value={sub.description}
                              onChange={(e) => updateDocElement(element.id, { description: e.target.value }, sub.id)}
                              className="create-guide-inline-textarea"
                              style={{ fontSize: '0.86rem', color: 'var(--text-secondary)', lineHeight: 1.4 }}
                              placeholder={language === 'es' ? 'Escribe la descripción de este segmento...' : 'Write description for this segment...'}
                            />

                            {/* Subblock Items list */}
                            <div
                              data-drop-zone-parent-id={element.id}
                              data-drop-zone-grandparent-id={sub.id}
                              data-drop-zone-index={(sub.items || []).length}
                              style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}
                            >
                              {(sub.items || []).map((item, itemIndex) => {
                                const isDropTargetTop = pointerDrag?.dragType === 'item' && dragOverTarget?.parentId === element.id && dragOverTarget.grandparentId === sub.id && dragOverTarget.index === itemIndex && pointerDrag?.item.id !== item.id;
                                const isBeingDragged = pointerDrag?.item.id === item.id;

                                return (
                                  <React.Fragment key={item.id}>
                                    <PasteZone 
                                      type="item" 
                                      actionTargetType="subblock" 
                                      targetId={sub.id} 
                                      index={itemIndex} 
                                      label={language === 'es' ? 'Pegar aquí' : 'Paste Here'} 
                                      canPaste={clipboard?.type === 'item'} 
                                      handlePaste={handlePaste} 
                                    />

                                    {/* Animated Drop Slot before this subblock item */}
                                    {isDropTargetTop && (
                                      <div 
                                        style={{
                                          height: '42px',
                                          borderRadius: '6px',
                                          border: '2px dashed var(--accent-primary)',
                                          background: 'rgba(129, 140, 248, 0.15)',
                                          display: 'flex',
                                          alignItems: 'center',
                                          justifyContent: 'center',
                                          color: 'var(--accent-primary)',
                                          fontSize: '0.8rem',
                                          fontWeight: 600,
                                          margin: '0.15rem 0',
                                          transition: 'all 0.15s ease'
                                        }}
                                      >
                                        <span>{language === 'es' ? '⬇ Soltar aquí' : '⬇ Drop here'}</span>
                                      </div>
                                    )}

                                    {(() => {
                                      const isItemCut = clipboard && clipboard.action === 'cut' && clipboard.type === 'item' && clipboard.items.some((i: any) => i.sourceId === item.id || i.id === item.id || i.data?.id === item.id);

                                      return (
                                        <div 
                                          data-card-item-id={item.id}
                                          data-card-parent-id={element.id}
                                          data-card-grandparent-id={sub.id}
                                          data-card-index={itemIndex}
                                          style={{ 
                                            display: 'flex', 
                                            flexDirection: 'column',
                                            gap: '0.7rem',
                                            background: isItemCut ? 'rgba(245, 158, 11, 0.08)' : (isBeingDragged ? 'rgba(30, 41, 59, 0.4)' : 'var(--bg-secondary)'), 
                                            padding: '0.6rem 0.75rem', 
                                            borderRadius: '9px', 
                                            border: isItemCut ? '1px dashed #f59e0b' : (isBeingDragged ? '1px dashed var(--accent-primary)' : '1px solid var(--border-color)'),
                                            opacity: (isBeingDragged || isItemCut) ? 0.35 : 1,
                                            transform: isBeingDragged ? 'scale(0.98)' : 'none',
                                            transition: 'all 0.15s ease'
                                          }}
                                        >
                                          {/* Top row: Action buttons, checkbox, and item importance selector */}
                                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%', gap: '0.4rem', flexWrap: 'wrap' }}>
                                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                                              <ElementActionBar
                                                checked={selectedElements.type === 'item' && selectedElements.ids.includes(item.id)}
                                                checkboxDisabled={selectedElements.ids.length > 0 && (selectedElements.type !== 'item' || selectedElements.parentId !== sub.id)}
                                                onToggleSelect={() => toggleSelection('item', item.id, sub.id)}
                                                onCopy={() => handleCopy('item', item)}
                                                onCut={() => handleCut('item', item, item.id, element.id, sub.id)}
                                                onDelete={() => removeMediaItem(element.id, item.id, sub.id)}
                                                selectTitle={language === 'es' ? 'Seleccionar' : 'Select'}
                                                copyTitle={language === 'es' ? 'Copiar' : 'Copy'}
                                                cutTitle={language === 'es' ? 'Cortar' : 'Cut'}
                                                deleteTitle={language === 'es' ? 'Eliminar' : 'Delete'}
                                              />
                                              {String(item.external_id || '').startsWith('manual-') && (
                                                <button
                                                  type="button"
                                                  onClick={() => setEditingManualItem({
                                                    blockId: element.id,
                                                    subblockId: sub.id,
                                                    itemId: item.id,
                                                    title: item.title || '',
                                                    description: item.custom_notes || '',
                                                    itemType: item.item_type || 'custom',
                                                  })}
                                                  title={language === 'es' ? 'Editar obra manual' : 'Edit manual item'}
                                                  style={{
                                                    display: 'inline-flex',
                                                    alignItems: 'center',
                                                    justifyContent: 'center',
                                                    width: '26px',
                                                    height: '26px',
                                                    borderRadius: '6px',
                                                    border: '1px solid var(--border-color)',
                                                    background: 'transparent',
                                                    color: 'var(--text-secondary)',
                                                    cursor: 'pointer',
                                                  }}
                                                >
                                                  <Pencil size={13} />
                                                </button>
                                              )}
                                              {isItemCut && (
                                                <span style={{ fontSize: '0.72rem', fontWeight: 700, color: '#f59e0b', background: 'rgba(245, 158, 11, 0.15)', padding: '0.1rem 0.4rem', borderRadius: '4px', display: 'inline-flex', alignItems: 'center', gap: '0.2rem' }}>
                                                  <Scissors size={11} />
                                                  {language === 'es' ? 'Cortado' : 'Cut'}
                                                </span>
                                              )}
                                            </div>

                                      {/* Importance rank selector */}
                                      <div className="create-guide-importance-wrap create-guide-item-importance-wrap" style={{ display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
                                        <span className="create-guide-importance-label-desktop" style={{ fontSize: '0.7rem', color: 'var(--text-secondary)' }}>
                                          {language === 'es' ? 'Importancia:' : 'Importance:'}
                                        </span>
                                        <select
                                          className="create-guide-importance-select"
                                          value={item.importance_rank ?? sub.importance_rank ?? element.importance_rank ?? 3}
                                          onChange={(e) => updateItemImportance(element.id, item.id, e.target.value ? parseInt(e.target.value) : null, sub.id)}
                                          style={{
                                            padding: '0.12rem 0.35rem',
                                            fontSize: '0.7rem',
                                            borderRadius: '5px',
                                            ...getImportanceControlStyle(item.importance_rank ?? sub.importance_rank ?? element.importance_rank ?? 3),
                                          }}
                                        >
                                          {renderImportanceOptions(false)}
                                        </select>
                                        <button
                                          type="button"
                                          className={`create-guide-importance-mobile-btn ${(item.importance_rank && item.importance_rank !== (sub.importance_rank ?? element.importance_rank ?? 3)) ? 'is-custom' : ''}`}
                                          style={getImportanceControlStyle(item.importance_rank ?? sub.importance_rank ?? element.importance_rank ?? 3)}
                                          onClick={() => setImportanceSheet({
                                            title: item.title || (language === 'es' ? 'Importancia de la obra' : 'Item importance'),
                                            value: item.importance_rank ?? sub.importance_rank ?? element.importance_rank ?? 3,
                                            allowNone: false,
                                            onSelect: (val) => updateItemImportance(element.id, item.id, val, sub.id),
                                          })}
                                        >
                                          <span className="create-guide-importance-dot" style={{ background: getImportanceDotColor(item.importance_rank ?? sub.importance_rank ?? element.importance_rank ?? 3) }} />
                                          <span>{getImportanceOptionLabel(item.importance_rank ?? sub.importance_rank ?? element.importance_rank ?? 3, false)}</span>
                                        </button>
                                      </div>
                                    </div>

                                    {/* Main row: Drag handle (left), Thumbnail, and Info */}
                                    <div
                                      onContextMenu={(e) => {
                                        e.preventDefault();
                                        e.stopPropagation();
                                        setItemContextMenu({ x: e.clientX + window.scrollX, y: e.clientY + window.scrollY, blockId: element.id, afterKey: sub.id, itemIndex });
                                      }}
                                      onTouchStart={(e) => {
                                        const touch = e.touches[0];
                                        if (!touch) return;
                                        const cx = touch.clientX + window.scrollX;
                                        const cy = touch.clientY + window.scrollY;
                                        if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
                                        longPressTimerRef.current = setTimeout(() => {
                                          setItemContextMenu({ x: cx, y: cy, blockId: element.id, afterKey: sub.id, itemIndex });
                                        }, 260);
                                      }}
                                      onTouchEnd={() => {
                                        if (longPressTimerRef.current) {
                                          clearTimeout(longPressTimerRef.current);
                                          longPressTimerRef.current = null;
                                        }
                                      }}
                                      onTouchMove={() => {
                                        if (longPressTimerRef.current) {
                                          clearTimeout(longPressTimerRef.current);
                                          longPressTimerRef.current = null;
                                        }
                                      }}
                                      style={{ display: 'flex', gap: '0.6rem', alignItems: 'center', width: '100%' }}
                                    >
                                      <div 
                                        onPointerDown={(e) => {
                                          if (e.button !== 0) return;
                                          e.preventDefault();
                                          e.stopPropagation();
                                          setPointerDrag({
                                            dragType: 'item',
                                            item,
                                            sourceParentId: element.id,
                                            sourceGrandparentId: sub.id,
                                            sourceIndex: itemIndex,
                                            currentX: e.clientX,
                                            currentY: e.clientY
                                          });
                                        }}
                                        style={{ 
                                          cursor: 'grab', 
                                          color: 'var(--text-secondary)', 
                                          opacity: 0.6, 
                                          display: 'flex', 
                                          alignItems: 'center', 
                                          justifyContent: 'center',
                                          padding: '0.15rem 0.25rem',
                                          borderRadius: '4px',
                                          flexShrink: 0,
                                          touchAction: 'none',
                                          transition: 'opacity 0.2s ease, color 0.2s ease'
                                        }}
                                        title={language === 'es' ? 'Arrastrar para reordenar' : 'Drag to reorder'}
                                        onMouseEnter={(e) => { (e.currentTarget as HTMLElement).style.opacity = '1'; (e.currentTarget as HTMLElement).style.color = 'var(--accent-primary)'; }}
                                        onMouseLeave={(e) => { (e.currentTarget as HTMLElement).style.opacity = '0.6'; (e.currentTarget as HTMLElement).style.color = 'var(--text-secondary)'; }}
                                      >
                                        <GripVertical size={16} />
                                      </div>

                                      {item.image_url && renderEditorItemThumb(item, 28, 40, 3, true)}

                                      <div style={{ flex: 1, minWidth: 0 }}>
                                        {(() => {
                                          const match = (item.title || '').match(/^(.*?)\s*-\s*S(\d+)E(\d+)(.*)$/i);
                                          if (match) {
                                            const series = match[1].trim();
                                            const s = match[2];
                                            const e = match[3];
                                            const epName = match[4].replace(/^\s*-\s*/, '').trim();
                                            const formattedSE = language === 'es' ? `T${s} | E${e}` : `S${s} | E${e}`;
                                            return (
                                              <div style={{ display: 'flex', flexDirection: 'column' }}>
                                                <span style={{ fontSize: '0.85rem', fontWeight: 700, color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{series}</span>
                                                <span style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--accent-primary)', marginTop: '0.1rem' }}>{formattedSE}</span>
                                                {epName && <span style={{ fontSize: '0.75rem', fontWeight: 500, color: 'var(--text-secondary)', marginTop: '0.1rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{epName}</span>}
                                              </div>
                                            );
                                          }
                                          return <h6 style={{ margin: 0, fontSize: '0.85rem', fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{String(item.title || '').replace(/\s*-\s*(Temporada|Season)\s+(\d+)$/i, ` - ${language === 'es' ? 'Temporada' : 'Season'} $2`)}</h6>;
                                        })()}
                                        {item.metadata_label && (
                                          <span style={{ fontSize: '0.71rem', color: 'var(--text-secondary)', display: 'block', marginTop: '0.1rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={item.metadata_label}>
                                            {item.metadata_label}
                                          </span>
                                        )}
                                        {String(item.external_id || '').startsWith('manual-') && item.custom_notes && (
                                          <span style={{ fontSize: '0.73rem', color: 'var(--text-secondary)', display: 'block', marginTop: '0.12rem', lineHeight: 1.35, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
                                            {item.custom_notes}
                                          </span>
                                        )}
                                        <span style={{ fontSize: '0.7rem', color: getCategoryColor(item.item_type), fontWeight: 600, display: 'block', marginTop: '0.1rem' }}>{getCategorySingularLabel(item.item_type, language)}</span>
                                      </div>
                                    </div>
                                    <GuideSeriesAccordion
                                      item={item}
                                      mode="editor"
                                      language={language}
                                      isLastChapterOfParent={lastChapterItemIdSet.has(item.id)}
                                      onUpdateConfig={(cfg) => updateMediaItemConfig(element.id, item.id, cfg, sub.id)}
                                    />
                                  </div>
                                );
                              })()}
                              </React.Fragment>
                                );
                              })}

                              {/* Animated Drop Slot at bottom of subblock items */}
                              {pointerDrag?.dragType === 'item' && dragOverTarget?.parentId === element.id && dragOverTarget.grandparentId === sub.id && dragOverTarget.index === (sub.items || []).length && (
                                <div 
                                  style={{
                                    height: '42px',
                                    borderRadius: '6px',
                                    border: '2px dashed var(--accent-primary)',
                                    background: 'rgba(129, 140, 248, 0.15)',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    color: 'var(--accent-primary)',
                                    fontSize: '0.8rem',
                                    fontWeight: 600,
                                    margin: '0.15rem 0',
                                    transition: 'all 0.15s ease'
                                  }}
                                >
                                  <span>{language === 'es' ? '⬇ Soltar aquí' : '⬇ Drop here'}</span>
                                </div>
                              )}

                              <PasteZone 
                                type="item" 
                                actionTargetType="subblock" 
                                targetId={sub.id} 
                                index={(sub.items || []).length} 
                                label={language === 'es' ? 'Pegar aquí' : 'Paste Here'} 
                                canPaste={clipboard?.type === 'item'} 
                                handlePaste={handlePaste} 
                              />

                              <button
                                type="button"
                                onClick={() => openSearchModal(element.id, sub.id)}
                                className="btn-primary create-guide-add-work-btn create-guide-add-work-btn-sm"
                                title={language === 'es' ? 'Buscar y añadir obra' : 'Search & add item'}
                              >
                                <SearchIcon size={14} />
                                <span>{language === 'es' ? 'Buscar y añadir obra' : 'Search & add item'}</span>
                              </button>
                            </div>
                            </>
                            )}

                          </div>
                        );
                      })()}

                        {/* Block-level items placed immediately below this subblock (outside the subblock, inside the block) */}
                        {(() => {
                          const afterKey = `after:${sub.id}`;
                          const afterItems = sub.after_items || [];
                          const isDraggingItemIntoEmptyAfter =
                            pointerDrag?.dragType === 'item' && afterItems.length === 0;
                          const isHoveredAfterBottom =
                            pointerDrag?.dragType === 'item' &&
                            dragOverTarget?.parentId === element.id &&
                            dragOverTarget.grandparentId === afterKey &&
                            dragOverTarget.index === afterItems.length;
                          return (
                            <div
                              data-drop-zone-parent-id={element.id}
                              data-drop-zone-grandparent-id={afterKey}
                              data-drop-zone-index={afterItems.length}
                              style={{
                                display: 'flex',
                                flexDirection: 'column',
                                gap: '0.5rem',
                                ...(isDraggingItemIntoEmptyAfter ? { minHeight: '28px', justifyContent: 'center' } : {}),
                              }}
                            >
                              {isDraggingItemIntoEmptyAfter && !isHoveredAfterBottom && (
                                <div
                                  style={{
                                    height: '26px',
                                    borderRadius: '8px',
                                    border: '1.5px dashed color-mix(in srgb, var(--accent-primary) 42%, transparent)',
                                    background: 'color-mix(in srgb, var(--accent-primary) 6%, transparent)',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    color: 'var(--text-muted)',
                                    fontSize: '0.75rem',
                                    fontWeight: 500,
                                  }}
                                >
                                  {language === 'es' ? 'Soltar obra aquí' : 'Drop item here'}
                                </div>
                              )}
                              {afterItems.map((item, itemIndex) => {
                                const isDropTargetTop =
                                  pointerDrag?.dragType === 'item' &&
                                  dragOverTarget?.parentId === element.id &&
                                  dragOverTarget.grandparentId === afterKey &&
                                  dragOverTarget.index === itemIndex;
                                const isBeingDragged = pointerDrag?.item.id === item.id;

                                return (
                                  <React.Fragment key={item.id}>
                                    <PasteZone
                                      type="item"
                                      actionTargetType="subblock"
                                      targetId={afterKey}
                                      index={itemIndex}
                                      label={language === 'es' ? 'Pegar aquí' : 'Paste Here'}
                                      canPaste={clipboard?.type === 'item'}
                                      handlePaste={handlePaste}
                                    />
                                    <PasteZone
                                      type="subblock"
                                      actionTargetType="block"
                                      targetId={`split-after:${element.id}:${sub.id}`}
                                      index={itemIndex}
                                      label={language === 'es' ? 'Pegar aquí' : 'Paste Here'}
                                      canPaste={clipboard?.type === 'subblock'}
                                      handlePaste={handlePaste}
                                    />

                                    {isDropTargetTop && !isBeingDragged && (
                                      <div
                                        style={{
                                          height: '48px',
                                          borderRadius: '8px',
                                          border: '2px dashed var(--accent-primary)',
                                          background: 'rgba(129, 140, 248, 0.15)',
                                          display: 'flex',
                                          alignItems: 'center',
                                          justifyContent: 'center',
                                          color: 'var(--accent-primary)',
                                          fontSize: '0.85rem',
                                          fontWeight: 600,
                                          margin: '0.25rem 0',
                                          transition: 'all 0.15s ease'
                                        }}
                                      >
                                        <span>{language === 'es' ? '⬇ Soltar aquí' : '⬇ Drop here'}</span>
                                      </div>
                                    )}

                                    {(() => {
                                      const isItemCut =
                                        clipboard &&
                                        clipboard.action === 'cut' &&
                                        clipboard.type === 'item' &&
                                        clipboard.items.some((i: any) => i.sourceId === item.id || i.id === item.id || i.data?.id === item.id);

                                      return (
                                        <div
                                          data-card-item-id={item.id}
                                          data-card-parent-id={element.id}
                                          data-card-grandparent-id={afterKey}
                                          data-card-index={itemIndex}
                                          style={{
                                            display: 'flex',
                                            flexDirection: 'column',
                                            gap: '0.75rem',
                                            background: isItemCut
                                              ? 'rgba(245, 158, 11, 0.08)'
                                              : (isBeingDragged ? 'rgba(30, 41, 59, 0.4)' : 'var(--bg-secondary)'),
                                            padding: '0.7rem 0.85rem',
                                            borderRadius: '10px',
                                            border: isItemCut
                                              ? '1px dashed #f59e0b'
                                              : (isBeingDragged ? '1px dashed var(--accent-primary)' : '1px solid var(--border-color)'),
                                            opacity: (isBeingDragged || isItemCut) ? 0.35 : 1,
                                            transform: isBeingDragged ? 'scale(0.98)' : 'none',
                                            transition: 'all 0.15s ease'
                                          }}
                                        >
                                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%', gap: '0.4rem', flexWrap: 'wrap' }}>
                                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                                              <ElementActionBar
                                                checked={selectedElements.type === 'item' && selectedElements.ids.includes(item.id)}
                                                checkboxDisabled={selectedElements.ids.length > 0 && (selectedElements.type !== 'item' || selectedElements.parentId !== afterKey)}
                                                onToggleSelect={() => toggleSelection('item', item.id, afterKey)}
                                                onCopy={() => handleCopy('item', item)}
                                                onCut={() => handleCut('item', item, item.id, element.id, afterKey)}
                                                onDelete={() => removeMediaItem(element.id, item.id, afterKey)}
                                                selectTitle={language === 'es' ? 'Seleccionar' : 'Select'}
                                                copyTitle={language === 'es' ? 'Copiar' : 'Copy'}
                                                cutTitle={language === 'es' ? 'Cortar' : 'Cut'}
                                                deleteTitle={language === 'es' ? 'Eliminar' : 'Delete'}
                                              />
                                              {String(item.external_id || '').startsWith('manual-') && (
                                                <button
                                                  type="button"
                                                  onClick={() => setEditingManualItem({
                                                    blockId: element.id,
                                                    subblockId: afterKey,
                                                    itemId: item.id,
                                                    title: item.title || '',
                                                    description: item.custom_notes || '',
                                                    itemType: item.item_type || 'custom',
                                                  })}
                                                  title={language === 'es' ? 'Editar obra manual' : 'Edit manual item'}
                                                  style={{
                                                    display: 'inline-flex',
                                                    alignItems: 'center',
                                                    justifyContent: 'center',
                                                    width: '26px',
                                                    height: '26px',
                                                    borderRadius: '6px',
                                                    border: '1px solid var(--border-color)',
                                                    background: 'transparent',
                                                    color: 'var(--text-secondary)',
                                                    cursor: 'pointer',
                                                  }}
                                                >
                                                  <Pencil size={13} />
                                                </button>
                                              )}
                                              {isItemCut && (
                                                <span style={{ fontSize: '0.75rem', fontWeight: 700, color: '#f59e0b', background: 'rgba(245, 158, 11, 0.15)', padding: '0.15rem 0.5rem', borderRadius: '4px', display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
                                                  <Scissors size={12} />
                                                  {language === 'es' ? 'Cortado' : 'Cut'}
                                                </span>
                                              )}
                                            </div>

                                            <div className="create-guide-importance-wrap create-guide-item-importance-wrap" style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                                              <span className="create-guide-importance-label-desktop" style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>
                                                {language === 'es' ? 'Importancia:' : 'Importance:'}
                                              </span>
                                              <select
                                                className="create-guide-importance-select"
                                                value={item.importance_rank ?? element.importance_rank ?? 3}
                                                onChange={(e) => updateItemImportance(element.id, item.id, e.target.value ? parseInt(e.target.value) : null, afterKey)}
                                                style={{
                                                  padding: '0.15rem 0.4rem',
                                                  fontSize: '0.72rem',
                                                  borderRadius: '5px',
                                                  ...getImportanceControlStyle(item.importance_rank ?? element.importance_rank ?? 3),
                                                }}
                                              >
                                                {renderImportanceOptions(false)}
                                              </select>
                                              <button
                                                type="button"
                                                className={`create-guide-importance-mobile-btn ${(item.importance_rank && item.importance_rank !== (element.importance_rank ?? 3)) ? 'is-custom' : ''}`}
                                                style={getImportanceControlStyle(item.importance_rank ?? element.importance_rank ?? 3)}
                                                onClick={() => setImportanceSheet({
                                                  title: item.title || (language === 'es' ? 'Importancia de la obra' : 'Item importance'),
                                                  value: item.importance_rank ?? element.importance_rank ?? 3,
                                                  allowNone: false,
                                                  onSelect: (val) => updateItemImportance(element.id, item.id, val, afterKey),
                                                })}
                                              >
                                                <span className="create-guide-importance-dot" style={{ background: getImportanceDotColor(item.importance_rank ?? element.importance_rank ?? 3) }} />
                                                <span>{getImportanceOptionLabel(item.importance_rank ?? element.importance_rank ?? 3, false)}</span>
                                              </button>
                                            </div>
                                          </div>

                                          <div
                                            onContextMenu={(e) => {
                                              e.preventDefault();
                                              e.stopPropagation();
                                              setItemContextMenu({ x: e.clientX + window.scrollX, y: e.clientY + window.scrollY, blockId: element.id, afterKey, itemIndex });
                                            }}
                                            onTouchStart={(e) => {
                                              const touch = e.touches[0];
                                              if (!touch) return;
                                              const cx = touch.clientX + window.scrollX;
                                              const cy = touch.clientY + window.scrollY;
                                              if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
                                              longPressTimerRef.current = setTimeout(() => {
                                                setItemContextMenu({ x: cx, y: cy, blockId: element.id, afterKey, itemIndex });
                                              }, 500);
                                            }}
                                            onTouchEnd={() => {
                                              if (longPressTimerRef.current) {
                                                clearTimeout(longPressTimerRef.current);
                                                longPressTimerRef.current = null;
                                              }
                                            }}
                                            onTouchMove={() => {
                                              if (longPressTimerRef.current) {
                                                clearTimeout(longPressTimerRef.current);
                                                longPressTimerRef.current = null;
                                              }
                                            }}
                                            style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', width: '100%' }}
                                          >
                                            <div
                                              onPointerDown={(e) => {
                                                e.preventDefault();
                                                e.stopPropagation();
                                                setPointerDrag({
                                                  dragType: 'item',
                                                  item,
                                                  sourceParentId: element.id,
                                                  sourceGrandparentId: afterKey,
                                                  sourceIndex: itemIndex,
                                                  currentX: e.clientX,
                                                  currentY: e.clientY
                                                });
                                              }}
                                              style={{ cursor: 'grab', color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', padding: '0.25rem', touchAction: 'none' }}
                                              title={language === 'es' ? 'Mantén presionado para mover y desplazar' : 'Hold to drag and scroll'}
                                            >
                                              <GripVertical size={18} />
                                            </div>

                                            {item.image_url && renderEditorItemThumb(item, 36, 54, 4, false)}

                                            <div style={{ flex: 1, minWidth: 0 }}>
                                              {(() => {
                                                const match = (item.title || '').match(/^(.*?)\s*-\s*S(\d+)E(\d+)(.*)$/i);
                                                if (match) {
                                                  const series = match[1].trim();
                                                  const s = match[2];
                                                  const e = match[3];
                                                  const epName = match[4].replace(/^\s*-\s*/, '').trim();
                                                  const formattedSE = language === 'es' ? `T${s} | E${e}` : `S${s} | E${e}`;
                                                  return (
                                                    <div style={{ display: 'flex', flexDirection: 'column' }}>
                                                      <span style={{ fontSize: '0.9rem', fontWeight: 700, color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{series}</span>
                                                      <span style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--accent-primary)', marginTop: '0.1rem' }}>{formattedSE}</span>
                                                      {epName && <span style={{ fontSize: '0.8rem', fontWeight: 500, color: 'var(--text-secondary)', marginTop: '0.1rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{epName}</span>}
                                                    </div>
                                                  );
                                                }
                                                return <h5 style={{ margin: 0, fontSize: '0.9rem', fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{String(item.title || '').replace(/\s*-\s*(Temporada|Season)\s+(\d+)$/i, ` - ${language === 'es' ? 'Temporada' : 'Season'} $2`)}</h5>;
                                              })()}
                                              {item.metadata_label && (
                                                <span style={{ fontSize: '0.73rem', color: 'var(--text-secondary)', display: 'block', marginTop: '0.12rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={item.metadata_label}>
                                                  {item.metadata_label}
                                                </span>
                                              )}
                                              {String(item.external_id || '').startsWith('manual-') && item.custom_notes && (
                                                <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', display: 'block', marginTop: '0.14rem', lineHeight: 1.35, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
                                                  {item.custom_notes}
                                                </span>
                                              )}
                                              <span style={{ fontSize: '0.7rem', color: getCategoryColor(item.item_type), fontWeight: 600, display: 'block', marginTop: '0.15rem' }}>{getCategorySingularLabel(item.item_type, language)}</span>
                                            </div>
                                          </div>
                                          <GuideSeriesAccordion
                                            item={item}
                                            mode="editor"
                                            language={language}
                                            isLastChapterOfParent={lastChapterItemIdSet.has(item.id)}
                                            onUpdateConfig={(cfg) => updateMediaItemConfig(element.id, item.id, cfg, afterKey)}
                                          />
                                        </div>
                                      );
                                    })()}
                                  </React.Fragment>
                                );
                              })}

                              {/* Animated Drop Slot at bottom of post-subblock block items */}
                              {pointerDrag?.dragType === 'item' &&
                                dragOverTarget?.parentId === element.id &&
                                dragOverTarget.grandparentId === afterKey &&
                                dragOverTarget.index === afterItems.length && (
                                  <div
                                    style={{
                                      height: '48px',
                                      borderRadius: '8px',
                                      border: '2px dashed var(--accent-primary)',
                                      background: 'rgba(129, 140, 248, 0.15)',
                                      display: 'flex',
                                      alignItems: 'center',
                                      justifyContent: 'center',
                                      color: 'var(--accent-primary)',
                                      fontSize: '0.85rem',
                                      fontWeight: 600,
                                      margin: '0.25rem 0',
                                      transition: 'all 0.15s ease'
                                    }}
                                  >
                                    <span>{language === 'es' ? '⬇ Soltar aquí' : '⬇ Drop here'}</span>
                                  </div>
                                )}

                              <PasteZone
                                type="item"
                                actionTargetType="subblock"
                                targetId={afterKey}
                                index={afterItems.length}
                                label={language === 'es' ? 'Pegar aquí' : 'Paste Here'}
                                canPaste={clipboard?.type === 'item'}
                                handlePaste={handlePaste}
                              />

                              {subIndex === (element.subblocks || []).length - 1 && (
                                <button
                                  type="button"
                                  onClick={() => openSearchModal(element.id, afterKey)}
                                  className="btn-primary create-guide-add-work-btn"
                                  title={language === 'es' ? 'Buscar y añadir obra' : 'Search & add item'}
                                >
                                  <SearchIcon size={15} />
                                  <span>{language === 'es' ? 'Buscar y añadir obra' : 'Search & add item'}</span>
                                </button>
                              )}
                            </div>
                          );
                        })()}
                      </React.Fragment>
                        ))}
                        <PasteZone 
                          type="subblock" 
                          actionTargetType="block" 
                          targetId={element.id} 
                          index={(element.subblocks || []).length} 
                          label={language === 'es' ? 'Pegar aquí' : 'Paste Here'} 
                          canPaste={clipboard?.type === 'subblock'} 
                          handlePaste={handlePaste} 
                        />

                        {/* Add subblock contextual hover zone */}
                        <SubblockInsertZone
                          onAddSubblock={() => addSubblock(element.id)}
                          language={language}
                        />
                        </>
                        )}

                        </div>
                      );
                    })()}
                    {renderTrailingInsertZone && !pointerDrag && !clipboard && (
                      <InsertZone
                        onAddSection={() => addSection(index + 1)}
                        onAddBlock={() => addBlock(index + 1)}
                        language={language}
                      />
                    )}
                    </React.Fragment>
                      );
                    }

                    return null;
                  };

                  return editorBuckets.map((bucket) => {
                    if (bucket.kind === 'orphan') {
                      return (
                        <React.Fragment key={`orphan_${bucket.blocks[0]?.element.id || 'empty'}`}>
                          {bucket.blocks.map((b) => renderFlowItem(b.element, b.index, true))}
                        </React.Fragment>
                      );
                    }

                    const secEl = bucket.section.element;
                    const secIdx = bucket.section.index;
                    const isSectionCut = Boolean(
                      clipboard && clipboard.action === 'cut' && clipboard.type === 'section' &&
                      clipboard.items.some((i: any) => i.sourceId === secEl.id || i.id === secEl.id || i.data?.id === secEl.id || (i.sourceIds && i.sourceIds.includes(secEl.id)))
                    );
                    const isSecCollapsed = collapsedIds.has(secEl.id);
                    const hideBody = isSecCollapsed || pointerDrag?.dragType === 'section' || isSectionCutting;
                    const lastItemIndex = bucket.blocks.length > 0 ? bucket.blocks[bucket.blocks.length - 1].index : secIdx;

                    return (
                      <React.Fragment key={`sec_bucket_${secEl.id}`}>
                        <section
                          data-section-element-id={secEl.id}
                          data-guide-section="true"
                          className="create-guide-section-card"
                          style={{
                            display: 'flex',
                            flexDirection: 'column',
                            gap: hideBody ? '0' : '1rem',
                            padding: hideBody
                              ? '0.85rem clamp(0.85rem, 2.2vw, 1.25rem)'
                              : 'clamp(0.95rem, 2.2vw, 1.25rem) clamp(0.85rem, 2.2vw, 1.25rem) clamp(1.1rem, 2.5vw, 1.4rem)',
                            borderRadius: '14px',
                            border: isSectionCut ? '1px dashed #f59e0b' : '1px solid color-mix(in srgb, var(--border-color) 82%, var(--accent-primary) 18%)',
                            borderLeft: isSectionCut ? '4px dashed #f59e0b' : '3px solid color-mix(in srgb, var(--accent-primary) 55%, var(--border-color))',
                            background: isSectionCut ? 'rgba(245, 158, 11, 0.08)' : 'color-mix(in srgb, var(--bg-secondary) 72%, transparent)',
                            backdropFilter: 'blur(8px)',
                            boxShadow: '0 2px 10px rgba(0, 0, 0, 0.05)',
                            opacity: (pointerDrag?.item.id === secEl.id || isSectionCut) ? 0.35 : 1,
                            transition: 'opacity 0.2s ease',
                          }}
                        >
                          {renderFlowItem(secEl, secIdx, false)}
                          {!hideBody && !pointerDrag && !clipboard && (
                            <InsertZone
                              onAddSection={() => addSection(secIdx + 1)}
                              onAddBlock={() => addBlock(secIdx + 1)}
                              language={language}
                            />
                          )}
                          {!hideBody && bucket.blocks.map((b, bIdx) => renderFlowItem(b.element, b.index, bIdx < bucket.blocks.length - 1))}
                        </section>
                        {!pointerDrag && !clipboard && (
                          <InsertZone
                            onAddSection={() => addSection(lastItemIndex + 1)}
                            onAddBlock={() => addBlock(lastItemIndex + 1)}
                            language={language}
                          />
                        )}
                      </React.Fragment>
                    );
                  });
                })()}

                  {/* Animated Drop Slot at bottom of docFlow when dragging block */}
                  {pointerDrag?.dragType === 'block' && dragOverTarget?.parentId === 'root' && dragOverTarget.index === docFlow.length && (() => {
                    const isLastFirstBlock = docFlow.length > 0 && docFlow[docFlow.length - 1]?.type === 'section';
                    return (
                      <div style={{
                        height: '52px',
                        borderRadius: '8px',
                        border: '2px dashed var(--accent-primary)',
                        background: 'rgba(129, 140, 248, 0.15)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        color: 'var(--accent-primary)',
                        fontSize: '0.9rem',
                        fontWeight: 600,
                        margin: '0.5rem 0',
                        marginLeft: isLastFirstBlock ? '2.5rem' : '0',
                        width: isLastFirstBlock ? 'calc(100% - 2.5rem)' : '100%',
                        boxSizing: 'border-box',
                        transition: 'all 0.15s ease'
                      }}>
                        <span>{language === 'es' ? '⬇ Soltar bloque aquí' : '⬇ Drop block here'}</span>
                      </div>
                    );
                  })()}

                  <PasteZone 
                    type="section" 
                    actionTargetType="root" 
                    index={docFlow.length} 
                    label={language === 'es' ? 'Pegar aquí' : 'Paste Here'} 
                    canPaste={clipboard?.type === 'section' || clipboard?.type === 'block'} 
                    handlePaste={(tType, tId, idx) => {
                      if (clipboard?.type === 'section') {
                        handlePasteSection();
                      } else {
                        handlePaste(tType, tId, idx);
                      }
                    }} 
                    indent={docFlow.length > 0 && docFlow[docFlow.length - 1]?.type === 'section' && clipboard?.type === 'block'}
                  />
                </div>
              )}

          </div>

        </div>
      )}

      {/* Floating Action Bar for Multi-Selection or Active Clipboard */}
      {(selectedElements.ids.length > 0 || (clipboard && clipboard.items.length > 0)) && (
        <div className="create-guide-floating-bar">
          {selectedElements.ids.length > 0 ? (
            <>
              <span style={{ fontWeight: 600 }}>{selectedElements.ids.length} {language === 'es' ? 'seleccionados' : 'selected'}</span>
              <div style={{ display: 'flex', gap: '0.6rem' }}>
                <button onClick={handleCopyMulti} className="btn-secondary" style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', padding: '0.4rem 1rem', color: 'var(--accent-primary)', borderColor: 'rgba(129, 140, 248, 0.3)' }}>
                  <Copy size={16} /> {language === 'es' ? 'Copiar' : 'Copy'}
                </button>
                <button onClick={handleCutMulti} className="btn-secondary" style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', padding: '0.4rem 1rem', color: '#f59e0b', borderColor: 'rgba(245, 158, 11, 0.3)' }}>
                  <Scissors size={16} /> {language === 'es' ? 'Cortar' : 'Cut'}
                </button>
                <button onClick={handleDeleteMulti} className="btn-secondary" style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', padding: '0.4rem 1rem', color: '#ef4444', borderColor: 'rgba(239, 68, 68, 0.3)' }}>
                  <Trash2 size={16} /> {language === 'es' ? 'Eliminar' : 'Delete'}
                </button>
                <button onClick={() => setSelectedElements({ parentId: null, type: null, ids: [] })} className="btn-secondary" style={{ padding: '0.4rem 1rem' }}>
                  {language === 'es' ? 'Cancelar' : 'Cancel'}
                </button>
              </div>
            </>
          ) : (
            <>
              <span style={{ fontWeight: 600 }}>
                {clipboard?.items.length === 1 
                  ? (language === 'es' ? '1 seleccionado' : '1 selected')
                  : `${clipboard?.items.length} ${language === 'es' ? 'seleccionados' : 'selected'}`
                }
              </span>
              <div style={{ display: 'flex', gap: '0.6rem' }}>
                <button onClick={() => setClipboard(null)} className="btn-secondary" style={{ padding: '0.4rem 1rem' }}>
                  {language === 'es' ? 'Cancelar' : 'Cancel'}
                </button>
              </div>
            </>
          )}
        </div>
      )}

      {/* Real-time search Modal overlay (shared with Extensions, supports history.state & Escape) */}
      <GuideWorkSearchModal
        isOpen={Boolean(searchTarget)}
        onClose={() => {
          setSearchTarget(null);
          setSearchPanels(['initial']);
          setActiveSearchPanelId('initial');
        }}
        language={language}
        t={t}
        addedIds={addedIds}
        onSelectItem={handleSelectMediaItem}
        setZoomedImage={setZoomedImage}
        successMsg={modalSuccessMsg}
        defaultImportance={(() => {
          if (!searchTarget) return 3;
          const blk = docFlow.find(b => b.id === searchTarget.elementId);
          let imp = blk?.importance_rank ?? 3;
          if (searchTarget.subblockId && !isAfterSubblockKey(searchTarget.subblockId) && blk?.subblocks) {
            const sub = blk.subblocks.find(s => s.id === searchTarget.subblockId);
            if (sub?.importance_rank != null) imp = sub.importance_rank;
          }
          return imp;
        })()}
        importanceLabels={guide?.section_descriptions?.importance_labels}
      />

      {/* Item Context Menu (insert subblock above/below, anchored to document scroll) */}
      {itemContextMenu && createPortal(
        <>
          <div
            onPointerDown={() => setItemContextMenu(null)}
            onContextMenu={(e) => {
              e.preventDefault();
              setItemContextMenu(null);
            }}
            style={{ position: 'fixed', inset: 0, zIndex: 2800 }}
          />
          <div
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            style={{
              position: 'absolute',
              top: itemContextMenu.y,
              left: Math.min(itemContextMenu.x, (typeof window !== 'undefined' ? window.scrollX + window.innerWidth - 230 : itemContextMenu.x)),
              background: isLight ? '#ffffff' : '#161822',
              border: '1px solid var(--border-color)',
              borderRadius: '10px',
              padding: '0.35rem',
              boxShadow: '0 12px 32px rgba(0,0,0,0.55)',
              display: 'flex',
              flexDirection: 'column',
              gap: '0.2rem',
              minWidth: '215px',
              zIndex: 2801,
            }}
          >
            <button
              type="button"
              onClick={() => {
                const { blockId, afterKey, itemIndex } = itemContextMenu;
                setItemContextMenu(null);
                openSearchModal(blockId, afterKey, itemIndex);
              }}
              onMouseEnter={(e) => { e.currentTarget.style.background = isLight ? 'rgba(0,0,0,0.06)' : 'rgba(255,255,255,0.08)'; }}
              onMouseLeave={(e) => { e.currentTarget.style.background = 'transparent'; }}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '0.5rem',
                padding: '0.55rem 0.75rem',
                borderRadius: '6px',
                border: 'none',
                background: 'transparent',
                color: 'var(--text-primary)',
                fontSize: '0.85rem',
                fontWeight: 600,
                cursor: 'pointer',
                textAlign: 'left',
              }}
            >
              <Plus size={14} />
              <span>{language === 'es' ? 'Añadir obra arriba' : 'Add item above'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                const { blockId, afterKey, itemIndex } = itemContextMenu;
                setItemContextMenu(null);
                openSearchModal(blockId, afterKey, itemIndex + 1);
              }}
              onMouseEnter={(e) => { e.currentTarget.style.background = isLight ? 'rgba(0,0,0,0.06)' : 'rgba(255,255,255,0.08)'; }}
              onMouseLeave={(e) => { e.currentTarget.style.background = 'transparent'; }}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '0.5rem',
                padding: '0.55rem 0.75rem',
                borderRadius: '6px',
                border: 'none',
                background: 'transparent',
                color: 'var(--text-primary)',
                fontSize: '0.85rem',
                fontWeight: 600,
                cursor: 'pointer',
                textAlign: 'left',
              }}
            >
              <Plus size={14} />
              <span>{language === 'es' ? 'Añadir obra abajo' : 'Add item below'}</span>
            </button>
            {(!itemContextMenu.afterKey || isAfterSubblockKey(itemContextMenu.afterKey)) && (
              <>
                <div style={{ height: '1px', background: 'var(--border-color)', margin: '0.2rem 0.4rem' }} />
                <button
                  type="button"
                  onClick={() => insertSubblockAroundItem(itemContextMenu.blockId, itemContextMenu.afterKey, itemContextMenu.itemIndex, 'above')}
                  onMouseEnter={(e) => { e.currentTarget.style.background = isLight ? 'rgba(0,0,0,0.06)' : 'rgba(255,255,255,0.08)'; }}
                  onMouseLeave={(e) => { e.currentTarget.style.background = 'transparent'; }}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.5rem',
                    padding: '0.55rem 0.75rem',
                    borderRadius: '6px',
                    border: 'none',
                    background: 'transparent',
                    color: 'var(--text-primary)',
                    fontSize: '0.85rem',
                    fontWeight: 600,
                    cursor: 'pointer',
                    textAlign: 'left',
                  }}
                >
                  <Plus size={14} />
                  <span>{language === 'es' ? 'Insertar segmento arriba' : 'Insert segment above'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => insertSubblockAroundItem(itemContextMenu.blockId, itemContextMenu.afterKey, itemContextMenu.itemIndex, 'below')}
                  onMouseEnter={(e) => { e.currentTarget.style.background = isLight ? 'rgba(0,0,0,0.06)' : 'rgba(255,255,255,0.08)'; }}
                  onMouseLeave={(e) => { e.currentTarget.style.background = 'transparent'; }}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.5rem',
                    padding: '0.55rem 0.75rem',
                    borderRadius: '6px',
                    border: 'none',
                    background: 'transparent',
                    color: 'var(--text-primary)',
                    fontSize: '0.85rem',
                    fontWeight: 600,
                    cursor: 'pointer',
                    textAlign: 'left',
                  }}
                >
                  <Plus size={14} />
                  <span>{language === 'es' ? 'Insertar segmento abajo' : 'Insert segment below'}</span>
                </button>
              </>
            )}
          </div>
        </>,
        document.body
      )}

      {/* Edit Manual Item Modal (isolated component so typing never re-renders CreateGuide) */}
      <EditManualItemModal
        isOpen={Boolean(editingManualItem)}
        initialTitle={editingManualItem?.title || ''}
        initialDescription={editingManualItem?.description || ''}
        initialItemType={editingManualItem?.itemType || 'custom'}
        language={language}
        isLight={isLight}
        onCancel={() => closeEditManualModal(false)}
        onSave={handleSaveManualItemEdit}
      />

      {/* Cascade Importance Confirmation Modal (respects sidebar/header/navbar & history.state) */}
      {cascadeImpPrompt && createPortal(
        <div
          className="modal-overlay"
          onClick={() => closeCascadeImpPrompt(false)}
          style={{
            position: 'fixed',
            top: (typeof window !== 'undefined' && window.innerWidth <= 768) ? 'calc(56px + env(safe-area-inset-top, 0px))' : 0,
            bottom: (typeof window !== 'undefined' && window.innerWidth <= 768) ? 'calc(56px + env(safe-area-inset-bottom, 0px))' : 0,
            left: (typeof window !== 'undefined' && window.innerWidth <= 768) ? 0 : '250px',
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
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: '100%',
              maxWidth: '400px',
              background: isLight ? '#ffffff' : '#161822',
              border: '1px solid var(--border-color)',
              borderRadius: '14px',
              padding: '1.25rem',
              boxShadow: '0 16px 40px rgba(0, 0, 0, 0.45)',
              display: 'flex',
              flexDirection: 'column',
              gap: '0.85rem',
            }}
          >
            <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 700, color: 'var(--text-primary)' }}>
              {language === 'es' ? 'Cambiar importancia' : 'Change importance'}
            </h3>
            <p style={{ margin: 0, fontSize: '0.9rem', color: 'var(--text-secondary)', lineHeight: 1.45 }}>
              {cascadeImpPrompt.subblockId
                ? (language === 'es'
                    ? '¿Querés cambiar también la importancia de todas las obras de este segmento?'
                    : 'Do you also want to change the importance of all items in this subblock?')
                : cascadeImpPrompt.hasSubblocks
                  ? (language === 'es'
                      ? '¿Querés cambiar también la importancia de todos los segmentos y obras de este bloque?'
                      : 'Do you also want to change the importance of all subblocks and items in this block?')
                  : (language === 'es'
                      ? '¿Querés cambiar también la importancia de todas las obras de este bloque?'
                      : 'Do you also want to change the importance of all items in this block?')}
            </p>
            <div style={{ display: 'flex', gap: '0.6rem', justifyContent: 'flex-end', flexWrap: 'wrap', marginTop: '0.25rem' }}>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => applyContainerImportance(false)}
                style={{ padding: '0.5rem 0.9rem', fontSize: '0.85rem', borderRadius: '8px' }}
              >
                {cascadeImpPrompt.subblockId
                  ? (language === 'es' ? 'Solo segmento' : 'Segment only')
                  : (language === 'es' ? 'Solo bloque' : 'Block only')}
              </button>
              <button
                type="button"
                className="btn-primary"
                onClick={() => applyContainerImportance(true)}
                style={{ padding: '0.5rem 0.95rem', fontSize: '0.85rem', borderRadius: '8px', fontWeight: 700 }}
              >
                {language === 'es' ? 'Cambiar todo' : 'Change all'}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Floating Scroll Navigation FAB */}
      {Boolean(guide) && !isRepositioningBackground && !mobileSettingsOpen && <GuideScrollFab language={language} />}

      {/* Image Zoom Modal */}
      {zoomedImage && (
        <div
          onClick={() => setZoomedImage(null)}
          style={{
            position: 'fixed',
            top: 0, left: 0, right: 0, bottom: 0,
            background: 'rgba(0,0,0,0.85)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 3000,
            cursor: 'zoom-out'
          }}
        >
          <img
            src={zoomedImage}
            alt="Zoomed preview"
            style={{ maxHeight: '90vh', maxWidth: '90vw', objectFit: 'contain', borderRadius: '8px', boxShadow: '0 10px 30px rgba(0,0,0,0.5)' }}
          />
        </div>
      )}

      {/* Floating Ghost Preview when dragging with pointer */}
      {pointerDrag && (() => {
        const isMobileViewport = typeof window !== 'undefined' && window.innerWidth <= 768;
        const ghostWidth = isMobileViewport ? Math.min(240, window.innerWidth - 24) : 280;
        const ghostLeft = isMobileViewport
          ? Math.max(12, Math.min(pointerDrag.currentX - ghostWidth / 2, window.innerWidth - ghostWidth - 12))
          : Math.min(pointerDrag.currentX + 16, (typeof window !== 'undefined' ? window.innerWidth : 1200) - ghostWidth - 12);
        const ghostTop = isMobileViewport
          ? Math.max(12, pointerDrag.currentY - 68)
          : Math.max(12, pointerDrag.currentY - 24);
        return (
        <div className="create-guide-drag-ghost" style={{
          position: 'fixed',
          left: ghostLeft,
          top: ghostTop,
          pointerEvents: 'none',
          zIndex: 9998,
          background: 'var(--bg-primary)',
          border: '1px solid var(--accent-primary)',
          boxShadow: '0 14px 32px rgba(0,0,0,0.6)',
          borderRadius: '10px',
          padding: '0.5rem 0.85rem',
          display: 'flex',
          alignItems: 'center',
          gap: '0.6rem',
          width: `${ghostWidth}px`,
          maxWidth: 'calc(100vw - 24px)',
          boxSizing: 'border-box',
          opacity: 0.96,
          transform: 'scale(1.02)'
        }}>
          {pointerDrag.dragType === 'section' ? (
            <>
              <div style={{ color: 'var(--accent-primary)', display: 'flex', alignItems: 'center' }}>
                <FolderPlus size={20} />
              </div>
              <div style={{ overflow: 'hidden', flex: 1 }}>
                <p style={{ margin: 0, fontSize: '0.9rem', fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {pointerDrag.item.title || (language === 'es' ? 'Sección' : 'Section')}
                </p>
                <span style={{ fontSize: '0.7rem', color: 'var(--accent-primary)', textTransform: 'capitalize', display: 'block' }}>
                  {language === 'es' ? 'Sección (con sus bloques)' : 'Section (with blocks)'}
                </span>
              </div>
            </>
          ) : pointerDrag.dragType === 'block' ? (
            <>
              <div style={{ color: 'var(--accent-primary)', display: 'flex', alignItems: 'center' }}>
                <LayoutGrid size={20} />
              </div>
              <div style={{ overflow: 'hidden', flex: 1 }}>
                <p style={{ margin: 0, fontSize: '0.9rem', fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {pointerDrag.item.title || (language === 'es' ? 'Bloque' : 'Block')}
                </p>
                <span style={{ fontSize: '0.7rem', color: 'var(--accent-primary)', textTransform: 'capitalize', display: 'block' }}>
                  {language === 'es' ? 'Bloque' : 'Block'} ({(pointerDrag.item.items || []).length} items)
                </span>
              </div>
            </>
          ) : pointerDrag.dragType === 'subblock' ? (
            <>
              <div style={{ color: 'var(--accent-primary)', display: 'flex', alignItems: 'center' }}>
                <FolderPlus size={18} />
              </div>
              <div style={{ overflow: 'hidden', flex: 1 }}>
                <p style={{ margin: 0, fontSize: '0.85rem', fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {pointerDrag.item.title || (language === 'es' ? 'Segmento' : 'Segment')}
                </p>
                <span style={{ fontSize: '0.7rem', color: 'var(--accent-primary)', textTransform: 'capitalize', display: 'block' }}>
                  {language === 'es' ? 'Segmento' : 'Segment'} ({(pointerDrag.item.items || []).length} items)
                </span>
              </div>
            </>
          ) : (
            <>
              {pointerDrag.item.image_url && (() => {
                const ghostKey = String(pointerDrag.item.id || pointerDrag.item.external_id || pointerDrag.item.image_url);
                const ghostBlurred = shouldBlurGuideItemCover(currentUser, pointerDrag.item, false) && !revealedCovers[ghostKey];
                return (
                  <img
                    src={pointerDrag.item.image_url}
                    alt=""
                    style={{
                      width: '28px',
                      height: '40px',
                      objectFit: 'cover',
                      borderRadius: '4px',
                      flexShrink: 0,
                      filter: ghostBlurred ? 'blur(7px)' : 'none',
                    }}
                  />
                );
              })()}
              <div style={{ overflow: 'hidden', flex: 1 }}>
                {(() => {
                  const match = (pointerDrag.item.title || '').match(/^(.*?)\s*-\s*S(\d+)E(\d+)(.*)$/i);
                  if (match) {
                    const series = match[1].trim();
                    const s = match[2];
                    const e = match[3];
                    const epName = match[4].replace(/^\s*-\s*/, '').trim();
                    const formattedSE = language === 'es' ? `T${s} | E${e}` : `S${s} | E${e}`;
                    return (
                      <div style={{ display: 'flex', flexDirection: 'column' }}>
                        <span style={{ fontSize: '0.85rem', fontWeight: 700, color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{series}</span>
                        <span style={{ fontSize: '0.72rem', fontWeight: 600, color: 'var(--accent-primary)', marginTop: '0.1rem' }}>{formattedSE}</span>
                        {epName && <span style={{ fontSize: '0.75rem', fontWeight: 500, color: 'var(--text-secondary)', marginTop: '0.1rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{epName}</span>}
                      </div>
                    );
                  }
                  return (
                    <p style={{ margin: 0, fontSize: '0.85rem', fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {pointerDrag.item.title}
                    </p>
                  );
                })()}
                <span style={{ fontSize: '0.7rem', color: 'var(--accent-primary)', textTransform: 'capitalize', display: 'block', marginTop: '0.1rem' }}>
                  {pointerDrag.item.item_type}
                </span>
              </div>
            </>
          )}
        </div>
        );
      })()}
      {/* Mobile Guide Settings Bottom Sheet (Fondo, Color, Visibilidad) */}
      {mobileSettingsOpen && !isRepositioningBackground && (
        <MobileBottomSheet
          onClose={() => setMobileSettingsOpen(false)}
          zIndex={900}
          respectMobileNavbar
          className="create-guide-settings-sheet"
          accentVars={activeGuideAccentVars}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', paddingBottom: '0.45rem', borderBottom: '1px solid var(--border-color)' }}>
            <span style={{ fontSize: '1rem', fontWeight: 700, color: 'var(--text-primary)' }}>
              {language === 'es' ? 'Ajustes de la guía' : 'Guide settings'}
            </span>
          </div>

          {/* Apariencia */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
            <span style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
              {language === 'es' ? 'Apariencia' : 'Appearance'}
            </span>
            <div className="create-guide-settings-appearance">
              <GuideBackgroundPicker
                backgroundUrl={backgroundUrl}
                onChange={(url) => {
                  setBackgroundUrl(url);
                  setBackgroundPosition('50% 50%');
                }}
                onOpenModal={openMobileBgModal}
                onReposition={() => {
                  openBackgroundReposition();
                }}
                currentUser={currentUser}
                language={language}
                compact
              />
              <GuideAccentColorPicker
                accentColor={accentColor}
                onChange={(colorId) => {
                  hasUserPickedAccentRef.current = true;
                  setAccentColor(colorId);
                }}
                currentUser={currentUser}
                language={language}
                compact
                onRequirePro={() => setShowProModal(true)}
              />
            </div>
          </div>

          {/* Visibilidad */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
            <span style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
              {language === 'es' ? 'Visibilidad' : 'Visibility'}
            </span>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '0.45rem' }} role="radiogroup">
              {(() => {
                const currentVis = (guide?.section_descriptions?.intended_visibility || 'public') as 'public' | 'unlisted' | 'private';
                const hasPremiumVis = canCreatePrivateGuides(currentUser);
                const followersCount = guide?.external_followers_count || 0;
                const isPrivateBlockedByFollowers =
                  (guide?.visibility === 'public' || guide?.visibility === 'unlisted') && followersCount > 0;
                const mobileVisOptions: Array<{
                  value: 'public' | 'unlisted' | 'private';
                  label: string;
                  needsPremium: boolean;
                  blockedByFollowers: boolean;
                }> = [
                  { value: 'public', label: language === 'es' ? 'Pública' : 'Public', needsPremium: false, blockedByFollowers: false },
                  { value: 'unlisted', label: language === 'es' ? 'No Listada' : 'Unlisted', needsPremium: !hasPremiumVis, blockedByFollowers: false },
                  { value: 'private', label: language === 'es' ? 'Privada' : 'Private', needsPremium: !hasPremiumVis, blockedByFollowers: hasPremiumVis && isPrivateBlockedByFollowers },
                ];
                return mobileVisOptions.map((opt) => {
                  const isActive = currentVis === opt.value;
                  const isRestricted = opt.needsPremium || opt.blockedByFollowers;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      className={`create-guide-visibility-option ${isActive ? 'active' : ''}`}
                      onClick={() => {
                        if (opt.needsPremium) {
                          setShowProModal(true);
                          return;
                        }
                        if (opt.blockedByFollowers) {
                          showVisibilityToast(
                            language === 'es'
                              ? `No puedes hacer privada esta guía porque ${followersCount} ${followersCount === 1 ? 'usuario la sigue' : 'usuarios la siguen'} actualmente.`
                              : `You can't make this guide private because ${followersCount} ${followersCount === 1 ? 'user is' : 'users are'} currently following it.`
                          );
                          return;
                        }
                        setGuide((prev: any) => {
                          if (!prev) return null;
                          return {
                            ...prev,
                            section_descriptions: {
                              ...prev.section_descriptions,
                              intended_visibility: opt.value
                            }
                          };
                        });
                      }}
                      style={{ opacity: isRestricted ? 0.68 : 1, padding: '0.6rem 0.35rem', fontSize: '0.82rem', justifyContent: 'center' }}
                    >
                      <span>{opt.label}</span>
                      {opt.needsPremium && <Crown size={12} color="#f59e0b" style={{ marginLeft: '0.25rem', flexShrink: 0 }} />}
                      {opt.blockedByFollowers && <Lock size={12} color="#f59e0b" style={{ marginLeft: '0.25rem', flexShrink: 0 }} />}
                    </button>
                  );
                });
              })()}
            </div>
          </div>
        </MobileBottomSheet>
      )}

      {/* Mobile Background Selector Modal (opened from mobile settings sheet) */}
      {mobileBgModalOpen && createPortal(
        <BackgroundSelectorModal
          isOpen={mobileBgModalOpen}
          onClose={closeMobileBgModal}
          currentBackgroundUrl={backgroundUrl}
          onBackgroundUpdated={(newUrl) => {
            setBackgroundUrl(newUrl);
            setBackgroundPosition('50% 50%');
          }}
          mode="guide"
        />,
        document.body
      )}

      {/* Mobile Importance Bottom Sheet */}
      {importanceSheet && (
        <MobileBottomSheet
          onClose={() => setImportanceSheet(null)}
          zIndex={3200}
          className="create-guide-importance-sheet"
          accentVars={activeGuideAccentVars}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem', paddingBottom: '0.35rem', borderBottom: '1px solid var(--border-color)' }}>
            <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
              <span style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                {language === 'es' ? 'Importancia' : 'Importance'}
              </span>
              <span style={{ fontSize: '0.95rem', fontWeight: 700, color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {importanceSheet.title}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setImportanceSheet(null)}
              aria-label={language === 'es' ? 'Cerrar' : 'Close'}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                width: '32px',
                height: '32px',
                borderRadius: '8px',
                border: '1px solid var(--border-color)',
                background: 'var(--bg-tertiary)',
                color: 'var(--text-primary)',
                cursor: 'pointer',
                flexShrink: 0,
              }}
            >
              <X size={16} />
            </button>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
            {[
              ...(importanceSheet.allowNone ? [{ value: null as number | null, label: language === 'es' ? 'Sin importancia' : 'No importance' }] : []),
              { value: 1 as number | null, label: `1 - ${language === 'es' ? 'Extra' : 'Extra'}` },
              { value: 2 as number | null, label: `2 - ${language === 'es' ? 'Opcional' : 'Optional'}` },
              { value: 3 as number | null, label: `3 - ${language === 'es' ? 'Recomendado' : 'Recommended'}` },
              { value: 4 as number | null, label: `4 - ${language === 'es' ? 'Importante' : 'Important'}` },
              { value: 5 as number | null, label: `5 - ${language === 'es' ? 'Esencial' : 'Essential'}` },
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
                    padding: '0.78rem 1rem',
                    borderRadius: '11px',
                    border: isSelected
                      ? `1.5px solid ${optStyle?.border || 'var(--accent-primary)'}`
                      : `1px solid ${optStyle ? optStyle.border : 'var(--border-color)'}`,
                    background: optStyle ? optStyle.bg : (isSelected ? 'color-mix(in srgb, var(--accent-primary) 16%, transparent)' : 'var(--bg-primary)'),
                    color: optStyle ? optStyle.color : (isSelected ? 'var(--accent-primary)' : 'var(--text-secondary)'),
                    fontSize: '0.94rem',
                    fontWeight: isSelected ? 700 : 600,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    cursor: 'pointer',
                    textAlign: 'left',
                    boxShadow: isSelected && optStyle?.glow ? optStyle.glow : undefined,
                  }}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.55rem' }}>
                    <span
                      style={{
                        width: '8px',
                        height: '8px',
                        borderRadius: '50%',
                        background: optStyle?.color || 'var(--text-muted)',
                        flexShrink: 0,
                      }}
                    />
                    {opt.label}
                  </span>
                  {isSelected && <CheckCircle size={17} />}
                </button>
              );
            })}
          </div>
        </MobileBottomSheet>
      )}

      {/* Visibility restriction notice toast */}
      {visibilityToast && createPortal(
        <div
          className="create-guide-toast"
          style={{
            ...activeGuideAccentVars,
            position: 'fixed',
            bottom: '1.5rem',
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 2650,
            background: 'rgba(15, 23, 42, 0.96)',
            border: '1px solid rgba(245, 158, 11, 0.45)',
            color: '#f8fafc',
            padding: '0.6rem 1.05rem',
            borderRadius: '999px',
            boxShadow: '0 10px 28px rgba(0, 0, 0, 0.5)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '0.55rem',
            fontSize: '0.84rem',
            fontWeight: 500,
            width: 'max-content',
            maxWidth: 'calc(100vw - 2rem)',
            boxSizing: 'border-box',
          }}
        >
          <Lock size={14} color="#f59e0b" style={{ flexShrink: 0 }} />
          <span>{visibilityToast}</span>
        </div>,
        document.body
      )}

      {/* Undo Delete Toast */}
      {undoToast && createPortal(
        <div
          className="create-guide-toast"
          style={{
            ...activeGuideAccentVars,
            position: 'fixed',
            bottom: '1.5rem',
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 2600,
            background: 'rgba(15, 23, 42, 0.96)',
            border: '1px solid var(--border-color)',
            color: '#f8fafc',
            padding: '0.5rem 0.65rem 0.5rem 1.05rem',
            borderRadius: '999px',
            boxShadow: '0 10px 28px rgba(0, 0, 0, 0.5)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '0.75rem',
            fontSize: '0.86rem',
            fontWeight: 500,
            width: 'max-content',
            maxWidth: 'calc(100vw - 2rem)',
            boxSizing: 'border-box',
          }}
        >
          <span>{undoToast.message}</span>
          <button
            type="button"
            onClick={handleUndoDelete}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.35rem',
              padding: '0.32rem 0.75rem',
              borderRadius: '999px',
              border: 'none',
              background: 'var(--accent-primary)',
              color: 'var(--accent-text, #0f172a)',
              fontSize: '0.8rem',
              fontWeight: 700,
              cursor: 'pointer',
              flexShrink: 0,
            }}
          >
            <Undo2 size={14} />
            <span>{language === 'es' ? 'Deshacer' : 'Undo'}</span>
          </button>
        </div>,
        document.body
      )}

      {/* Delete Confirmation Modal */}
      {pendingDelete && createPortal(
        <div
          className="create-guide-sheet-backdrop create-guide-confirm-modal-overlay"
          onClick={() => closePendingDelete(true)}
          style={{
            ...activeGuideAccentVars,
            position: 'fixed',
            inset: 0,
            zIndex: 960,
            background: 'rgba(0, 0, 0, 0.65)',
            backdropFilter: 'blur(4px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '1.25rem',
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: '100%',
              maxWidth: '390px',
              background: 'var(--bg-card-solid, var(--bg-secondary))',
              border: '1px solid var(--border-color)',
              borderRadius: '16px',
              padding: '1.25rem',
              display: 'flex',
              flexDirection: 'column',
              gap: '0.85rem',
              boxShadow: '0 16px 40px rgba(0, 0, 0, 0.5)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
              <div style={{
                width: '36px',
                height: '36px',
                borderRadius: '10px',
                background: pendingDelete.isDiscard ? 'rgba(245, 158, 11, 0.16)' : 'rgba(239, 68, 68, 0.14)',
                color: pendingDelete.isDiscard ? '#f59e0b' : '#ef4444',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}>
                {pendingDelete.isDiscard ? <RotateCcw size={18} /> : <Trash2 size={18} />}
              </div>
              <h4 style={{ margin: 0, fontSize: '1rem', fontWeight: 700, color: 'var(--text-primary)', lineHeight: 1.3 }}>
                {pendingDelete.title}
              </h4>
            </div>
            <p style={{ margin: 0, fontSize: '0.88rem', color: 'var(--text-secondary)', lineHeight: 1.45 }}>
              {pendingDelete.description}
            </p>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.55rem', marginTop: '0.25rem' }}>
              <button
                type="button"
                onClick={() => closePendingDelete(true)}
                className="btn-secondary"
                style={{ padding: '0.5rem 1rem', borderRadius: '10px', fontSize: '0.86rem', fontWeight: 600 }}
              >
                {language === 'es' ? 'Cancelar' : 'Cancel'}
              </button>
              <button
                type="button"
                onClick={pendingDelete.onConfirm}
                style={{
                  padding: '0.5rem 1.05rem',
                  borderRadius: '10px',
                  border: 'none',
                  background: pendingDelete.isDiscard ? '#f59e0b' : '#ef4444',
                  color: pendingDelete.isDiscard ? '#0f172a' : '#ffffff',
                  fontSize: '0.86rem',
                  fontWeight: 700,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.35rem',
                }}
              >
                {pendingDelete.isDiscard ? <RotateCcw size={15} /> : <Trash2 size={15} />}
                <span>{pendingDelete.confirmLabel || (language === 'es' ? 'Eliminar' : 'Delete')}</span>
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Pro Modal */}
      {showProModal && (
        <ProModal onClose={() => setShowProModal(false)} />
      )}
      {sectionBannerTargetId && createPortal(
        <BannerSelectorModal
          isOpen={true}
          onClose={() => setSectionBannerTargetId(null)}
          currentBannerUrl={docFlow.find(el => el.id === sectionBannerTargetId)?.banner_url || null}
          onBannerUpdated={(newUrl) => {
            updateDocElement(sectionBannerTargetId, { banner_url: newUrl, banner_position: '50% 50%' });
            if (repositioningBannerKey === sectionBannerTargetId) {
              setRepositioningBannerKey(null);
            }
            setSectionBannerTargetId(null);
          }}
          mode="guide"
        />,
        document.body
      )}
      {backgroundUrl && (
        <ProfileBackgroundRepositionModal
          isOpen={isRepositioningBackground}
          imageUrl={backgroundUrl}
          initialPosition={backgroundPosition}
          panelsRef={guideCanvasRef}
          panelsLabel={language === 'es' ? 'Área de la guía' : 'Guide panel area'}
          language={language}
          isLight={isLight}
          accentColor="#10b981"
          showUnsavedPrompt={showBgUnsavedPrompt}
          onDirtyChange={(dirty) => {
            bgHasUnsavedRef.current = dirty;
          }}
          onRequestClose={requestCloseBackgroundReposition}
          onCancelPrompt={() => setShowBgUnsavedPrompt(false)}
          onDiscard={discardBackgroundReposition}
          onSave={handleSaveGuideBackgroundPosition}
          onClose={discardBackgroundReposition}
        />
      )}
    </div>
  );
};
export default CreateGuide;
