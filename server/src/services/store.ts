import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { BandDispatch, StoredIncident, StoredMemoryMeta, TeamKnowledge } from '../types/incident.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const localDataFile = path.resolve(__dirname, '../../data/store.json');
const cwdDataFile = path.resolve(process.cwd(), 'server/data/store.json');
const bundledSeedFile = fs.existsSync(cwdDataFile) ? cwdDataFile : localDataFile;

export type StoreData = {
  incidents: StoredIncident[];
  memories: StoredMemoryMeta[];
  knowledge: TeamKnowledge | null;
  bandDispatches: BandDispatch[];
};

function emptyStore(): StoreData {
  return {
    incidents: [],
    memories: [],
    knowledge: null,
    bandDispatches: [],
  };
}

export class LocalStore {
  private filePath: string;
  private seedPath: string | null;
  private data: StoreData;

  constructor(customFilePath?: string) {
    const defaultFile = bundledSeedFile;
    // Only seed from bundled store.json for the default runtime (e.g. Vercel /tmp cold start)
    this.seedPath = !customFilePath ? defaultFile : null;
    if (!customFilePath && process.env.VERCEL) {
      this.filePath = '/tmp/oncall-memory-store.json';
    } else {
      this.filePath = customFilePath || defaultFile;
    }
    this.data = this.load();
  }

  private load(): StoreData {
    try {
      const candidatePath = fs.existsSync(this.filePath)
        ? this.filePath
        : this.seedPath && fs.existsSync(this.seedPath)
          ? this.seedPath
          : null;
      if (candidatePath) {
        const raw = fs.readFileSync(candidatePath, 'utf8');
        const parsed = JSON.parse(raw) as Partial<StoreData>;
        return {
          incidents: Array.isArray(parsed.incidents) ? parsed.incidents : [],
          memories: Array.isArray(parsed.memories) ? parsed.memories : [],
          knowledge: parsed.knowledge || null,
          bandDispatches: Array.isArray(parsed.bandDispatches) ? parsed.bandDispatches : [],
        };
      }
    } catch {
      // Corrupt store recovers to clean empty store
    }
    return emptyStore();
  }

  private save(): void {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    const tmpPath = `${this.filePath}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(this.data, null, 2), 'utf8');
    fs.renameSync(tmpPath, this.filePath);
  }

  getIncidents(): StoredIncident[] {
    return this.data.incidents;
  }

  getMemories(): StoredMemoryMeta[] {
    return this.data.memories;
  }

  getKnowledge(): TeamKnowledge | null {
    return this.data.knowledge;
  }

  getBandDispatches(): BandDispatch[] {
    return this.data.bandDispatches;
  }

  addIncident(incident: StoredIncident): void {
    const existingIdx = this.data.incidents.findIndex((i) => i.id === incident.id);
    if (existingIdx >= 0) {
      this.data.incidents[existingIdx] = incident;
    } else {
      this.data.incidents.push(incident);
    }
    this.save();
  }

  addMemory(memory: StoredMemoryMeta): void {
    const existingIdx = this.data.memories.findIndex(
      (m) => m.documentId === memory.documentId || m.id === memory.id
    );
    if (existingIdx >= 0) {
      this.data.memories[existingIdx] = memory;
    } else {
      this.data.memories.unshift(memory);
    }
    this.save();
  }

  incrementTimesHelped(idsOrDocs: string[]): void {
    if (!idsOrDocs.length) return;
    const targets = new Set(idsOrDocs);
    let changed = false;
    for (const mem of this.data.memories) {
      if (targets.has(mem.id) || targets.has(mem.documentId) || targets.has(mem.incidentId)) {
        mem.timesHelped += 1;
        changed = true;
      }
    }
    if (changed) this.save();
  }

  setKnowledge(knowledge: TeamKnowledge): void {
    this.data.knowledge = knowledge;
    this.save();
  }

  addBandDispatch(dispatch: BandDispatch): void {
    this.data.bandDispatches.unshift(dispatch);
    if (this.data.bandDispatches.length > 50) {
      this.data.bandDispatches = this.data.bandDispatches.slice(0, 50);
    }
    this.save();
  }

  findDuplicateIncident(rawLog: string, service: string): StoredIncident | undefined {
    const normalized = rawLog.trim().slice(0, 300).toLowerCase();
    if (!normalized) return undefined;
    return this.data.incidents.find(
      (inc) =>
        inc.service.toLowerCase() === service.toLowerCase() &&
        inc.rawLog.trim().slice(0, 300).toLowerCase() === normalized
    );
  }

  reset(): void {
    this.data = emptyStore();
    this.save();
  }
}

export const defaultStore = new LocalStore();
