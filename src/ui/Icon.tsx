import type { CSSProperties } from 'react';

export type IconName =
  | 'coin'
  | 'build'
  | 'crate'
  | 'goals'
  | 'gear'
  | 'close'
  | 'lock'
  | 'check'
  | 'harvest'
  | 'move'
  | 'trash'
  | 'save'
  | 'sprout'
  | 'corn'
  | 'wheat'
  | 'egg'
  | 'feed'
  | 'heart'
  | 'factory'
  | 'sun'
  | 'moon'
  | 'info'
  | 'barn'
  | 'warehouse'
  | 'clock'
  | 'target'
  | 'leaf'
  | 'sparkle'
  | 'chevronRight'
  | 'home'
  | 'field';

interface IconProps {
  name: IconName;
  size?: number;
  className?: string;
  style?: CSSProperties;
  strokeWidth?: number;
}

/** Hand-drawn line icons; no external image files are needed. */
export function Icon({
  name,
  size = 20,
  className,
  style,
  strokeWidth = 1.9,
}: IconProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      style={style}
      aria-hidden="true"
      focusable="false"
    >
      {name === 'coin' && (
        <>
          <circle cx="12" cy="12" r="8.4" />
          <circle cx="12" cy="12" r="5.6" opacity="0.45" />
          <path d="M12 7.4v9.2" />
          <path d="M14.6 9.2c0-1.1-1.1-1.9-2.6-1.9s-2.6.8-2.6 1.9 1.1 1.5 2.6 1.9 2.6.8 2.6 1.9-1.1 1.9-2.6 1.9-2.6-.8-2.6-1.9" />
        </>
      )}
      {name === 'build' && (
        <>
          <path d="M14.8 5.2l4 4-2.3 2.3-4-4z" />
          <path d="M12.5 7.5L5.2 14.8c-.9.9-.9 2.2 0 3.1s2.2.9 3.1 0l7.3-7.3" />
          <path d="M6.6 15.8l1.6 1.6" />
        </>
      )}
      {name === 'crate' && (
        <>
          <path d="M4 8.2L12 4l8 4.2v7.6L12 20l-8-4.2z" />
          <path d="M4 8.2l8 4.2 8-4.2" />
          <path d="M12 12.4V20" />
          <path d="M8 6.2l8 4.2" opacity="0.5" />
        </>
      )}
      {name === 'goals' && (
        <>
          <path d="M6 21V4" />
          <path d="M6 5h9.5l-1.7 3.2L15.5 12H6" />
          <path d="M3.8 21h4.8" />
        </>
      )}
      {name === 'gear' && (
        <>
          <circle cx="12" cy="12" r="3" />
          <path d="M12 3.2v2.2M12 18.6v2.2M3.2 12h2.2M18.6 12h2.2M5.8 5.8l1.6 1.6M16.6 16.6l1.6 1.6M18.2 5.8l-1.6 1.6M7.4 16.6l-1.6 1.6" />
        </>
      )}
      {name === 'close' && <path d="M6 6l12 12M18 6L6 18" />}
      {name === 'lock' && (
        <>
          <rect x="5.2" y="10.4" width="13.6" height="9.6" rx="2.2" />
          <path d="M8.2 10.4V8a3.8 3.8 0 017.6 0v2.4" />
          <path d="M12 14.6v2.2" />
        </>
      )}
      {name === 'check' && <path d="M4.8 12.6l4.5 4.5L19.2 6.8" />}
      {name === 'harvest' && (
        <>
          <path d="M12 21V8" />
          <path d="M12 10c-2.8 0-4.6-1.8-4.6-4.6C10.2 5.4 12 7.2 12 10z" />
          <path d="M12 13.2c2.8 0 4.6-1.8 4.6-4.6-2.8 0-4.6 1.8-4.6 4.6z" />
          <path d="M9.3 8.8l-2.4-2.2M14.7 12l2.4-2.2M8.2 22h7.6" />
        </>
      )}
      {name === 'move' && (
        <>
          <path d="M12 3v18M3 12h18" />
          <path d="M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3" />
        </>
      )}
      {name === 'trash' && (
        <>
          <path d="M4.5 7h15" />
          <path d="M9.2 7V4.7h5.6V7" />
          <path d="M6.5 7l.8 12.2h9.4L17.5 7" />
          <path d="M10 10.8v5.2M14 10.8v5.2" />
        </>
      )}
      {name === 'save' && (
        <>
          <path d="M5 4h11l3 3v13H5z" />
          <path d="M8 4v5h7V4" />
          <rect x="8" y="13" width="8" height="7" />
        </>
      )}
      {name === 'sprout' && (
        <>
          <path d="M12 21V9" />
          <path d="M12 12c-2.8 0-4.8-1.8-4.8-4.6C10 7.4 12 9.2 12 12z" />
          <path d="M12 15c2.8 0 4.8-1.8 4.8-4.6C14 10.4 12 12.2 12 15z" />
          <path d="M8 21h8" />
        </>
      )}
      {name === 'corn' && (
        <>
          <path d="M12 4.4c2.6 1.5 3.7 5.1 3.7 8.4 0 2.6-1.3 4.7-3.7 5.7-2.4-1-3.7-3.1-3.7-5.7 0-3.3 1.1-6.9 3.7-8.4z" />
          <path d="M10.6 8.3h2.8M10 11.3h4M10.2 14.3h3.6" opacity="0.65" />
          <path d="M8.5 12.2c-1.8-.4-2.9-1.5-3.4-3.2 1.9.1 3.1 1 3.8 2.6M15.5 12.2c1.8-.4 2.9-1.5 3.4-3.2-1.9.1-3.1 1-3.8 2.6" />
          <path d="M12 18.5V21" />
        </>
      )}
      {name === 'wheat' && (
        <>
          <path d="M12 21V6" />
          <path d="M12 7.6c-2.2 0-3.4-1.1-3.6-3 2.1 0 3.3 1 3.6 3zM12 7.6c2.2 0 3.4-1.1 3.6-3-2.1 0-3.3 1-3.6 3z" />
          <path d="M12 11.8c-2.2 0-3.4-1.1-3.6-3 2.1 0 3.3 1 3.6 3zM12 11.8c2.2 0 3.4-1.1 3.6-3-2.1 0-3.3 1-3.6 3z" />
          <path d="M12 16c-2.2 0-3.4-1.1-3.6-3 2.1 0 3.3 1 3.6 3zM12 16c2.2 0 3.4-1.1 3.6-3-2.1 0-3.3 1-3.6 3z" />
        </>
      )}
      {name === 'egg' && (
        <>
          <path d="M12 3.2c3.6 0 6.4 5.9 6.4 10.3 0 4.2-2.7 7.2-6.4 7.2s-6.4-3-6.4-7.2C5.6 9.1 8.4 3.2 12 3.2z" />
          <path d="M9.2 9.4c.5-1.8 1.4-3 2.4-3.6" opacity="0.55" />
          <path d="M16.4 13.4c0 1.7-.5 3.2-1.5 4.3" opacity="0.45" />
        </>
      )}
      {name === 'feed' && (
        <>
          <path d="M7.2 8.4h9.6l1.3 11.2H5.9z" />
          <path d="M9.2 8.4L8.4 5.2h7.2l-.8 3.2" />
          <path d="M8.6 12.2h6.8M8.4 15.2h7.2" opacity="0.55" />
          <circle cx="10.4" cy="4.2" r="0.8" fill="currentColor" stroke="none" />
          <circle cx="13.6" cy="4.4" r="0.8" fill="currentColor" stroke="none" />
        </>
      )}
      {name === 'heart' && (
        <path d="M12 20.2S3.8 15 3.8 9.3a4.4 4.4 0 018.2-2.6 4.4 4.4 0 018.2 2.6c0 5.7-8.2 10.9-8.2 10.9z" />
      )}
      {name === 'factory' && (
        <>
          <path d="M3.6 20V10l5.2 2.9V9.3l5.2 2.9V6.2h3.4L20 10.4V20z" />
          <path d="M7.2 20v-3.4M11.4 20v-3.4M15.6 20v-3.4" opacity="0.6" />
          <path d="M14.2 6.2V3.6h2.2" />
          <path d="M4.8 20h15.2" />
        </>
      )}
      {name === 'sun' && (
        <>
          <circle cx="12" cy="12" r="4.2" />
          <path d="M12 2.8v2.4M12 18.8v2.4M2.8 12h2.4M18.8 12h2.4M5.5 5.5l1.7 1.7M16.8 16.8l1.7 1.7M18.5 5.5l-1.7 1.7M7.2 16.8l-1.7 1.7" />
        </>
      )}
      {name === 'moon' && <path d="M20 15.2A8.4 8.4 0 118.8 4a6.8 6.8 0 0011.2 11.2z" />}
      {name === 'info' && (
        <>
          <circle cx="12" cy="12" r="8.8" />
          <path d="M12 11v5.2" />
          <circle cx="12" cy="7.7" r="0.8" fill="currentColor" stroke="none" />
        </>
      )}
      {name === 'barn' && (
        <>
          <path d="M3.6 20V9.4L12 4l8.4 5.4V20z" />
          <path d="M3.6 9.4L12 14l8.4-4.6" />
          <path d="M12 14v6" />
          <path d="M9.4 20v-3.6h5.2V20" opacity="0.8" />
        </>
      )}
      {name === 'warehouse' && (
        <>
          <path d="M4 20V8.2L12 4l8 4.2V20z" />
          <path d="M7 20v-7.2h10V20" />
          <path d="M8.6 13l6.8 3.6M15.4 13l-6.8 3.6" opacity="0.8" />
        </>
      )}
      {name === 'clock' && (
        <>
          <circle cx="12" cy="12" r="8.6" />
          <path d="M12 7.2V12l3.2 1.9" />
        </>
      )}
      {name === 'target' && (
        <>
          <circle cx="12" cy="12" r="8.2" />
          <circle cx="12" cy="12" r="4.2" />
          <path d="M12 2.6v3M12 18.4v3M2.6 12h3M18.4 12h3" />
        </>
      )}
      {name === 'leaf' && (
        <>
          <path d="M19.6 4.4C11 4.4 5 8.2 5 14.2c0 2.8 1.8 4.6 4.4 4.6 6.1 0 9.1-6.2 10.2-14.4z" />
          <path d="M5.4 20.2c2.5-4.2 6.2-7.4 10.8-9.8" />
        </>
      )}
      {name === 'sparkle' && (
        <>
          <path d="M12 3l1.7 5.1L19 9.8l-5.3 1.7L12 16.6l-1.7-5.1L5 9.8l5.3-1.7z" />
          <path d="M18.8 15.2l.6 1.8 1.8.6-1.8.6-.6 1.8-.6-1.8-1.8-.6 1.8-.6z" opacity="0.75" />
        </>
      )}
      {name === 'chevronRight' && <path d="M9 5.2l6.8 6.8L9 18.8" />}
      {name === 'home' && (
        <>
          <path d="M3.8 11.2L12 4l8.2 7.2" />
          <path d="M5.6 10v10h12.8V10" />
          <path d="M10 20v-5h4v5" />
        </>
      )}
      {name === 'field' && (
        <>
          <path d="M3 8.2L12 4l9 4.2-9 4.2z" />
          <path d="M3 8.2v7.2L12 20l9-4.6V8.2" opacity="0.65" />
          <path d="M3 10.8l9 4.2 9-4.2M3 13.4l9 4.2 9-4.2" opacity="0.55" />
        </>
      )}
    </svg>
  );
}
