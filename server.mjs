import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const files = new Map([
  ["/", ["index.html", "text/html"]],
  ["/index.html", ["index.html", "text/html"]],
  ["/styles.css", ["styles.css", "text/css"]],
  ["/app.mjs", ["app.mjs", "text/javascript"]],
  ["/agent.mjs", ["agent.mjs", "text/javascript"]],
  ["/kit.mjs", ["kit.mjs", "text/javascript"]],
  ["/checklists.mjs", ["checklists.mjs", "text/javascript"]],
  ["/checklist-editor.mjs", ["checklist-editor.mjs", "text/javascript"]],
  ["/report-pdf.mjs", ["report-pdf.mjs", "text/javascript"]],
  ["/pdfmake.min.js", ["node_modules/pdfmake/build/pdfmake.min.js", "text/javascript"]],
  ["/vfs_fonts.js", ["node_modules/pdfmake/build/vfs_fonts.js", "text/javascript"]],
  ["/local-voice.mjs", ["local-voice.mjs", "text/javascript"]],
]);
const port = Number(process.env.PACKBACK_PORT || 4173);
const windowsSpeech = process.platform === "win32";
const speechScript = fileURLToPath(new URL("windows-speech.ps1", import.meta.url));

function recognizeOnWindows(wav) {
  return new Promise((resolve, reject) => {
    const child = spawn("powershell.exe", [
      "-NoProfile", "-NonInteractive", "-File", speechScript,
    ], { windowsHide: true, stdio: ["pipe", "pipe", "ignore"] });
    const timer = setTimeout(() => child.kill(), 12000);
    let output = "";
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", chunk => { output += chunk; });
    child.stdin.on("error", reject);
    child.on("error", error => { clearTimeout(timer); reject(error); });
    child.on("close", code => {
      clearTimeout(timer);
      if (code !== 0) return reject(new Error("Windows speech recognition failed"));
      try {
        resolve(JSON.parse(output));
      } catch (error) {
        reject(error);
      }
    });
    child.stdin.end(wav);
  });
}

async function speechEndpoint(request, response) {
  const origin = request.headers.origin;
  if (request.method !== "POST" || ![`http://localhost:${port}`, `http://127.0.0.1:${port}`].includes(origin)
    || request.headers["content-type"] !== "audio/wav") {
    response.writeHead(403).end();
    return;
  }
  const chunks = [];
  let length = 0;
  try {
    for await (const chunk of request) {
      length += chunk.length;
      if (length > 410000) {
        response.writeHead(413).end();
        return;
      }
      chunks.push(chunk);
    }
    const wav = Buffer.concat(chunks);
    if (wav.length < 44 || wav.toString("ascii", 0, 4) !== "RIFF" || wav.toString("ascii", 8, 12) !== "WAVE") {
      response.writeHead(400).end();
      return;
    }
    const transcript = await recognizeOnWindows(wav);
    response.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({ transcript }));
  } catch {
    if (!response.destroyed && !response.headersSent) response.writeHead(503).end();
  }
}

createServer(async (request, response) => {
  const path = new URL(request.url, "http://localhost").pathname;
  if (windowsSpeech && path === "/local-speech") {
    if (request.method === "GET") {
      response.writeHead(200, { "Content-Type": "application/json" }).end('{"windowsSpeech":true}');
    } else {
      await speechEndpoint(request, response);
    }
    return;
  }
  const file = files.get(path);
  if (!file) {
    response.writeHead(404).end();
    return;
  }
  const [name, contentType] = file;
  try {
    const content = await readFile(new URL(name, import.meta.url));
    response.writeHead(200, { "Content-Type": `${contentType}; charset=utf-8`, "Cache-Control": "no-store" }).end(content);
  } catch {
    response.writeHead(500).end("PackBack could not load this file.");
  }
}).listen(port, "127.0.0.1", () => console.log(`PackBack is ready at http://localhost:${port}`));
