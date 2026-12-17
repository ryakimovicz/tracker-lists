export interface GuideExtensionItem {
  id: number;
  addition_id: number;
  after_item_id?: number | null;
  item_type: string;
  external_id?: string | null;
  title: string;
  image_url?: string | null;
  custom_notes?: string | null;
  section?: string | null;
  order_index: number;
  importance_rank?: number | null;
  metadata_label?: string | null;
  is_completed: boolean;
  is_skipped: boolean;
}

export interface ExtensionSubblockNode {
  id: string;
  title: string;
  description?: string;
  importance_rank?: number;
  items?: Array<{ id: number | string; client_id?: string }>;
  after_items?: Array<{ id: number | string; client_id?: string }>;
}

export interface ExtensionBlockNode {
  id: string;
  type: 'block';
  title: string;
  description?: string;
  importance_rank?: number;
  items?: Array<{ id: number | string; client_id?: string }>;
  subblocks?: ExtensionSubblockNode[];
}

export interface ExtensionFlowElement {
  id: string;
  type: 'section' | 'block' | 'subblock' | 'items';
  title: string;
  description?: string;
  importance_rank?: number;
  items?: Array<{ id: number | string; client_id?: string }>;
  subblocks?: ExtensionSubblockNode[];
  blocks?: ExtensionBlockNode[];
}

export interface ExtensionFlowPatch {
  id: string;
  anchor_type:
    | 'start'
    | 'end'
    | 'after_element'
    | 'inside_block'
    | 'inside_block_items'
    | 'inside_subblock_items'
    | 'inside_subblock_after_items';
  anchor_id?: string | null;
  anchor_subblock_id?: string | null;
  anchor_after_item_id?: number | string | null; // '__start__' for before first item, item ID for after item, null for end
  anchor_fallback_label?: string | null;
  element: ExtensionFlowElement;
}

export interface GuideExtension {
  id: number;
  list_id: number;
  user_id: number;
  username: string;
  user_photo_url?: string | null;
  title: string;
  description?: string | null;
  visibility: 'public' | 'unlisted' | 'private';
  is_shared: boolean;
  flow_patches: ExtensionFlowPatch[];
  created_at: string;
  updated_at?: string | null;
  vote_count: number;
  average_rating: number;
  user_rating?: number | null;
  is_voted_by_me: boolean;
  adopters_count: number;
  external_active_adopters_count: number;
  comments_count: number;
  is_adopted: boolean;
  is_active_for_me: boolean;
  is_paused_by_plan: boolean;
  items: GuideExtensionItem[];
}

export interface ExtensionComment {
  id: number;
  user_id: number;
  username: string;
  user_photo_url?: string | null;
  addition_id: number;
  parent_id?: number | null;
  content: string;
  media_url?: string | null;
  media_type?: string | null;
  audio_url?: string | null;
  is_spoiler?: boolean;
  is_deleted: boolean;
  created_at: string;
  replies: ExtensionComment[];
}

export function buildExtensionItemsLookup(extensions: GuideExtension[]): Map<string, any> {
  const map = new Map<string, any>();
  for (const ext of extensions) {
    for (const it of ext.items || []) {
      const key = `ext_${ext.id}_${it.id}`;
      map.set(key, {
        ...it,
        id: key,
        __rawAdditionItemId: it.id,
        __isExtensionItem: true,
        __extensionId: ext.id,
        __extensionTitle: ext.title,
        __extensionAuthor: ext.username,
      });
    }
  }
  return map;
}

function mapExtItemRef(ref: any, ext: GuideExtension, isPreview: boolean, injectedDirectly = false) {
  const rawId = typeof ref === 'object' && ref !== null ? ref.id : ref;
  return {
    ...(typeof ref === 'object' && ref !== null ? ref : {}),
    id: `ext_${ext.id}_${rawId}`,
    __rawAdditionItemId: rawId,
    __isExtensionItem: true,
    __injectedDirectly: injectedDirectly,
    __extensionId: ext.id,
    __extensionTitle: ext.title,
    __extensionAuthor: ext.username,
    __isPreview: isPreview,
  };
}

