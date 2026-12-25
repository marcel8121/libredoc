// LibreDoc (AGPL-3.0).
import { createRequire } from "node:module";
import * as fs from "node:fs";
import * as path from "node:path";
import type { Plugin } from "vite";

/** Ships the Excalidraw fonts with the app, so no browser has to fetch them from a CDN. */
export function excalidrawFonts(): Plugin {
  const entry = createRequire(import.meta.url).resolve("@excalidraw/excalidraw");
  const root = entry.slice(0, entry.lastIndexOf(`${path.sep}dist${path.sep}`));
  const fonts = path.join(root, "dist/prod/fonts");
  let outDir = "";
  return {
    name: "excalidraw-fonts",
    configResolved(config) {
      outDir = path.resolve(config.root, config.build.outDir);
    },
    closeBundle() {
      fs.cpSync(fonts, path.join(outDir, "excalidraw/fonts"), { recursive: true });
    },
  };
}
