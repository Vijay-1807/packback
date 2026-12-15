import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright";

const root = process.env.PACKBACK_TEST_URL ?? "http://localhost:4173";
const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage({ acceptDownloads: true });
const errors = [];
page.on("pageerror", error => errors.push(error.message));

async function type(text) {
  await page.getByRole("textbox", { name: "Type a reply" }).fill(text);
  await page.getByRole("button", { name: "Send", exact: true }).click();
}

function row(name) {
  return page.getByRole("row", { name: new RegExp(name, "i") });
}

async function count(name, expected) {
  const text = await row(name).innerText();
  assert.ok(text.includes(expected), text);
}

try {
  // Drive the real browser callbacks with transcripts and deterministic speech timing.
  await page.addInitScript(() => {
    window.spoken = [];
    window.SpeechRecognition = class {
      start() { window.speechTest = this; }
      stop() { this.onend(); }
      abort() { this.onend(); }
    };
    speechSynthesis.speak = utterance => {
      window.spoken.push(utterance.text);
      queueMicrotask(() => utterance.onend());
    };
  });
  await page.goto(root);
  const talk = page.getByRole("button", { name: "Talk to PackBack" });
  await talk.click();
  await page.evaluate(() => {
    window.speechTest.onerror({ error: "not-allowed" });
    window.speechTest.onend();
  });
  assert.match(await page.locator("#voice-status").innerText(), /access was denied/);
  await talk.click();
  await page.getByRole("button", { name: "Finish listening" }).waitFor();
  await page.evaluate(() => {
    const result = [{ transcript: "Add one microphone one mixer one HDMI cable" }];
    result.isFinal = true;
    window.speechTest.onresult({ results: [result] });
    window.speechTest.onend();
  });
  await count("microphones", "1 / 2");
  assert.equal(await page.evaluate(() => window.spoken.length), 1);
  await type("Remove our HDMI cable and add power adapter");
  await count("HDMI", "0 / 1");
  await count("power adapter", "1 / 1");
  await type("Remove one mixer and add one power adapter");
  await count("mixer", "0 / 1");
  await count("power adapter", "2 / 1");
  await page.getByRole("button", { name: "Undo last change" }).click();
  await count("mixer", "1 / 1");
  await count("power adapter", "1 / 1");

  await page.getByRole("button", { name: "Mark whole kit returned" }).click();
  await page.getByRole("button", { name: "Cancel kit update" }).click();
  await count("HDMI", "0 / 1");
  await page.getByRole("button", { name: "Mark whole kit returned" }).click();
  await page.getByRole("button", { name: "Yes, all returned" }).click();
  assert.equal(await page.locator("#step").innerText(), "Ready to save");
  assert.equal(await page.evaluate(() => window.localStorage.length), 0);
  await page.getByRole("button", { name: "Keep editing" }).click();
  await page.getByRole("button", { name: "Review return" }).click();
  await page.getByRole("button", { name: "Save return" }).click();
  const downloadEvent = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download report" }).click();
  const download = await downloadEvent;
  const content = await readFile(await download.path(), "utf8");
  assert.match(content, /Microphones: 2 \/ 2.*Returned/);
  assert.match(content, /Power adapter: 1 \/ 1.*Returned/);
  await page.reload();
  assert.equal(await page.locator("#step").innerText(), "Saved");
  await page.getByRole("button", { name: "New return" }).click();
  await page.getByRole("button", { name: "Set to 2" }).click();
  await count("microphones", "2 / 2");
  await type("One XLR cable");
  await page.getByRole("button", { name: "Confirm shortage" }).click();
  assert.match(await row("XLR").innerText(), /1 \/ 2\s+Short/);

  for (const width of [320, 375, 520, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 860 });
    const fits = await page.evaluate(() => document.documentElement.scrollWidth === innerWidth
      && document.querySelector(".table-wrap").scrollWidth === document.querySelector(".table-wrap").clientWidth);
    assert.ok(fits, `Horizontal overflow at ${width}px`);
  }
  assert.equal(await page.locator(".turn").first().evaluate(turn => getComputedStyle(turn).animationName), "arrive");
  await page.emulateMedia({ reducedMotion: "reduce" });
  assert.equal(await page.locator(".turn").first().evaluate(turn => getComputedStyle(turn).animationName), "none");
  assert.deepEqual(errors, []);
  console.log("Chrome passed speech callbacks, mic denial, mixed commands, undo, bulk confirmation and cancellation, quick actions, save, download, reload, six viewport widths, and reduced motion.");
} finally {
  await browser.close();
}
