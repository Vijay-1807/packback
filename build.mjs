import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";

const output = new URL("./dist/", import.meta.url);
const files = ["styles.css", "app.mjs", "agent.mjs", "kit.mjs", "checklists.mjs", "checklist-editor.mjs", "local-voice.mjs", "report-pdf.mjs"];
const vendor = ["pdfmake.min.js", "vfs_fonts.js"];
const content = await Promise.all([
  ...files.map(file => readFile(new URL(file, import.meta.url))),
  ...vendor.map(file => readFile(new URL(`./node_modules/pdfmake/build/${file}`, import.meta.url))),
]);
files.push(...vendor);
const hash = createHash("sha256");
content.forEach((buffer, index) => hash.update(files[index]).update(buffer));
const prefix = `assets/${hash.digest("hex").slice(0, 12)}/`;
const assets = new URL(prefix, output);
await mkdir(assets, { recursive: true });
await Promise.all(files.map((file, index) => writeFile(new URL(file, assets), content[index])));
const license = await readFile(new URL("./node_modules/pdfmake/LICENSE", import.meta.url));
await writeFile(new URL("pdfmake-license.txt", assets), license);
const html = await readFile(new URL("./index.html", import.meta.url), "utf8");
await writeFile(new URL("index.html", output), html.replace('href="styles.css"', `href="${prefix}styles.css"`)
  .replace('src="app.mjs"', `src="${prefix}app.mjs"`));
