import crypto from 'node:crypto';
import { env } from '../config/env.js';
import type { BandDispatch, Severity } from '../types/incident.js';
import { LocalStore, defaultStore } from './store.js';

export type BandStatus = {
  configured: boolean;
  mode: 'band-live' | 'band-preview';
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
      mode: configured ? 'band-live' : 'band-preview',
      baseUrl: env.bandBaseUrl,
      roomId: env.bandRoomId || 'sre-war-room-demo',
      mcpConfigSnippet: {
        mcpServers: {
          band: {
            command: 'uvx',
            args: ['band-mcp', '--room-id', env.bandRoomId || '<YOUR_BAND_ROOM_ID>'],
            env: {
              BAND_API_KEY: '<YOUR_BAND_AGENT_OR_USER_KEY>',
              BAND_BASE_URL: env.bandBaseUrl,
            },
          },
        },
      },
      setupSteps: [
        'Open Band Desktop (https://www.band.ai) and sign in to your workspace.',
        'Create or open an SRE War Room (e.g., #prod-oncall-war-room) and copy its Room ID.',
        'Generate an Agent API Key (band_a_...) from Band Settings -> API Keys.',
        'Add BAND_API_KEY and BAND_ROOM_ID to .env and restart OnCall Memory.',
        'Optional: Connect your local coding agent (Claude Code / Cursor / Codex) inside Band Desktop so @oncall-fixer can draft hotfix PRs when OnCall Memory escalates an incident.',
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
      `Likely Root Cause (${input.confidenceScore ?? 85}% confidence, est. MTTR ${input.estimatedMttrMinutes ?? 10}m): ${input.rootCause}`,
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
        const res = await fetch(`${env.bandBaseUrl}/api/v1/agent/chats/${roomId}/events`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${env.bandApiKey}`,
          },
          body: JSON.stringify({
            event_type: 'message',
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
          detail = `Band API returned HTTP ${res.status}`;
        } else {
          detail = 'Dispatched to Band Desktop War Room via Agent API';
        }
      } catch (err) {
        status = 'error';
        detail = err instanceof Error ? err.message : 'Network error reaching Band API';
      }
    } else {
      detail =
        'Band Desktop preview mode (add BAND_API_KEY & BAND_ROOM_ID in .env for live room delivery)';
    }

    const record: BandDispatch = {
      id: `band-${crypto.randomUUID().slice(0, 8)}`,
      timestamp: new Date().toISOString(),
      service: input.service,
      severity: input.severity,
      title: input.title,
      message,
      roomId,
      mode: configured ? 'band-live' : 'band-preview',
      status,
      detail,
    };

    this.store.addBandDispatch(record);
    return record;
  }
}

export const bandService = new BandIntegrationService();
