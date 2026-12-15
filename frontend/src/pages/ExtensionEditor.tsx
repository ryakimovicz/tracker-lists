import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Plus,
  Trash2,
  Save,
  Search,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Puzzle,
  Lock,
  Globe,
  Link2,
  Sparkles,
  AlertCircle,
  Loader2,
  X,
  FolderPlus,
  Box,
} from 'lucide-react';
import { apiClient } from '../api/client';
import { useTranslation } from '../context/LanguageContext';
import { getUserPlanTier } from '../utils/planPermissions';
import type { ExtensionFlowPatch, GuideExtension } from '../utils/guideExtensions';

interface DraftItem {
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

const CATEGORIES: Array<{ value: string; es: string; en: string }> = [
  { value: 'movie', es: 'Películas', en: 'Movies' },
  { value: 'series', es: 'Series', en: 'TV Shows' },
  { value: 'anime', es: 'Anime', en: 'Anime' },
  { value: 'book', es: 'Libros', en: 'Books' },
  { value: 'comic', es: 'Cómics', en: 'Comics' },
  { value: 'manga', es: 'Mangas', en: 'Manga' },
  { value: 'game', es: 'Juegos', en: 'Games' },
];

const genId = (prefix: string) => `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

export const ExtensionEditor: React.FC = () => {
  const { id: guideIdParam, extId: extIdParam } = useParams<{ id: string; extId?: string }>();
  const navigate = useNavigate();
  const { language } = useTranslation();
  const [notice, setNotice] = useState<{ text: string; type: 'success' | 'error' | 'info' } | null>(null);
  const showToast = (text: string, type: 'success' | 'error' | 'info' = 'info') => {
    setNotice({ text, type });
    window.setTimeout(() => setNotice((prev) => (prev?.text === text ? null : prev)), 4000);
  };

  const isEditMode = Boolean(extIdParam);
  const [currentUser, setCurrentUser] = useState<any>(null);
  const [guide, setGuide] = useState<any>(null);
  const [existingExt, setExistingExt] = useState<GuideExtension | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [visibility, setVisibility] = useState<'public' | 'unlisted' | 'private'>('public');
  const [patches, setPatches] = useState<ExtensionFlowPatch[]>([]);
  const [itemsMap, setItemsMap] = useState<Record<string, DraftItem>>({});

  // Search modal / panel state for adding items to a specific patch/subblock
  const [searchTarget, setSearchTarget] = useState<{ patchId: string; subblockId?: string } | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchCategory, setSearchCategory] = useState('movie');
  const [searchResults, setSearchResults] = useState<any[]>([]);
  const [searchRateLimitNotice, setSearchRateLimitNotice] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);
  const [customTitle, setCustomTitle] = useState('');
  const [customItemType, setCustomItemType] = useState<string>('custom');
  const [expandedBaseIds, setExpandedBaseIds] = useState<Set<string>>(new Set());

  useEffect(() => {
    let active = true;
    const load = async () => {
      setLoading(true);
      try {
        const [meRes, guideRes] = await Promise.all([
          apiClient.get('/users/me'),
          apiClient.get(`/lists/${guideIdParam}`),
        ]);
        if (!active) return;
        setCurrentUser(meRes.data);
        setGuide(guideRes.data);

        if (extIdParam) {
          const extRes = await apiClient.get(`/additions/additions/${extIdParam}`);
          if (!active) return;
          const ext: GuideExtension = extRes.data;
          setExistingExt(ext);
          setTitle(ext.title || '');
          setDescription(ext.description || '');
          setVisibility((ext.visibility as any) || 'public');

          const nextItemsMap: Record<string, DraftItem> = {};
          for (const it of ext.items || []) {
            const key = String(it.id);
            nextItemsMap[key] = {
              client_id: key,
              id: it.id,
              item_type: it.item_type,
              external_id: it.external_id,
              title: it.title,
              image_url: it.image_url,
              custom_notes: it.custom_notes,
              importance_rank: it.importance_rank,
              metadata_label: it.metadata_label,
            };
          }
          setItemsMap(nextItemsMap);
          setPatches(Array.isArray(ext.flow_patches) ? ext.flow_patches : []);
        }
      } catch (err: any) {
        if (!active) return;
        showToast(
          err?.response?.data?.detail || (language === 'es' ? 'Error al cargar la guía.' : 'Failed to load guide.'),
          'error'
        );
        navigate(`/guide/${guideIdParam}`);
      } finally {
        if (active) setLoading(false);
      }
    };
    load();
    return () => {
      active = false;
    };
  }, [guideIdParam, extIdParam]);

  const isPremium = useMemo(() => getUserPlanTier(currentUser) === 'premium', [currentUser]);
  const baseFlow: any[] = useMemo(() => guide?.section_descriptions?.flow || [], [guide]);

  const baseExternalIds = useMemo(() => {
    const set = new Set<string>();
    for (const it of guide?.items || []) {
      if (it.external_id) set.add(`${it.item_type}:${it.external_id}`);
    }
    return set;
  }, [guide]);

  const isPrivateLocked = Boolean(
    isEditMode &&
    existingExt &&
    (existingExt.visibility === 'public' || existingExt.visibility === 'unlisted') &&
    (existingExt.external_active_adopters_count || 0) > 0
  );

  const importanceLabels: Record<string, string> = guide?.importance_labels || {
    '1': 'Extra',
    '2': language === 'es' ? 'Opcional' : 'Optional',
    '3': language === 'es' ? 'Recomendado' : 'Recommended',
    '4': language === 'es' ? 'Importante' : 'Important',
    '5': language === 'es' ? 'Esencial' : 'Essential',
  };

  const addPatch = (
    anchor_type: ExtensionFlowPatch['anchor_type'],
    elementType: 'section' | 'block' | 'subblock',
    anchor_id?: string | null,
    anchor_fallback_label?: string | null
  ) => {
    const defaultTitle =
      elementType === 'section'
        ? language === 'es' ? 'Nueva sección' : 'New section'
        : elementType === 'subblock'
        ? language === 'es' ? 'Nuevo subbloque' : 'New subblock'
        : language === 'es' ? 'Nuevo bloque' : 'New block';

    const newPatch: ExtensionFlowPatch = {
      id: genId('patch'),
      anchor_type,
      anchor_id: anchor_id || null,
      anchor_fallback_label: anchor_fallback_label || null,
      element: {
        id: genId(elementType),
        type: elementType,
        title: defaultTitle,
        description: '',
        importance_rank: 3,
        items: [],
        subblocks: [],
      },
    };
    setPatches((prev) => [...prev, newPatch]);
  };

  const updatePatchElement = (patchId: string, updater: (el: any) => any) => {
    setPatches((prev) =>
      prev.map((p) => (p.id === patchId ? { ...p, element: updater(p.element) } : p))
    );
  };

  const removePatch = (patchId: string) => {
    setPatches((prev) => prev.filter((p) => p.id !== patchId));
  };

  const addSubblockToPatch = (patchId: string) => {
    updatePatchElement(patchId, (el) => ({
      ...el,
      subblocks: [
        ...(el.subblocks || []),
        {
          id: genId('sub'),
          title: language === 'es' ? 'Nuevo subbloque' : 'New subblock',
          description: '',
          importance_rank: 3,
          items: [],
        },
      ],
    }));
  };

  const removeSubblockFromPatch = (patchId: string, subId: string) => {
    updatePatchElement(patchId, (el) => ({
      ...el,
      subblocks: (el.subblocks || []).filter((s: any) => s.id !== subId),
    }));
  };

  const updateSubblockInPatch = (patchId: string, subId: string, patchObj: any) => {
    updatePatchElement(patchId, (el) => ({
      ...el,
      subblocks: (el.subblocks || []).map((s: any) => (s.id === subId ? { ...s, ...patchObj } : s)),
    }));
  };

  const handleSearchMedia = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!searchQuery.trim()) return;
    setSearching(true);
    setSearchRateLimitNotice(null);
    try {
      const res = await apiClient.get('/search/', {
        params: { q: searchQuery.trim(), type: searchCategory },
      });
      setSearchResults(Array.isArray(res.data) ? res.data : []);
      const headers = res.headers || {};
      const limCat = headers['x-category-rate-limited'];
      const resetAt = Number(headers['x-category-rate-limit-reset'] || 0);
      if (limCat) {
        const diffSec = resetAt * 1000 > Date.now() ? Math.max(1, Math.ceil((resetAt * 1000 - Date.now()) / 1000)) : 0;
        const waitStr = diffSec > 0 ? (diffSec < 60 ? `${diffSec}s` : `${Math.ceil(diffSec / 60)} min`) : '';
        setSearchRateLimitNotice(
          language === 'es'
            ? `Se alcanzó temporalmente el límite de búsquedas en vivo.${waitStr ? ` Intenta nuevamente en ~${waitStr}.` : ' Espera unos segundos e intenta de nuevo.'}`
            : `Live search limit temporarily reached.${waitStr ? ` Try again in ~${waitStr}.` : ' Please wait a few seconds and try again.'}`
        );
      }
    } catch (err: any) {
      if (err?.response?.status === 429) {
        setSearchRateLimitNotice(
          language === 'es'
            ? 'Demasiadas búsquedas seguidas. Espera unos segundos e intenta de nuevo.'
            : 'Too many searches in a row. Please wait a few seconds and try again.'
        );
      }
      setSearchResults([]);
    } finally {
      setSearching(false);
    }
  };

  const attachItemToTarget = (item: Omit<DraftItem, 'client_id'>) => {
    if (!searchTarget) return;
    const cid = genId('item');
    const draft: DraftItem = { ...item, client_id: cid };
    setItemsMap((prev) => ({ ...prev, [cid]: draft }));

    if (searchTarget.subblockId) {
      updatePatchElement(searchTarget.patchId, (el) => ({
        ...el,
        subblocks: (el.subblocks || []).map((s: any) =>
          s.id === searchTarget.subblockId
            ? { ...s, items: [...(s.items || []), { id: cid, client_id: cid }] }
            : s
        ),
      }));
    } else {
      updatePatchElement(searchTarget.patchId, (el) => ({
        ...el,
        items: [...(el.items || []), { id: cid, client_id: cid }],
      }));
    }
  };

  const removeItemRef = (patchId: string, itemKey: string, subblockId?: string) => {
    if (subblockId) {
      updatePatchElement(patchId, (el) => ({
        ...el,
        subblocks: (el.subblocks || []).map((s: any) =>
          s.id === subblockId
            ? { ...s, items: (s.items || []).filter((r: any) => String(r.id) !== String(itemKey)) }
            : s
        ),
      }));
    } else {
      updatePatchElement(patchId, (el) => ({
        ...el,
        items: (el.items || []).filter((r: any) => String(r.id) !== String(itemKey)),
      }));
    }
  };

  const moveItemRef = (patchId: string, idx: number, delta: -1 | 1, subblockId?: string) => {
    const reorder = (arr: any[]) => {
      const next = [...arr];
      const targetIdx = idx + delta;
      if (targetIdx < 0 || targetIdx >= next.length) return arr;
      [next[idx], next[targetIdx]] = [next[targetIdx], next[idx]];
      return next;
    };
    if (subblockId) {
      updatePatchElement(patchId, (el) => ({
        ...el,
        subblocks: (el.subblocks || []).map((s: any) =>
          s.id === subblockId ? { ...s, items: reorder(s.items || []) } : s
        ),
      }));
    } else {
      updatePatchElement(patchId, (el) => ({
        ...el,
        items: reorder(el.items || []),
      }));
    }
  };

  const handleSave = async () => {
    if (!title.trim()) {
      showToast(language === 'es' ? 'Ingresá un título para la extensión.' : 'Please enter a title for the extension.', 'error');
      return;
    }
    if (patches.length === 0) {
      showToast(
        language === 'es'
          ? 'Agregá al menos una sección, bloque o subbloque antes de guardar.'
          : 'Add at least one section, block, or subblock before saving.',
        'error'
      );
      return;
    }

    // Collect only referenced items in order
    const referencedKeys: string[] = [];
    const collectRefs = (arr?: any[]) => {
      for (const r of arr || []) {
        const k = String(typeof r === 'object' ? r.id : r);
        if (itemsMap[k] && !referencedKeys.includes(k)) referencedKeys.push(k);
      }
    };
    for (const p of patches) {
      collectRefs(p.element?.items);
      for (const s of p.element?.subblocks || []) collectRefs(s.items);
    }

    const itemsPayload = referencedKeys.map((k, idx) => {
      const it = itemsMap[k];
      return {
        client_id: it.client_id,
        id: it.id,
        order_index: idx,
        item_type: it.item_type || 'custom',
        external_id: it.external_id || null,
        title: it.title,
        image_url: it.image_url || null,
        custom_notes: it.custom_notes || null,
        importance_rank: it.importance_rank || 3,
        metadata_label: it.metadata_label || null,
      };
    });

    setSaving(true);
    try {
      let saved: GuideExtension;
      if (isEditMode && extIdParam) {
        const res = await apiClient.put(`/additions/additions/${extIdParam}`, {
          title: title.trim(),
          description: description.trim() || null,
          visibility,
          flow_patches: patches,
          items: itemsPayload,
        });
        saved = res.data;
        showToast(language === 'es' ? 'Extensión actualizada.' : 'Extension updated.', 'success');
      } else {
        const res = await apiClient.post(`/additions/lists/${guideIdParam}/additions`, {
          title: title.trim(),
          description: description.trim() || null,
          visibility,
          flow_patches: patches,
          items: itemsPayload,
        });
        saved = res.data;
        showToast(language === 'es' ? 'Extensión creada.' : 'Extension created.', 'success');
      }
      navigate(`/guide/${guideIdParam}?tab=extensions&extension=${saved.id}`);
    } catch (err: any) {
      showToast(
        err?.response?.data?.detail || (language === 'es' ? 'No se pudo guardar la extensión.' : 'Could not save extension.'),
        'error'
      );
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: '60vh', gap: '0.75rem', color: 'var(--text-secondary)' }}>
        <Loader2 size={22} className="spin" />
        <span>{language === 'es' ? 'Cargando editor de extensión...' : 'Loading extension editor...'}</span>
      </div>
    );
  }

  if (!isPremium && !currentUser?.is_admin) {
    return (
      <div style={{ maxWidth: 640, margin: '3rem auto', padding: '2rem', background: 'var(--bg-secondary)', borderRadius: 16, border: '1px solid var(--border-color)', textAlign: 'center' }}>
        <Sparkles size={36} style={{ color: '#f59e0b', marginBottom: '0.75rem' }} />
        <h2 style={{ marginBottom: '0.5rem' }}>
          {language === 'es' ? 'Crear extensiones es una función Premium' : 'Creating extensions is a Premium feature'}
        </h2>
        <p style={{ color: 'var(--text-secondary)', marginBottom: '1.5rem' }}>
          {language === 'es'
            ? 'Cualquier usuario puede agregar extensiones públicas a su seguimiento, pero crear o editar extensiones requiere Pathd Premium.'
            : 'Anyone can adopt public extensions, but creating or editing extensions requires Pathd Premium.'}
        </p>
        <div style={{ display: 'flex', gap: '0.75rem', justifyContent: 'center', flexWrap: 'wrap' }}>
          <button className="btn-secondary" onClick={() => navigate(`/guide/${guideIdParam}`)}>
            {language === 'es' ? 'Volver a la guía' : 'Back to guide'}
          </button>
          <button className="btn-primary" onClick={() => navigate('/pricing')}>
            {language === 'es' ? 'Ver Pathd Premium' : 'View Pathd Premium'}
          </button>
        </div>
      </div>
    );
  }

  if (!isEditMode && guide && !guide.is_saved_by_me) {
    return (
      <div style={{ maxWidth: 640, margin: '3rem auto', padding: '2rem', background: 'var(--bg-secondary)', borderRadius: 16, border: '1px solid var(--border-color)', textAlign: 'center' }}>
        <Puzzle size={36} style={{ color: 'var(--accent-primary)', marginBottom: '0.75rem' }} />
        <h2 style={{ marginBottom: '0.5rem' }}>
          {language === 'es' ? 'Seguí esta guía para crear una extensión' : 'Follow this guide to create an extension'}
        </h2>
        <p style={{ color: 'var(--text-secondary)', marginBottom: '1.5rem' }}>
          {language === 'es'
            ? 'Necesitás seguir la guía antes de poder crear una extensión para ella.'
            : 'You need to follow this guide before creating an extension for it.'}
        </p>
        <div style={{ display: 'flex', gap: '0.75rem', justifyContent: 'center', flexWrap: 'wrap' }}>
          <button className="btn-primary" onClick={() => navigate(`/guide/${guideIdParam}`)}>
            {language === 'es' ? 'Volver a la guía' : 'Back to guide'}
          </button>
        </div>
      </div>
    );
  }

  const renderPatchCard = (patch: ExtensionFlowPatch) => {
    const el = patch.element;
    const isSection = el.type === 'section';
    const isSubblock = el.type === 'subblock';

    const renderItemsList = (refs: any[], subblockId?: string) => (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem', marginTop: '0.5rem' }}>
        {(refs || []).map((ref, idx) => {
          const key = String(typeof ref === 'object' ? ref.id : ref);
          const item = itemsMap[key];
          if (!item) return null;
          const isDup = Boolean(item.external_id && baseExternalIds.has(`${item.item_type}:${item.external_id}`));
          return (
            <div
              key={key}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '0.6rem',
                padding: '0.5rem 0.65rem',
                borderRadius: 10,
                background: 'var(--bg-primary)',
                border: '1px solid var(--border-color)',
              }}
            >
              {item.image_url ? (
                <img src={item.image_url} alt={item.title} style={{ width: 32, height: 44, objectFit: 'cover', borderRadius: 6, flexShrink: 0 }} />
              ) : (
                <div style={{ width: 32, height: 44, borderRadius: 6, background: 'var(--bg-tertiary)', flexShrink: 0 }} />
              )}
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
                  <span style={{ fontWeight: 600, fontSize: '0.88rem' }}>{item.title}</span>
                  {isDup && (
                    <span
                      title={language === 'es' ? 'Este título ya existe en la guía original' : 'This title already exists in the base guide'}
                      style={{ fontSize: '0.68rem', padding: '0.1rem 0.4rem', borderRadius: 99, background: 'rgba(245, 158, 11, 0.15)', color: '#f59e0b', fontWeight: 600 }}
                    >
                      {language === 'es' ? 'Ya en guía base' : 'In base guide'}
                    </span>
                  )}
                </div>
                <input
                  type="text"
                  value={item.custom_notes || ''}
                  onChange={(e) =>
                    setItemsMap((prev) => ({
                      ...prev,
                      [key]: { ...prev[key], custom_notes: e.target.value },
                    }))
                  }
                  placeholder={language === 'es' ? 'Nota opcional...' : 'Optional note...'}
                  style={{
                    width: '100%',
                    marginTop: '0.25rem',
                    fontSize: '0.78rem',
                    background: 'transparent',
                    border: 'none',
                    borderBottom: '1px dashed var(--border-color)',
                    color: 'var(--text-secondary)',
                    outline: 'none',
                    padding: '0.1rem 0',
                  }}
                />
              </div>
              <select
                value={item.importance_rank || 3}
                onChange={(e) =>
                  setItemsMap((prev) => ({
                    ...prev,
                    [key]: { ...prev[key], importance_rank: Number(e.target.value) },
                  }))
                }
                style={{ fontSize: '0.75rem', padding: '0.2rem 0.35rem', borderRadius: 6, background: 'var(--bg-secondary)', color: 'var(--text-primary)', border: '1px solid var(--border-color)' }}
              >
                {[1, 2, 3, 4, 5].map((r) => (
                  <option key={r} value={r}>
                    {importanceLabels[String(r)] || r}
                  </option>
                ))}
              </select>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                <button type="button" onClick={() => moveItemRef(patch.id, idx, -1, subblockId)} disabled={idx === 0} style={{ background: 'none', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer', padding: 2, opacity: idx === 0 ? 0.3 : 1 }}>
                  <ChevronUp size={13} />
                </button>
                <button type="button" onClick={() => moveItemRef(patch.id, idx, 1, subblockId)} disabled={idx === refs.length - 1} style={{ background: 'none', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer', padding: 2, opacity: idx === refs.length - 1 ? 0.3 : 1 }}>
                  <ChevronDown size={13} />
                </button>
              </div>
              <button type="button" onClick={() => removeItemRef(patch.id, key, subblockId)} style={{ background: 'none', border: 'none', color: '#ef4444', cursor: 'pointer', padding: 4 }}>
                <Trash2 size={14} />
              </button>
            </div>
          );
        })}
        <button
          type="button"
          className="btn-secondary"
          onClick={() => {
            setSearchTarget({ patchId: patch.id, subblockId });
            setSearchQuery('');
            setSearchResults([]);
            setCustomTitle('');
          }}
          style={{ alignSelf: 'flex-start', fontSize: '0.8rem', padding: '0.35rem 0.7rem', display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}
        >
          <Plus size={14} />
          {language === 'es' ? 'Agregar ítem' : 'Add item'}
        </button>
      </div>
    );

    return (
      <div
        key={patch.id}
        style={{
          padding: '0.85rem 1rem',
          borderRadius: 12,
          background: 'rgba(var(--accent-rgb, 99, 102, 241), 0.08)',
          border: '1.5px dashed var(--accent-primary)',
          margin: '0.5rem 0',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.5rem' }}>
          <span style={{ fontSize: '0.7rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em', padding: '0.15rem 0.5rem', borderRadius: 99, background: 'var(--accent-primary)', color: '#fff' }}>
            {isSection
              ? language === 'es' ? 'Sección (Extensión)' : 'Section (Extension)'
              : isSubblock
              ? language === 'es' ? 'Subbloque (Extensión)' : 'Subblock (Extension)'
              : language === 'es' ? 'Bloque (Extensión)' : 'Block (Extension)'}
          </span>
          <input
            type="text"
            value={el.title}
            onChange={(e) => updatePatchElement(patch.id, (cur) => ({ ...cur, title: e.target.value }))}
            className="input-field"
            style={{ flex: 1, padding: '0.35rem 0.6rem', fontSize: '0.92rem', fontWeight: 600 }}
            placeholder={language === 'es' ? 'Título...' : 'Title...'}
          />
          <button
            type="button"
            onClick={() => removePatch(patch.id)}
            title={language === 'es' ? 'Eliminar' : 'Remove'}
            style={{ background: 'none', border: 'none', color: '#ef4444', cursor: 'pointer', padding: 6 }}
          >
            <Trash2 size={16} />
          </button>
        </div>

        <input
          type="text"
          value={el.description || ''}
          onChange={(e) => updatePatchElement(patch.id, (cur) => ({ ...cur, description: e.target.value }))}
          className="input-field"
          style={{ width: '100%', padding: '0.35rem 0.6rem', fontSize: '0.82rem', marginBottom: '0.5rem' }}
          placeholder={language === 'es' ? 'Descripción opcional...' : 'Optional description...'}
        />

        {!isSection && renderItemsList(el.items || [])}

        {el.type === 'block' && (
          <div style={{ marginTop: '0.75rem', paddingLeft: '0.85rem', borderLeft: '2px solid var(--border-color)' }}>
            {(el.subblocks || []).map((sub: any) => (
              <div key={sub.id} style={{ padding: '0.6rem', borderRadius: 10, background: 'var(--bg-secondary)', border: '1px solid var(--border-color)', marginBottom: '0.5rem' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.35rem' }}>
                  <span style={{ fontSize: '0.68rem', fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase' }}>
                    {language === 'es' ? 'Subbloque' : 'Subblock'}
                  </span>
                  <input
                    type="text"
                    value={sub.title}
                    onChange={(e) => updateSubblockInPatch(patch.id, sub.id, { title: e.target.value })}
                    className="input-field"
                    style={{ flex: 1, padding: '0.25rem 0.5rem', fontSize: '0.85rem', fontWeight: 600 }}
                  />
                  <button type="button" onClick={() => removeSubblockFromPatch(patch.id, sub.id)} style={{ background: 'none', border: 'none', color: '#ef4444', cursor: 'pointer', padding: 4 }}>
                    <Trash2 size={14} />
                  </button>
                </div>
                {renderItemsList(sub.items || [], sub.id)}
              </div>
            ))}
            <button
              type="button"
              className="btn-secondary"
              onClick={() => addSubblockToPatch(patch.id)}
              style={{ fontSize: '0.76rem', padding: '0.25rem 0.6rem', display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}
            >
              <Plus size={13} />
              {language === 'es' ? 'Agregar subbloque' : 'Add subblock'}
            </button>
          </div>
        )}
      </div>
    );
  };

  const renderInsertBar = (
    anchorType: 'start' | 'end' | 'after_element',
    anchorId?: string | null,
    anchorLabel?: string | null
  ) => (
    <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', margin: '0.35rem 0', flexWrap: 'wrap' }}>
      <button
        type="button"
        onClick={() => addPatch(anchorType, 'section', anchorId, anchorLabel)}
        style={{
          fontSize: '0.74rem',
          padding: '0.25rem 0.6rem',
          borderRadius: 99,
          border: '1px dashed var(--border-color)',
          background: 'transparent',
          color: 'var(--text-secondary)',
          cursor: 'pointer',
          display: 'inline-flex',
          alignItems: 'center',
          gap: '0.3rem',
        }}
      >
        <FolderPlus size={12} />
        {language === 'es' ? '+ Sección aquí' : '+ Section here'}
      </button>
      <button
        type="button"
        onClick={() => addPatch(anchorType, 'block', anchorId, anchorLabel)}
        style={{
          fontSize: '0.74rem',
          padding: '0.25rem 0.6rem',
          borderRadius: 99,
          border: '1px dashed var(--border-color)',
          background: 'transparent',
          color: 'var(--text-secondary)',
          cursor: 'pointer',
          display: 'inline-flex',
          alignItems: 'center',
          gap: '0.3rem',
        }}
      >
        <Box size={12} />
        {language === 'es' ? '+ Bloque aquí' : '+ Block here'}
      </button>
    </div>
  );

  const startPatches = patches.filter((p) => p.anchor_type === 'start');
  const endPatches = patches.filter((p) => p.anchor_type === 'end');
  const baseIdsSet = new Set(baseFlow.map((el) => String(el.id)));
  const orphanedPatches = patches.filter(
    (p) =>
      (p.anchor_type === 'after_element' || p.anchor_type === 'inside_block') &&
      (!p.anchor_id || !baseIdsSet.has(String(p.anchor_id)))
  );

  return (
    <div style={{ maxWidth: 880, margin: '0 auto', padding: '1.25rem 1rem 5rem' }}>
      {/* Top header */}
      {notice &&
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
              border: `1px solid ${notice.type === 'error' ? 'rgba(239, 68, 68, 0.55)' : 'rgba(16, 185, 129, 0.55)'}`,
              color: notice.type === 'error' ? '#f87171' : '#10b981',
              padding: '0.6rem 1.15rem',
              borderRadius: '999px',
              boxShadow: '0 8px 24px rgba(0, 0, 0, 0.45)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '0.45rem',
              fontSize: '0.86rem',
              fontWeight: 600,
              pointerEvents: 'none',
              width: 'max-content',
              maxWidth: 'calc(100vw - 2rem)',
              boxSizing: 'border-box',
              textAlign: 'center',
            }}
          >
            <span>{notice.text}</span>
          </div>,
          document.body
        )}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem', marginBottom: '1.25rem', flexWrap: 'wrap' }}>
        <button
          type="button"
          className="btn-secondary"
          onClick={() => navigate(`/guide/${guideIdParam}?tab=extensions`)}
          style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', padding: '0.45rem 0.85rem' }}
        >
          <ArrowLeft size={16} />
          {language === 'es' ? 'Volver a la guía' : 'Back to guide'}
        </button>

        <button
          type="button"
          className="btn-primary"
          disabled={saving}
          onClick={handleSave}
          style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem', padding: '0.55rem 1.15rem' }}
        >
          {saving ? <Loader2 size={16} className="spin" /> : <Save size={16} />}
          {isEditMode
            ? language === 'es' ? 'Guardar cambios' : 'Save changes'
            : language === 'es' ? 'Crear extensión' : 'Create extension'}
        </button>
      </div>

      {/* Metadata card */}
      <div style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border-color)', borderRadius: 16, padding: '1.25rem', marginBottom: '1.5rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.35rem', color: 'var(--accent-primary)', fontSize: '0.82rem', fontWeight: 700 }}>
          <Puzzle size={15} />
          <span>
            {language === 'es' ? `Extensión para «${guide?.title || ''}»` : `Extension for "${guide?.title || ''}"`}
          </span>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem', marginTop: '0.75rem' }}>
          <div>
            <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, marginBottom: '0.3rem' }}>
              {language === 'es' ? 'Título de la extensión *' : 'Extension title *'}
            </label>
            <input
              type="text"
              className="input-field"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={150}
              placeholder={language === 'es' ? 'Ej: Cómics tie-in y especiales' : 'e.g., Tie-in comics & specials'}
              style={{ width: '100%' }}
            />
          </div>

          <div>
            <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, marginBottom: '0.3rem' }}>
              {language === 'es' ? 'Descripción' : 'Description'}
            </label>
            <textarea
              className="input-field"
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={language === 'es' ? 'Explica qué agrega esta extensión y para quién está pensada...' : 'Explain what this extension adds...'}
              style={{ width: '100%', resize: 'vertical' }}
            />
          </div>

          <div>
            <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, marginBottom: '0.4rem' }}>
              {language === 'es' ? 'Visibilidad' : 'Visibility'}
            </label>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '0.5rem' }}>
              {[
                {
                  val: 'public' as const,
                  icon: <Globe size={14} />,
                  label: language === 'es' ? 'Pública' : 'Public',
                  sub: language === 'es' ? 'Visible en la pestaña Extensiones' : 'Listed in Extensions tab',
                  disabled: false,
                },
                {
                  val: 'unlisted' as const,
                  icon: <Link2 size={14} />,
                  label: language === 'es' ? 'No listada' : 'Unlisted',
                  sub: language === 'es' ? 'Solo accesible por enlace' : 'Accessible via link only',
                  disabled: false,
                },
                {
                  val: 'private' as const,
                  icon: <Lock size={14} />,
                  label: language === 'es' ? 'Privada' : 'Private',
                  sub: isPrivateLocked
                    ? language === 'es'
                      ? `Bloqueada (${existingExt?.external_active_adopters_count} usuarios activos)`
                      : `Locked (${existingExt?.external_active_adopters_count} active users)`
                    : language === 'es'
                    ? 'Solo visible para vos'
                    : 'Only visible to you',
                  disabled: isPrivateLocked,
                },
              ].map((opt) => {
                const active = visibility === opt.val;
                return (
                  <button
                    key={opt.val}
                    type="button"
                    disabled={opt.disabled}
                    onClick={() => setVisibility(opt.val)}
                    style={{
                      textAlign: 'left',
                      padding: '0.65rem 0.8rem',
                      borderRadius: 10,
                      border: active ? '1.5px solid var(--accent-primary)' : '1px solid var(--border-color)',
                      background: active ? 'rgba(var(--accent-rgb, 99, 102, 241), 0.1)' : 'var(--bg-primary)',
                      opacity: opt.disabled ? 0.5 : 1,
                      cursor: opt.disabled ? 'not-allowed' : 'pointer',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontWeight: 600, fontSize: '0.86rem', color: 'var(--text-primary)' }}>
                      {opt.icon}
                      {opt.label}
                    </div>
                    <div style={{ fontSize: '0.73rem', color: 'var(--text-secondary)', marginTop: '0.2rem' }}>{opt.sub}</div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* Guide skeleton + insertion points */}
      <div style={{ marginBottom: '0.75rem' }}>
        <h3 style={{ fontSize: '1rem', fontWeight: 700, marginBottom: '0.25rem' }}>
          {language === 'es' ? 'Estructura de la guía y puntos de inserción' : 'Guide structure & insertion points'}
        </h3>
        <p style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
          {language === 'es'
            ? 'Elegí dónde insertar tus secciones, bloques o subbloques dentro de la guía original.'
            : 'Choose where to insert your sections, blocks, or subblocks inside the original guide.'}
        </p>
      </div>

      {/* Start of guide */}
      {renderInsertBar('start', null, null)}
      {startPatches.map(renderPatchCard)}

      {/* Base guide flow */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
        {baseFlow.map((el) => {
          const isExpanded = expandedBaseIds.has(String(el.id));
          const afterHere = patches.filter((p) => p.anchor_type === 'after_element' && String(p.anchor_id) === String(el.id));
          const insideHere = patches.filter((p) => p.anchor_type === 'inside_block' && String(p.anchor_id) === String(el.id));
          const baseItemCount =
            (Array.isArray(el.items) ? el.items.length : 0) +
            (Array.isArray(el.subblocks) ? el.subblocks.reduce((a: number, s: any) => a + (s.items?.length || 0), 0) : 0);

          return (
            <div key={el.id}>
              <div
                style={{
                  padding: '0.7rem 0.9rem',
                  borderRadius: 12,
                  background: 'var(--bg-secondary)',
                  border: '1px solid var(--border-color)',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem' }}>
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedBaseIds((prev) => {
                        const next = new Set(prev);
                        if (next.has(String(el.id))) next.delete(String(el.id));
                        else next.add(String(el.id));
                        return next;
                      })
                    }
                    style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', background: 'none', border: 'none', color: 'var(--text-primary)', cursor: 'pointer', textAlign: 'left', flex: 1, padding: 0 }}
                  >
                    {el.type === 'block' ? (isExpanded ? <ChevronDown size={15} /> : <ChevronRight size={15} />) : null}
                    <span style={{ fontSize: '0.68rem', fontWeight: 700, textTransform: 'uppercase', padding: '0.12rem 0.45rem', borderRadius: 6, background: 'var(--bg-tertiary)', color: 'var(--text-secondary)' }}>
                      {el.type === 'section' ? (language === 'es' ? 'Sección' : 'Section') : language === 'es' ? 'Bloque' : 'Block'}
                    </span>
                    <span style={{ fontWeight: 600, fontSize: '0.9rem' }}>{el.title || (language === 'es' ? 'Sin título' : 'Untitled')}</span>
                    {el.type === 'block' && (
                      <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                        ({baseItemCount} {language === 'es' ? 'ítems' : 'items'})
                      </span>
                    )}
                  </button>

                  {el.type === 'block' && (
                    <button
                      type="button"
                      onClick={() => addPatch('inside_block', 'subblock', String(el.id), el.title)}
                      style={{
                        fontSize: '0.74rem',
                        padding: '0.25rem 0.6rem',
                        borderRadius: 8,
                        border: '1px solid var(--border-color)',
                        background: 'var(--bg-primary)',
                        color: 'var(--accent-primary)',
                        cursor: 'pointer',
                        fontWeight: 600,
                      }}
                    >
                      {language === 'es' ? '+ Subbloque dentro' : '+ Subblock inside'}
                    </button>
                  )}
                </div>

                {el.type === 'block' && isExpanded && Array.isArray(el.subblocks) && el.subblocks.length > 0 && (
                  <div style={{ marginTop: '0.5rem', paddingLeft: '1rem', display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                    {el.subblocks.map((sub: any) => (
                      <div key={sub.id} style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                        • {sub.title} ({sub.items?.length || 0})
                      </div>
                    ))}
                  </div>
                )}

                {insideHere.length > 0 && (
                  <div style={{ marginTop: '0.6rem', paddingLeft: '0.75rem' }}>
                    {insideHere.map(renderPatchCard)}
                  </div>
                )}
              </div>

              {afterHere.map(renderPatchCard)}
              {renderInsertBar('after_element', String(el.id), el.title)}
            </div>
          );
        })}
      </div>

      {/* End of guide */}
      <div style={{ marginTop: '0.75rem' }}>
        <div style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '0.25rem' }}>
          {language === 'es' ? 'Al final de la guía' : 'At the end of the guide'}
        </div>
        {endPatches.map(renderPatchCard)}
        {renderInsertBar('end', null, null)}
      </div>

      {/* Orphaned patches if base guide changed */}
      {orphanedPatches.length > 0 && (
        <div style={{ marginTop: '1.25rem', padding: '0.9rem', borderRadius: 12, border: '1px solid rgba(245, 158, 11, 0.45)', background: 'rgba(245, 158, 11, 0.08)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', color: '#f59e0b', fontWeight: 700, fontSize: '0.86rem', marginBottom: '0.5rem' }}>
            <AlertCircle size={16} />
            {language === 'es'
              ? 'Elementos cuya ubicación original fue eliminada de la guía base (se muestran al final):'
              : 'Elements whose original anchor was removed from the base guide (shown at the end):'}
          </div>
          {orphanedPatches.map(renderPatchCard)}
        </div>
      )}

      {/* Search & Add Item Modal */}
      {searchTarget && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 10050,
            background: 'rgba(0,0,0,0.65)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '1rem',
          }}
          onClick={() => setSearchTarget(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: '100%',
              maxWidth: 540,
              maxHeight: '85vh',
              overflowY: 'auto',
              background: 'var(--bg-secondary)',
              borderRadius: 16,
              border: '1px solid var(--border-color)',
              padding: '1.15rem',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.85rem' }}>
              <h3 style={{ fontSize: '1rem', fontWeight: 700, margin: 0 }}>
                {language === 'es' ? 'Agregar ítem a la extensión' : 'Add item to extension'}
              </h3>
              <button type="button" onClick={() => setSearchTarget(null)} style={{ background: 'none', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer' }}>
                <X size={18} />
              </button>
            </div>

            {/* Category pills in Pathd's 7-category order */}
            <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap', marginBottom: '0.65rem' }}>
              {CATEGORIES.map((c) => (
                <button
                  key={c.value}
                  type="button"
                  onClick={() => setSearchCategory(c.value)}
                  style={{
                    fontSize: '0.76rem',
                    padding: '0.28rem 0.65rem',
                    borderRadius: 99,
                    border: '1px solid var(--border-color)',
                    background: searchCategory === c.value ? 'var(--accent-primary)' : 'var(--bg-primary)',
                    color: searchCategory === c.value ? '#fff' : 'var(--text-secondary)',
                    cursor: 'pointer',
                    fontWeight: 600,
                  }}
                >
                  {language === 'es' ? c.es : c.en}
                </button>
              ))}
            </div>

            <form onSubmit={handleSearchMedia} style={{ display: 'flex', gap: '0.5rem', marginBottom: '0.85rem' }}>
              <div style={{ flex: 1, position: 'relative' }}>
                <input
                  type="text"
                  className="input-field"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={language === 'es' ? 'Buscar título...' : 'Search title...'}
                  style={{ width: '100%', paddingRight: searchQuery ? '2.25rem' : undefined, boxSizing: 'border-box' }}
                  autoFocus
                />
                {searchQuery && (
                  <button
                    type="button"
                    onPointerDown={(e) => {
                      e.preventDefault();
                      setSearchQuery('');
                      setSearchResults([]);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setSearchQuery('');
                        setSearchResults([]);
                      }
                    }}
                    title={language === 'es' ? 'Limpiar búsqueda' : 'Clear search'}
                    aria-label={language === 'es' ? 'Limpiar búsqueda' : 'Clear search'}
                    style={{
                      position: 'absolute',
                      right: '0.3rem',
                      top: 0,
                      bottom: 0,
                      margin: 'auto 0',
                      background: 'transparent',
                      border: 'none',
                      width: '34px',
                      height: '34px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      cursor: 'pointer',
                      color: 'var(--text-muted)',
                      padding: 0,
                      touchAction: 'manipulation',
                    }}
                  >
                    <span
                      style={{
                        width: '20px',
                        height: '20px',
                        borderRadius: '50%',
                        background: 'rgba(148, 163, 184, 0.16)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <X size={13} />
                    </span>
                  </button>
                )}
              </div>
              <button type="submit" className="btn-primary" disabled={searching} style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                {searching ? <Loader2 size={15} className="spin" /> : <Search size={15} />}
                {language === 'es' ? 'Buscar' : 'Search'}
              </button>
            </form>

            {searchRateLimitNotice && !searching && (
              <div style={{
                padding: '0.6rem 0.75rem',
                borderRadius: 10,
                background: 'rgba(245, 158, 11, 0.1)',
                border: '1px solid rgba(245, 158, 11, 0.35)',
                color: '#f59e0b',
                fontSize: '0.8rem',
                lineHeight: 1.4,
                display: 'flex',
                alignItems: 'center',
                gap: '0.5rem',
                marginBottom: '0.75rem',
              }}>
                <AlertCircle size={15} style={{ flexShrink: 0 }} />
                <span>{searchRateLimitNotice}</span>
              </div>
            )}

            {searchResults.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem', maxHeight: 300, overflowY: 'auto', marginBottom: '0.85rem' }}>
                {searchResults.map((res: any) => (
                  <div
                    key={`${res.item_type}_${res.external_id}`}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.6rem',
                      padding: '0.45rem 0.6rem',
                      borderRadius: 10,
                      background: 'var(--bg-primary)',
                      border: '1px solid var(--border-color)',
                    }}
                  >
                    {res.image_url ? (
                      <img src={res.image_url} alt={res.title} style={{ width: 32, height: 46, objectFit: 'cover', borderRadius: 6 }} />
                    ) : (
                      <div style={{ width: 32, height: 46, borderRadius: 6, background: 'var(--bg-tertiary)' }} />
                    )}
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontWeight: 600, fontSize: '0.86rem', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{res.title}</div>
                      <div style={{ fontSize: '0.74rem', color: 'var(--text-secondary)' }}>
                        {res.metadata_label || res.release_year || res.author || res.item_type}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="btn-primary"
                      style={{ fontSize: '0.76rem', padding: '0.3rem 0.65rem' }}
                      onClick={() => {
                        attachItemToTarget({
                          item_type: res.item_type || searchCategory,
                          external_id: res.external_id ? String(res.external_id) : null,
                          title: res.title,
                          image_url: res.image_url || null,
                          metadata_label: res.metadata_label || (res.release_year ? String(res.release_year) : null),
                          importance_rank: 3,
                        });
                        showToast(language === 'es' ? `Agregado: ${res.title}` : `Added: ${res.title}`, 'success');
                      }}
                    >
                      <Plus size={14} />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {/* Manual custom item */}
            <div style={{ borderTop: '1px solid var(--border-color)', paddingTop: '0.75rem', display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
              <div style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
                {language === 'es' ? 'O agregar un ítem manual' : 'Or add a custom item'}
              </div>
              <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                <select
                  className="input-field"
                  value={customItemType}
                  onChange={(e) => setCustomItemType(e.target.value)}
                  style={{ width: 'auto', minWidth: '125px', fontSize: '0.84rem' }}
                >
                  <option value="movie">{language === 'es' ? 'Película' : 'Movie'}</option>
                  <option value="series">{language === 'es' ? 'Serie' : 'TV Show'}</option>
                  <option value="anime">Anime</option>
                  <option value="book">{language === 'es' ? 'Libro' : 'Book'}</option>
                  <option value="comic">{language === 'es' ? 'Cómic' : 'Comic'}</option>
                  <option value="manga">Manga</option>
                  <option value="game">{language === 'es' ? 'Juego' : 'Game'}</option>
                  <option value="custom">{language === 'es' ? 'Otro' : 'Other'}</option>
                </select>
                <input
                  type="text"
                  className="input-field"
                  value={customTitle}
                  onChange={(e) => setCustomTitle(e.target.value)}
                  placeholder={language === 'es' ? 'Título personalizado...' : 'Custom title...'}
                  style={{ flex: 1, minWidth: '160px' }}
                />
                <button
                  type="button"
                  className="btn-secondary"
                  disabled={!customTitle.trim()}
                  onClick={() => {
                    if (!customTitle.trim()) return;
                    attachItemToTarget({
                      item_type: customItemType || 'custom',
                      external_id: null,
                      title: customTitle.trim(),
                      importance_rank: 3,
                    });
                    setCustomTitle('');
                  }}
                >
                  {language === 'es' ? 'Agregar' : 'Add'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default ExtensionEditor;
