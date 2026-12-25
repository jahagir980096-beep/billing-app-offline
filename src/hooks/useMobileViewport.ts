import { useEffect, useState } from 'react';

export const MOBILE_MAX_WIDTH_PX = 767;
export const TABLET_MAX_WIDTH_PX = 1023;
export const MOBILE_MEDIA_QUERY = `(max-width: ${MOBILE_MAX_WIDTH_PX}px)`;

export type ViewportTier = 'mobile' | 'tablet' | 'desktop';

export function resolveViewportTier(width: number): ViewportTier {
  if (width <= MOBILE_MAX_WIDTH_PX) return 'mobile';
  if (width <= TABLET_MAX_WIDTH_PX) return 'tablet';
  return 'desktop';
}

function readIsMobileViewport(): boolean {
  if (typeof window === 'undefined') return false;
  if (typeof window.matchMedia === 'function') {
    return window.matchMedia(MOBILE_MEDIA_QUERY).matches;
  }
  return window.innerWidth <= MOBILE_MAX_WIDTH_PX;
}

/**
 * Dedicated responsive viewport hook for MY ERP SHOP.
 * - Mobile: 320px – 767px (renders dedicated native-like Mobile App UI)
 * - Tablet: 768px – 1023px (preserves existing tablet/desktop layout)
 * - Desktop: >= 1024px (100% untouched Desktop ERP layout)
 */
export function useMobileViewport(): {
  isMobileViewport: boolean;
  viewportTier: ViewportTier;
} {
  const [isMobileViewport, setIsMobileViewport] = useState<boolean>(readIsMobileViewport);
  const [viewportTier, setViewportTier] = useState<ViewportTier>(() =>
    typeof window === 'undefined' ? 'desktop' : resolveViewportTier(window.innerWidth)
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const update = () => {
      const mobile = readIsMobileViewport();
      setIsMobileViewport(mobile);
      setViewportTier(resolveViewportTier(window.innerWidth));
    };

    const mql = typeof window.matchMedia === 'function' ? window.matchMedia(MOBILE_MEDIA_QUERY) : null;
    if (mql) {
      if (typeof mql.addEventListener === 'function') {
        mql.addEventListener('change', update);
      } else if (typeof mql.addListener === 'function') {
        mql.addListener(update);
      }
    }
    window.addEventListener('resize', update, { passive: true });
    update();

    return () => {
      if (mql) {
        if (typeof mql.removeEventListener === 'function') {
          mql.removeEventListener('change', update);
        } else if (typeof mql.removeListener === 'function') {
          mql.removeListener(update);
        }
      }
      window.removeEventListener('resize', update);
    };
  }, []);

  return { isMobileViewport, viewportTier };
}
