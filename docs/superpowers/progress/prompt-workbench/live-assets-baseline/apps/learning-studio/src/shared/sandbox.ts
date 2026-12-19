/**
 * Hard-sandbox CSP shared by every static-content viewer route (legacy and
 * published): no scripts, no forms, no same-origin access, no top navigation —
 * pages are previewed as static content only and can never write progress.
 */
export const SANDBOX_CSP =
  "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:";
