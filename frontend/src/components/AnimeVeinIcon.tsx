import React from 'react';

interface AnimeVeinIconProps {
  size?: number | string;
  color?: string;
  strokeWidth?: number;
  className?: string;
  style?: React.CSSProperties;
}

/**
 * Iconic anime anger-vein symbol (💢) drawn in Lucide 24x24 stroke style
 * so it matches Film, Tv, Book, Gamepad2, etc. at any size.
 */
export const AnimeVeinIcon: React.FC<AnimeVeinIconProps> = ({
  size = 24,
  color = 'currentColor',
  strokeWidth = 2.2,
  className,
  style,
}) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke={color}
    strokeWidth={strokeWidth}
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    style={style}
    aria-hidden="true"
  >
    <g transform="rotate(45 12 12)">
      <path d="M 1.8 9.2 C 7.2 9.2 9.2 7.2 9.2 1.8" />
      <path d="M 14.8 1.8 C 14.8 7.2 16.8 9.2 22.2 9.2" />
      <path d="M 22.2 14.8 C 16.8 14.8 14.8 16.8 14.8 22.2" />
      <path d="M 9.2 22.2 C 9.2 16.8 7.2 14.8 1.8 14.8" />
    </g>
  </svg>
);

export default AnimeVeinIcon;