function tagElementNodes(el: any, ext: GuideExtension, isPreview: boolean, orphaned: boolean): any[] {
  const baseNode: any = {
    ...el,
    id: `ext_node_${ext.id}_${el.id}`,
    __isExtensionNode: true,
    __extensionId: ext.id,
    __extensionTitle: ext.title,
    __extensionAuthor: ext.username,
    __isPreview: isPreview,
    __anchorOrphaned: orphaned,
    items: Array.isArray(el.items) ? el.items.map((r: any) => mapExtItemRef(r, ext, isPreview)) : [],
    subblocks: Array.isArray(el.subblocks)
      ? el.subblocks.map((sub: any) => ({
          ...sub,
          id: `ext_sub_${ext.id}_${sub.id}`,
          __isExtensionNode: true,
          __extensionId: ext.id,
          __extensionTitle: ext.title,
          __extensionAuthor: ext.username,
          __isPreview: isPreview,
          items: Array.isArray(sub.items) ? sub.items.map((r: any) => mapExtItemRef(r, ext, isPreview)) : [],
          after_items: Array.isArray(sub.after_items) ? sub.after_items.map((r: any) => mapExtItemRef(r, ext, isPreview)) : [],
        }))
      : [],
  };

  if (el.type === 'section' && Array.isArray(el.blocks) && el.blocks.length > 0) {
    const childBlocks = el.blocks.map((blk: any) => ({
      ...blk,
      type: 'block',
      id: `ext_blk_${ext.id}_${blk.id}`,
      __isExtensionNode: true,
      __extensionId: ext.id,
      __extensionTitle: ext.title,
      __extensionAuthor: ext.username,
      __isPreview: isPreview,
      __anchorOrphaned: orphaned,
      items: Array.isArray(blk.items) ? blk.items.map((r: any) => mapExtItemRef(r, ext, isPreview)) : [],
      subblocks: Array.isArray(blk.subblocks)
        ? blk.subblocks.map((sub: any) => ({
            ...sub,
            id: `ext_sub_${ext.id}_${sub.id}`,
            __isExtensionNode: true,
            __extensionId: ext.id,
            __extensionTitle: ext.title,
            __extensionAuthor: ext.username,
            __isPreview: isPreview,
            items: Array.isArray(sub.items) ? sub.items.map((r: any) => mapExtItemRef(r, ext, isPreview)) : [],
            after_items: Array.isArray(sub.after_items) ? sub.after_items.map((r: any) => mapExtItemRef(r, ext, isPreview)) : [],
          }))
        : [],
    }));
    return [baseNode, ...childBlocks];
  }

  return [baseNode];
}

/**
 * Merges base guide flow with active extensions (and optional preview extension).
 * Supports sections (with nested blocks & subblocks), blocks, subblocks inside existing blocks,
 * and direct items inside existing blocks or subblocks.
 */
