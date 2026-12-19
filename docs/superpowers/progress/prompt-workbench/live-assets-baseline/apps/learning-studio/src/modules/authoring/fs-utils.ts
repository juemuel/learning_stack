import { createHash, randomUUID } from "node:crypto";
import { readFile, rename, writeFile } from "node:fs/promises";

/** Atomically replace a JSON file: write to a temp sibling, then rename over it. */
export async function atomicWriteJson(filePath: string, value: unknown): Promise<void> {
  const tmp = `${filePath}.${randomUUID()}.tmp`;
  await writeFile(tmp, JSON.stringify(value, null, 2), "utf8");
  await rename(tmp, filePath);
}

/** Read and parse a JSON file; returns null when missing or unparsable. */
export async function readJson<T>(filePath: string): Promise<T | null> {
  try {
    return JSON.parse(await readFile(filePath, "utf8")) as T;
  } catch {
    return null;
  }
}

/** Stable sha256 hex of a buffer. */
export function sha256Hex(buffer: Buffer): string {
  return createHash("sha256").update(buffer).digest("hex");
}

/**
 * Windows 兼容的目录 rename（2026-09-23 实测）：刚写入的文件可能被 Defender/
 * 索引器短暂持有句柄，rename 报 EPERM/EACCES/EBUSY——短退避重试通常即可成功。
 * 语义与 fs.rename 相同；非锁类错误与重试耗尽后原样上抛。
 */
export async function renameWithRetry(oldPath: string, newPath: string, attempts = 5): Promise<void> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      await rename(oldPath, newPath);
      return;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      const retriable = code === "EPERM" || code === "EACCES" || code === "EBUSY" || code === "ENOTEMPTY";
      if (!retriable || attempt >= attempts) throw error;
      await new Promise((resolve) => setTimeout(resolve, 150 * attempt));
    }
  }
}
