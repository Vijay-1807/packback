import { kit as sampleKit } from "./kit.mjs";
import { advance, greeting, initialState, rowStatus } from "./agent.mjs";
import { startLocalRecording } from "./local-voice.mjs";
import { createChecklist, reportCsv, reportText, speechExample } from "./checklists.mjs";
import { bindChecklistEditor } from "./checklist-editor.mjs";
import { downloadPdf } from "./report-pdf.mjs";

const byId = id => document.getElementById(id);
const workspaceKey = "packback.workspace.v1";
const historyKey = "packback.report-history.v1";
const select = byId("checklist-select");
const recognitionType = window.SpeechRecognition || window.webkitSpeechRecognition;
const speechLanguage = "en-IN";
const offlineOptions = { langs: [speechLanguage], processLocally: true };
const transcript = byId("transcript");
const mic = byId("mic");
const input = byId("text-input");
const offline = byId("offline");
const windowsVoice = byId("windows-voice");
const workspace = readStorage(workspaceKey);
let checklists = [sampleKit];
for (const stored of Array.isArray(workspace?.checklists) ? workspace.checklists : []) {
  try {
    if (typeof stored.id === "string" && !checklists.some(item => item.id === stored.id)) checklists.push(createChecklist(stored));
  } catch {
    // One damaged checklist should not prevent the others from opening.
  }
}
let kit = checklists.find(item => item.id === workspace?.activeId) ?? sampleKit;
const previousReports = readStorage(historyKey);
const legacyReport = readStorage("packback.latest-return.v1");
let reports = (Array.isArray(previousReports) ? previousReports : [legacyReport]).filter(
  report => report?.version === 1 && typeof report.id === "string" && Array.isArray(report.items),
).slice(0, 10);
let state = initialState(kit);
let recognition = null;
let speaking = null;
let muted = !("speechSynthesis" in window);
let offlineReady = false;
let useWindowsVoice = false;
let busy = false;
let followTranscript = true;

function readStorage(key) {
  try { return JSON.parse(localStorage.getItem(key)); }
  catch { return null; }
}

function updateWorkspaceMessage(message = "") {
  const notice = byId("workspace-notice");
  notice.textContent = message;
  notice.hidden = !message;
}

function renderChecklistPicker() {
  select.replaceChildren();
  for (const checklist of checklists) {
    select.add(new Option(checklist.id === sampleKit.id ? "Event AV kit · Sample" : checklist.name, checklist.id));
  }
  select.value = kit.id;
  byId("edit-checklist").disabled = kit.id === sampleKit.id;
  byId("kit-name").textContent = kit.name;
  byId("kit-reference-group").hidden = !kit.reference;
  byId("kit-reference").textContent = kit.reference;
  const example = speechExample(kit);
  byId("command-example").textContent = `Say “add one ${example}” to increase a count, “remove one ${example}” to decrease it, or “set ${example} to one” to enter a total.`;
}

function scrollToLatest() {
  transcript.scrollTop = transcript.scrollHeight;
}

transcript.addEventListener("scroll", () => {
  followTranscript = transcript.scrollHeight - transcript.clientHeight - transcript.scrollTop < 12;
});
new ResizeObserver(() => {
  if (followTranscript) scrollToLatest();
}).observe(transcript);

function appendTurn(role, content) {
  const turn = document.createElement("div");
  turn.className = `turn ${role}`;
  const label = document.createElement("strong");
  label.textContent = role === "user" ? "You" : "PackBack";
  turn.append(label, document.createTextNode(content));
  transcript.append(turn);
  followTranscript = true;
  scrollToLatest();
}

