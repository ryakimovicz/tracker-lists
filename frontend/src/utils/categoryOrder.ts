import React from 'react';
import { Film, Tv, BookOpen, Gamepad2, Book, MessageSquare, MessageCircle, Users, Layers, Music, Sparkles } from 'lucide-react';
import { AnimeVeinIcon } from '../components/AnimeVeinIcon';

export const DEFAULT_CATEGORY_ORDER = [
  'movie',
  'series',
  'anime',
  'book',
  'comic',
  'manga',
  'game'
] as const;

export const BLOCKED_CATEGORIES = new Set<string>(['music']);

export type CategoryType = typeof DEFAULT_CATEGORY_ORDER[number];

/**
 * Returns the normalized category order as an array of strings.
 * Falls back to DEFAULT_CATEGORY_ORDER.
 * Also parses JSON strings or comma-separated strings if needed.
 */
export function getOrderedCategories(customOrder?: string[] | string | null): string[] {
  if (!customOrder) return [...DEFAULT_CATEGORY_ORDER];

  let rawList: string[] = [];
  if (Array.isArray(customOrder)) {
    rawList = customOrder;
  } else if (typeof customOrder === 'string') {
    try {
      const parsed = JSON.parse(customOrder);
      if (Array.isArray(parsed)) {
        rawList = parsed;
      } else {
        rawList = customOrder.split(',').map(s => s.trim());
      }
    } catch {
      rawList = customOrder.split(',').map(s => s.trim());
    }
  }

  // Filter only valid categories and preserve unique order, strictly excluding blocked categories
  const validSet = new Set<string>(DEFAULT_CATEGORY_ORDER);
  const result: string[] = [];
  const seen = new Set<string>();

  for (const item of rawList) {
    const clean = item.toLowerCase().trim();
    if (validSet.has(clean) && !seen.has(clean) && !BLOCKED_CATEGORIES.has(clean)) {
      result.push(clean);
      seen.add(clean);
    }
  }

  // Append any missing default categories at the end
  for (const cat of DEFAULT_CATEGORY_ORDER) {
    if (!seen.has(cat) && !BLOCKED_CATEGORIES.has(cat)) {
      result.push(cat);
      seen.add(cat);
    }
  }

  return result;
}

/**
 * Sorts an array of items based on their category type using the given custom order.
 */
export function sortByCategoryOrder<T>(
  items: T[],
  getType: (item: T) => string,
  customOrder?: string[] | string | null
): T[] {
  const order = getOrderedCategories(customOrder);
  const indexMap = new Map<string, number>();
  order.forEach((cat, idx) => indexMap.set(cat, idx));

  return [...items].sort((a, b) => {
    const typeA = getType(a);
    const typeB = getType(b);
    const idxA = indexMap.has(typeA) ? indexMap.get(typeA)! : 999;
    const idxB = indexMap.has(typeB) ? indexMap.get(typeB)! : 999;
    return idxA - idxB;
  });
}

/**
 * Sorts tab/filter objects. 'all' is always kept first,
 * and 'user' / 'guide' (if present) are kept at the end.
 * Automatically excludes blocked categories like 'comic'.
 */
export function sortFilterTabs<T extends { value?: string; key?: string; type?: string }>(
  tabs: T[],
  customOrder?: string[] | string | null
): T[] {
  const order = getOrderedCategories(customOrder);
  const indexMap = new Map<string, number>();
  order.forEach((cat, idx) => indexMap.set(cat, idx));

  const getVal = (item: T): string => item.value || item.key || item.type || '';

  // Exclude blocked categories
  const allowedTabs = tabs.filter(t => !BLOCKED_CATEGORIES.has(getVal(t).toLowerCase().trim()));

  return [...allowedTabs].sort((a, b) => {
    const valA = getVal(a);
    const valB = getVal(b);

    if (valA === 'all') return -1;
    if (valB === 'all') return 1;

    const isSpecialA = valA === 'user' || valA === 'guide';
    const isSpecialB = valB === 'user' || valB === 'guide';

    if (isSpecialA && !isSpecialB) return 1;
    if (!isSpecialA && isSpecialB) return -1;
    if (isSpecialA && isSpecialB) {
      if (valA === 'user' && valB === 'guide') return -1;
      if (valA === 'guide' && valB === 'user') return 1;
      return 0;
    }

    const idxA = indexMap.has(valA) ? indexMap.get(valA)! : 999;
    const idxB = indexMap.has(valB) ? indexMap.get(valB)! : 999;
    return idxA - idxB;
  });
}

/**
 * Returns the human-readable category name based on current language.
 * Default is English (e.g. Movies, Series), translated to Spanish (Películas, Series) when isEs is true.
 */
