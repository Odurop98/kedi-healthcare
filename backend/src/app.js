import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import { config } from './config.js';
import { AppError } from './lib/errors.js';
import { uploadsDir } from './lib/images.js';
import { generalLimit } from './middleware/limits.js';
import { publicRoutes } from './routes/public.js';
import { accountRoutes } from './routes/account.js';
import { adminRoutes } from './routes/admin.js';
import { webhookRoutes } from './routes/webhooks.js';
import { cmsRoutes } from './routes/cms.js';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxy);
  app.use(helmet({ contentSecurityPolicy: { directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } }, crossOriginResourcePolicy: { policy: 'cross-origin' } }));
  // Webhooks come first: they need the raw body for the signature and are not limited per visitor.
  app.use('/api/webhooks', webhookRoutes);
  app.use(cors({ origin: config.corsOrigins, methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'], allowedHeaders: ['Authorization', 'Content-Type', 'X-Order-Token'], exposedHeaders: ['Content-Disposition'], maxAge: 600 }));
  app.use(generalLimit);
  app.use(express.json({ limit: '200kb' }));
  if (!config.production) app.use('/uploads', express.static(uploadsDir.pathname, { dotfiles: 'deny', index: false }));

  app.get('/', (_req, res) => res.json({ name: 'KEDI Healthcare Ghana API', health: '/api/health' }));
  app.use('/api/cms', cmsRoutes);
  app.use('/api/account', accountRoutes);
  app.use('/api/admin', adminRoutes);
  app.use('/api', publicRoutes);
  app.use((_req, _res, next) => next(new AppError(404, 'not_found', 'There is nothing at this address.')));

  app.use((err, req, res, _next) => {
    if (err.type === 'entity.parse.failed') err = new AppError(400, 'bad_json', 'The request could not be read.');
    if (err.type === 'entity.too.large') err = new AppError(413, 'too_large', 'The request is too large.');
    if (err.name === 'MulterError') err = new AppError(400, 'bad_upload', err.code === 'LIMIT_FILE_SIZE' ? 'Each picture must be 5 MB or smaller.' : 'Too many files at once.');
    if (!(err instanceof AppError)) {
      console.error(`${req.method} ${req.path} failed:`, err);
      err = new AppError(500, 'server_error', 'Something went wrong on our side. Please try again.');
    }
    res.status(err.status).json({ error: { code: err.code, message: err.message, ...err.details } });
  });
  return app;
}
