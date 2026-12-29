import { existsSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";

export const PORTABLE_MARKER = "portable";
export const PORTABLE_ROOT_ENV = "OD_PORTABLE_ROOT";

export type PortableDetectionOptions = {
  env?: NodeJS.ProcessEnv;
  execPath?: string;
  markerExists?: (path: string) => boolean;
};

/**
 * A portable copy is active only when the `portable` marker file exists.
 * The outer launcher passes OD_PORTABLE_ROOT, while a direct launch of
 * `Program/Open Design.exe` is also detected by inspecting the parent folder.
 */
export function detectPortableRoot(options: PortableDetectionOptions = {}): string | null {
  const env = options.env ?? process.env;
  const markerExists = options.markerExists ?? existsSync;

  const envRoot = env[PORTABLE_ROOT_ENV]?.trim();
  if (envRoot && envRoot.length > 0) {
    const absoluteRoot = resolve(envRoot);
    if (markerExists(join(absoluteRoot, PORTABLE_MARKER))) return absoluteRoot;
  }

  const execDir = dirname(resolve(options.execPath ?? process.execPath));
  if (basename(execDir).toLowerCase() === "program") {
    const root = dirname(execDir);
    if (markerExists(join(root, PORTABLE_MARKER))) return root;
  }

  return null;
}

export function resolvePortableNamespaceBaseRoot(portableRoot: string): string {
  return join(portableRoot, "Data", "namespaces");
}
