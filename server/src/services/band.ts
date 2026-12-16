import crypto from 'node:crypto';
import { env } from '../config/env.js';
import type { BandDispatch, Severity } from '../types/incident.js';
import { LocalStore, defaultStore } from './store.js';

export type BandStatus = {
  configured: boolean;
  mode: 'preview';
  verified: false;
  baseUrl: string;
  roomId: string;
  mcpConfigSnippet: {
    mcpServers: {
      band: {
        command: string;
        args: string[];
        env: Record<string, string>;
      };
    };
  };
  setupSteps: string[];
};

export class BandIntegrationService {
  private store: LocalStore;

  constructor(store: LocalStore = defaultStore) {
    this.store = store;
  }

  getStatus(): BandStatus {
    const configured = Boolean(env.bandApiKey && env.bandRoomId);
    return {
      configured,
      mode: 'preview',
      verified: false,
      baseUrl: env.bandBaseUrl,
      roomId: env.bandRoomId || 'sre-war-room-demo',
      mcpConfigSnippet: {
        mcpServers: {
          band: {
            command: 'uvx',
            args: ['band-mcp'],
            env: {
              BAND_API_KEY: 'band_a_your_api_key_here',
              BAND_BASE_URL: env.bandBaseUrl,
            },
          },
        },
      },
      setupSteps: [
        'Open Band Desktop (https://www.band.ai) and sign in to your workspace.',
        'Create or open an SRE War Room and copy its chat/room UUID.',
        'Generate an Agent API Key (band_a_...) from Band Settings -> API Keys.',
        'Add BAND_API_KEY and BAND_ROOM_ID to .env and restart OnCall Memory.',
        'Note: Live Band API delivery has not been verified without credentials; this integration runs in preview mode by default.',
      ],
    };
  }

  async dispatchToWarRoom(input: {
    service: string;
    severity: Severity;
    title: string;
    rootCause: string;
    recommendedStep?: string;
    confidenceScore?: number;
    estimatedMttrMinutes?: number;
  }): Promise<BandDispatch> {
    const roomId = env.bandRoomId || 'sre-war-room-demo';
    const message = [
      `[${input.severity}] OnCall Memory Escalation — ${input.service}: ${input.title}`,
      `Likely Root Cause (${input.confidenceScore ?? 50}% confidence, est. MTTR ${input.estimatedMttrMinutes ?? 15}m): ${input.rootCause}`,
      input.recommendedStep ? `Top Proven Fix: ${input.recommendedStep}` : '',
      `@repo-fixer Please inspect ${input.service} in Band Desktop and prepare a rollback/hotfix diff.`,
    ]
      .filter(Boolean)
      .join('\n');

    const configured = Boolean(env.bandApiKey && env.bandRoomId);
    let status: BandDispatch['status'] = configured ? 'sent' : 'simulated';
    let detail: string | undefined;

    if (configured) {
      try {
        // Documented Band Agent REST endpoint & X-API-Key header
        const res = await fetch(`${env.bandBaseUrl}/api/v1/agent/chats/${roomId}/messages`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-API-Key': env.bandApiKey,
          },
          body: JSON.stringify({
            content: message,
            metadata: {
              source: 'oncall-memory',
              service: input.service,
              severity: input.severity,
            },
          }),
          signal: AbortSignal.timeout(8000),
        });
        if (!res.ok) {
          status = 'error';
          detail = `Band API returned HTTP ${res.status} (preview integration)`;
        } else {
          detail = 'Dispatched to Band Desktop War Room via POST /api/v1/agent/chats/{chat_id}/messages';
        }
      } catch (err) {
        status = 'error';
        detail = err instanceof Error ? err.message : 'Network error reaching Band API';
      }
    } else {
      detail =
        'Preview mode (add BAND_API_KEY & BAND_ROOM_ID in .env to enable HTTP dispatch)';
    }

    const record: BandDispatch = {
      id: `band-${crypto.randomUUID().slice(0, 8)}`,
      timestamp: new Date().toISOString(),
      service: input.service,
      severity: input.severity,
      title: input.title,
      message,
      roomId,
      mode: 'band-preview',
      status,
      detail,
    };

    this.store.addBandDispatch(record);
    return record;
  }
}

export const bandService = new BandIntegrationService();
