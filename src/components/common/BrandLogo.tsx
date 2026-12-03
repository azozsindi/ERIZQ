import React, { useState } from 'react';

const FALLBACK_CDN_LOGO =
  'https://cdn.salla.sa/cdn-cgi/image/fit=scale-down,width=400,height=400,onerror=redirect,format=auto/ydDWPq/22qSW3WyUW9SjxPMYxPERDQSpJg5LephWwcf4Lmp.png';

interface BrandLogoProps {
  className?: string;
  compact?: boolean;
}

/**
 * Official EMAD RIZQ (عماد رزق) brand emblem.
 * Uses local /logo.png first with CDN fallback and screen-blend rendering on Obsidian surfaces
 * so the champagne ivory monogram floats seamlessly with zero bounding box.
 */
export function BrandLogo({ className = 'h-12 w-auto', compact = false }: BrandLogoProps) {
  const [src, setSrc] = useState('/logo.png');
  const [failed, setFailed] = useState(false);

  if (failed) {
    return (
      <div
        className={`flex items-center justify-center rounded-lg border border-[#C6B697]/45 bg-[#1B1917] px-2.5 py-1.5 font-serif text-sm font-bold tracking-widest text-[#EAE6DF] ${className}`}
      >
        {compact ? 'ER' : 'EMAD RIZQ'}
      </div>
    );
  }

  return (
    <img
      src={src}
      alt="EMAD RIZQ — عماد رزق"
      referrerPolicy="no-referrer"
      onError={() => {
        if (src === '/logo.png') {
          setSrc(FALLBACK_CDN_LOGO);
        } else {
          setFailed(true);
        }
      }}
      className={`select-none object-contain mix-blend-screen ${className}`}
    />
  );
}
