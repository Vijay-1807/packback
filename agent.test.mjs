import assert from "node:assert/strict";
import test from "node:test";
import { advance, initialState } from "./agent.mjs";
import { kit } from "./kit.mjs";

function checkIn() {
  const state = initialState(kit);
  const saved = [];
  return {
    state, saved,
    say: input => advance(kit, state, input, report => saved.push(report)),
    item: id => state.rows.find(row => row.id === id),
  };
}

test("a partial transcript applies the clear count and asks about an unclear removal", () => {
  const demo = checkIn();
  demo.say("Both microphones and one mixer");
  const reply = demo.say("One XLR cables and remove wire mixer");
  assert.equal(demo.item("xlr").count, 1);
  assert.equal(demo.item("mixer").count, 1);
  assert.match(reply, /couldn’t tell what to remove/);
  assert.match(reply, /still expecting 1 XLR cable/);
  assert.match(demo.say("Remove one mixer"), /Removed 1/);
  assert.equal(demo.item("mixer").count, 0);
  assert.equal(demo.item("mixer").confirmed, true);
  assert.match(demo.say("Remove one mixer"), /only 0 recorded/);
  assert.equal(demo.item("mixer").count, 0);
});

test("a negated removal and a negated count leave previous evidence intact", () => {
  const demo = checkIn();
  demo.say("Both microphones and one mixer");
  demo.say("Don't remove one mixer");
  demo.say("I didn't return one microphone");
  assert.equal(demo.item("mixer").count, 1);
  assert.equal(demo.item("mic").count, 2);
});

test("counts, damage, review and a saved handoff survive explicit corrections", () => {
  const demo = checkIn();
  demo.say("Both microphones and one mixer");
  demo.say("One X L R cable");
  demo.say("I found both");
  demo.say("One of the microphones has a cracked clip");
  demo.say("One HDMI cable and one power adapter");
  assert.equal(demo.state.phase, "review");
  assert.equal(demo.saved.length, 0);
  demo.say("No");
  assert.equal(demo.state.phase, "count");
  assert.equal(demo.saved.length, 0);
  demo.say("Clear mixer");
  assert.equal(demo.item("mixer").count, null);
  demo.say("Set mixer to one");
  assert.equal(demo.state.phase, "review");
  demo.say("Yes");
  assert.equal(demo.state.phase, "saved");
  assert.equal(demo.saved.length, 1);
  assert.match(demo.saved[0].items[0].damage, /cracked clip/);
});

test("a shortage must be confirmed before the report can be saved", () => {
  const demo = checkIn();
  demo.say("Both microphones, one mixer, one XLR, one HDMI and one power adapter");
  demo.say("Save the return");
  assert.equal(demo.saved.length, 0);
  assert.equal(demo.state.phase, "count");
  demo.say("The rest is missing");
  demo.say("Save the return");
  assert.equal(demo.saved[0].items.find(item => item.item === "XLR cables").status, "Short");
});
