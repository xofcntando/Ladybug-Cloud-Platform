/**
 * Cookie security mode.
 *
 * A `Secure` cookie is only ever sent back over HTTPS. Forcing it on while the app is
 * reached over plain HTTP (the panel's raw IP:port, a LAN address, a curl smoke test,
 * a health checker) breaks every sign-in in a way that looks like a wrong password:
 * the login returns 200, the client drops the cookie, and every following request is
 * "Not authenticated". That is exactly what happened on the X Systems panel
 * deployment, where NODE_ENV=production + COOKIE_SECURE=true made the whole console
 * unusable over http://195.123.189.239:25589.
 *
 *   COOKIE_SECURE=auto   (default) Secure only when the request itself is HTTPS
 *   COOKIE_SECURE=true   always Secure (every visitor is behind TLS)
 *   COOKIE_SECURE=false  never Secure (plain HTTP only)
 *
 * Behind a reverse proxy the scheme arrives in X-Forwarded-Proto, which express only
 * trusts because app.js sets `trust proxy`.
 */
const MODE = String(process.env.COOKIE_SECURE || 'auto').toLowerCase().trim();

function mode() {
  if (MODE === 'true' || MODE === 'always' || MODE === '1' || MODE === 'yes') return 'always';
  if (MODE === 'false' || MODE === 'never' || MODE === '0' || MODE === 'no') return 'never';
  return 'auto';
}

function forwardedProto(req) {
  const raw = req && req.headers && req.headers['x-forwarded-proto'];
  return String(Array.isArray(raw) ? raw[0] : raw || '').split(',')[0].trim().toLowerCase();
}

/** Should this request's cookie carry the Secure attribute? */
function isSecureRequest(req) {
  const m = mode();
  if (m === 'always') return true;
  if (m === 'never') return false;
  if (!req) return false;
  if (req.secure) return true;
  return forwardedProto(req) === 'https';
}

module.exports = { mode, isSecureRequest, forwardedProto };
