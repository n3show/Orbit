export interface Position {
  x: number;
  y: number;
}

interface Entry {
  saved: Position; // what the server has
  wanted: Position; // what the canvas shows
  saving: boolean;
}

const same = (a: Position, b: Position) => a.x === b.x && a.y === b.y;

/**
 * Saves node positions one request at a time per node, so an older position can
 * never overwrite a newer one. If a node moves while a save is running, only
 * its last position is sent next. If the last save fails, onFail receives the
 * position that the server still has.
 */
export class PositionSaver {
  private readonly entries = new Map<string, Entry>();

  constructor(
    private readonly save: (id: string, position: Position) => Promise<unknown>,
    private readonly onFail: (id: string, saved: Position, error: unknown) => void,
  ) {}

  /** Starts tracking a node that is stored at this position. */
  track(id: string, position: Position) {
    this.entries.set(id, { saved: position, wanted: position, saving: false });
  }

  /** Stops tracking a deleted node. */
  forget(id: string) {
    this.entries.delete(id);
  }

  async move(id: string, position: Position) {
    const entry = this.entries.get(id);
    if (!entry) return;
    entry.wanted = position;
    if (entry.saving) return;

    entry.saving = true;
    while (!same(entry.wanted, entry.saved) && this.entries.get(id) === entry) {
      const sent = entry.wanted;
      try {
        await this.save(id, sent);
        entry.saved = sent;
      } catch (error) {
        // If the node has moved again, the loop tries its new position.
        if (entry.wanted === sent && this.entries.get(id) === entry) {
          entry.wanted = entry.saved;
          this.onFail(id, entry.saved, error);
        }
      }
    }
    entry.saving = false;
  }
}
