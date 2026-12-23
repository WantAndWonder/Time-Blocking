import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { fileURLToPath } from "node:url";
import { browserConfig, browserIndex, plannerAssets } from "./web-assets.mjs";

const source = new URL("../", import.meta.url);
const destination = process.argv[2] ? resolve(process.argv[2]) : fileURLToPath(new URL("build/web/time-blocking/", source));
const config = browserConfig({ serverAssistant: false });
const index = browserIndex(await readFile(new URL("index.html", source), "utf8"));
await mkdir(join(destination, "assets"), { recursive: true });
await Promise.all(plannerAssets.map(file => {
  const target = join(destination, file);
  if (file === "web-config.mjs") return writeFile(target, config);
  if (file === "index.html") return writeFile(target, index);
  return copyFile(new URL(file, source), target);
}));
process.stdout.write(`${destination}\n`);
