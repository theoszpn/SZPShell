// The macOS build. It starts from the `build` of package.json, which describes the Windows
// installer, and changes only what differs, so that the Windows build stays exactly as it is.
// Unsigned by Apple (no certificate): signed ad hoc, which Apple Silicon needs to launch anything.
const { chmodSync, existsSync } = require("node:fs");
const path = require("node:path");

const { win, nsis, ...common } = require("./package.json").build;

/** node-pty starts every shell through this helper, and its ready-made copy is not executable. */
async function afterPack({ appOutDir, packager }) {
  const unpacked = path.join(appOutDir, `${packager.appInfo.productFilename}.app`, "Contents", "Resources", "app.asar.unpacked", "node_modules", "node-pty");
  const helpers = ["darwin-arm64", "darwin-x64"].map((name) => path.join(unpacked, "prebuilds", name, "spawn-helper")).filter((file) => existsSync(file));
  if (helpers.length === 0) throw new Error("node-pty's spawn-helper is missing from the packaged app");
  for (const file of helpers) chmodSync(file, 0o755);
}

module.exports = {
  ...common,
  // The Windows exclusions, the other way round: keep macOS's ready-made files, drop the others.
  files: [
    ...common.files.filter((pattern) => !pattern.includes("prebuilds")),
    "!node_modules/node-pty/prebuilds/{win32-arm64,win32-x64}/**",
    "!node_modules/**/prebuilds/{android-arm,android-arm64,linux-arm,linux-arm64,linux-x64,win32-arm64,win32-ia32,win32-x64}/**",
  ],
  electronLanguages: ["en", "fr"],
  afterPack,
  mac: {
    target: [
      { target: "dmg", arch: ["arm64", "x64"] },
      { target: "zip", arch: ["arm64", "x64"] },
    ],
    artifactName: "SZPShell-${version}-macos-${arch}.${ext}",
    icon: "icons/icon.icns",
    category: "public.app-category.developer-tools",
    identity: "-",
    hardenedRuntime: false,
    gatekeeperAssess: false,
    extendInfo: {
      CFBundleName: "SZPShell",
      CFBundleDisplayName: "SZPShell",
      // Said by macOS when a command run here reaches into one of these folders for the first time.
      NSDesktopFolderUsageDescription: "Commands you run in SZPShell may use files on your Desktop.",
      NSDocumentsFolderUsageDescription: "Commands you run in SZPShell may use files in your Documents.",
      NSDownloadsFolderUsageDescription: "Commands you run in SZPShell may use files in your Downloads.",
    },
  },
};
