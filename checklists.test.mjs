import assert from "node:assert/strict";
import test from "node:test";
import { advance, initialState } from "./agent.mjs";
import { createChecklist, reportCsv, reportText } from "./checklists.mjs";

const custom = items => createChecklist({ id: "photo-test", name: "Photo Lab", reference: "PH-02", items });

test("custom items accept ordinary plurals, aliases, and overlapping names", () => {
  const kit = custom([
    { name: "Cámara", expected: 2, aliasText: "camera" },
    { name: "Tripod", expected: 3, aliasText: "stand" },
    { name: "Tripod plate", expected: 2, aliasText: "" },
    { name: "Bag & strap", expected: 1, aliasText: "" },
  ]);
  const state = initialState(kit);
  const say = line => advance(kit, state, line, () => {});
  say("Two cameras, three tripods and two tripod plates and one bag and strap");
  assert.equal(state.rows[0].count, 2);
  assert.equal(state.rows[1].count, 3);
  assert.equal(state.rows[2].count, 2);
  assert.equal(state.rows[3].count, 1);
  assert.equal(state.phase, "review");
  say("Remove one stand");
  assert.equal(state.rows[1].count, 2);
  say("Set tripod to -1");
  assert.equal(state.rows[1].count, 2);
});

test("custom checklist rejects invalid quantities, blank names, and ambiguous spoken names", () => {
  for (const expected of [0, 3.5, 1000, ""]) {
    assert.throws(() => custom([{ name: "Tripod", expected }]), { field: "item-quantity" });
  }
  assert.throws(() => custom([{ name: " + ", expected: 1 }]), { field: "item-name" });
  assert.throws(() => custom([{ name: "Tripod", expected: 1 }, { name: "Tripods", expected: 2 }]),
    { field: "item-name", index: 1 });
  assert.throws(() => custom([{ name: "Lens", expected: 1, aliasText: "optic" },
    { name: "Camera", expected: 1, aliasText: "optic" }]), { field: "item-name", index: 1 });
});

test("a custom report includes its checklist, real counts, and safe spreadsheet fields", () => {
  const kit = custom([{ name: 'Lens, "wide"', expected: 2 }]);
  const state = initialState(kit);
  let saved;
  advance(kit, state, "One lens wide", () => {});
  advance(kit, state, "The rest is missing", () => {});
  advance(kit, state, "Yes", report => { saved = report; });
  assert.equal(saved.checklistId, kit.id);
  assert.match(reportText(saved), /Photo Lab \(PH-02\)/);
  assert.match(reportText(saved), /Total units returned: 1 \/ 2/);
  assert.match(reportCsv(saved), /"Lens, ""wide""","2","1","1","0","Short"/);
  assert.match(reportCsv({ ...saved, kit: "=user text" }), /"'=user text"/);
});

test("Christmas Decor handles an ambiguous lower count and the remaining items", () => {
  const kit = custom([{ name: "Christmas Tree", expected: 1 }, { name: "Lights", expected: 1 },
    { name: "Gifts", expected: 3 }]);
  const state = initialState(kit);
  const say = text => advance(kit, state, text, () => assert.fail("The return should not be saved yet"));
  say("One Christmas tree and two gifts add");
  assert.deepEqual(state.rows.map(row => row.count), [1, null, 2]);
  const clarification = say("Lights and one gifts");
  assert.deepEqual(state.rows.map(row => row.count), [1, null, 2]);
  assert.match(clarification, /Should I add 1, or set the total to 1/);
  assert.equal(state.pendingCount.itemId, kit.items[2].id);
  say("Add reminding gifts and one lights");
  assert.deepEqual(state.rows.map(row => row.count), [1, 1, 3]);
  assert.equal(state.pendingCount, null);
  assert.equal(state.phase, "review");
  say("Add 2 more gifts");
  assert.equal(state.rows[2].count, 5);
  assert.equal(state.phase, "count");
  assert.equal(state.rows[2].confirmed, false);
  say("Set gifts to three");
  assert.equal(state.rows[2].count, 3);
  assert.equal(state.phase, "review");
});

test("yes or no can answer a single-item check and unresolved corrections block saving", () => {
  const kit = custom([{ name: "Christmas Tree", expected: 1 }, { name: "Lights", expected: 1 },
    { name: "Gifts", expected: 3 }]);
  const state = initialState(kit);
  const say = text => advance(kit, state, text, () => assert.fail("The return should not be saved while checking"));
  say("Three gifts");
  assert.equal(state.active, kit.items[0].id);
  say("Yes");
  assert.equal(state.rows[0].count, 1);
  assert.equal(state.active, kit.items[1].id);
  say("No");
  assert.equal(state.rows[1].count, 0);
  assert.equal(state.phase, "review");
  say("One gift");
  assert.equal(state.rows[2].count, 3);
  say("Save");
  assert.equal(state.phase, "count");
  say("Set total");
  assert.equal(state.rows[2].count, 1);
  assert.equal(state.pendingCount, null);
  say("Add 2 more gifts");
  assert.equal(state.rows[2].count, 3);
  assert.equal(state.phase, "review");
});
