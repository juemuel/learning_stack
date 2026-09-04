import { randomUUID } from "node:crypto";
import { appendFile, mkdir, readFile } from "node:fs/promises";
import { dirname } from "node:path";
import type { IdempotencyEvent, RuntimeAction } from "../../shared/authoring-contracts.js";

export interface StartedEventInput {
  key: string;
  courseId: string;
  action: RuntimeAction;
  requestHash: string;
  /** syllabus activate 的目标修订（spec §5.7）。authoring 事件不填。 */
  targetSyllabusRevisionId?: string;
}

export type TerminalPhase = "completed" | "aborted";

/**
 * Append-only idempotency log (spec §6.2). Every create/publish/rollback first
 * appends a "started" event (appendStarted generates the event id and returns
 * the full event), then resolves it with appendTerminal under the SAME id — a
 * terminal event explicitly carries its started event. A started event with no
 * terminal sibling is the crash signal startup recovery reconciles.
 *
 * The parent directory is created on first write, so callers may point at
 * .learning-studio/authoring/events.jsonl without pre-creating it.
 */
export class EventLog {
  constructor(private readonly filePath: string) {}

  private async write(event: IdempotencyEvent): Promise<void> {
    await mkdir(dirname(this.filePath), { recursive: true });
    await appendFile(this.filePath, JSON.stringify(event) + "\n", "utf8");
  }

  async appendStarted(input: StartedEventInput): Promise<IdempotencyEvent> {
    const event: IdempotencyEvent = {
      id: randomUUID(),
      ts: new Date().toISOString(),
      ...input,
      phase: "started"
    };
    await this.write(event);
    return event;
  }

  /** Resolve a started event; terminal events reuse the started event's id. */
  async appendTerminal(started: IdempotencyEvent, phase: TerminalPhase, result?: unknown): Promise<void> {
    await this.write({ ...started, phase, result });
  }

  async readAll(): Promise<IdempotencyEvent[]> {
    let content: string;
    try {
      content = await readFile(this.filePath, "utf8");
    } catch {
      return [];
    }
    return content
      .split("\n")
      .filter((line) => line.trim() !== "")
      .map((line) => JSON.parse(line) as IdempotencyEvent);
  }

  /** Latest completed event for a key, or null. Used to detect durable commits. */
  async completedEvent(key: string): Promise<IdempotencyEvent | null> {
    const all = await this.readAll();
    const completed = all.filter((event) => event.key === key && event.phase === "completed");
    return completed[completed.length - 1] ?? null;
  }

  /** Latest terminal event (completed OR aborted) for a key, or null. */
  async latestTerminal(key: string): Promise<IdempotencyEvent | null> {
    const all = await this.readAll();
    const terminal = all.filter((event) => event.key === key && (event.phase === "completed" || event.phase === "aborted"));
    return terminal[terminal.length - 1] ?? null;
  }

  /** Started events that never reached a terminal phase (for reconciliation). */
  async startedEvents(): Promise<IdempotencyEvent[]> {
    const all = await this.readAll();
    const terminalIds = new Set(all.filter((event) => event.phase !== "started").map((event) => event.id));
    const byId = new Map(all.map((event) => [event.id, event]));
    const unclosed = all
      .filter((event) => event.phase === "started" && !terminalIds.has(event.id))
      .map((event) => event.id);
    return [...new Set(unclosed)]
      .map((id) => byId.get(id)!)
      .sort((a, b) => a.ts.localeCompare(b.ts));
  }
}
