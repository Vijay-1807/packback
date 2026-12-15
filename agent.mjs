import { normalizeWords, speechExample } from "./checklists.mjs";

const numbers = { zero: 0, no: 0, none: 0, a: 1, an: 1, one: 1, single: 1, two: 2, both: 2,
  three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const quantity = `(?:\\d{1,3}|${Object.keys(numbers).join("|")})`;
const fault = /\b(damag\w*|broke\w*|crack\w*|bent|fray\w*|torn|defective|faulty|doesn.t work|won.t work|not working)\b/i;
const missing = /\b(missing|lost|can.t find|couldn.t find|still looking)\b/i;
const negative = /\b(not|never|isn.t|aren.t|weren.t|wasn.t)\b/i;
const commandPattern = /^(?:i\s+)?(add(?:ed)?|include|remove[ds]?|subtract(?:ed)?|take out|took out|delete[ds]?|clear(?:ed)?|set|change)\s+/;
const bareCountPattern = new RegExp(`^(?:i (?:have|found) |there (?:are|is) |only )?(${quantity})(?: more| here| back| returned| found| of them| in (?:the|my) (?:case|bag))?(?: now| total)?$`);
const leadingQuantity = new RegExp(`\\b(${quantity})\\s+(?:(?:more|additional|x|of the|damaged|broken|cracked)\\s+)?$`);

export function initialState(kit) {
  return {
    rows: kit.items.map(item => ({ id: item.id, count: null, note: "", confirmed: false })),
    active: null,
    phase: "count",
    report: null,
    bulkPending: false,
    pendingCount: null,
    previousRows: null,
  };
}

export function rowStatus(row, item) {
  if (row.count === null) return "Pending";
  if (row.count < item.expected) return row.confirmed ? "Short" : "Check short";
  if (row.count > item.expected) return row.confirmed ? "Extra" : "Check extra";
  return row.note ? "Damaged" : "Returned";
}

export function greeting(kit) {
  return `Ready to check in ${kit.name}. Tell me what came back. You can start with “set ${speechExample(kit)} to ${kit.items[0].expected}”.`;
}

function itemMatches(kit, text) {
  const matches = kit.items.flatMap(item => Array.from(text.matchAll(
    new RegExp(`(?<![\\p{L}\\p{N}])(?:${item.aliases})(?![\\p{L}\\p{N}])`, "gu"),
  ), match => ({ item, match }))).sort((a, b) => a.match.index - b.match.index || b.match[0].length - a.match[0].length);
  let end = 0;
  return matches.filter(({ match }) => {
    if (match.index < end) return false;
    end = match.index + match[0].length;
    return true;
  });
}

export function advance(kit, state, input, persist) {
  const original = input.trim();
  const text = normalizeWords(original)
    .replace(/\bx[ .]+l[ .]+r\b/g, "xlr").replace(/\bh[ .]+d[ .]+m[ .]+i\b/g, "hdmi")
    .replace(/\b(?:to|too)\s+(?=(?:xlr(?: cables?)?|microphones|mics)\b)/g, "two ")
    .replace(/^another\s+/, "add one ");
  if (state.phase === "saved") return "This return is saved. Download the report or start a new return.";
  const yes = /^(?:yes(?: please| save(?: it)?)?|confirm(?: return)?|save(?: it| the report| the return)?|looks good|go ahead)[.! ]*$/;
  const no = /^(?:no|no thanks|don.t save|wait|cancel)[.! ]*$/;
  if (state.bulkPending) {
    state.bulkPending = false;
    if (/^(?:yes(?: please)?|all (?:are )?(?:back|returned)|confirm)[.! ]*$/.test(text)) {
      state.previousRows = state.rows.map(row => ({ ...row }));
      state.pendingCount = null;
      kit.items.forEach((item, index) => {
        state.rows[index].count = item.expected;
        state.rows[index].confirmed = false;
      });
      return promptForNext(kit, state, "Set all item counts to the expected quantities. ");
    }
    if (no.test(text) || yes.test(text)) return promptForNext(kit, state, "Bulk update cancelled. ");
  }
  if (/^(?:(?:add|return|mark|check in)(?: them)? all(?: (?:back|returned|present))?|(?:all|everything) (?:is |are )?(?:back|returned|present))[.! ]*$/.test(text)) {
    state.bulkPending = true;
    state.phase = "count";
    return "This sets every count to the expected quantity. Is the whole kit physically back? Say “yes” or “no.”";
  }
  if (/^undo(?: last (?:change|update))?[.! ]*$/.test(text)) {
    state.pendingCount = null;
    if (!state.previousRows) return promptForNext(kit, state, "There’s no count change to undo. ");
    state.rows = state.previousRows;
    state.previousRows = null;
    return promptForNext(kit, state, "Undid the last change. ");
  }
  if (state.pendingCount) {
    const { itemId, quantity: amount } = state.pendingCount;
    const item = kit.items.find(entry => entry.id === itemId);
    const row = state.rows.find(entry => entry.id === itemId);
    const add = /^add (?:it|that|the amount)[.! ]*$/.test(text);
    const set = /^set (?:the )?total[.! ]*$/.test(text);
    if (add || set) {
      state.pendingCount = null;
      const previous = state.rows.map(entry => ({ ...entry }));
      const adjustment = add ? applyAdjustment(item, row, "add", String(amount))
        : { changed: applyEvidence(item, row, item.name, String(amount)) };
      if (adjustment.changed) state.previousRows = previous;
      return promptForNext(kit, state, adjustment.changed
        ? `${item.name}, ${row.count} of ${item.expected}. ` : `${adjustment.reply} `);
    }
    if (no.test(text)) {
      state.pendingCount = null;
      return promptForNext(kit, state, `Kept ${item.name} at ${row.count}. `);
    }
    if (yes.test(text)) return promptForNext(kit, state, "");
  }
  if (state.phase === "review" && yes.test(text)) {
    const timestamp = new Date();
    const report = { version: 1, id: `PB-${timestamp.getTime().toString(36).toUpperCase()}`,
      kit: kit.name, checklistId: kit.id, reference: kit.reference, savedAt: timestamp.toISOString(),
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
  const beforeTurn = state.rows.map(row => ({ ...row }));
  const activeRow = active && state.rows.find(row => row.id === active.id);
  if (active?.expected === 1 && activeRow.count === null
    && /^(?:yes(?: please| it is)?|no(?: it didn.t)?)[.! ]*$/.test(text)) {
    applyEvidence(active, activeRow, active.name, text.startsWith("yes") ? "1" : "0");
    state.previousRows = beforeTurn;
    return promptForNext(kit, state, `${active.name}, ${activeRow.count} of ${active.expected}. `);
  }
  if (active && /^keep (?:the )?extra[.! ]*$/.test(text)) {
    const row = state.rows.find(entry => entry.id === active.id);
    if (row.count > active.expected) {
      row.confirmed = true;
      state.previousRows = beforeTurn;
      return promptForNext(kit, state, "Extra quantity recorded. ");
    }
  }
  const updates = new Set();
  const markUpdated = (item, resolvesCount = true) => {
    updates.add(item.id);
    if (resolvesCount && state.pendingCount?.itemId === item.id) state.pendingCount = null;
  };
  const clarification = new Set();
  // Protect conjunctions that belong to a user's equipment name.
  const protectedText = itemMatches(kit, text).reduceRight((line, { match }) => {
    const label = match[0].replace(/\b(and|but|then)\b/g, value => `\uE000${value}\uE001`);
    return line.slice(0, match.index) + label + line.slice(match.index + match[0].length);
  }, text);
  for (const sentence of protectedText.split(/[;.!?]+/)) {
    let mode = "count";
    for (const part of sentence.split(/\s+and\s+|,|\s+(?:but|then)\s+/)) {
      const correction = /^\s*(?:actually|correction)\b/.test(part);
      let wording = part.replace(/[\uE000\uE001]/g, "").trim().replace(/^(?:(?:actually|please|can you)\s+)+/, "");
      if (!wording) continue;
      // An explicit new command takes precedence over the previous clause.
      const command = wording.match(commandPattern);
      if (command) {
        const verb = command[1];
        mode = /^(?:add|include)/.test(verb) ? "add" : /^(?:remove|subtract|tak|took)/.test(verb)
          ? "remove" : /^(?:delete|clear)/.test(verb) ? "clear" : "count";
        wording = wording.slice(command[0].length);
      } else if (/\s+add$/.test(wording)) {
        mode = "add";
        wording = wording.replace(/\s+add$/, "");
      } else if (/\b(?:remov\w*|subtract\w*|take out|took out|clear|delete)\b/.test(wording)) {
        clarification.add("I couldn’t tell what to remove. Try “remove one mixer” or give the new total.");
        continue;
      }
      const names = itemMatches(kit, wording);
      for (let index = 0; index < names.length; index += 1) {
        const { item, match } = names[index];
        const previous = names[index - 1]?.match;
        const cursor = match.index + match[0].length;
        const before = wording.slice(previous ? previous.index + previous[0].length : 0, match.index);
        const after = wording.slice(cursor, names[index + 1]?.match.index ?? wording.length);
        const afterPattern = index + 1 < names.length ? /^(?::\s*|\s+(?:is|are|to)\s+)/ : /^\s*(?::\s*|(?:is|are|to)\s+)?/;
        const afterStart = after.match(afterPattern);
        const prefix = before.match(leadingQuantity);
        const suffix = afterStart && after.slice(afterStart[0].length).match(new RegExp(`^(${quantity})\\b`));
        const row = state.rows.find(entry => entry.id === item.id);
        const negation = /\b(?:not|didn.t|don.t|never)\b[^,]*$/.test(before) ? "not " : "";
        const phrase = `${negation}${prefix?.[0] ?? ""}${match[0]}${index + 1 < names.length ? "" : after}`;
        let number = prefix?.[1] ?? suffix?.[1];
        const suffixMore = suffix && /^\s*(?:more|additional)\b/.test(after.slice(afterStart[0].length + suffix[0].length));
        const itemMode = mode === "count" && (suffixMore || /\b(?:more|additional)\b/.test(prefix?.[0] ?? "")) ? "add" : mode;
        const amount = number === undefined ? undefined : numbers[number] ?? Number(number);
        if (itemMode === "count") {
          const explicitTotal = correction || Boolean(command || suffix)
            || /\b(?:only|total|altogether|found|returned|back)\b/.test(wording);
          if (prefix && !explicitTotal && !negation && !fault.test(phrase) && !missing.test(phrase)
            && row.count !== null && amount < row.count) {
            state.pendingCount ??= { itemId: item.id, quantity: amount };
          } else if (applyEvidence(item, row, phrase, number)) {
            markUpdated(item, missing.test(phrase) || (number !== undefined && !fault.test(phrase)));
          } else if (number !== undefined) {
            clarification.add(`What’s the returned count for ${item.name}?`);
          }
        } else {
          const remaining = itemMode === "add" && /\b(?:remaining|reminding|rest of(?: the)?)\s*$/.test(before);
          if (remaining) {
            if (row.count === null || row.count >= item.expected) {
              clarification.add(row.count === null ? `What total came back for ${item.name}?` : `${item.name} is already fully counted.`);
              continue;
            }
            number = String(item.expected - row.count);
          }
          if (missing.test(phrase) || negative.test(phrase)) {
            clarification.add(`Please give me the returned total for ${item.name}.`);
            continue;
          }
          const explicit = Boolean(prefix || suffix || remaining);
          const namedOnly = /^\s*(?:(?:the|our|my)\s+)?$/.test(before) &&
            (index + 1 < names.length || /^\s*(?:from (?:the )?(?:count|return|checklist))?\s*$/.test(after));
          if (!explicit && !namedOnly) {
            clarification.add(itemMode === "remove" ? "I couldn’t tell what to remove. Give the item and quantity, or say the new total."
              : `What quantity should I add for ${item.name}?`);
            continue;
          }
          const result = applyAdjustment(item, row, itemMode, number);
          if (result.changed) {
            if (itemMode === "add" && fault.test(phrase)) row.note = phrase.trim().slice(0, 180);
            markUpdated(item);
          }
          if (result.reply) clarification.add(result.reply);
        }
      }
      if (!names.length && active) {
        const row = state.rows.find(entry => entry.id === active.id);
        const count = wording.trim().match(bareCountPattern);
        const replyMode = mode === "count" && /\bmore\b/.test(wording) ? "add" : mode;
        if (replyMode !== "count" && count && !part.includes(" of ")) {
          const result = applyAdjustment(active, row, replyMode, count[1]);
          if (result.changed) markUpdated(active);
          if (result.reply) clarification.add(result.reply);
        } else if (mode === "count" && (count || /^(?:it.s |they.re |the rest (?:is|are) )?(?:still )?(?:missing|lost|can.t find (?:it|them))$/.test(wording))) {
          if (applyEvidence(active, row, wording, count?.[1])) markUpdated(active);
        } else {
          clarification.add("I couldn’t match that part. Try naming the item and quantity.");
        }
      } else if (!names.length) {
        clarification.add("I couldn’t match that part. Try naming the item and quantity.");
      }
    }
  }
  if (!updates.size && !clarification.size && !state.pendingCount) {
    return state.phase === "review"
      ? "Say “save” to confirm this return, or tell me which item to change."
      : `I couldn’t match that to a count or condition. Try “${active?.expected ?? kit.items[0].expected} ${active?.spoken ?? active?.singular ?? speechExample(kit)}”.`;
  }
  if (state.rows.some((row, index) => row.count !== beforeTurn[index].count
    || row.note !== beforeTurn[index].note || row.confirmed !== beforeTurn[index].confirmed)) {
    state.previousRows = beforeTurn;
  }
  const receipt = kit.items.filter(item => updates.has(item.id)).map(item => {
    const row = state.rows.find(entry => entry.id === item.id);
    if (row.count === null) return row.note ? `${item.name} issue noted` : `${item.name}, count pending`;
    return `${item.name}, ${row.count} of ${item.expected}${row.note ? ", damaged" : ""}`;
  }).join(". ");
  const followUp = [...clarification].slice(0, 2).join(" ");
  return promptForNext(kit, state, `${receipt ? `Updated. ${receipt}. ` : ""}${followUp ? followUp + " " : ""}`);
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

function applyAdjustment(item, row, mode, spoken) {
  if (mode === "clear") {
    row.count = null;
    row.confirmed = false;
    row.note = "";
    return { changed: true, reply: `Cleared the count for ${item.name}.` };
  }
  const amount = spoken === undefined ? (item.expected === 1 ? 1 : undefined)
    : numbers[spoken] ?? Number(spoken);
  if (!amount) return { reply: `Give me a quantity for ${item.name}, or say the new total.` };
  if (mode === "remove" && (row.count === null || amount > row.count)) {
    return { reply: `I can’t subtract ${amount} from ${item.name} with ${row.count === null ? "no count yet" : `only ${row.count} recorded`}. Tell me the total returned.` };
  }
  const next = (row.count ?? 0) + (mode === "add" ? amount : -amount);
  if (next > 999) return { reply: `The count for ${item.name} must be 999 or less.` };
  row.count = next;
  row.confirmed = row.count === 0;
  if (row.count === 0) row.note = "";
  return { changed: true, reply: mode === "remove" ? `Removed ${amount} from the count for ${item.name}.` : "" };
}

function promptForNext(kit, state, receipt) {
  if (state.pendingCount) {
    const { itemId, quantity } = state.pendingCount;
    const item = kit.items.find(entry => entry.id === itemId);
    const row = state.rows.find(entry => entry.id === itemId);
    state.phase = "count";
    state.active = itemId;
    return `${receipt}${item.name} is at ${row.count} of ${item.expected}. Should I add ${quantity}, or set the total to ${quantity}? Say “add it” or “set total”.`;
  }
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
  return `${receipt}I’m still expecting ${gap} ${gap === 1 ? singular : name.toLowerCase()}. Say “the rest is missing” or give me the new total.`;
}
