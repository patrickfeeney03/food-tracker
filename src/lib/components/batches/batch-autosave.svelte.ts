import { resolve } from '$app/paths';
import type { BatchSchedule } from '$lib/nutrition/batch-input';
import type { BatchLoggedPortion } from './types';

export type BatchContent = {
  name: string;
  portionCount: number;
  items: { foodId: string | null; amount: string }[];
};

export type SavedBatch = {
  batchId: string;
  updatedAt: string;
  loggedPortions: BatchLoggedPortion[];
};

type SaveRequest = { method: 'POST' | 'PUT'; url: string; body: string; contentKey: string };

const saveDelayMs = 800;

/** Saves the batch editor in the background, one request at a time, always sending the latest content. */
export class BatchAutosave {
  saved = $state.raw<SavedBatch | null>(null);
  saving = $state(false);
  error = $state<string | null>(null);

  #readContent: () => BatchContent | null;
  #clientMutationId: string | undefined;
  #onsaved: ((saved: SavedBatch) => void) | undefined;
  #contentKey = $derived.by(() => JSON.stringify(this.#readContent()));
  #savedKey = $state('');
  #unanswered: SaveRequest | null = null;
  #lastSave: Promise<unknown> = Promise.resolve();

  /** Whether the editor differs from the last save, or from how it was opened. */
  changed = $derived.by(() => this.#contentKey !== this.#savedKey);

  /** `readContent` returns null while the batch cannot be saved yet. Create this during component setup. */
  constructor(options: {
    readContent: () => BatchContent | null;
    saved: SavedBatch | null;
    clientMutationId?: string;
    onsaved?: (saved: SavedBatch) => void;
  }) {
    this.#readContent = options.readContent;
    this.#clientMutationId = options.clientMutationId;
    this.#onsaved = options.onsaved;
    this.saved = options.saved;
    this.#savedKey = this.#contentKey;

    $effect(() => {
      // Reading the key restarts the delay on every edit.
      if (this.#contentKey === this.#savedKey || this.#readContent() === null) return;
      const timer = setTimeout(() => void this.save(), saveDelayMs);
      return () => clearTimeout(timer);
    });
  }

  /** Whether leaving now would lose something that can be saved. */
  get unsaved(): boolean {
    return this.saving || this.#unanswered !== null || (this.changed && this.#readContent() !== null);
  }

  /** Saves now, after any save already running. Resolves to false if a save failed. */
  save(schedule: BatchSchedule | null = null): Promise<boolean> {
    const save = this.#lastSave.then(() => this.#saveLatest(schedule));
    this.#lastSave = save;
    return save;
  }

  async #saveLatest(schedule: BatchSchedule | null): Promise<boolean> {
    // The server may have handled it, so it must be repeated unchanged before anything newer is sent.
    if (this.#unanswered !== null && !(await this.#send(this.#unanswered))) return false;

    const content = this.#readContent();
    if (content === null) return true;
    if (this.saved !== null && !this.changed && schedule === null) return true;

    const url = resolve('/api/tracker/batches');
    return this.#send({
      ...(this.saved === null
        ? { method: 'POST', url }
        : { method: 'PUT', url: `${url}/${this.saved.batchId}` }),
      body: JSON.stringify({
        ...content,
        schedule,
        ...(this.saved === null
          ? { clientMutationId: this.#clientMutationId }
          : { expectedUpdatedAt: this.saved.updatedAt })
      }),
      contentKey: JSON.stringify(content)
    });
  }

  async #send(request: SaveRequest): Promise<boolean> {
    const { method, url, body, contentKey } = request;
    this.#unanswered = request;
    this.saving = true;
    this.error = null;
    try {
      const response = await fetch(url, {
        method,
        body,
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        // Lets the save finish when the app is closed or sent to the background.
        keepalive: true
      });
      if (response.status >= 500) throw new Error(`Batch save failed with status ${response.status}`);
      const result = await response.json() as SavedBatch & { message?: string };
      this.#unanswered = null;
      if (!response.ok) {
        this.error = result.message ?? "Couldn't save this batch.";
        return false;
      }
      this.saved = result;
      this.#savedKey = contentKey;
      this.#onsaved?.(result);
      return true;
    } catch {
      this.error = "Couldn't save. Check your connection.";
      return false;
    } finally {
      this.saving = false;
    }
  }
}
