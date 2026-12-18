import { getFarmerPersonality } from './economy.js';
import { createRng, hashSeed } from './prng.js';
import { computeRelationshipStage, relPairKey } from './relationships.js';

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

export function farmWeekday(worldHours) {
  const day = Math.floor(worldHours / 24);
  return WEEKDAYS[((day % 7) + 7) % 7];
}

const NEARBY = {
  porch: 'on the cottage porch',
  bench: 'on the bench by the creek',
  square: 'in Farm Square',
};

const FAVORITES = {
  diligent: ['morels', 'oak'],
  perfectionist: ['lookout', 'morels'],
  cheerful: ['camp', 'clearing'],
  daydreamer: ['fireflies', 'lookout'],
  laid_back: ['log', 'clearing'],
  angler: ['bend'],
};

function inviteCompanion(farmers, lead, personality, relationships, rng) {
  let best = null;
  for (const farmer of farmers) {
    if (farmer.id === lead.id) continue;
    const pair = relationships?.getPair?.(lead.id, farmer.id) ??
      relationships?.pairs?.[relPairKey(lead.id, farmer.id)];
    const stage = pair && (pair.stage || computeRelationshipStage(pair));
    if (pair?.betrayed || pair?.uneasy || ['rivals', 'enemies', 'heartbroken', 'strained'].includes(stage)) continue;

    const date = stage === 'dating' || stage === 'partners';
    const close = date || ['friends', 'close_friends', 'flirting'].includes(stage);
    const score = rng() + (close ? 1 : 0) + (date ? 0.35 : 0);
    if (!best || score > best.score) best = { farmer, pair, date, close, score };
  }
  // Even close friends occasionally need a walk alone.
  const company = personality === 'cheerful' ? 0.8 : personality === 'perfectionist' ? 0.3 : 0.55;
  return best && rng.chance(best.close ? 0.88 : company) ? best : null;
}

function chooseSite(parcel, favorite, personality, sunday, rng) {
  const sites = parcel.woodland?.sites || [];
  const nearby = parcel.farmSquare?.center ? ['porch', 'bench', 'square'] : ['porch', 'bench'];
  // Leave room for discovery: even a pair's very first visit sets a favorite.
  if (favorite && rng.fork('revisit').chance(0.6) &&
      (nearby.includes(favorite) || sites.some((site) => site.id === favorite))) return favorite;
  if (!sites.length || rng.chance(sunday ? 0.75 : 0.1)) {
    if (personality === 'angler' && rng.chance(0.6)) return 'bench';
    return rng.pick(nearby);
  }
  const preferred = sites.filter((site) => FAVORITES[personality]?.includes(site.id));
  return rng.pick(preferred.length && rng.chance(0.55) ? preferred : sites).id;
}

// Short label for the map, verb phrase for the calendar sentence.
function outing(site, season, sunday, evening, guest, personality, rng) {
  if (site === 'porch') {
    if (guest?.date) return ['Porch date', 'share a pot of tea and a slice of pie'];
    if (guest) return ['Playing cards', 'play a few hands of cards'];
    return ['Reading', 'settle in with a book'];
  }
  if (site === 'square') {
    if (guest?.date) return ['Dancing', 'dance together'];
    return guest ? ['Sharing pastries', 'split a bag of pastries'] : ['Sketching', 'sketch the passing crowd'];
  }
  if (site === 'bench') {
    if (guest?.date) return ['Creekside date', 'sit hand in hand'];
    if (personality === 'angler') return ['Watching trout', 'watch for trout'];
    return guest ? ['Catching up', 'swap stories'] : ['Daydreaming', 'watch the clouds drift by'];
  }
  if (site === 'fireflies' && season === 'summer') return ['Watching fireflies', 'watch the fireflies'];
  if (evening) {
    if (guest?.date) return ['Evening date', 'take an evening stroll together'];
    if (site === 'camp') return ['Toasting marshmallows', 'toast marshmallows'];
    return ['Listening for owls', 'listen for owls'];
  }
  if (sunday) {
    if (season === 'winter') return ['Sipping cocoa', 'warm up with cocoa'];
    if (guest?.date) return ['Picnic date', 'share a picnic for two'];
    return guest ? ['Picnicking', 'unpack a picnic'] : ['Birdwatching', 'watch the birds'];
  }
  if (site === 'morels' && season === 'spring') return ['Picking morels', 'pick morels'];
  if (site === 'bend' && season !== 'winter') {
    return personality === 'angler' ? ['Fishing', 'cast a line'] : ['Skipping stones', 'skip stones'];
  }
  if (site === 'lookout') return ['Hiking', 'take the high trail and enjoy the view'];
  if (site === 'camp') return ['Trail cooking', 'bake flatbread over the fire'];
  if (season === 'winter') return ['Tracking deer', 'look for deer tracks'];
  if (season === 'spring') return ['Gathering herbs', 'gather wild herbs'];
  if (season === 'summer') return ['Picking berries', 'pick wild berries'];
  if (site === 'oak') return ['Gathering acorns', 'gather acorns'];
  return rng.pick([['Gathering nuts', 'gather hazelnuts'], ['Leaf hunting', 'look for the brightest leaves']]);
}

