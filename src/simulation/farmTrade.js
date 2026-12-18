import { pickCrop } from '../core/crops.js';
import { shelfPlan, updateStandMarket } from '../core/standStories.js';

// A basket is picked once, carried for many frames, then released once.
// The active errand, not the farmer's usual job, decides what's inside.
export function settleFarmerWork(parcel, economy, frame, crew, hour, modifiers, note = () => {}) {
  const { timeSec, worldHours, farmerStates } = frame;
  const standPos = parcel.farmstand.position;
  updateStandMarket(economy, worldHours, modifiers);
  for (const [idx, st] of farmerStates.entries()) {
    if (!st?.visible || !st.pos) continue;
    const { id, shortName, name } = parcel.farmers[idx];
    const member = crew[idx];
    const farmerName = shortName || name;
    const atCounter = st.handoffComplete && Math.hypot(st.pos[0] - standPos[0], st.pos[1] - standPos[1]) <= 4;
    const transaction = {
      farmerId: id, farmerName, moodEmoji: member?.mood?.emoji || '',
      timeSec, worldHours, hour, modifiers, standPos, fishingMult: member?.effectiveFishingMult || 1,
    };
    if (st.catchingFish && st.fishCatchCycle != null && economy.lastFishCatchSeen.get(id) !== st.fishCatchCycle) {
      economy.lastFishCatchSeen.set(id, st.fishCatchCycle);
      economy.recordFishCatch({
        ...transaction, fishPos: st.bobberPos || st.pos,
        catchKey: `${parcel.seed}|${Math.floor(worldHours / 24)}|${id}|${st.fishCatchCycle}`,
      });
    }
    if (atCounter && st.workPhase === 'stocking_fish' && st.fishDeliveryCycle != null &&
        economy.lastFishCatchSeen.get(id) === st.fishDeliveryCycle &&
        economy.lastFishDropSeen.get(id) !== st.fishDeliveryCycle && economy.pendingFishByFarmer.has(id)) {
      economy.lastFishDropSeen.set(id, st.fishDeliveryCycle);
      const receipt = economy.recordFishDelivery(transaction);
      if (receipt) note({
        icon: '🎣', kind: 'fish', text: `${farmerName} brought ${receipt.fish.name} to the stand`,
        farmerId: id, target: 'stand', dedupeKey: `fish:${id}:${st.fishDeliveryCycle}`,
      });
    }
    const cycle = st.cycleIdx;
    if (cycle == null || (st.workPhase !== 'carrying' && st.workPhase !== 'stocking')) continue;
    const good = st.standGoodId
      ? economy.goods.find((g) => g.id === st.standGoodId)
      : economy.goods.find((g) => g.role === st.standGoodRole);
    if (!good || good.role === 'fish' || economy.lastFarmerCycleSeen.get(id) === cycle) continue;
    if (st.workPhase === 'carrying' && economy.lastCarryingCycleSeen.get(id) !== cycle) {
      // Decide before cutting a bed. Never reroute a farmer or discard a
      // basket already on the road just because another farmer got there first.
      const { stock, target } = shelfPlan(economy, good);
      if (stock >= target || (good.role === 'primary' && !pickCrop(parcel, economy.cuts, worldHours, modifiers.yieldMult, st.pos))) {
        // An empty round stays empty, even if a bed ripens on the way.
        economy.lastFarmerCycleSeen.set(id, cycle);
        st.carryingGood = null;
        st.handingOff = false;
      } else {
        economy.lastCarryingCycleSeen.set(id, cycle);
      }
      economy.version++;
    }
    if (!atCounter || st.workPhase !== 'stocking' || economy.lastCarryingCycleSeen.get(id) !== cycle) continue;
    economy.lastFarmerCycleSeen.set(id, cycle);
    const yieldFactor = good.role === 'honey' ? modifiers.honeyMult : modifiers.yieldMult;
    const qty = Math.max(1, Math.round(2 * yieldFactor * (member?.effectiveHarvestMult ?? 1)));
    const restock = !economy.stock[good.id] && economy.standDay.items[good.id]?.sold;
    const receipt = economy.recordDelivery({ ...transaction, good, qty });
    if (!receipt) continue;
    note({
      icon: '🧺', kind: 'stock', farmerId: id, target: 'stand',
      text: `${farmerName} ${restock ? 'refilled an empty shelf' : 'stocked the stand'} with ${qty}× ${good.shortName}`,
      dedupeKey: `stock:${id}:${good.id}:${Math.floor(worldHours / 24)}`,
    });
  }
}

export function settleVisitors(parcel, economy, frame, hour, modifiers, note = () => {}) {
  for (const v of frame.villagers) {
    if (!v.purchaseReady || v.phase !== 'browsing') continue;
    const receipt = economy.recordVillagerPurchase({
      visitKey: v.visitKey, villagerName: v.villager.name, timeSec: frame.timeSec,
      hour, worldHours: frame.worldHours, standPos: v.standPos || parcel.farmstand.position, modifiers,
    });
    if (!receipt) continue;
    v.carryingBag = true;
    v.purchaseReady = false;
    note({
      icon: '🛍️', kind: 'visit', target: 'stand', dedupeKey: `buy:${v.visitKey}`,
      text: economy.standDay.recent[0].text,
    });
  }
}
