export const maxItems = 30;

export function normalizeWords(text) {
  return text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase()
    .replace(/[’‘]/g, "'").replace(/&/g, " and ")
    .replace(/[\/‐‑–—]|(?<=[\p{L}\p{N}])-(?=[\p{L}\p{N}])/gu, " ");
}

function spokenName(text) {
  return normalizeWords(text).replace(/[^\p{L}\p{N}' ]/gu, " ").trim().replace(/\s+/g, " ");
}

function alternateEnding(name) {
  if (/[^aeiou]ies$/.test(name)) return name.slice(0, -3) + "y";
  if (/(?:ches|shes|xes|zes)$/.test(name)) return name.slice(0, -2);
  if (/s$/.test(name) && !/(?:ss|us|is)$/.test(name)) return name.slice(0, -1);
  if (/(?:ch|sh|x|z|ss)$/.test(name)) return name + "es";
  if (/[^aeiou]y$/.test(name)) return name.slice(0, -1) + "ies";
  return name + "s";
}

export class ChecklistError extends Error {
  constructor(message, field, index) {
    super(message);
    this.field = field;
    this.index = index;
  }
}

export function createChecklist({ id, name, reference, items }) {
  const title = name.trim().replace(/\s+/g, " ");
  if (!title || title.length > 56) throw new ChecklistError("Enter a checklist name of 1 to 56 characters.", "name");
  if (items.length < 1 || items.length > maxItems) {
    throw new ChecklistError(`Add between 1 and ${maxItems} items.`, "items");
  }
  const occupied = new Set();
  const entries = items.map((item, index) => {
    const label = item.name.trim().replace(/\s+/g, " ");
    const spoken = spokenName(label);
    if (!spoken || !/[\p{L}\p{N}]/u.test(spoken) || label.length > 48) {
      throw new ChecklistError("Enter an item name of 1 to 48 characters.", "item-name", index);
    }
    const expected = Number(item.expected);
    if (!Number.isInteger(expected) || expected < 1 || expected > 999) {
      throw new ChecklistError("Use a whole quantity from 1 to 999.", "item-quantity", index);
    }
    const aliasText = (item.aliasText ?? "").trim();
    const extra = aliasText.split(",").map(spokenName).filter(Boolean);
    const names = [...new Set([spoken, ...extra].flatMap(word => [word, alternateEnding(word)]))];
    if (names.some(word => occupied.has(word))) {
      throw new ChecklistError("Use a distinct item name or spoken alias so PackBack can tell these items apart.", "item-name", index);
    }
    for (const word of names) occupied.add(word);
    return {
      id: `${id}-${index + 1}`,
      name: label,
      singular: /s$/.test(spoken) && !/(?:ss|us|is)$/.test(spoken) ? alternateEnding(spoken) : spoken,
      spoken,
      expected,
      aliasText,
      aliases: names.sort((a, b) => b.length - a.length).map(word => word.replace(/ /g, "\\s+")).join("|"),
    };
  });
  return { id, name: title, reference: reference.trim().slice(0, 24), items: entries };
}

export function speechExample(checklist) {
  const item = checklist.items[0];
  return item.spoken ?? item.singular;
}

export function reportText(report) {
  const returned = report.items.reduce((total, item) => total + item.returned, 0);
  const expected = report.items.reduce((total, item) => total + item.expected, 0);
  return [
    `PackBack equipment return ${report.id}`,
    report.reference ? `${report.kit} (${report.reference})` : report.kit,
    `Saved ${report.savedAt}`,
    `Total units returned: ${returned} / ${expected}`, "", "Items (returned / expected)", "",
    ...report.items.map(item => `- ${item.item}: ${item.returned} / ${item.expected} · ${item.status}${item.damage ? ` · Condition: ${item.damage}` : ""}`),
    "",
  ].join("\n");
}

export function reportCsv(report) {
  const rows = [
    ["Report ID", "Checklist", "Reference", "Saved at", "Item", "Expected", "Returned", "Missing", "Extra", "Status", "Condition"],
    ...report.items.map(item => [
      report.id, report.kit, report.reference, report.savedAt, item.item, item.expected, item.returned,
      Math.max(0, item.expected - item.returned), Math.max(0, item.returned - item.expected), item.status, item.damage,
    ]),
  ];
  return rows.map(row => row.map(value => {
    const text = String(value ?? "");
    const safe = /^[\s]*[=+\-@]/.test(text) ? "'" + text : text;
    return `"${safe.replaceAll('"', '""')}"`;
  }).join(",")).join("\r\n") + "\r\n";
}
