/**
 * The site's public address, for absolute links in metadata, the sitemap and share previews.
 * Set NEXT_PUBLIC_SITE_URL for a custom domain; on Vercel it falls back to the production domain.
 */
export const SITE_URL = (
  process.env.NEXT_PUBLIC_SITE_URL ||
  (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "http://localhost:3000")
).replace(/\/$/, "");
