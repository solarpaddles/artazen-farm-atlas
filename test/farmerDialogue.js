import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createDialogue, yuck } from '../src/audio/farmerDialogue.js';
import { ARTAZEN_FARMERS } from '../src/render/farmers.js';

const base = new URL('../assets/audio/voices/', import.meta.url);
const cast = JSON.parse(readFileSync(new URL('cast.json', base)));
const presets = new Set();
for (const farmer of ARTAZEN_FARMERS) {
  const name = farmer.id.split('_')[1];
  const { voice, takes } = cast[name];
  presets.add(voice);
  assert.notEqual(voice, 'bm_george');
  assert.equal(voice[1], ['milo', 'corro', 'rowan'].includes(name) ? 'm' : 'f');
  const wav = readFileSync(new URL(`${name}.wav`, base));
  assert.equal(wav.readUInt32LE(24), 24000);
  assert.equal(takes.length, yuck + 1);
  let frame = 0;
  for (const [start, length] of takes) {
    assert.equal(start, frame);
    assert.ok(length > 3500 && length < 24000 * 4);
    frame += length;
  }
  assert.equal(wav.length, 44 + 2 * frame);
}
assert.equal(presets.size, ARTAZEN_FARMERS.length);

const a = { cast: 'milo', key: 'a', mood: 'warm', pos: [1, 2], presence: 1, talking: true };
const b = { ...a, cast: 'flora', key: 'b', pos: [2, 2], presence: 0.8, mood: 'bright' };
const dialogue = createDialogue();
assert.equal(dialogue.next([a, b], 0, 1), null);
assert.equal(dialogue.next([a, b], 1, 1).who, a);
dialogue.pauseUntil(3);
assert.equal(dialogue.next([a, b], 2, 1), null);
const reply = dialogue.next([a, b], 3, 1);
assert.equal(reply.who, b);
assert.ok([10, 11].includes(reply.index));
for (const [mood, first] of [['warm', 0], ['bright', 2], ['soft', 4]]) {
  const wave = { ...a, mood, greeting: true };
  const hello = dialogue.next([wave], 4, 0);
  assert.ok([first, first + 1].includes(hello.index));
  assert.equal(dialogue.next([wave], 5, 0), null);
  assert.equal(dialogue.next([], 6, 0), null);
  assert.notEqual(dialogue.next([wave], 7, 0).index, hello.index);
  dialogue.next([], 8, 0);
}
assert.equal(dialogue.next([{ ...a, presence: 0 }], 9, 0), null);
const passA = { ...a, greeting: true, passingHello: true, mood: 'warm' };
const passB = { ...b, greeting: true, passingHello: true, mood: 'bright' };
const passLead = dialogue.next([passA, passB], 20, 0);
assert.equal(passLead.who, passA);
assert.equal(passLead.reply, false);
assert.ok([0, 1].includes(passLead.index));
const passReply = dialogue.next([passA, passB], 21, 0);
assert.equal(passReply.who, passB);
assert.equal(passReply.reply, true);
assert.ok([4, 5].includes(passReply.index));
assert.equal(dialogue.next([passA, passB], 22, 0), null);
const unlucky = { ...a, talking: false, misstep: 'farm:poop1' };
assert.ok(dialogue.noteMisstep(unlucky, 10));
assert.equal(dialogue.next([unlucky], 10.15, 0), null);
assert.equal(dialogue.noteMisstep(unlucky, 10.4), false);
assert.equal(dialogue.next([unlucky], 10.4, 11), null);
assert.equal(dialogue.next([unlucky], 11, 11).index, yuck);
assert.equal(dialogue.next([unlucky], 11.5, 11), null);
assert.ok(dialogue.noteMisstep({ ...unlucky, misstep: 'farm:poop2' }, 15));
console.log('Farmer cast, phrase boundaries, greetings and turn-taking passed.');