function syncSpeechControls(status) {
  byId("voice-status").textContent = status;
  byId("conversation-title").closest(".conversation").dataset.voice = speaking ? "speaking"
    : busy ? "working" : recognition ? "listening" : "ready";
  mic.disabled = (!recognitionType && !useWindowsVoice) || Boolean(speaking) || busy;
  mic.setAttribute("aria-pressed", String(Boolean(recognition)));
  mic.setAttribute("aria-busy", String(busy));
  byId("mic-label").textContent = busy ? "Working on your reply" : recognition ? "Finish listening" : "Talk to PackBack";
  byId("mute").textContent = muted ? "Unmute replies" : "Mute replies";
  byId("mute").setAttribute("aria-pressed", String(muted));
}

function stopSpeech() {
  const hadSpeech = Boolean(speaking);
  speaking = null;
  if (hadSpeech) window.speechSynthesis.cancel();
}

function say(text) {
  stopSpeech();
  if (muted) {
    syncSpeechControls("Ready for your reply");
    return;
  }
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = speechLanguage;
  utterance.rate = 1;
  const voices = window.speechSynthesis.getVoices();
  const localEnglish = voices.find(voice => voice.localService && voice.lang.toLowerCase() === "en-in")
    ?? voices.find(voice => voice.localService && voice.lang.toLowerCase().startsWith("en"));
  if (localEnglish) {
    utterance.voice = localEnglish;
    utterance.lang = localEnglish.lang;
  }
  const finish = () => {
    if (speaking !== utterance) return;
    speaking = null;
    syncSpeechControls("Ready for your reply");
  };
  utterance.onend = finish;
  utterance.onerror = finish;
  speaking = utterance;
  syncSpeechControls("PackBack is speaking");
  try {
    window.speechSynthesis.speak(utterance);
  } catch {
    finish();
  }
}

function render() {
  const rowList = byId("kit-rows");
  rowList.replaceChildren();
  let complete = 0;
  let returned = 0;
  let expected = 0;
  let exceptions = 0;
  kit.items.forEach((item, index) => {
    const record = state.rows[index];
    const status = rowStatus(record, item);
    if (record.count !== null && (record.count === item.expected || record.confirmed)) complete += 1;
    returned += record.count ?? 0;
    expected += item.expected;
    if (record.note || (record.count !== null && record.count !== item.expected)) exceptions += 1;
    const row = document.createElement("tr");
    row.dataset.status = status.toLowerCase().replace(" ", "-");
    if (state.phase === "count" && !state.bulkPending && (state.active ?? kit.items[0].id) === item.id) {
      row.dataset.active = "true";
    }
    const name = document.createElement("th");
    name.scope = "row";
    name.textContent = item.name;
    if (record.note) {
      const note = document.createElement("span");
      note.className = "damage-note";
      note.textContent = record.note;
      name.append(note);
    }
    const count = document.createElement("td");
    count.textContent = `${record.count ?? "—"} / ${item.expected}`;
    const label = document.createElement("td");
    const statusTag = document.createElement("span");
    statusTag.textContent = status;
    statusTag.className = "item-status";
    label.append(statusTag);
    row.append(name, count, label);
    rowList.append(row);
  });
  byId("progress-label").textContent = `${complete} of ${kit.items.length} item types checked`;
  byId("metric-checked").textContent = `${complete} / ${kit.items.length}`;
  byId("metric-quantity").textContent = `${returned} / ${expected}`;
  byId("metric-exceptions").textContent = exceptions;
  byId("progress").max = kit.items.length;
  byId("progress").value = complete;
  byId("step").dataset.phase = state.phase;
  byId("step").textContent = state.bulkPending ? "Confirm kit" : state.pendingCount ? "Confirm count"
    : { count: "Checking", review: "Ready to save", saved: "Saved" }[state.phase];
  byId("undo").disabled = !state.previousRows && !state.bulkPending;
  byId("undo").textContent = state.bulkPending ? "Cancel kit update" : "Undo last change";
  byId("check-all").disabled = state.bulkPending;
  byId("review-actions").hidden = state.phase !== "review";
  byId("report").hidden = state.phase !== "saved";
  byId("controls").hidden = state.phase === "saved";
  byId("voice-help").hidden = state.phase === "saved";
  renderNext();
  if (state.report) {
    const exceptions = state.report.items.filter(item => item.status !== "Returned" || item.damage).length;
    byId("report-detail").textContent = `${state.report.id} · ${exceptions} item ${exceptions === 1 ? "type needs" : "types need"} follow-up · Saved in this browser`;
  }
}

