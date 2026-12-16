import { createApp } from './_app.mjs';

const app = createApp();

export default function handler(req, res) {
  const parsed = new URL(req.url || '/', 'http://localhost');
  const forwardedPath = parsed.searchParams.get('__path');
  if (forwardedPath) {
    parsed.searchParams.delete('__path');
    const qs = parsed.searchParams.toString();
    req.url = qs ? `${forwardedPath}?${qs}` : forwardedPath;
  }
  return app(req, res);
}
