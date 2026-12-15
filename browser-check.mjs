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
  await page.getByRole("button", { name: "Download text" }).click();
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
  await page.setViewportSize({ width: 320, height: 790 });
  await page.getByRole("button", { name: "Create checklist" }).click();
  const builder = page.getByRole("dialog", { name: "Create checklist" });
  await builder.getByRole("button", { name: "Save and use checklist" }).click();
  assert.match(await builder.getByRole("alert").innerText(), /checklist name/);
  assert.equal(await builder.getByRole("textbox", { name: "Checklist name" }).getAttribute("aria-invalid"), "true");
  await builder.getByRole("textbox", { name: "Checklist name" }).fill("Camera checkout");
  await builder.getByRole("textbox", { name: /Reference/ }).fill("CAM-10");
  const first = builder.getByRole("group", { name: "Item 1", exact: true });
  await first.getByRole("textbox", { name: "Item name" }).fill("Tripod");
  await first.getByRole("spinbutton", { name: "Expected qty" }).fill("0");
  await builder.getByRole("button", { name: "Save and use checklist" }).click();
  assert.match(await builder.getByRole("alert").innerText(), /whole quantity/);
  await first.getByRole("spinbutton", { name: "Expected qty" }).fill("3");
  await first.getByText("Spoken aliases", { exact: true }).click();
  await first.getByRole("textbox", { name: "Alias or short name" }).fill("stand");
  await builder.getByRole("button", { name: "Add item" }).click();
  const second = builder.getByRole("group", { name: "Item 2", exact: true });
  await second.getByRole("textbox", { name: "Item name" }).fill("Tripods");
  await builder.getByRole("button", { name: "Save and use checklist" }).click();
  assert.match(await builder.getByRole("alert").innerText(), /distinct item name/);
  await second.getByRole("textbox", { name: "Item name" }).fill("Camera bag");
  assert.ok(await builder.evaluate(dialog => dialog.scrollWidth === dialog.clientWidth));
  page.once("dialog", dialog => dialog.dismiss());
  await builder.getByRole("button", { name: "Save and use checklist" }).click();
  await builder.waitFor();
  page.once("dialog", dialog => dialog.accept());
  await builder.getByRole("button", { name: "Save and use checklist" }).click();
  await builder.waitFor({ state: "hidden" });
  assert.equal(await page.locator("#kit-name").innerText(), "Camera checkout");
  assert.equal(await page.locator("#metric-quantity").innerText(), "0 / 4");
  await type("Two stands and one camera bag");
  await count("Tripod", "2 / 3");
  await type("One tripod");
  assert.equal(await page.locator("#step").innerText(), "Confirm count");
  await page.getByRole("button", { name: "Add 1", exact: true }).click();
  await count("Tripod", "3 / 3");
  await page.getByRole("button", { name: "Undo last change" }).click();
  await type("One tripod");
  await page.getByRole("button", { name: "Set total to 1", exact: true }).click();
  await count("Tripod", "1 / 3");
  await page.getByRole("button", { name: "Undo last change" }).click();
  await count("Tripod", "2 / 3");
  await page.getByRole("button", { name: "Confirm shortage" }).click();
  await page.getByRole("button", { name: "Save return" }).click();
  const pdfEvent = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download PDF", exact: false }).click();
  const pdf = await pdfEvent;
  assert.match(pdf.suggestedFilename(), /^PB-.*\.pdf$/);
  assert.match((await readFile(await pdf.path())).subarray(0, 8).toString(), /^%PDF-1\./);
  if (process.env.PACKBACK_TEST_PDF) await pdf.saveAs(process.env.PACKBACK_TEST_PDF);
  const csvEvent = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download CSV", exact: true }).click();
  const csv = await readFile(await (await csvEvent).path(), "utf8");
  assert.match(csv, /"Camera checkout","CAM-10".*"Tripod","3","2","1","0","Short"/);
  await page.reload();
  assert.equal(await page.locator("#kit-name").innerText(), "Camera checkout");
  assert.equal(await page.locator("#step").innerText(), "Saved");
  await page.getByRole("button", { name: "Reports", exact: true }).click();
  const history = page.getByRole("dialog", { name: "Saved reports" });
  assert.match(await history.innerText(), /Camera checkout/);
  assert.match(await history.innerText(), /Event AV kit/);
  const historyDownload = page.waitForEvent("download");
  await history.getByRole("button", { name: /Download Camera checkout.*as PDF/ }).click();
  assert.equal((await historyDownload).suggestedFilename(), pdf.suggestedFilename());
  await history.getByRole("button", { name: "Close saved reports" }).click();
  await page.getByRole("button", { name: "Edit checklist" }).click();
  const editor = page.getByRole("dialog", { name: "Edit checklist" });
  await editor.getByRole("group", { name: "Item 1", exact: true }).getByRole("spinbutton").fill("4");
  await editor.getByRole("button", { name: "Save and use checklist" }).click();
  await editor.waitFor({ state: "hidden" });
  await count("Tripod", "— / 4");
  await page.getByLabel("Active checklist").selectOption({ label: "Event AV kit · Sample" });
  await count("Microphones", "— / 2");
  await page.getByLabel("Active checklist").selectOption({ label: "Camera checkout" });
  await count("Tripod", "— / 4");
  assert.deepEqual(errors, []);
  console.log("Chrome passed the sample and custom check-ins, microphone states, form validation, checklist switching, editing, report history, PDF, TXT and CSV downloads, reload, six viewport widths, and reduced motion.");
} finally {
  await browser.close();
}
