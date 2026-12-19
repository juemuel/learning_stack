import { randomUUID } from "node:crypto";
import { appendFile, mkdir, readFile, rename, writeFile } from "node:fs/promises";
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
    const lines = content.split("\n");
    const events: IdempotencyEvent[] = [];
    for (let index = 0; index < lines.length; index++) {
      const line = lines[index].trim();
      if (line === "") continue;
      try {
        events.push(JSON.parse(line) as IdempotencyEvent);
      } catch {
        const isFinalChunk = lines.slice(index + 1).every((later) => later.trim() === "");
        if (isFinalChunk) break; // 末行半写（append 中途崩溃截断）→ 跳过；证据留在文件里，由 repairTruncatedTail 隔离
        throw new Error(`events.jsonl 中部损坏（第 ${index + 1} 行无法解析）：${this.filePath}`);
      }
    }
    return events;
  }

  /**
   * 隔离末行半写（v2 复审收口）：崩溃若发生在 appendFile 中途，末行是被截断的 JSON。
   * 残行原文追加到 sidecar（`events.jsonl.corrupt`，带时间戳分隔），主文件原子重写为
   * 去掉残行的内容——既保证据，也避免后续 append 让残行变成“中部损坏”。
   * 返回是否发生了修复。仅处理末行；中部损坏不属于截断，交运维按 readAll 的抛错裁决。
   */
  async repairTruncatedTail(): Promise<boolean> {
    let content: string;
    try {
      content = await readFile(this.filePath, "utf8");
    } catch {
      return false;
    }
    const lines = content.split("\n");
    let badIndex = -1;
    for (let index = lines.length - 1; index >= 0; index--) {
      if (lines[index].trim() === "") continue;
      try {
        JSON.parse(lines[index]);
      } catch {
        badIndex = index;
      }
      break; // 只检查最后一段非空内容
    }
    if (badIndex === -1) return false;

    const tail = lines.slice(badIndex).join("\n");
    const kept = lines.slice(0, badIndex);
    const keptText = kept.length > 0 ? `${kept.join("\n")}\n` : "";

    const sidecar = `${this.filePath}.corrupt`;
    await mkdir(dirname(sidecar), { recursive: true });
    await appendFile(sidecar, `# quarantined ${new Date().toISOString()}\n${tail}\n`, "utf8");

    const tmp = `${this.filePath}.${randomUUID()}.tmp`;
    await writeFile(tmp, keptText, "utf8");
    await rename(tmp, this.filePath);
    return true;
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
