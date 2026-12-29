import React from 'react';

/**
 * Official Billing App Software Brand Logo Assets.
 *
 * STRICT SEPARATION GUARANTEE:
 * - These constants represent ONLY the official Billing App software brand identity.
 * - They must NEVER be overwritten by a Company Logo (erpStore.settings.logoUrl) or
 *   Branch Logo (branch.logoUrl).
 * - They must NEVER be used as a fallback or replacement for a Company/Branch logo
 *   on customer invoices, receipts, warranty sheets, or branch documents.
 */
import { APP_BRAND_NAME } from '../config/offlineAppConfig';

export const OFFICIAL_SOFTWARE_LOGO_URL = '/brand/billing-app-logo.png';
export const OFFICIAL_SOFTWARE_ICON_URL = '/brand/billing-app-icon-192.png';
export const OFFICIAL_SOFTWARE_NAME = APP_BRAND_NAME;
export const OFFICIAL_SOFTWARE_AUTHOR = 'by Jahagir';

interface SoftwareBrandLogoProps {
  /** 'xs' (20px), 'sm' (32-36px header), 'md' (44px login topbar), 'lg' (84px login card), 'xl' (120-128px About Software) */
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
  alt?: string;
}

const SIZE_CLASSES: Record<NonNullable<SoftwareBrandLogoProps['size']>, string> = {
  xs: 'w-5 h-5 rounded-md',
  sm: 'w-8 h-8 lg:w-9 lg:h-9 rounded-xl',
  md: 'w-11 h-11 rounded-xl',
  lg: 'w-20 h-20 sm:w-24 sm:h-24 rounded-2xl',
  xl: 'w-28 h-28 sm:w-32 sm:h-32 rounded-3xl',
};

export const SoftwareBrandLogo: React.FC<SoftwareBrandLogoProps> = ({
  size = 'sm',
  className = '',
  alt = 'Billing App Official Logo',
}) => {
  const src = size === 'xs' ? OFFICIAL_SOFTWARE_ICON_URL : OFFICIAL_SOFTWARE_LOGO_URL;
  return (
    <img
      src={src}
      alt={alt}
      draggable={false}
      className={`${SIZE_CLASSES[size]} object-contain shrink-0 select-none ${className}`.trim()}
    />
  );
};
