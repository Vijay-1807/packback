const colors = {
  forest: "#234535",
  ink: "#21332A",
  muted: "#52635A",
  pale: "#EDF4EC",
  border: "#D6E1D5",
  amber: "#844427",
};

let library;

function loadScript(file) {
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = new URL(file, import.meta.url).href;
    script.onload = resolve;
    script.onerror = () => {
      script.remove();
      reject(new Error("The PDF library could not be loaded."));
    };
    document.head.append(script);
  });
}

function getPdfLibrary() {
  library ??= (async () => {
    if (!window.pdfMake) await loadScript("./pdfmake.min.js");
    await loadScript("./vfs_fonts.js");
    return window.pdfMake;
  })().catch(error => {
    library = undefined;
    throw error;
  });
  return library;
}

export async function downloadPdf(report) {
  const pdfMake = await getPdfLibrary();
  await pdfMake.createPdf(reportDocument(report)).download(`${report.id}.pdf`);
}

function checkmark(complete) {
  const stroke = complete ? colors.forest : colors.amber;
  const drawing = [{ type: "rect", x: 0, y: 1, w: 10, h: 10, r: 2, lineColor: stroke, lineWidth: 0.8 }];
  if (complete) {
    drawing.push({ type: "polyline", points: [{ x: 2, y: 6 }, { x: 4.5, y: 8 }, { x: 8, y: 3.5 }], lineColor: stroke, lineWidth: 1 });
  } else {
    drawing.push({ type: "line", x1: 3, y1: 6, x2: 7, y2: 6, lineColor: stroke, lineWidth: 1 });
  }
  return { width: 14, canvas: drawing };
}

export function reportDocument(report) {
  const expected = report.items.reduce((sum, item) => sum + item.expected, 0);
  const returned = report.items.reduce((sum, item) => sum + item.returned, 0);
  const followUps = report.items.filter(item => item.expected !== item.returned || item.damage).length;
  const detail = `${report.reference ? `Reference ${report.reference}   /   ` : ""}Saved ${new Date(report.savedAt).toLocaleString()}`;
  const rows = report.items.map(item => {
    const complete = item.expected === item.returned && !item.damage;
    const difference = item.returned - item.expected;
    const notes = [];
    if (difference) notes.push(difference < 0 ? `${-difference} missing` : `${difference} extra`);
    if (item.damage) notes.push(item.damage);
    return [
      { columns: [checkmark(complete), { text: item.item, bold: true }], columnGap: 3 },
      { text: String(item.expected), alignment: "center" },
      { text: String(item.returned), alignment: "center" },
      { stack: [
        { text: item.status, bold: true, color: complete ? colors.forest : colors.amber },
        ...(notes.length ? [{ text: notes.join(" · "), style: "note", margin: [0, 3, 0, 0] }] : []),
      ] },
    ];
  });
  const metrics = [
    [String(report.items.length), "ITEM TYPES"],
    [`${returned} / ${expected}`, "UNITS RETURNED"],
    [String(followUps), "ITEMS TO FOLLOW UP"],
  ].map(([value, label]) => ({ fillColor: colors.pale, stack: [
    { text: value, fontSize: 20, bold: true, color: colors.forest },
    { text: label, style: "label", margin: [0, 2, 0, 0] },
  ] }));

  return {
    pageSize: "A4",
    pageMargins: [42, 43, 42, 44],
    info: { title: `${report.kit} - Equipment return`, author: "PackBack", subject: report.id },
    defaultStyle: { font: "Roboto", fontSize: 10, color: colors.ink },
    styles: {
      label: { color: colors.muted, fontSize: 8, bold: true, characterSpacing: 0.5 },
      note: { color: colors.muted, fontSize: 9 },
    },
    footer: (page, count) => ({
      margin: [42, 0, 42, 0],
      columns: [{ text: `PackBack   /   ${report.id}`, style: "note" },
        { text: `${page} / ${count}`, alignment: "right", style: "note" }],
    }),
    content: [
      {
        layout: { hLineWidth: () => 0, vLineWidth: () => 0, paddingLeft: () => 17, paddingRight: () => 17, paddingTop: () => 14, paddingBottom: () => 14 },
        table: { widths: ["*"], body: [[{ fillColor: colors.forest, stack: [
          { text: "PACKBACK    /    EQUIPMENT RETURN", color: "#D4EACA", fontSize: 9, bold: true, characterSpacing: 0.7 },
          { text: report.kit, color: "#FFFFFF", fontSize: 27, bold: true, margin: [0, 7, 0, 5] },
          { text: `${report.id}   /   ${detail}`, color: "#E7F1E6", fontSize: 9 },
        ] }]] },
      },
      {
        margin: [0, 15, 0, 20],
        layout: { hLineWidth: () => 0, vLineWidth: () => 1.5, vLineColor: () => "#FFFFFF", paddingLeft: () => 12, paddingTop: () => 10, paddingBottom: () => 11 },
        table: { widths: ["*", "*", "*"], body: [metrics] },
      },
      { text: "Return checklist", bold: true, fontSize: 16, margin: [0, 0, 0, 7] },
      {
        layout: {
          hLineWidth: () => 0.5, hLineColor: () => colors.border, vLineWidth: () => 0,
          fillColor: row => row === 0 ? colors.pale : row % 2 === 0 ? "#F7FAF7" : null,
          paddingLeft: () => 8, paddingRight: () => 8, paddingTop: () => 8, paddingBottom: () => 8,
        },
        table: {
          widths: ["*", 53, 53, "*"], headerRows: 1, keepWithHeaderRows: 1, dontBreakRows: true,
          body: [
            ["ITEM", "EXPECTED", "RETURNED", "STATUS / CONDITION"]
              .map((text, index) => ({ text, style: "label", alignment: index === 1 || index === 2 ? "center" : "left" })),
            ...rows,
          ],
        },
      },
      { text: followUps ? "Follow up on the exceptions listed above before the kit is issued again."
        : "All expected units were returned. No follow-up was recorded.", style: "note", margin: [0, 10, 0, 0] },
    ],
  };
}