export function getCategoryLabel(type: string, isEs: boolean, plural: boolean = true): string {
  const clean = type.toLowerCase().trim();
  if (isEs) {
    switch (clean) {
      case 'movie': return plural ? 'Películas' : 'Película';
      case 'series': return plural ? 'Series' : 'Serie';
      case 'anime': return plural ? 'Animes' : 'Anime';
      case 'book': return plural ? 'Libros' : 'Libro';
      case 'comic': return plural ? 'Cómics' : 'Cómic';
      case 'manga': return plural ? 'Mangas' : 'Manga';
      case 'game': return plural ? 'Juegos' : 'Juego';
      case 'guide': return plural ? 'Guías' : 'Guía';
      case 'user': return plural ? 'Usuarios' : 'Usuario';
      case 'music': return plural ? 'Música' : 'Música';
      case 'custom': return plural ? 'Otros' : 'Otro';
      default: return type;
    }
  }

  // English (Default)
  switch (clean) {
    case 'movie': return plural ? 'Movies' : 'Movie';
    case 'series': return plural ? 'TV Shows' : 'TV Show';
    case 'anime': return 'Anime';
    case 'book': return plural ? 'Books' : 'Book';
    case 'comic': return plural ? 'Comics' : 'Comic';
    case 'manga': return 'Manga';
    case 'game': return plural ? 'Games' : 'Game';
    case 'guide': return plural ? 'Guides' : 'Guide';
    case 'user': return plural ? 'Users' : 'User';
    case 'music': return plural ? 'Music' : 'Music';
    case 'custom': return 'Custom';
    default: return type;
  }
}

/**
 * Returns the Lucide icon element for a category.
 */
export function getCategoryIcon(
  type: string,
  options: { size?: number; color?: string; style?: React.CSSProperties; className?: string } = {}
): React.ReactElement | null {
  const { size = 15, color, style, className } = options;
  const clean = type ? type.toLowerCase().trim() : '';

  const defaultColors: Record<string, string> = {
    movie: 'var(--color-movie)',
    series: 'var(--color-series)',
    anime: 'var(--color-anime)',
    book: 'var(--color-book)',
    comic: 'var(--color-comic)',
    manga: 'var(--color-manga)',
    game: 'var(--color-game)',
    guide: 'var(--color-guide)',
    user: 'var(--color-user, #ec4899)',
    music: 'var(--color-music, #1DB954)',
    app: 'var(--accent-primary, #f59e0b)',
    all: 'currentColor'
  };

  let effectiveColor = color || defaultColors[clean] || 'currentColor';
  if (effectiveColor === 'inherit') {
    effectiveColor = 'currentColor';
  }
  const props = { size, color: effectiveColor, style, className };

  switch (clean) {
    case 'movie':
      return React.createElement(Film, props);
    case 'series':
      return React.createElement(Tv, props);
    case 'anime':
      return React.createElement(AnimeVeinIcon, props);
    case 'book':
      return React.createElement(Book, props);
    case 'comic':
      return React.createElement(MessageSquare, props);
    case 'manga':
      return React.createElement(MessageCircle, props);
    case 'game':
      return React.createElement(Gamepad2, props);
    case 'guide':
      return React.createElement(BookOpen, props);
    case 'user':
      return React.createElement(Users, props);
    case 'music':
      return React.createElement(Music, props);
    case 'app':
      return React.createElement(Sparkles, props);
    case 'all':
      return React.createElement(Layers, props);
    default:
      return null;
  }
}

export function getCategoryColor(category?: string | null): string {
  const c = String(category || '').toLowerCase();
  if (c === 'episode' || c === 'season' || c === 'series') return 'var(--color-series)';
  if (c === 'movie') return 'var(--color-movie)';
  if (c === 'anime') return 'var(--color-anime)';
  if (c === 'book') return 'var(--color-book)';
  if (c === 'comic') return 'var(--color-comic)';
  if (c === 'manga') return 'var(--color-manga)';
  if (c === 'game') return 'var(--color-game)';
  if (c === 'music') return 'var(--color-music, #1DB954)';
  return 'var(--text-secondary)';
}

export function getCategorySingularLabel(category?: string | null, language: string = 'es'): string {
  const c = String(category || '').toLowerCase();
  const isEs = language === 'es';
  switch (c) {
    case 'movie': return isEs ? 'Película' : 'Movie';
    case 'series': return isEs ? 'Serie' : 'TV Show';
    case 'episode': return isEs ? 'Episodio' : 'Episode';
    case 'season': return isEs ? 'Temporada' : 'Season';
    case 'anime': return 'Anime';
    case 'book': return isEs ? 'Libro' : 'Book';
    case 'comic': return isEs ? 'Cómic' : 'Comic';
    case 'manga': return 'Manga';
    case 'game': return isEs ? 'Juego' : 'Game';
    case 'manual': return isEs ? 'Manual' : 'Manual';
    case 'custom': return isEs ? 'Otro' : 'Custom';
    default: return category ? String(category) : '';
  }
}

