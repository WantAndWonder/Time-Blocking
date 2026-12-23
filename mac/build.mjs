import { execFileSync } from "node:child_process";
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { brandAssets, plannerModules } from "../scripts/web-assets.mjs";

const root = new URL("../", import.meta.url);
const app = new URL("build/Time Blocking.app/", root);
const binaries = new URL("build/mac-binaries/", root);
const resources = new URL("Contents/Resources/Planner/", app);
const executable = new URL("Contents/MacOS/Time Blocking", app);
await mkdir(resources, { recursive: true });
await mkdir(new URL("assets/", resources), { recursive: true });
await mkdir(new URL("Contents/MacOS/", app), { recursive: true });
await mkdir(binaries, { recursive: true });
const read = file => readFile(new URL(file, root), "utf8");

// Package the same first-party planner code as a classic script for the file-based WKWebView.
const scripts = await Promise.all(plannerModules.map(name => read(`${name}.mjs`)));
const script = scripts.map(source => source
  .replace(/^import\s+[^;]*;\s*$/gm, "")
  .replace(/^export\s+/gm, "")).join("\n");
const html = (await read("index.html")).replace('<script type="module" src="./app.mjs"></script>', '<script defer src="./bundle.js"></script>');
await Promise.all([
  writeFile(new URL("index.html", resources), html),
  writeFile(new URL("bundle.js", resources), `"use strict";\n${script}`),
  copyFile(new URL("styles.css", root), new URL("styles.css", resources)),
  copyFile(new URL("mac/AppIcon.icns", root), new URL("Contents/Resources/AppIcon.icns", app)),
  ...brandAssets.map(file => copyFile(new URL(file, root), new URL(file, resources))),
  copyFile(new URL("mac/Info.plist", root), new URL("Contents/Info.plist", app)),
]);
execFileSync(process.execPath, ["--check", fileURLToPath(new URL("bundle.js", resources))], { stdio: "inherit" });

const sources = ["App.swift", "Dictation.swift", "CalendarPublish.swift"].map(file => fileURLToPath(new URL(`mac/${file}`, root)));
const slices = ["arm64", "x86_64"].map(architecture => {
  const slice = fileURLToPath(new URL(architecture, binaries));
  execFileSync("swiftc", [
    "-parse-as-library", "-O", "-target", `${architecture}-apple-macosx14.0`,
    "-module-cache-path", fileURLToPath(new URL(`build/ModuleCache/${architecture}/`, root)),
    ...sources, "-o", slice,
  ], { stdio: "inherit" });
  return slice;
});
execFileSync("lipo", ["-create", ...slices, "-output", fileURLToPath(executable)], { stdio: "inherit" });
execFileSync("codesign", ["--force", "--sign", "-", fileURLToPath(app)], { stdio: "inherit" });
process.stdout.write(`${fileURLToPath(app)}\n`);
