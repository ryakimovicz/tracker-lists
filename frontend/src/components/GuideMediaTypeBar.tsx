import React from 'react';
import { getCategoryIcon } from '../utils/categoryOrder';

interface GuideMediaTypeBarProps {
  mediaTypeCounts?: Record<string, number> | null;
  language: string;
  height?: number;
  variant?: 'card' | 'full';
}

const MEDIA_TYPE_META: Record<string, { color: string; textColor: string; es: string; en: string }> = {
  movie: { color: 'var(--color-movie)', textColor: 'var(--color-text-movie)', es: 'Películas', en: 'Movies' },
  series: { color: 'var(--color-series)', textColor: 'var(--color-text-series)', es: 'Series', en: 'Series' },
  anime: { color: 'var(--color-anime)', textColor: 'var(--color-text-anime)', es: 'Anime', en: 'Anime' },
  book: { color: 'var(--color-book)', textColor: 'var(--color-text-book)', es: 'Libros', en: 'Books' },
  comic: { color: 'var(--color-comic)', textColor: 'var(--color-text-comic)', es: 'Cómics', en: 'Comics' },
  manga: { color: 'var(--color-manga)', textColor: 'var(--color-text-manga)', es: 'Manga', en: 'Manga' },
  game: { color: 'var(--color-game)', textColor: 'var(--color-text-game)', es: 'Juegos', en: 'Games' },
};

export const GuideMediaTypeBar: React.FC<GuideMediaTypeBarProps> = ({
  mediaTypeCounts,
  language,
  height = 4,
  variant = 'card',
}) => {
  if (!mediaTypeCounts) return null;

  const entries = Object.entries(mediaTypeCounts)
    .filter(([rawType, count]) => rawType.toLowerCase() in MEDIA_TYPE_META && typeof count === 'number' && count > 0)
    .sort((a, b) => b[1] - a[1]);

  if (entries.length === 0) return null;

  const total = entries.reduce((sum, [, count]) => sum + count, 0);
  if (total <= 0) return null;

  if (variant === 'full') {
    return (
      <div className="guide-media-type-full">
        <div
          className="guide-media-type-full-bar"
          style={{
            width: '100%',
            height: '10px',
            borderRadius: '999px',
            display: 'flex',
            gap: '2px',
            overflow: 'hidden',
            background: 'rgba(255, 255, 255, 0.06)',
          }}
        >
          {entries.map(([rawType, count]) => {
            const key = rawType.toLowerCase();
            const meta = MEDIA_TYPE_META[key];
            const pct = Math.round((count / total) * 100);
            const label = language === 'es' ? meta.es : meta.en;

            return (
              <div
                key={key}
                title={`${label}: ${pct}% (${count})`}
                style={{
                  flex: count,
                  height: '100%',
                  background: meta.color,
                  minWidth: '3px',
                }}
              />
            );
          })}
        </div>

        <div className="guide-media-type-legend">
          {entries.map(([rawType, count]) => {
            const key = rawType.toLowerCase();
            const meta = MEDIA_TYPE_META[key];
            const pct = Math.round((count / total) * 100);
            const label = language === 'es' ? meta.es : meta.en;

            return (
              <div key={key} className="guide-media-type-legend-item">
                {getCategoryIcon(key, { size: 13, color: meta.color })}
                <span className="guide-media-type-legend-label">{label}</span>
                <span className="guide-media-type-legend-meta">
                  {pct}% ({count})
                </span>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  return (
    <div
      className="guide-media-type-bar-wrap"
      style={{
        position: 'relative',
        width: '100%',
        height: `${height}px`,
        flexShrink: 0,
      }}
    >
      <div className="guide-media-type-bar">
        {entries.map(([rawType, count]) => {
          const key = rawType.toLowerCase();
          const meta = MEDIA_TYPE_META[key] || {
            color: 'var(--color-guide, #2DD4BF)',
            textColor: '#0f172a',
            es: key,
            en: key,
          };
          const pct = Math.round((count / total) * 100);
          const label = language === 'es' ? meta.es : meta.en;
          const showIcon = pct >= 11;
          const showLabel = pct >= 28;

          return (
            <div
              key={key}
              className="guide-media-type-segment"
              title={`${label}: ${pct}% (${count})`}
              style={{
                flex: count,
                background: meta.color,
                color: meta.textColor,
                minWidth: '2px',
              }}
            >
              {showIcon && (
                <span className="guide-media-type-segment-content">
                  {getCategoryIcon(key, { size: showLabel ? 11 : 12, color: meta.textColor })}
                  {showLabel && (
                    <span className="guide-media-type-segment-label">{label}</span>
                  )}
                </span>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
