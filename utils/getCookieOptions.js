const isProd = process.env.NODE_ENV === 'production';

/**
 * If PROD_API_AND_APP_SHARE_SITE=true and COOKIE_DOMAIN=.yourdomain.com
 *  -> app.example.com + api.example.com (same site)
 * Else (different domains)
 *  -> force cross-site mode (None + Secure)
 */
exports.getCookieOptions = () =>
  // dev (proxied) OR prod with different unrelated domains
  ({
    httpOnly: true,
    path: '/',
    sameSite: isProd ? 'none' : 'lax', // dev:lax (proxy), prod:none (cross-site)
    secure: !!isProd, // prod must be HTTPS when SameSite=None
    // no domain in different-domain scenario
  });
