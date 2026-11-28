/**
 * Resolves the canonical site URL safely across development and production environments.
 * Prevents silent localhost:3000 leakage into production SEO metadata.
 */
export function getSiteUrl(): string {
  const configured = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (configured) {
    // Strip trailing slash if present
    return configured.replace(/\/+$/, '');
  }

  if (process.env.NODE_ENV === 'production') {
    const vercelProd = process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim();
    if (vercelProd) {
      return `https://${vercelProd.replace(/^https?:\/\//, '').replace(/\/+$/, '')}`;
    }
    return 'https://seedlens.is-cool.dev';
  }

  // Safe local development fallback
  return 'http://localhost:3000';
}

/**
 * Constructs a full absolute URL for a path, or returns a relative path if no domain is configured.
 */
export function getAbsoluteUrl(path: string = '/'): string {
  const base = getSiteUrl();
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  if (!base) return cleanPath;
  return `${base}${cleanPath}`;
}
