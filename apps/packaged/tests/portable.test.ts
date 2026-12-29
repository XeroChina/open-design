import { join } from "node:path";

import { describe, expect, it } from "vitest";

import {
  detectPortableRoot,
  PORTABLE_MARKER,
  PORTABLE_ROOT_ENV,
  resolvePortableNamespaceBaseRoot,
} from "../src/portable.js";
import { resolvePackagedNamespacePaths } from "../src/paths.js";
import type { PackagedConfig } from "../src/config.js";

function configWith(portableRoot: string | null): PackagedConfig {
  return {
    amrProfile: null,
    appVersion: "0.27.4",
    daemonCliEntry: null,
    daemonSidecarEntry: null,
    namespace: "default",
    namespaceBaseRoot: portableRoot
      ? resolvePortableNamespaceBaseRoot(portableRoot)
      : join("C:", "portable-root", "Data", "namespaces"),
    nodeCommand: null,
    portableRoot,
    posthogHost: null,
    posthogKey: null,
    resourceRoot: join("C:", "portable-root", "Program", "resources", "open-design"),
    telemetryRelayUrl: null,
    updateMetadataUrl: null,
    velaWebUrl: null,
    webOutputMode: "standalone",
    webSidecarEntry: null,
    webStandaloneRoot: null,
  };
}

describe("portable mode", () => {
  it("activates only when the portable marker exists", () => {
    const root = join("C:", "Apps", "Open Design");
    expect(detectPortableRoot({
      env: { [PORTABLE_ROOT_ENV]: root },
      execPath: join(root, "Program", "Open Design.exe"),
      markerExists: (path) => path === join(root, PORTABLE_MARKER),
    })).toBe(root);
    expect(detectPortableRoot({
      env: { [PORTABLE_ROOT_ENV]: root },
      execPath: join(root, "Program", "Open Design.exe"),
      markerExists: () => false,
    })).toBeNull();
  });

  it("detects the root when Program/Open Design.exe is launched directly", () => {
    const root = join("C:", "Apps", "Open Design");
    expect(detectPortableRoot({
      env: {},
      execPath: join(root, "Program", "Open Design.exe"),
      markerExists: (path) => path === join(root, PORTABLE_MARKER),
    })).toBe(root);
  });

  it("keeps every namespace directory inside Data", () => {
    const root = join("C:", "Apps", "Open Design");
    const baseRoot = resolvePortableNamespaceBaseRoot(root);
    const paths = resolvePackagedNamespacePaths(configWith(root), "default", {
      OD_DATA_DIR: join("C:", "outside"),
    });
    expect(baseRoot).toBe(join(root, "Data", "namespaces"));
    expect(paths.namespaceRoot).toBe(join(root, "Data", "namespaces", "default"));
    expect(paths.dataRoot).toBe(join(root, "Data", "namespaces", "default", "data"));
    expect(paths.installationRoot).toBe(join(root, "Data"));
    expect(paths.electronUserDataRoot).toBe(join(root, "Data", "namespaces", "default", "user-data"));
  });
});
