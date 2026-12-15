const numbers = { zero: 0, no: 0, none: 0, a: 1, an: 1, one: 1, single: 1, two: 2, both: 2,
  three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const quantity = `(?:\\d{1,3}|${Object.keys(numbers).join("|")})`;
const fault = /\b(damag\w*|broke\w*|crack\w*|bent|fray\w*|torn|defective|faulty|doesn.t work|won.t work|not working)\b/i;
const missing = /\b(missing|lost|can.t find|couldn.t find|still looking)\b/i;
const negative = /\b(not|never|isn.t|aren.t|weren.t|wasn.t)\b/i;
const removal = /\b(?:remove[ds]?|subtract(?:ed)?|take out|took out|delete[ds]?|clear(?:ed)?)\b/;

export function initialState(kit) {
  return {
    rows: kit.items.map(item => ({ id: item.id, count: null, note: "", confirmed: false })),
    active: null,
    phase: "count",
    report: null,
  };
}

export function rowStatus(row, item) {
  if (row.count === null) return "Pending";
  if (row.count < item.expected) return row.confirmed ? "Short" : "Check short";
  if (row.count > item.expected) return row.confirmed ? "Extra" : "Check extra";
  return row.note ? "Damaged" : "Returned";
}

export function greeting(kit) {
  return `Ready to check in the ${kit.name}. Tell me what you have, one item or several at once. You can start with “both microphones and one mixer.”`;
}

export function advance(kit, state, input, persist) {
  const original = input.trim();
  const text = original.toLowerCase().replace(/[’‘]/g, "'")
    .replace(/\bx[ .]+l[ .]+r\b/g, "xlr").replace(/\bh[ .]+d[ .]+m[ .]+i\b/g, "hdmi");
  if (state.phase === "saved") return "This return is saved. Download the report or start a new return.";
  const yes = /^(?:yes(?: please| save(?: it)?)?|confirm(?: return)?|save(?: it| the report| the return)?|looks good|go ahead)[.! ]*$/;
  const no = /^(?:no|no thanks|don.t save|wait|cancel)[.! ]*$/;
  if (state.phase === "review" && yes.test(text)) {
    const timestamp = new Date();
    const report = { version: 1, id: `PB-${timestamp.getTime().toString(36).toUpperCase()}`,
      kit: kit.name, reference: kit.reference, savedAt: timestamp.toISOString(),
      items: kit.items.map((item, index) => ({ item: item.name, expected: item.expected,
        returned: state.rows[index].count, status: rowStatus(state.rows[index], item),
        damage: state.rows[index].note })) };
    try {
      persist(report);
    } catch {
      return "Your browser could not save the report. Your counts are still here. Free some browser storage and try saving again.";
    }
    state.report = report;
    state.phase = "saved";
    return `Return saved. Your handoff report is ready to download.`;
  }
  if (state.phase === "review" && no.test(text)) {
    state.phase = "count";
    return "Okay. Tell me which item to change. Say “finish” when you’re ready to review again.";
  }
  if (/^(?:finish|done|review|save|save the report|save the return)[.! ]*$/.test(text)) {
    return promptForNext(kit, state, "");
  }

  const active = kit.items.find(item => item.id === state.active);
  if (active && /^keep (?:the )?extra[.! ]*$/.test(text)) {
    const row = state.rows.find(entry => entry.id === active.id);
    if (row.count > active.expected) {
      row.confirmed = true;
      return promptForNext(kit, state, "Extra quantity recorded. ");
    }
  }
  const updates = new Set();
  const clarification = [];
  let removalMode;
  // Each clause keeps counts and damage attached to the item that was spoken.
  for (const clause of text.replace(/\b(?:but|then)\b/g, ".").match(/[^,;.!?]+/g)?.flatMap(
    sentence => sentence.trim().split(/\s+and\s+/).map((part, index) => ({ part, continued: index > 0 })),
  ) ?? []) {
    if (!clause.continued) removalMode = undefined;
    const edit = applyRemoval(kit, state, clause.part, removalMode, updates);
    if (edit) {
      removalMode = edit.action;
      clarification.push(edit.reply);
      continue;
    }
    const wording = clause.part;
    const names = kit.items.flatMap(item => Array.from(wording.matchAll(new RegExp(`\\b(?:${item.aliases})\\b`, "gi")),
      match => ({ item, match }))).sort((a, b) => a.match.index - b.match.index);
    for (let index = 0; index < names.length; index += 1) {
      const { item, match } = names[index];
      const previous = names[index - 1]?.match;
      const cursor = match.index + match[0].length;
      const before = wording.slice(previous ? previous.index + previous[0].length : 0, match.index);
      const after = wording.slice(cursor, names[index + 1]?.match.index ?? wording.length);
      const afterPattern = index + 1 < names.length ? /^(?::\s*|\s+(?:is|are|to)\s+)/ : /^\s*(?::\s*|(?:is|are|to)\s+)?/;
      const afterStart = after.match(afterPattern);
      const prefix = before.match(new RegExp(`\\b(${quantity})\\s+(?:(?:x|of the|damaged|broken|cracked)\\s+)?$`));
      const suffix = afterStart && after.slice(afterStart[0].length).match(new RegExp(`^(${quantity})\\b`));
      const row = state.rows.find(entry => entry.id === item.id);
      const negation = /\b(?:not|didn.t|don.t|never)\b[^,]*$/.test(before) ? "not " : "";
      const phrase = `${negation}${prefix?.[0] ?? ""}${match[0]}${index + 1 < names.length ? "" : after}`;
      if (applyEvidence(item, row, phrase, prefix?.[1] ?? suffix?.[1])) updates.add(item.id);
    }
    if (!names.length && active && !updates.size) {
      const row = state.rows.find(entry => entry.id === active.id);
      const count = wording.trim().match(new RegExp(`^(?:i (?:have|found) |there (?:are|is) |only )?(${quantity})(?: here| back| returned| found| of them| in (?:the|my) (?:case|bag))?(?: now| total)?$`));
      if (count || /^(?:it.s |they.re |the rest (?:is|are) )?(?:still )?(?:missing|lost|can.t find (?:it|them))[. ]*$/.test(wording.trim())) {
        if (applyEvidence(active, row, wording, count?.[1])) updates.add(active.id);
      }
    }
  }
  if (!updates.size && !clarification.length) {
    return state.phase === "review"
      ? "Say “save” to confirm this return, or tell me which item to change."
      : `I couldn’t match that to a count or condition. Try ${active ? `“${active.expected} ${active.name}”` : "“two microphones and one mixer”"}.`;
  }
  const receipt = kit.items.filter(item => updates.has(item.id)).map(item => {
    const row = state.rows.find(entry => entry.id === item.id);
    if (row.count === null) return row.note ? `${item.name} issue noted` : `${item.name}, count pending`;
    return `${item.name}, ${row.count} of ${item.expected}${row.note ? ", damaged" : ""}`;
  }).join(". ");
  return promptForNext(kit, state, `${receipt ? `Updated. ${receipt}. ` : ""}${clarification.length ? clarification.join(" ") + " " : ""}`);
}

function applyEvidence(item, row, phrase, number) {
  const spokenCount = number === "both" ? 2 : number === undefined ? undefined : numbers[number] ?? Number(number);
  const mark = phrase.match(fault);
  const beforeFault = mark ? phrase.slice(0, mark.index).trim() : "";
  const clearDamage = /\b(?:undamaged|in good condition|no damage|works fine)\b/.test(phrase)
    || (mark && /\b(?:not|isn.t|aren.t|wasn.t|weren.t|no longer)$/.test(beforeFault));
  const absent = missing.test(phrase) && !negative.test(phrase);
  const returned = /\b(returned|present|here|back|found|in the (?:case|bag|box))\b/.test(phrase)
    && !negative.test(phrase);
  if (clearDamage) row.note = "";
  if (mark && !clearDamage) row.note = phrase.trim().slice(0, 180);
  if (absent && (!mark || !returned)) {
    if (/\b(?:the rest|rest (?:is|are))\b/.test(phrase) && row.count !== null) {
      row.confirmed = true;
      return true;
    }
    row.count = Math.max(0, item.expected - (spokenCount ?? (item.expected === 1 ? 1 : item.expected)));
    row.confirmed = true;
    return true;
  }
  if (spokenCount !== undefined && !negative.test(phrase) && !(mark && !returned)) {
    row.count = spokenCount;
    row.confirmed = spokenCount === 0;
    return true;
  }
  if (returned && item.expected === 1 && row.count === null) row.count = 1;
  return Boolean(clearDamage || mark || (returned && item.expected === 1));
}

function applyRemoval(kit, state, clause, mode, updates) {
  const trimmed = clause.trim().replace(/^(?:(?:actually|please|can you|i)\s+)+/, "");
  const command = trimmed.match(/^(remove[ds]?|subtract(?:ed)?|take out|took out|delete[ds]?|clear(?:ed)?)\s+/);
  const action = command?.[1] ?? mode;
  if (!action && !removal.test(trimmed)) return null;
  const args = command ? trimmed.slice(command[0].length) : trimmed;
  const target = kit.items.map(item => {
    const pattern = new RegExp(`^(?:(${quantity})\\s+)?(?:the\\s+)?(?:${item.aliases})(?:\\s+from\\s+(?:the\\s+)?(?:count|return|checklist))?$`);
    return { item, match: args.match(pattern) };
  }).find(({ match }) => match);
  if (!action || !target || negative.test(trimmed)) {
    return { action, reply: "I couldn’t tell what to remove. Try “remove one mixer” or say the new total, like “mixer zero.”" };
  }
  const { item, match } = target;
  const row = state.rows.find(entry => entry.id === item.id);
  const spoken = match[1];
  if (/^(?:clear|delete)/.test(action) && !spoken) {
    row.count = null;
    row.confirmed = false;
    row.note = "";
    updates.add(item.id);
    return { action, reply: `Cleared the count and condition for ${item.name}. I’ll ask for the count again.` };
  }
  const amount = spoken === undefined ? (item.expected === 1 ? 1 : undefined)
    : numbers[spoken] ?? Number(spoken);
  if (!amount) return { action, reply: `How many should I remove from ${item.name}? You can give me the new total instead.` };
  if (row.count === null || amount > row.count) {
    return { action, reply: `I can’t subtract ${amount} from ${item.name} with ${row.count === null ? "no count yet" : `only ${row.count} recorded`}. Tell me the total returned.` };
  }
  row.count -= amount;
  row.confirmed = row.count === 0;
  if (row.count === 0) row.note = "";
  updates.add(item.id);
  return { action, reply: `Removed ${amount} from the count for ${item.name}.` };
}

function promptForNext(kit, state, receipt) {
  const first = state.rows.findIndex((row, index) => row.count === null
    || (row.count !== kit.items[index].expected && !row.confirmed));
  if (first === -1) {
    state.phase = "review";
    state.active = null;
    const exceptions = state.rows.flatMap((row, index) => {
      const item = kit.items[index];
      const notes = [];
      if (row.count !== item.expected) notes.push(`${Math.abs(row.count - item.expected)} ${row.count < item.expected ? "missing" : "extra"} ${item.name.toLowerCase()}`);
      if (row.note) notes.push(`damage flagged for ${item.name.toLowerCase()}`);
      return notes;
    });
    return `${receipt}${exceptions.length ? `Handoff. ${exceptions.join(". ")}.` : "All expected items are accounted for."} Save this return? You can say “yes” or correct any item.`;
  }
  state.phase = "count";
  state.active = kit.items[first].id;
  const { name, expected, singular } = kit.items[first];
  const row = state.rows[first];
  if (row.count === null) {
    const question = expected === 1 ? `Did the ${singular} come back? Say “one” or “missing”.`
      : `How many ${name} did you return? The kit started with ${expected}.`;
    return receipt + question;
  }
  if (row.count > expected) {
    return `${receipt}You counted ${row.count} ${name.toLowerCase()}, but expected ${expected}. Say “keep extra” or give me the corrected count.`;
  }
  const gap = expected - row.count;
  return `${receipt}I’m still expecting ${gap} ${gap === 1 ? singular : name.toLowerCase()}. Say “the rest is missing” to record the shortage, or give me the total you found.`;
}