export function mergeGuideFlowWithExtensions(
  baseFlow: any[],
  activeExtensions: GuideExtension[],
  hiddenExtensionIds: Set<number>,
  previewExtension?: GuideExtension | null
): any[] {
  const extensionsToApply: Array<{ ext: GuideExtension; isPreview: boolean }> = [];
  const seenIds = new Set<number>();

  for (const ext of activeExtensions || []) {
    if (!hiddenExtensionIds.has(ext.id)) {
      extensionsToApply.push({ ext, isPreview: false });
      seenIds.add(ext.id);
    }
  }
  if (previewExtension && !seenIds.has(previewExtension.id)) {
    extensionsToApply.push({ ext: previewExtension, isPreview: true });
  }

  if (extensionsToApply.length === 0) {
    return baseFlow || [];
  }

  // Deep-clone base flow nodes so we never mutate state
  const result: any[] = (baseFlow || []).map((node) => ({
    ...node,
    items: Array.isArray(node.items) ? [...node.items] : [],
    subblocks: Array.isArray(node.subblocks)
      ? node.subblocks.map((s: any) => ({
          ...s,
          items: Array.isArray(s.items) ? [...s.items] : [],
          after_items: Array.isArray(s.after_items) ? [...s.after_items] : [],
        }))
      : [],
  }));

  const insertItemsAtAnchor = (arr: any[], mappedItems: any[], anchorAfterItemId?: number | string | null): any[] => {
    const next = [...(arr || [])];
    if (anchorAfterItemId === '__start__') {
      next.unshift(...mappedItems);
      return next;
    }
    if (anchorAfterItemId !== undefined && anchorAfterItemId !== null) {
      const idx = next.findIndex((it: any) => String(it?.id) === String(anchorAfterItemId));
      if (idx >= 0) {
        next.splice(idx + 1, 0, ...mappedItems);
        return next;
      }
    }
    next.push(...mappedItems);
    return next;
  };

  const startNodes: any[] = [];
  const endNodes: any[] = [];
  const afterMap = new Map<string, any[]>();
  const orphanedNodes: any[] = [];

  const baseIdSet = new Set<string>(result.map((n) => String(n.id)));

  for (const { ext, isPreview } of extensionsToApply) {
    for (const patch of ext.flow_patches || []) {
      if (!patch || !patch.element) continue;

      if (patch.anchor_type === 'inside_block_items') {
        const targetBlock = result.find((n) => n.type === 'block' && String(n.id) === String(patch.anchor_id));
        const mappedItems = (patch.element.items || []).map((r: any) => mapExtItemRef(r, ext, isPreview, true));
        if (targetBlock) {
          targetBlock.items = insertItemsAtAnchor(targetBlock.items, mappedItems, patch.anchor_after_item_id);
        } else {
          orphanedNodes.push(
            ...tagElementNodes(
              {
                ...patch.element,
                type: 'block',
                title: ext.title,
                subblocks: [],
              },
              ext,
              isPreview,
              true
            )
          );
        }
        continue;
      }

      if (patch.anchor_type === 'inside_subblock_items') {
        const targetBlock = result.find((n) => n.type === 'block' && String(n.id) === String(patch.anchor_id));
        const targetSub = targetBlock?.subblocks?.find((s: any) => String(s.id) === String(patch.anchor_subblock_id));
        const mappedItems = (patch.element.items || []).map((r: any) => mapExtItemRef(r, ext, isPreview, true));
        if (targetSub) {
          targetSub.items = insertItemsAtAnchor(targetSub.items, mappedItems, patch.anchor_after_item_id);
        } else if (targetBlock) {
          targetBlock.items = [...(targetBlock.items || []), ...mappedItems];
        } else {
          orphanedNodes.push(
            ...tagElementNodes(
              {
                ...patch.element,
                type: 'block',
                title: ext.title,
                subblocks: [],
              },
              ext,
              isPreview,
              true
            )
          );
        }
        continue;
      }

      if (patch.anchor_type === 'inside_subblock_after_items') {
        const targetBlock = result.find((n) => n.type === 'block' && String(n.id) === String(patch.anchor_id));
        const targetSub = targetBlock?.subblocks?.find((s: any) => String(s.id) === String(patch.anchor_subblock_id));
        const mappedItems = (patch.element.items || []).map((r: any) => mapExtItemRef(r, ext, isPreview, true));
        if (targetSub) {
          targetSub.after_items = insertItemsAtAnchor(targetSub.after_items, mappedItems, patch.anchor_after_item_id);
        } else if (targetBlock) {
          targetBlock.items = [...(targetBlock.items || []), ...mappedItems];
        } else {
          orphanedNodes.push(
            ...tagElementNodes(
              {
                ...patch.element,
                type: 'block',
                title: ext.title,
                subblocks: [],
              },
              ext,
              isPreview,
              true
            )
          );
        }
        continue;
      }

      if (patch.anchor_type === 'inside_block' && patch.element.type === 'subblock') {
        const targetBlock = result.find((n) => n.type === 'block' && String(n.id) === String(patch.anchor_id));
        if (targetBlock) {
          const [taggedSub] = tagElementNodes(patch.element, ext, isPreview, false);
          if (!Array.isArray(targetBlock.subblocks)) targetBlock.subblocks = [];
          if (patch.anchor_subblock_id) {
            const subIdx = targetBlock.subblocks.findIndex((s: any) => String(s.id) === String(patch.anchor_subblock_id));
            if (subIdx >= 0) {
              const prevSub = targetBlock.subblocks[subIdx];
              const prevAfter = Array.isArray(prevSub.after_items) ? [...prevSub.after_items] : [];
              if (patch.anchor_after_item_id === '__start__') {
                taggedSub.after_items = prevAfter;
                prevSub.after_items = [];
              } else if (patch.anchor_after_item_id != null) {
                const splitIdx = prevAfter.findIndex((it: any) => String(it?.id) === String(patch.anchor_after_item_id));
                if (splitIdx >= 0) {
                  taggedSub.after_items = prevAfter.slice(splitIdx + 1);
                  prevSub.after_items = prevAfter.slice(0, splitIdx + 1);
                }
              }
              targetBlock.subblocks.splice(subIdx + 1, 0, taggedSub);
            } else {
              targetBlock.subblocks.push(taggedSub);
            }
          } else if (patch.anchor_after_item_id === '__start__') {
            taggedSub.after_items = [...(targetBlock.items || [])];
            targetBlock.items = [];
            targetBlock.subblocks.unshift(taggedSub);
          } else if (patch.anchor_after_item_id != null) {
            const blkItems = Array.isArray(targetBlock.items) ? [...targetBlock.items] : [];
            const splitIdx = blkItems.findIndex((it: any) => String(it?.id) === String(patch.anchor_after_item_id));
            if (splitIdx >= 0) {
              taggedSub.after_items = blkItems.slice(splitIdx + 1);
              targetBlock.items = blkItems.slice(0, splitIdx + 1);
              targetBlock.subblocks.unshift(taggedSub);
            } else {
              targetBlock.subblocks.push(taggedSub);
            }
          } else {
            targetBlock.subblocks.push(taggedSub);
          }
        } else {
          orphanedNodes.push(
            ...tagElementNodes(
              {
                ...patch.element,
                type: 'block',
                subblocks: [],
              },
              ext,
              isPreview,
              true
            )
          );
        }
        continue;
      }

      if (patch.anchor_type === 'start') {
        startNodes.push(...tagElementNodes(patch.element, ext, isPreview, false));
      } else if (patch.anchor_type === 'end') {
        endNodes.push(...tagElementNodes(patch.element, ext, isPreview, false));
      } else if (patch.anchor_type === 'after_element' && patch.anchor_id && baseIdSet.has(String(patch.anchor_id))) {
        const key = String(patch.anchor_id);
        if (!afterMap.has(key)) afterMap.set(key, []);
        afterMap.get(key)!.push(...tagElementNodes(patch.element, ext, isPreview, false));
      } else {
        orphanedNodes.push(...tagElementNodes(patch.element, ext, isPreview, true));
      }
    }
  }

  const finalFlow: any[] = [...startNodes];
  for (const node of result) {
    finalFlow.push(node);
    const insertedAfter = afterMap.get(String(node.id));
    if (insertedAfter && insertedAfter.length > 0) {
      finalFlow.push(...insertedAfter);
    }
  }
  finalFlow.push(...endNodes, ...orphanedNodes);
  return finalFlow;
}

