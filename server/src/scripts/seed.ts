import '../config/env.js';
import { SEED_INCIDENTS } from '../data/seedIncidents.js';
import { hindsightService } from '../services/hindsight.js';

async function main() {
  console.log('[Seed] Checking Hindsight health...');
  const health = await hindsightService.checkHealth();
  console.log(`[Seed] Hindsight mode=${health.mode}, reachable=${health.reachable}, bank=${health.bankId}`);

  console.log(`[Seed] Retaining ${SEED_INCIDENTS.length} realistic production incidents...`);
  const result = await hindsightService.retainSeedBatch(
    SEED_INCIDENTS.map((inc) => ({ ...inc })),
    { async: false }
  );
  console.log(
    `[Seed] Done: ${result.syncedCount}/${result.total} synced to Hindsight (${result.mode}). Errors: ${result.errors.length}`
  );
  if (result.errors.length > 0) {
    console.warn('[Seed] Warnings:', result.errors);
  }

  console.log('[Seed] Running Hindsight reflect() to synthesize initial Team Knowledge...');
  const knowledge = await hindsightService.reflectTeamKnowledge(true);
  console.log(
    `[Seed] Team Knowledge ready (source=${knowledge.source}, runbooks=${knowledge.runbooks.length}, patterns=${knowledge.recurringPatterns.length})`
  );
}

main().catch((err) => {
  console.error('[Seed] Fatal error:', err);
  process.exit(1);
});
