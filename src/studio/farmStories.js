import { formatHour12 } from '../core/almanac.js';
import { farmWeekday } from '../core/farmWeek.js';
import { farmerIntent, journalPages, memoryDate, placeName } from '../core/farmLife.js';

export function escapeText(text) {
  return String(text ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[c]);
}

const count = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const meetings = (r) => r.sharedMomentCount
  ? `${count(r.greetCount, 'greeting')} · ${count(r.sharedMomentCount, 'shared break')}`
  : count(r.greetCount, 'greeting');

const siteButton = (siteId, name) =>
  `<button type="button" class="story-place" data-site="${escapeText(siteId)}">${escapeText(name)}</button>`;

export function weekHtml(parcel, hours, plan, active) {
  const weekday = farmWeekday(hours);
  const rhythm = {
    Monday: 'A fresh start · shorter tea breaks',
    Friday: 'Weekend plans', Saturday: 'Adventure day', Sunday: 'Slow Sunday',
  }[weekday] || 'A working day';
  let line = 'Morning chores, market deliveries and time for friends.';
  if (plan) {
    const at = plan.dayIndex * 24 + plan.startHour;
    const when = at > hours && plan.dayIndex !== Math.floor(hours / 24) ? 'Tomorrow · ' : '';
    line = `${when}${formatHour12(plan.startHour)} · ${plan.description}`;
    if (hours >= at) {
      const label = active ? 'Out now' : hours < plan.dayIndex * 24 + plan.endHour ? 'Planned' : 'Earlier plan';
      line = `${label} · ${plan.activity} · ${placeName(parcel, plan.siteId)}`;
    }
  }
  return `<div class="daybook-copy"><strong>${weekday} · ${rhythm}</strong><span>${escapeText(line)}</span></div>
    <div class="story-places" aria-label="Explore the farm">
      <button type="button" class="story-place" data-counter>Farm stand</button>
      ${(parcel.woodland?.sites || []).map(site => siteButton(site.id, site.name)).join('')}
    </div>`;
}

export function intentHtml(parcel, farmer, member, state, economy, plan, hours) {
  const { thought, next, later } = farmerIntent(parcel, farmer, member, state, economy, plan, hours);
  return `<div class="farmer-thought">“${escapeText(thought)}”</div>
    ${next ? `<div><b>Next</b> · ${escapeText(next)}</div>` : ''}
    ${later ? `<div><b>Plans</b> · ${escapeText(later)}</div>` : ''}
    <div><b>Energy</b> · about ${member.energy}%${member.energy < 38 ? ' · longer tea breaks' : ''}</div>`;
}

export function memoriesHtml(parcel, farmerId, journal, bonds, { showHeading = true } = {}) {
  const pages = journalPages(journal);
  const favorite = journal?.favoriteSiteId;
  const journalHtml = pages.length ? `<details class="story-fold" data-page="${escapeText(farmerId)}:journal">
    <summary>Personal journal · ${pages.length}</summary>
    ${favorite ? `<p>Favorite spot ${siteButton(favorite, placeName(parcel, favorite))}</p>` : ''}
    ${pages.map(p => `<p><b>${memoryDate(p.dayIndex)}</b> · ${escapeText(p.text)}</p>`).join('')}
    </details>` : '';
  const bondHtml = r => {
    const memories = r.memories || [];
    const hint = r.myCrushUnrequited ? `${r.myName} has a crush`
      : r.theirCrushUnrequited ? `${r.otherName} has a crush`
      : r.foundFamily ? 'Like family' : r.badge.label;
    return `<details class="story-fold" data-page="${escapeText(farmerId)}:${escapeText(r.otherId)}">
      <summary>${escapeText(r.badge.emoji)} ${escapeText(r.otherName)} · ${escapeText(hint)}</summary>
      <p>${escapeText(r.myName)} → ${escapeText(r.myTag.label)}<br>${escapeText(r.otherName)} → ${escapeText(r.theirTag.label)}</p>
      ${r.favoriteSiteId ? `<p>Favorite place ${siteButton(r.favoriteSiteId, placeName(parcel, r.favoriteSiteId))}</p>` : ''}
      ${r.privateLanguage ? `<p>Just between them: ${escapeText(r.privateLanguage.phrase)}</p>` : ''}
      ${memories.map(m => `<p>${escapeText(m.text)}</p>`).join('')}
      ${!memories.length && r.isVisitorBond ? `<p>${meetings(r)}</p>` : ''}
    </details>`;
  };
  const casual = r => /^Acquaintance/.test(r.badge.label) && !r.foundFamily && !r.myCrushUnrequited &&
    !r.theirCrushUnrequited && !(r.memories || []).length;
  const close = bonds.filter(r => !casual(r));
  const known = bonds.filter(casual);
  const knownHtml = known.length ? `<details class="story-fold" data-page="${escapeText(farmerId)}:acquaintances">
      <summary>👋 Acquaintances · ${escapeText(known.map(r => r.otherName).join(', '))}</summary>
      ${known.map(r => `<p><b>${escapeText(r.otherName)}</b> · ${r.isVisitorBond
        ? `${meetings(r)}`
        : `${escapeText(r.myTag.label)} · ${escapeText(r.theirTag.label)} back`}</p>`).join('')}
    </details>` : '';
  const bondsHtml = close.map(bondHtml).join('') + knownHtml;
  if (!journalHtml && !bondsHtml) return '';
  return `<div class="story-book">${journalHtml}${bondsHtml ? `${showHeading ? '<div class="fc-kicker">Relationships</div>' : ''}${bondsHtml}` : ''}</div>`;
}

export function standHtml(report) {
  return `<div class="daybook-copy">
    <strong>Today at the stand · $${report.sales} in sales</strong>
    <span>${report.customers} purchases · ${report.deliveries} deliveries · ${report.sold} items sold</span>
    <span>${escapeText(report.headline)}</span>
    ${report.headline !== report.market ? `<span>${escapeText(report.market)}</span>` : ''}
    ${report.headline !== report.payday.text ? `<span>${escapeText(report.payday.text)}</span>` : ''}
  </div>`;
}

// The live HUD refreshes during interactions. Preserve open journal pages,
// keyboard focus and scroll when replacing a card that actually changed.
export function updateStories(root, html) {
  if (root._stories === html) return;
  const expanded = new Set([...root.querySelectorAll('details[open]')].map(node => node.dataset.page));
  const focused = root.contains(document.activeElement) ? document.activeElement : null;
  const focusPage = focused?.parentElement?.dataset.page;
  const scroll = root.scrollTop;
  root.innerHTML = html;
  root._stories = html;
  for (const fold of root.querySelectorAll('details')) {
    fold.open = expanded.has(fold.dataset.page);
    if (focusPage === fold.dataset.page) fold.querySelector('summary').focus({ preventScroll: true });
  }
  if (focused?.tagName === 'BUTTON') {
    const next = [...root.querySelectorAll('button')].find(b => b.outerHTML === focused.outerHTML);
    next?.focus({ preventScroll: true });
  }
  root.scrollTop = scroll;
}
