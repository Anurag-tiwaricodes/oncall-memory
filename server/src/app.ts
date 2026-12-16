import cors from 'cors';
import express from 'express';
import { env } from './config/env.js';
import { createApiRouter } from './routes/api.js';

export function createApp(apiRouter = createApiRouter()) {
  const app = express();

  // Required behind Vercel / reverse proxies so express-rate-limit uses real client IP
  app.set('trust proxy', 1);

  app.use(
    cors({
      origin: [env.clientUrl, 'http://localhost:5173', 'http://127.0.0.1:5173'],
      credentials: true,
    })
  );
  app.use(express.json({ limit: '1mb' }));

  app.use('/api', apiRouter);

  app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    const message = err instanceof Error ? err.message : 'Unexpected server error';
    res.status(500).json({ error: message });
  });

  return app;
}