export function countExtensionStats(ext: GuideExtension): {
  sections: number;
  blocks: number;
  subblocks: number;
  items: number;
} {
  let sections = 0;
  let blocks = 0;
  let subblocks = 0;
  for (const p of ext.flow_patches || []) {
    const t = p?.element?.type;
    if (t === 'section') {
      sections += 1;
      for (const blk of p.element.blocks || []) {
        blocks += 1;
        subblocks += Array.isArray(blk.subblocks) ? blk.subblocks.length : 0;
      }
    } else if (t === 'block') {
      blocks += 1;
      subblocks += Array.isArray(p.element.subblocks) ? p.element.subblocks.length : 0;
    } else if (t === 'subblock') {
      subblocks += 1;
    }
  }
  return {
    sections,
    blocks,
    subblocks,
    items: (ext.items || []).length,
  };
}

export function describeExtensionPlacements(
  baseFlow: any[],
  ext: GuideExtension,
  language: 'es' | 'en'
): string[] {
  const byId = new Map<string, any>();
  for (const el of baseFlow || []) {
    byId.set(String(el.id), el);
  }

  return (ext.flow_patches || []).map((patch) => {
    const el = patch.element;
    const totalItems = (ext.items || []).length;
    const itemsSuffix =
      totalItems > 0
        ? ` (${totalItems} ${totalItems === 1 ? (language === 'es' ? 'obra' : 'item') : language === 'es' ? 'obras' : 'items'})`
        : '';

    if (patch.anchor_type === 'inside_block_items' || patch.anchor_type === 'inside_subblock_after_items') {
      const blk = patch.anchor_id ? byId.get(String(patch.anchor_id)) : null;
      const blkTitle = blk?.title || patch.anchor_fallback_label || (language === 'es' ? 'Bloque eliminado' : 'Removed block');
      return language === 'es'
        ? `Dentro del bloque «${blkTitle}» → +${totalItems} ${totalItems === 1 ? 'obra' : 'obras'}`
        : `Inside block "${blkTitle}" → +${totalItems} ${totalItems === 1 ? 'item' : 'items'}`;
    }

    if (patch.anchor_type === 'inside_subblock_items') {
      const blk = patch.anchor_id ? byId.get(String(patch.anchor_id)) : null;
      const sub = blk?.subblocks?.find((s: any) => String(s.id) === String(patch.anchor_subblock_id));
      const subTitle = sub?.title || patch.anchor_fallback_label || (language === 'es' ? 'Subbloque eliminado' : 'Removed subblock');
      return language === 'es'
        ? `Dentro del subbloque «${subTitle}» → +${totalItems} ${totalItems === 1 ? 'obra' : 'obras'}`
        : `Inside subblock "${subTitle}" → +${totalItems} ${totalItems === 1 ? 'item' : 'items'}`;
    }

    const typeLabel =
      el.type === 'section'
        ? language === 'es' ? 'Sección' : 'Section'
        : el.type === 'subblock'
        ? language === 'es' ? 'Subbloque' : 'Subblock'
        : language === 'es' ? 'Bloque' : 'Block';

    let where = '';
    if (patch.anchor_type === 'start') {
      where = language === 'es' ? 'Al inicio de la guía' : 'At start of guide';
    } else if (patch.anchor_type === 'end') {
      where = language === 'es' ? 'Al final de la guía' : 'At end of guide';
    } else if (patch.anchor_type === 'inside_block') {
      const blk = patch.anchor_id ? byId.get(String(patch.anchor_id)) : null;
      const blkTitle = blk?.title || patch.anchor_fallback_label || (language === 'es' ? 'Bloque eliminado' : 'Removed block');
      where = language === 'es' ? `Dentro de «${blkTitle}»` : `Inside "${blkTitle}"`;
    } else {
      const target = patch.anchor_id ? byId.get(String(patch.anchor_id)) : null;
      const targetTitle = target?.title || patch.anchor_fallback_label || (language === 'es' ? 'Elemento eliminado' : 'Removed element');
      where = language === 'es' ? `Después de «${targetTitle}»` : `After "${targetTitle}"`;
    }

    return `${where} → ${typeLabel}: ${el.title || (language === 'es' ? 'Sin título' : 'Untitled')}${itemsSuffix}`;
  });
}

export function collectExtensionTranslatableTexts(ext: GuideExtension): string[] {
  const texts = new Set<string>();
  const add = (s?: string | null) => {
    if (s && s.trim()) texts.add(s.trim());
  };
  add(ext.title);
  add(ext.description);
  for (const patch of ext.flow_patches || []) {
    const el = patch?.element;
    if (!el) continue;
    add(el.title);
    add(el.description);
    for (const sub of el.subblocks || []) {
      add(sub.title);
      add(sub.description);
    }
    for (const blk of el.blocks || []) {
      add(blk.title);
      add(blk.description);
      for (const sub of blk.subblocks || []) {
        add(sub.title);
        add(sub.description);
      }
    }
  }
  return Array.from(texts);
}
