import { existsSync, watch, type FSWatcher } from "node:fs";
import type { WatchTargets } from "./config-sync.js";

const DEBOUNCE_MS = 750;

function keyOf(targets: WatchTargets): string {
  return JSON.stringify([...targets].map(([dir, names]) => [dir, names ? [...names].sort() : null]).sort());
}

/**
 * Calls `onChange` once, after a short quiet period, when a watched entry changes. It watches folders,
 * not files, because editors often save by replacing a file, which ends a watch on the file itself.
 */
export class ConfigWatcher {
  private watchers: FSWatcher[] = [];
  private key = "";
  private timer: NodeJS.Timeout | undefined;

  constructor(
    private readonly onChange: () => void,
    private readonly debounceMs = DEBOUNCE_MS,
  ) {}

  /** Watches `targets` from now on; the same targets as before keep the open watchers. */
  update(targets: WatchTargets): void {
    const key = keyOf(targets);
    if (key === this.key) return;
    this.closeWatchers();
    this.key = key;
    for (const [dir, names] of targets) {
      if (!existsSync(dir)) continue; // a folder made later is picked up by the next sync
      try {
        const watcher = watch(dir, { persistent: false }, (_event, name) => {
          if (names === null || name === null || names.has(name.toString())) this.schedule();
        });
        watcher.on("error", () => watcher.close());
        this.watchers.push(watcher);
      } catch {
        /* an unreadable folder: skip it */
      }
    }
  }

  get watching(): number {
    return this.watchers.length;
  }

  close(): void {
    this.closeWatchers();
    this.key = "";
  }

  private schedule(): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(this.onChange, this.debounceMs);
    this.timer.unref?.();
  }

  private closeWatchers(): void {
    clearTimeout(this.timer);
    for (const watcher of this.watchers) watcher.close();
    this.watchers = [];
  }
}