// Friday previews Saturday. Pass the season and weather for the outing itself
// when a forecast is available. Rain moves the same appointment under cover.
export function getWeekendPlan(parcel, { worldHours, season = 'summer', weather, crew, relationships } = {}) {
  const weekday = farmWeekday(worldHours);
  const farmers = parcel?.farmers;
  if (!farmers?.length || !['Friday', 'Saturday', 'Sunday'].includes(weekday)) return null;

  const sunday = weekday === 'Sunday';
  const dayIndex = Math.floor(worldHours / 24) + (weekday === 'Friday' ? 1 : 0);
  const id = `weekend:${parcel.seed}:${dayIndex}`;
  const rng = createRng(id);
  // Take turns proposing trips. Neither daily mood nor a reshuffle of crew
  // profiles should redraw a Friday invitation on Saturday morning.
  const turn = hashSeed(`${parcel.seed}:weekend`) + Math.floor(dayIndex / 7) + (sunday ? 1 : 0);
  const lead = farmers[((turn % farmers.length) + farmers.length) % farmers.length];
  const profile = crew?.find((member) => member.farmerId === lead.id);
  const personality = profile?.personality?.id ?? getFarmerPersonality(parcel, lead).id;
  const guest = inviteCompanion(farmers, lead, personality, relationships, rng.fork('invitation'));
  const party = guest ? [lead, guest.farmer] : [lead];
  const destination = chooseSite(parcel, guest?.pair?.favoriteSiteId, personality, sunday, rng.fork('place'));
  const evening = (destination === 'fireflies' && season === 'summer') ||
    (!sunday && destination !== 'morels' && rng.chance(guest?.date ? 0.45 : 0.2));
  // Keep the whole window within one hourly weather slot. A woodland outing
  // gets 4½ real minutes for the walk and visit, with an hour before bedtime.
  const startHour = evening ? 19.25 : rng.pick(sunday ? [12.25, 14.25, 15.25] : [11.25, 13.25, 15.25, 16.25]);
  const endHour = startHour + (NEARBY[destination] ? 0.5 : 0.75);
  const siteId = ['rain', 'storm', 'snow', 'blizzard'].includes(weather) ? 'porch' : destination;
  const article = ['oak', 'log', 'lookout', 'camp', 'clearing'].includes(siteId) ? 'the ' : '';
  const location = NEARBY[siteId] || `at ${article}${parcel.woodland.sites.find((site) => site.id === siteId).name}`;
  const [activity, action] = outing(siteId, season, sunday, evening, guest, personality, rng);
  const names = party.map((farmer) => farmer.shortName || farmer.name || farmer.id).join(' and ');
  return {
    id, dayIndex, startHour, endHour, farmerIds: party.map((farmer) => farmer.id), siteId, activity,
    description: `${names} will ${action} ${location}.`,
  };
}
