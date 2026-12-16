import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { EnvHttpProxyAgent, setGlobalDispatcher } from 'undici';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootEnvPath = path.resolve(__dirname, '../../../.env');

// Load .env from the repository root without logging any secret values
dotenv.config({ path: rootEnvPath });

// Ensure Node fetch / HindsightClient honors HTTPS_PROXY if running inside a proxied environment
if (process.env.HTTPS_PROXY || process.env.HTTP_PROXY) {
  try {
    setGlobalDispatcher(new EnvHttpProxyAgent());
  } catch {
    // Ignore if dispatcher cannot be configured
  }
}

export const env = {
  port: Number(process.env.PORT || 4010),
  clientUrl: process.env.CLIENT_URL || 'http://localhost:5173',
  adminToken: process.env.ADMIN_TOKEN || '',
  hindsightUrl: (process.env.HINDSIGHT_URL || 'http://localhost:8888').replace(/\/+$/, ''),
  hindsightApiKey: process.env.HINDSIGHT_API_KEY || '',
  hindsightBankId: process.env.HINDSIGHT_BANK_ID || 'oncall-memory-prod',
  groqApiKey: process.env.GROQ_API_KEY || '',
  groqModel: process.env.GROQ_MODEL || 'openai/gpt-oss-120b',
  groqFallbackModel: process.env.GROQ_FALLBACK_MODEL || 'qwen/qwen3-32b',
  bandBaseUrl: (process.env.BAND_BASE_URL || 'https://app.band.ai').replace(/\/+$/, ''),
  bandApiKey: process.env.BAND_API_KEY || '',
  bandRoomId: process.env.BAND_ROOM_ID || '',
};

export function isHindsightCloud(): boolean {
  return env.hindsightUrl.includes('hindsight.vectorize.io') || env.hindsightUrl.includes('hindsight.ai');
}
