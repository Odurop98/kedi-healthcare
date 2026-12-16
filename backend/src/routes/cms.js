import crypto from 'node:crypto';
import { Router } from 'express';
import { config } from '../config.js';
import { safeEqual, randomToken } from '../lib/security.js';
import { unavailable } from '../lib/errors.js';

/** GitHub sign-in for Decap CMS. The GitHub client secret stays here; only repository collaborators can save. */
export const cmsRoutes = Router();
const { clientId, clientSecret, scope } = config.github;
const sign = (v) => crypto.createHmac('sha256', clientSecret).update(v).digest('base64url');

cmsRoutes.get('/auth', (_req, res) => {
  if (!clientId || !clientSecret) throw unavailable('GitHub sign-in is not set up on the server yet.');
  const value = `${Date.now()}.${randomToken(12)}`, state = `${value}.${sign(value)}`;
  res.cookie('cms_state', state, { httpOnly: true, secure: config.production, sameSite: 'lax', maxAge: 600_000, path: '/api/cms' });
  res.redirect(`https://github.com/login/oauth/authorize?${new URLSearchParams({ client_id: clientId, scope, state, redirect_uri: `${config.apiUrl}/api/cms/callback` })}`);
});
cmsRoutes.get('/callback', async (req, res) => {
  const state = String(req.query.state ?? ''), cookie = /(?:^|;\s*)cms_state=([^;]+)/.exec(req.get('cookie') ?? '')?.[1];
  const [time, rand, mac] = state.split('.');
  let status = 'error', content = { message: 'Sign-in expired. Please try again.' };
  if (cookie && safeEqual(decodeURIComponent(cookie), state) && mac && safeEqual(mac, sign(`${time}.${rand}`)) && Date.now() - Number(time) < 600_000) {
    try {
      const gh = await (await fetch('https://github.com/login/oauth/access_token', { method: 'POST', signal: AbortSignal.timeout(15_000), headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({ client_id: clientId, client_secret: clientSecret, code: String(req.query.code ?? '') }) })).json();
      if (gh.access_token) { status = 'success'; content = { token: gh.access_token, provider: 'github' }; } else content = { message: gh.error_description || 'GitHub refused the sign-in.' };
    } catch { content = { message: 'GitHub could not be reached.' }; }
  }
  const nonce = randomToken(16), js = (v) => JSON.stringify(v).replaceAll('<', '\\u003c');
  res.clearCookie('cms_state', { path: '/api/cms' });
  res.set({ 'Content-Security-Policy': `default-src 'none'; script-src 'nonce-${nonce}'`, 'Cross-Origin-Opener-Policy': 'unsafe-none', 'Cache-Control': 'no-store' });
  // The token is only ever posted to this shop's own website addresses.
  res.send(`<!doctype html><title>Signing in</title><p>You can close this window.</p><script nonce="${nonce}">
const allowed = ${js(config.corsOrigins)}, message = ${js(`authorization:github:${status}:${JSON.stringify(content)}`)};
addEventListener('message', (e) => { if (allowed.includes(e.origin) && e.source === opener) opener.postMessage(message, e.origin); });
for (const o of allowed) opener?.postMessage('authorizing:github', o);
</script>`);
});
