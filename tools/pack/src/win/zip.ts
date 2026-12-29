import { execFile } from "node:child_process";
import { cp, mkdir, readdir, rm, stat, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { promisify } from "node:util";

import type { ToolPackConfig } from "../config/index.js";
import { winResources } from "../resources/index.js";
import type { WinBuiltAppManifest, WinPackTiming, WinPaths } from "./types.js";

const execFileAsync = promisify(execFile);

function logWinZipProgress(message: string, fields: Record<string, unknown> = {}): void {
  const suffix = Object.entries(fields)
    .map(([key, value]) => `${key}=${String(value)}`)
    .join(" ");
  process.stderr.write(`[tools-pack win] ${message}${suffix.length === 0 ? "" : ` ${suffix}`}\n`);
}

const KEPT_ELECTRON_LOCALES = new Set(["en-US.pak", "zh-CN.pak"]);

async function prunePortablePayload(root: string): Promise<void> {
  const localesRoot = join(root, "locales");
  try {
    const entries = await readdir(localesRoot, { withFileTypes: true });
    await Promise.all(entries
      .filter((entry) => entry.isFile() && !KEPT_ELECTRON_LOCALES.has(entry.name))
      .map((entry) => rm(join(localesRoot, entry.name), { force: true })));
  } catch {
    // A future Electron layout may inline locales; nothing to prune then.
  }

  const pruneMaps = async (directory: string): Promise<void> => {
    let entries;
    try {
      entries = await readdir(directory, { withFileTypes: true });
    } catch {
      return;
    }
    await Promise.all(entries.map(async (entry) => {
      const fullPath = join(directory, entry.name);
      if (entry.isDirectory()) return pruneMaps(fullPath);
      if (entry.name.endsWith(".map")) await rm(fullPath, { force: true });
    }));
  };
  await pruneMaps(root);
}

// Produces the custom portable ZIP from the unpacked Electron build using the
// same 7z binary that ships with tools-pack for the NSIS payload.
//
// Layout:
//   Open Design.exe   tiny native launcher
//   portable          empty marker that activates portable mode
//   Program/          electron-builder win-unpacked payload
//   Data/             app-managed user data (created on first launch)
export async function buildWinPortableZip(
  config: ToolPackConfig,
  paths: WinPaths,
  builtApp: WinBuiltAppManifest,
): Promise<WinPackTiming[]> {
  if (process.platform !== "win32") throw new Error("Windows portable zip build must run on Windows");
  const timings: WinPackTiming[] = [];
  const runSegment = async <T>(phase: string, task: () => Promise<T>): Promise<T> => {
    const startedAt = Date.now();
    logWinZipProgress("segment:start", { phase });
    try {
      const result = await task();
      logWinZipProgress("segment:done", { durationMs: Date.now() - startedAt, phase });
      return result;
    } catch (error) {
      logWinZipProgress("segment:failed", {
        durationMs: Date.now() - startedAt,
        error: error instanceof Error ? error.message : String(error),
        phase,
      });
      throw error;
    } finally {
      timings.push({ durationMs: Date.now() - startedAt, phase });
    }
  };
  const runExecSegment = async (
    phase: string,
    command: string,
    args: string[],
    options: { cwd: string; outputPath?: string },
  ): Promise<void> => {
    const startedAt = Date.now();
    const details: Record<string, unknown> = {
      args,
      command,
      cwd: options.cwd,
    };
    logWinZipProgress("segment:start", { phase });
    try {
      const result = await execFileAsync(command, args, {
        cwd: options.cwd,
        windowsHide: true,
      });
      details.stdoutBytes = result.stdout.length;
      details.stderrBytes = result.stderr.length;
      details.stdoutTail = result.stdout.slice(-2000);
      details.stderrTail = result.stderr.slice(-2000);
      if (options.outputPath != null) {
        details.outputBytes = (await stat(options.outputPath)).size;
        details.outputPath = options.outputPath;
      }
      logWinZipProgress("segment:done", { durationMs: Date.now() - startedAt, phase });
      timings.push({ details, durationMs: Date.now() - startedAt, phase });
    } catch (error) {
      const failure = error as { code?: unknown; stderr?: unknown; stdout?: unknown };
      details.code = failure.code;
      details.stdoutTail = typeof failure.stdout === "string" ? failure.stdout.slice(-2000) : undefined;
      details.stderrTail = typeof failure.stderr === "string" ? failure.stderr.slice(-2000) : undefined;
      logWinZipProgress("segment:failed", {
        durationMs: Date.now() - startedAt,
        error: error instanceof Error ? error.message : String(error),
        phase,
      });
      timings.push({ details, durationMs: Date.now() - startedAt, phase });
      throw error;
    }
  };

  const stageRoot = join(dirname(paths.setupZipPath), "portable-stage");
  const programRoot = join(stageRoot, "Program");
  const launcherPath = process.env.OD_PORTABLE_LAUNCHER_PATH?.trim()
    || join(config.workspaceRoot, "tools", "pack", "win-launcher", "dist", "Open Design.exe");

  await runSegment("portable-zip:prepare", async () => {
    await mkdir(dirname(paths.setupZipPath), { recursive: true });
    await rm(paths.setupZipPath, { force: true });
    await rm(stageRoot, { recursive: true, force: true });
    await mkdir(programRoot, { recursive: true });
  });
  await runSegment("portable-zip:stage", async () => {
    await stat(launcherPath).catch(() => {
      throw new Error(`portable launcher not found at ${launcherPath}; run tools/pack/win-launcher/build.ps1 first`);
    });
    await cp(builtApp.unpackedRoot, programRoot, { recursive: true });
    await prunePortablePayload(programRoot);
    await cp(launcherPath, join(stageRoot, "Open Design.exe"));
    await writeFile(join(stageRoot, "portable"), "", "utf8");
    await mkdir(join(stageRoot, "Data"), { recursive: true });
  });
  await runSegment("portable-zip:7z", async () => {
    await runExecSegment(
      "portable-zip:7z:process",
      winResources.sevenZipExe,
      ["a", "-tzip", "-mx=5", paths.setupZipPath, ".\\*"],
      {
        cwd: stageRoot,
        outputPath: paths.setupZipPath,
      },
    );
  });
  await runSegment("portable-zip:stat", async () => {
    await stat(paths.setupZipPath);
  });
  return timings;
}
