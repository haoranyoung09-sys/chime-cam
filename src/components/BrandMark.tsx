interface BrandMarkProps {
  className?: string;
}

/**
 * ChimeCam app mark rendered from the canonical icon PNG asset
 * so in-app branding, favicon, and iOS home screen stay 100% consistent.
 */
export function BrandMark({ className = 'w-8 h-8 rounded-lg' }: BrandMarkProps) {
  return (
    <img
      src={`${import.meta.env.BASE_URL}icon-192.png`}
      alt=""
      aria-hidden="true"
      className={`object-cover bg-white ring-1 ring-black/[0.06] dark:ring-white/[0.12] ${className}`}
    />
  );
}
