import { kit } from "./kit.mjs";
import { advance, greeting, initialState, rowStatus } from "./agent.mjs";
import { startLocalRecording } from "./local-voice.mjs";

const byId = id => document.getElementById(id);
const storageKey = "packback.latest-return.v1";
const recognitionType = window.SpeechRecognition || window.webkitSpeechRecognition;
const speechLanguage = "en-IN";
const offlineOptions = { langs: [speechLanguage], processLocally: true };
const transcript = byId("transcript");
const mic = byId("mic");
const input = byId("text-input");
const offline = byId("offline");
const windowsVoice = byId("windows-voice");
let state = initialState(kit);
let recognition = null;
let speaking = null;
let muted = !("speechSynthesis" in window);
let offlineReady = false;
let useWindowsVoice = false;
let busy = false;

function appendTurn(role, content) {
  const turn = document.createElement("div");
  turn.className = `turn ${role}`;
  const label = document.createElement("strong");
  label.textContent = role === "user" ? "You" : "PackBack";
  turn.append(label, document.createTextNode(content));
  transcript.append(turn);
  transcript.scrollTop = transcript.scrollHeight;
}

function syncSpeechControls(status) {
  byId("voice-status").textContent = status;
  mic.disabled = (!recognitionType && !useWindowsVoice) || Boolean(speaking) || busy;
  mic.setAttribute("aria-pressed", String(Boolean(recognition)));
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
  kit.items.forEach((item, index) => {
    const record = state.rows[index];
    const status = rowStatus(record, item);
    if (record.count !== null && (record.count === item.expected || record.confirmed)) complete += 1;
    const row = document.createElement("tr");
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
    label.textContent = status;
    label.className = status === "Returned" ? "returned" : status === "Pending" ? "" : "exception";
    row.append(name, count, label);
    rowList.append(row);
  });
  byId("progress-label").textContent = `${complete} of ${kit.items.length} item types checked`;
  byId("progress").max = kit.items.length;
  byId("progress").value = complete;
  byId("step").textContent = { count: "Checking", review: "Ready to save", saved: "Saved" }[state.phase];
  byId("review-actions").hidden = state.phase !== "review";
  byId("report").hidden = state.phase !== "saved";
  byId("controls").hidden = state.phase === "saved";
  byId("voice-help").hidden = state.phase === "saved";
  if (state.report) {
    const exceptions = state.report.items.filter(item => item.status !== "Returned" || item.damage).length;
    byId("report-detail").textContent = `${state.report.id} · ${exceptions} item ${exceptions === 1 ? "type needs" : "types need"} follow-up · Saved in this browser`;
  }
}

function turn(content, aloud = false) {
  const reply = advance(kit, state, content, report => localStorage.setItem(storageKey, JSON.stringify(report)));
  appendTurn("user", content);
  appendTurn("agent", reply);
  render();
  if (aloud) say(reply);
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
  stopListening();
  stopSpeech();
  syncSpeechControls(recognitionType ? "Ready for your reply" : "Text mode");
  turn(content);
});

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

byId("download").addEventListener("click", () => {
  const report = state.report;
  if (!report) return;
  const summary = [
    `PackBack equipment return ${report.id}`,
    `${report.kit} (${report.reference})`,
    `Saved ${report.savedAt}`, "", "Items (returned / expected)", "",
    ...report.items.map(item => `- ${item.item}: ${item.returned} / ${item.expected} · ${item.status}${item.damage ? ` · Condition: ${item.damage}` : ""}`),
    "",
  ].join("\n");
  const url = URL.createObjectURL(new Blob([summary], { type: "text/plain;charset=utf-8" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `${report.id}.txt`;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
});

byId("new-return").addEventListener("click", () => {
  if (state.phase !== "saved" && (state.rows.some(row => row.count !== null || row.note))
    && !window.confirm("Start a new return and clear this draft?")) return;
  stopListening();
  stopSpeech();
  state = initialState(kit);
  transcript.replaceChildren();
  appendTurn("agent", greeting(kit));
  render();
  syncSpeechControls(recognitionType ? "Ready to talk" : "Text mode");
  (recognitionType ? mic : input).focus();
});

byId("kit-name").textContent = kit.name;
byId("kit-reference").textContent = kit.reference;
input.placeholder = recognitionType ? "Or type a reply" : "Type a reply";
if (!recognitionType) byId("voice-help-text").textContent = "Voice input is unavailable here. Open in Google Chrome or type a reply.";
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

try {
  const report = JSON.parse(localStorage.getItem(storageKey));
  if (report?.version === 1 && report.reference === kit.reference
    && report.items?.length === kit.items.length
    && kit.items.every((item, index) => report.items[index].item === item.name
      && report.items[index].expected === item.expected)) {
    state.phase = "saved";
    state.report = report;
    state.rows = report.items.map((item, index) => ({
      id: kit.items[index].id, count: item.returned, note: item.damage, confirmed: true,
    }));
  }
} catch {
  // A blocked browser store or damaged old report should not prevent a new check-in.
}
appendTurn("agent", state.report ? "Your latest saved return is ready to download. Choose New return to check in another kit." : greeting(kit));
render();
