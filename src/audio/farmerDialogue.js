// Adjacent pairs in each 24 kHz voice bank are two readings of the same intent.
const greetings = { warm: 0, bright: 2, soft: 4 };
const question = 6;
const answer = 8;
const amused = 10;
const story = 12;
export const yuck = 14;

export function createDialogue() {
  const greeted = new Set();
  const lastTake = new Map();
  const missteps = new Map();
  let previous = null;
  let replyDue = false;
  let pauseUntil = 0;

  function take(who, pair) {
    const key = `${who.cast}:${pair}`;
    const variant = lastTake.has(key) ? 1 - lastTake.get(key) : Math.floor(Math.random() * 2);
    lastTake.set(key, variant);
    return pair + variant;
  }

  function noteMisstep(who, now) {
    if (!who.misstep || missteps.get(who.key)?.id === who.misstep) return false;
    missteps.set(who.key, { id: who.misstep, due: now + 0.32 });
    return true;
  }

  function next(voices, now, busyUntil) {
    for (const key of greeted) {
      if (!voices.some(v => v.key === key && v.greeting)) greeted.delete(key);
    }
    if (now < busyUntil) return null;
    const audible = voices.filter(v => v.presence > 0.05).sort((a, b) => b.presence - a.presence);
    for (const who of audible) {
      const step = missteps.get(who.key);
      if (!step || step.id !== who.misstep || step.played || now > step.due + 2) continue;
      if (now < step.due) return null;
      step.played = true;
      replyDue = false;
      return { who, index: yuck, pause: 0.8 };
    }
    const hello = audible.find(v => v.greeting && !greeted.has(v.key));
    if (hello) {
      const reply = Boolean(hello.passingHello && audible.some(v => v.passingHello && greeted.has(v.key)));
      greeted.add(hello.key);
      replyDue = false;
      previous = hello.key;
      const pair = reply ? greetings.soft : greetings[hello.mood];
      return { who: hello, index: take(hello, pair), pause: reply ? 0.5 : 0.7, reply };
    }
    if (now < pauseUntil) return null;
    const nearby = (a, b) => a !== b && Math.hypot(a.pos[0] - b.pos[0], a.pos[1] - b.pos[1]) < 4;
    const chat = audible.filter(v => v.talking && !v.greeting &&
      voices.some(other => other.talking && nearby(v, other)));
    const last = chat.find(v => v.key === previous);
    const partner = last && chat.find(v => nearby(last, v));
    const replying = Boolean(replyDue && partner);
    const who = replying ? partner : chat[0] === last && partner ? partner : chat[0];
    if (!who) {
      replyDue = false;
      return null;
    }
    previous = who.key;
    replyDue = !replying;
    const pair = who.mood === 'soft' ? answer
      : replying ? (who.mood === 'bright' || Math.random() < 0.25 ? amused : answer)
      : Math.random() < 0.55 ? question : story;
    return {
      who, index: take(who, pair),
      pause: replying || chat.length === 1 ? 1.8 + Math.random() * 2.8 : 0.3 + Math.random() * 0.5,
    };
  }

  return {
    next,
    noteMisstep,
    pauseUntil(time) { pauseUntil = time; },
    petTake(who) { return take(who, amused); },
  };
}
