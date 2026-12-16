import { env } from './config/env.js';
import { createApp } from './app.js';

const app = createApp();

app.listen(env.port, () => {
  console.log(`[OnCall Memory] Server listening on http://localhost:${env.port}`);
  console.log(`[OnCall Memory] Hindsight URL: ${env.hindsightUrl} (bank: ${env.hindsightBankId})`);
  console.log(`[OnCall Memory] Groq Model: ${env.groqModel} (fallback: ${env.groqFallbackModel})`);
});
