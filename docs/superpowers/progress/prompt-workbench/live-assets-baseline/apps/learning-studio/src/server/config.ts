import { existsSync } from "node:fs";
import { dirname, join, resolve, sep } from "node:path";
import { loadEnvFile } from "node:process";

export interface AppConfig {
  host: string;
  port: number;
  repositoryRoot: string;
  dataRoot: string;
  runtimeRoot: string;
  webRoot: string;
}

export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConfigError";
  }
}

/** Load the app-local .env for the server without overriding explicit process env. */
export function loadDotEnvFile(path: string): void {
  try {
    loadEnvFile(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
}

type Env = Record<string, string | undefined>;

const DEFAULT_HOST = "127.0.0.1";
const DEFAULT_PORT = 4310;

/**
 * The repository root is the closest ancestor directory containing both data/
 * and apps/. Never HOME, CODEX_HOME, or any other user-level directory.
 */
function findRepositoryRoot(startDir: string): string {
  let current = resolve(startDir);
  for (let depth = 0; depth < 16; depth += 1) {
    if (existsSync(join(current, "data")) && existsSync(join(current, "apps"))) {
      return current;
    }
    const parent = dirname(current);
    if (parent === current) break;
    current = parent;
  }
  return resolve(startDir);
}

function parsePort(raw: string | undefined): number {
  if (raw === undefined || raw.trim() === "") return DEFAULT_PORT;
  const port = Number(raw);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new ConfigError(`Invalid LEARNING_STUDIO_PORT "${raw}": expected an integer between 1 and 65535.`);
  }
  return port;
}

function isInsideOrEqual(path: string, root: string): boolean {
  const resolvedRoot = resolve(root);
  const resolvedPath = resolve(path);
  return resolvedPath === resolvedRoot || resolvedPath.startsWith(resolvedRoot + sep);
}

/**
 * Supported environment variables (and nothing else):
 *   LEARNING_STUDIO_HOST        default 127.0.0.1
 *   LEARNING_STUDIO_PORT        default 4310
 *   LEARNING_STUDIO_DATA_DIR    default <repositoryRoot>/data, must stay inside the repository
 *   LEARNING_STUDIO_RUNTIME_DIR default <repositoryRoot>/.learning-studio
 */
export function loadConfig(env: Env, cwd: string): AppConfig {
  const repositoryRoot = findRepositoryRoot(cwd);

  const host = env.LEARNING_STUDIO_HOST?.trim() || DEFAULT_HOST;
  const port = parsePort(env.LEARNING_STUDIO_PORT);

  const dataRoot = env.LEARNING_STUDIO_DATA_DIR?.trim()
    ? resolve(cwd, env.LEARNING_STUDIO_DATA_DIR)
    : join(repositoryRoot, "data");
  const runtimeRoot = env.LEARNING_STUDIO_RUNTIME_DIR?.trim()
    ? resolve(cwd, env.LEARNING_STUDIO_RUNTIME_DIR)
    : join(repositoryRoot, ".learning-studio");
  const webRoot = join(repositoryRoot, "apps", "learning-studio", "dist", "web");

  if (!isInsideOrEqual(dataRoot, repositoryRoot)) {
    throw new ConfigError(
      `LEARNING_STUDIO_DATA_DIR must stay within the repository root (resolved: ${dataRoot}).`
    );
  }
  if (!existsSync(dataRoot)) {
    throw new ConfigError(`Data directory does not exist: ${dataRoot}`);
  }

  return { host, port, repositoryRoot, dataRoot, runtimeRoot, webRoot };
}