function renderNext() {
  const card = byId("next-item");
  card.hidden = state.phase !== "count";
  if (card.hidden) return;
  const first = byId("next-primary");
  const second = byId("next-secondary");
  second.hidden = false;
  if (state.bulkPending) {
    byId("next-title").textContent = "Is the whole kit back?";
    byId("next-detail").textContent = "Confirm the physical count before setting every item to its expected quantity.";
    first.textContent = "Yes, all returned";
    first.dataset.reply = "Yes";
    second.textContent = "Cancel";
    second.dataset.reply = "No";
    return;
  }
  if (state.pendingCount) {
    const { itemId, quantity } = state.pendingCount;
    const item = kit.items.find(entry => entry.id === itemId);
    const row = state.rows.find(entry => entry.id === itemId);
    byId("next-title").textContent = `Confirm the count for ${item.name}`;
    byId("next-detail").textContent = `Currently ${row.count} of ${item.expected}. Is ${quantity} an addition or the returned total?`;
    first.textContent = `Add ${quantity}`;
    first.dataset.reply = "Add it";
    second.textContent = `Set total to ${quantity}`;
    second.dataset.reply = "Set total";
    return;
  }
  if (!state.active && state.rows.every((row, index) =>
    row.count !== null && (row.count === kit.items[index].expected || row.confirmed))) {
    byId("next-title").textContent = "Review your changes";
    byId("next-detail").textContent = "Use voice or text to correct a count, then review the handoff again.";
    first.textContent = "Review return";
    first.dataset.reply = "Finish";
    second.hidden = true;
    return;
  }
  const item = kit.items.find(entry => entry.id === state.active) ?? kit.items[0];
  const row = state.rows.find(entry => entry.id === item.id);
  byId("next-title").textContent = `Next: ${item.name}`;
  byId("next-detail").textContent = row.count === null ? `Expected ${item.expected}. Count what came back.`
    : `${row.count} returned out of ${item.expected}. Confirm or correct the count.`;
  first.textContent = `Set to ${item.expected}`;
  first.dataset.reply = `Set ${item.spoken ?? item.name} to ${item.expected}`;
  if (row.count > item.expected) {
    second.textContent = "Keep extra";
    second.dataset.reply = "Keep extra";
  } else if (row.count !== null && row.count < item.expected && !row.confirmed) {
    second.textContent = "Confirm shortage";
    second.dataset.reply = "The rest is missing";
  } else {
    second.textContent = "Mark missing";
    second.dataset.reply = `Set ${item.spoken ?? item.name} to zero`;
  }
}

function turn(content, aloud = false) {
  const reply = advance(kit, state, content, report => {
    const nextHistory = [report, ...reports].slice(0, 10);
    localStorage.setItem(historyKey, JSON.stringify(nextHistory));
    reports = nextHistory;
  });
  appendTurn("user", content);
  appendTurn("agent", reply);
  render();
  if (aloud) say(reply);
}

function sendCommand(content) {
  stopListening();
  stopSpeech();
  syncSpeechControls(recognitionType || useWindowsVoice ? "Ready for your reply" : "Text mode");
  turn(content);
}

function stopListening() {
  const previous = recognition;
  recognition = null;
  busy = false;
  if (previous) previous.abort();
}

const errors = {
  "not-allowed": "Microphone access was denied. Allow it in Chrome’s site settings or type below.",
  "service-not-allowed": "Speech recognition is unavailable in this browser. Try Chrome or type below.",
  "audio-capture": "No microphone was found. Connect one or type below.",
  "no-speech": "I didn’t hear anything. Tap to try again.",
  network: "The browser speech service could not connect. Try again or type below.",
};

