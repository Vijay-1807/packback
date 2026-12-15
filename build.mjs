import { copyFile, mkdir } from "node:fs/promises";

const output = new URL("./dist/", import.meta.url);
await mkdir(output, { recursive: true });
for (const file of ["index.html", "styles.css", "app.mjs", "agent.mjs", "kit.mjs", "local-voice.mjs"]) {
  await copyFile(new URL(file, import.meta.url), new URL(file, output));
}
