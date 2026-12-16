const env = process.env;
const list = (v) => (v || '').split(',').map((s) => s.trim().replace(/\/$/, '')).filter(Boolean);
const production = env.NODE_ENV === 'production';

export const config = {
  production,
  port: Number(env.PORT || 4000),
  databaseUrl: env.DATABASE_URL || '',
  databaseSsl: env.DATABASE_SSL || 'off', // off, verify or no-verify
  siteUrl: (env.SITE_URL || 'http://localhost:8080').replace(/\/$/, ''),
  apiUrl: (env.API_URL || `http://localhost:${env.PORT || 4000}`).replace(/\/$/, ''),
  corsOrigins: list(env.CORS_ORIGINS || env.SITE_URL || 'http://localhost:8080').map((u) => new URL(u).origin),
  trustProxy: Number(env.TRUST_PROXY || (production ? 1 : 0)),
  disableRateLimit: !production && env.DISABLE_RATE_LIMIT === 'true',
  paystack: {
    secretKey: env.PAYSTACK_SECRET_KEY || '',
    mode: env.PAYSTACK_MODE === 'live' ? 'live' : 'test',
    liveConfirmed: env.PAYSTACK_LIVE_CONFIRMED === 'yes',
    // Only tests may point at a stand-in server. Production always talks to Paystack.
    baseUrl: production ? 'https://api.paystack.co' : env.PAYSTACK_BASE_URL || 'https://api.paystack.co',
  },
  hubtel: {
    clientId: env.HUBTEL_CLIENT_ID || '',
    clientSecret: env.HUBTEL_CLIENT_SECRET || '',
    merchantAccount: env.HUBTEL_MERCHANT_ACCOUNT || '',
    baseUrl: production ? 'https://payproxyapi.hubtel.com' : env.HUBTEL_BASE_URL || 'https://payproxyapi.hubtel.com',
    statusUrl: production ? 'https://api-txnstatus.hubtel.com' : env.HUBTEL_STATUS_URL || 'https://api-txnstatus.hubtel.com',
  },
  cloudinary: {
    cloudName: env.CLOUDINARY_CLOUD_NAME || '',
    apiKey: env.CLOUDINARY_API_KEY || '',
    apiSecret: env.CLOUDINARY_API_SECRET || '',
    folder: env.CLOUDINARY_FOLDER || 'kedi-healthcare-ghana',
  },
  mail: {
    from: env.MAIL_FROM || '',
    resendKey: env.RESEND_API_KEY || '',
    smtpUrl: env.SMTP_URL || '',
  },
  github: { clientId: env.GITHUB_CLIENT_ID || '', clientSecret: env.GITHUB_CLIENT_SECRET || '', scope: env.GITHUB_OAUTH_SCOPE || 'repo,user' },
  bootstrapAdmin: { email: env.ADMIN_EMAIL || '', password: env.ADMIN_PASSWORD || '', name: env.ADMIN_NAME || 'Shop owner' },
};

/** Returns a list of problems that must stop the server from starting. */
export function configErrors() {
  const out = [];
  if (!config.databaseUrl) out.push('DATABASE_URL is missing.');
  const { secretKey, mode, liveConfirmed } = config.paystack;
  if (secretKey) {
    if (!secretKey.startsWith(`sk_${mode}_`)) out.push(`PAYSTACK_MODE is "${mode}" but PAYSTACK_SECRET_KEY is not an sk_${mode}_ key.`);
    if (mode === 'live' && !liveConfirmed) out.push('Live payments need PAYSTACK_LIVE_CONFIRMED=yes. Set it only when the merchant has approved going live.');
  }
  if (config.production) {
    for (const [k, v] of [['SITE_URL', config.siteUrl], ['API_URL', config.apiUrl], ...config.corsOrigins.map((o) => ['CORS_ORIGINS', o])])
      if (!v.startsWith('https://')) out.push(`${k} must start with https:// in production (got ${v}).`);
  }
  return out;
}