async function windowsTurn() {
  let controller;
  let heard = "";
  let error = "";
  const listener = {
    stop: () => {
      busy = true;
      syncSpeechControls("Recognizing on this PC…");
      controller?.stop();
    },
    abort: () => controller?.abort(),
  };
  recognition = listener;
  busy = true;
  syncSpeechControls("Opening the microphone…");
  try {
    controller = await startLocalRecording(
      text => { heard = text.trim().slice(0, 300); },
      message => { error = message; },
      () => {
        if (recognition !== listener) return;
        recognition = null;
        busy = false;
        syncSpeechControls(error || (heard ? "Ready for your reply" : "No speech was captured. Tap to try again."));
        if (heard && !error) turn(heard, true);
      },
    );
    if (recognition !== listener) {
      controller.abort();
      return;
    }
    busy = false;
    syncSpeechControls("Listening… Tap again when ready.");
  } catch (error) {
    if (recognition !== listener) return;
    recognition = null;
    busy = false;
    syncSpeechControls(error.name === "NotAllowedError" ? errors["not-allowed"] : errors["audio-capture"]);
  }
}

mic.addEventListener("click", () => {
  if (recognition) {
    recognition.stop();
    return;
  }
  if (useWindowsVoice) {
    void windowsTurn();
    return;
  }
  const listener = new recognitionType();
  listener.lang = speechLanguage;
  if (offlineReady) listener.processLocally = true;
  listener.continuous = false;
  listener.interimResults = false;
  recognition = listener;
  let heard = "";
  let error = "";
  listener.onresult = event => {
    heard = Array.from(event.results).filter(result => result.isFinal)
      .map(result => result[0].transcript).join(" ").trim().slice(0, 300);
  };
  listener.onerror = event => {
    if (recognition !== listener) return;
    error = errors[event.error] ?? "Speech recognition stopped. Tap to retry or type below.";
    if (event.error !== "no-speech" && event.error !== "aborted") byId("voice-help").open = true;
    syncSpeechControls(error);
  };
  listener.onend = () => {
    if (recognition !== listener) return;
    recognition = null;
    syncSpeechControls(error || (heard ? "Ready for your reply" : "No speech was captured. Tap to try again or type below."));
    if (heard && !error) turn(heard, true);
  };
  try {
    syncSpeechControls("Listening…");
    listener.start();
  } catch {
    recognition = null;
    syncSpeechControls("The microphone couldn’t start. Tap to retry or type below.");
  }
});

byId("text-form").addEventListener("submit", event => {
  event.preventDefault();
  const content = input.value.trim();
  if (!content) return;
  input.value = "";
  sendCommand(content);
});

byId("undo").addEventListener("click", () => sendCommand(state.bulkPending ? "No" : "Undo last change"));
byId("check-all").addEventListener("click", () => sendCommand("Mark all returned"));
byId("next-primary").addEventListener("click", event => sendCommand(event.currentTarget.dataset.reply));
byId("next-secondary").addEventListener("click", event => sendCommand(event.currentTarget.dataset.reply));

byId("mute").addEventListener("click", () => {
  muted = !muted;
  if (muted) stopSpeech();
  syncSpeechControls(recognition ? "Listening…" : recognitionType ? "Ready for your reply" : "Text mode");
});
if (!("speechSynthesis" in window)) byId("mute").hidden = true;

byId("save").addEventListener("click", () => {
  stopListening();
  stopSpeech();
  syncSpeechControls("Ready for your reply");
  turn("Save the return");
  if (state.report) byId("download").focus();
});

byId("edit").addEventListener("click", () => {
  if (state.phase !== "review") return;
  stopListening();
  stopSpeech();
  syncSpeechControls("Ready for your reply");
  turn("No");
  input.focus();
});

