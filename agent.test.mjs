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

test("the reported multi-item additions accumulate instead of replacing counts", () => {
  const demo = checkIn();
  demo.say("Add one microphone one mixer one HDMI cable");
  assert.equal(demo.item("mic").count, 1);
  assert.equal(demo.item("mixer").count, 1);
  assert.equal(demo.item("hdmi").count, 1);
  demo.say("add 1 microphones and 1 xlr cables");
  demo.say("Add one XLR cables and one microphone");
  assert.equal(demo.item("mic").count, 3);
  assert.equal(demo.item("xlr").count, 2);
  assert.match(demo.say("Keep extra"), /Extra quantity recorded/);
  demo.say("Set microphones to two");
  assert.equal(demo.item("mic").count, 2);
});

test("mixed operations and singular omissions from the transcript apply independently", () => {
  const demo = checkIn();
  demo.say("Add one microphone one mixer one HDMI cable");
  let reply = demo.say("Remove our HDMI cable and add power adapter");
  assert.equal(demo.item("hdmi").count, 0);
  assert.equal(demo.item("adapter").count, 1);
  assert.doesNotMatch(reply, /couldn’t tell/);
  reply = demo.say("Remove one mixer and add one power adapter");
  assert.equal(demo.item("mixer").count, 0);
  assert.equal(demo.item("adapter").count, 2);
  assert.doesNotMatch(reply, /couldn’t tell/);
});

test("the reported speech substitutions are recovered narrowly and unknown counts are queried", () => {
  const demo = checkIn();
  const reply = demo.say("Add one microphone to XLR cables you want mixer one HDMI cable one power adapter");
  assert.equal(demo.item("mic").count, 1);
  assert.equal(demo.item("xlr").count, 2);
  assert.equal(demo.item("mixer").count, null);
  assert.equal(demo.item("hdmi").count, 1);
  assert.equal(demo.item("adapter").count, 1);
  assert.match(reply, /What quantity should I add for Mixer/);
  demo.say("Add to XLR cables one mix");
  assert.equal(demo.item("xlr").count, 4);
  assert.equal(demo.item("mixer").count, 1);
  demo.say("Add one mixer and one XLR cables");
  assert.equal(demo.item("xlr").count, 5);
  assert.equal(demo.item("mixer").count, 2);
});

test("bulk return requires a separate physical-count confirmation before saving", () => {
  const demo = checkIn();
  demo.say("One microphone");
  assert.match(demo.say("Add all"), /Is the whole kit physically back/);
  assert.equal(demo.item("mixer").count, null);
  demo.say("No");
  assert.equal(demo.item("mic").count, 1);
  demo.say("Add all");
  assert.match(demo.say("Yes"), /Save this return/);
  assert.equal(demo.saved.length, 0);
  demo.say("Undo last change");
  assert.equal(demo.item("mic").count, 1);
  assert.equal(demo.item("mixer").count, null);
  demo.say("All returned");
  demo.say("Yes");
  demo.say("Yes");
  assert.equal(demo.saved.length, 1);
});

test("a failed save keeps the confirmed counts and permits retry", () => {
  const demo = checkIn();
  demo.say("Add all");
  demo.say("Yes");
  const reply = advance(kit, demo.state, "Yes", () => { throw new Error("Quota exceeded"); });
  assert.match(reply, /could not save/);
  assert.equal(demo.state.phase, "review");
  assert.equal(demo.item("mic").count, 2);
  demo.say("Yes");
  assert.equal(demo.saved.length, 1);
  demo.say("Remove one microphone");
  assert.equal(demo.item("mic").count, 2);
});