function downloadReport(report, format) {
  if (!report) return;
  const csv = format === "csv";
  const content = csv ? "\uFEFF" + reportCsv(report) : reportText(report);
  const url = URL.createObjectURL(new Blob([content], { type: csv ? "text/csv;charset=utf-8" : "text/plain;charset=utf-8" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `${report.id}.${format}`;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function exportPdf(report, button, status) {
  if (!report) return;
  button.disabled = true;
  button.setAttribute("aria-busy", "true");
  status.hidden = false;
  status.textContent = "Preparing PDF…";
  try {
    await downloadPdf(report);
    status.textContent = "PDF download started.";
  } catch {
    status.textContent = "PDF couldn’t be generated. Try again or download a different format.";
  } finally {
    button.disabled = false;
    button.removeAttribute("aria-busy");
  }
}

byId("download").addEventListener("click", event => exportPdf(state.report, event.currentTarget, byId("pdf-status")));
byId("download-text").addEventListener("click", () => downloadReport(state.report, "txt"));
byId("download-csv").addEventListener("click", () => downloadReport(state.report, "csv"));

function confirmDraft(message) {
  return state.phase === "saved" || !state.rows.some(row => row.count !== null || row.note) || window.confirm(message);
}

function stopConversation() {
  stopListening();
  stopSpeech();
  syncSpeechControls(recognitionType || useWindowsVoice ? "Ready to talk" : "Text mode");
}

function startReturn() {
  stopConversation();
  state = initialState(kit);
  byId("pdf-status").hidden = true;
  transcript.replaceChildren();
  appendTurn("agent", greeting(kit));
  renderChecklistPicker();
  render();
}

byId("new-return").addEventListener("click", () => {
  if (!confirmDraft("Start a new return and clear this draft?")) return;
  updateWorkspaceMessage();
  startReturn();
  (recognitionType || useWindowsVoice ? mic : input).focus();
});

function openChecklist(checklist, library) {
  localStorage.setItem(workspaceKey, JSON.stringify({
    activeId: checklist.id,
    checklists: library.filter(entry => entry.id !== sampleKit.id),
  }));
  kit = checklist;
  checklists = library;
  startReturn();
}

select.addEventListener("change", () => {
  const selected = checklists.find(entry => entry.id === select.value);
  if (!selected || !confirmDraft("Switch checklists and clear this unfinished return?")) {
    select.value = kit.id;
    return;
  }
  updateWorkspaceMessage();
  try { openChecklist(selected, checklists); }
  catch {
    select.value = kit.id;
    updateWorkspaceMessage("PackBack couldn’t save the active checklist to browser storage. Try again.");
  }
});

const showEditor = bindChecklistEditor(checklist => {
  if (!confirmDraft("Use this checklist and clear the unfinished return?")) return false;
  const library = checklists.some(entry => entry.id === checklist.id)
    ? checklists.map(entry => entry.id === checklist.id ? checklist : entry) : [...checklists, checklist];
  openChecklist(checklist, library);
  updateWorkspaceMessage(`${checklist.name} saved and ready for check-in.`);
  return true;
});
byId("create-checklist").addEventListener("click", () => {
  stopConversation();
  showEditor();
});
byId("edit-checklist").addEventListener("click", () => {
  stopConversation();
  showEditor(kit);
});

const reportsDialog = byId("reports-dialog");
byId("open-reports").addEventListener("click", () => {
  stopConversation();
  const list = byId("report-list");
  byId("history-pdf-status").hidden = true;
  list.replaceChildren();
  if (!reports.length) {
    const empty = document.createElement("p");
    empty.className = "empty-reports";
    empty.textContent = "No saved returns yet. Finish a check-in to download its handoff here.";
    list.append(empty);
  }
  for (const report of reports) {
    const entry = document.createElement("section");
    entry.className = "history-entry";
    const title = document.createElement("h3");
    title.textContent = report.kit;
    const detail = document.createElement("p");
    const followUps = report.items.filter(item => item.status !== "Returned" || item.damage).length;
    detail.textContent = `${new Date(report.savedAt).toLocaleString()} · ${followUps} to follow up · ${report.id}`;
    const copy = document.createElement("div");
    copy.append(title, detail);
    const actions = document.createElement("div");
    actions.className = "report-actions";
    for (const format of ["pdf", "csv", "txt"]) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = format === "pdf" ? "primary" : "quiet";
      button.textContent = format.toUpperCase();
      button.setAttribute("aria-label", `Download ${report.kit} ${report.id} as ${format.toUpperCase()}`);
      button.addEventListener("click", () => {
        if (format === "pdf") void exportPdf(report, button, byId("history-pdf-status"));
        else downloadReport(report, format);
      });
      actions.append(button);
    }
    entry.append(copy, actions);
    list.append(entry);
  }
  reportsDialog.showModal();
});
byId("close-reports").addEventListener("click", () => reportsDialog.close());

input.placeholder = recognitionType ? "Or type a reply" : "Type a reply";
if (!recognitionType) {
  byId("voice-help-text").textContent = "Voice input is unavailable here. Open in Google Chrome or type a reply.";
  byId("voice-help").open = true;
}
syncSpeechControls(recognitionType ? "Ready to talk" : "Text mode");

function enableLocalVoice() {
  offlineReady = true;
  offline.hidden = true;
  if (!useWindowsVoice) byId("voice-help-text").textContent = "Offline speech recognition is ready on this device. Allow the microphone to start.";
}

async function checkLocalVoice() {
  if (!recognitionType?.available || !recognitionType.install) return;
  try {
    const availability = await recognitionType.available(offlineOptions);
    if (availability === "available") enableLocalVoice();
    if (availability === "downloadable" || availability === "downloading") offline.hidden = false;
  } catch {
    // Some browsers restrict language pack access. Standard browser speech is still available.
  }
}

offline.addEventListener("click", async () => {
  offline.disabled = true;
  offline.textContent = "Downloading language pack…";
  try {
    if (await recognitionType.install(offlineOptions)) {
      enableLocalVoice();
      return;
    }
  } catch {
    // Keep online recognition and typed input available if download fails.
  }
  offline.disabled = false;
  offline.textContent = "Retry offline download";
  byId("voice-help-text").textContent = "The offline language pack couldn’t download. Try again, use browser speech, or type.";
});
checkLocalVoice();

async function checkWindowsVoice() {
  if (!["127.0.0.1", "localhost"].includes(location.hostname)
    || !navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) return;
  try {
    const result = await fetch("/local-speech");
    if (result.ok && (await result.json()).windowsSpeech) windowsVoice.hidden = false;
  } catch {
    // Static hosting only needs the browser speech path.
  }
}
windowsVoice.addEventListener("click", () => {
  stopListening();
  stopSpeech();
  useWindowsVoice = !useWindowsVoice;
  windowsVoice.textContent = useWindowsVoice ? "Use Chrome speech" : "Use Windows speech";
  windowsVoice.setAttribute("aria-pressed", String(useWindowsVoice));
  byId("voice-help-text").textContent = useWindowsVoice
    ? "Windows speech runs on this PC. Tap to start, then tap again when you finish speaking."
    : "Use Chrome and allow the microphone. Your browser may process audio online.";
  syncSpeechControls("Ready for your reply");
});
checkWindowsVoice();

const latest = reports[0];
if (latest && (latest.checklistId === kit.id || (!latest.checklistId && kit.id === sampleKit.id))
  && latest.reference === kit.reference && latest.items.length === kit.items.length
  && kit.items.every((item, index) => latest.items[index].item === item.name
    && latest.items[index].expected === item.expected)) {
  state.phase = "saved";
  state.report = latest;
  state.rows = latest.items.map((item, index) => ({
    id: kit.items[index].id, count: item.returned, note: item.damage, confirmed: true,
  }));
}
renderChecklistPicker();
appendTurn("agent", state.report ? "Your latest saved return is ready to download. Choose New return to check in another kit." : greeting(kit));
render();
