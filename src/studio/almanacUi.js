import {
  MONTH_NAMES,
  MONTH_STARTS,
  evaluateLightingAtHour,
  evaluateTemperatureAtHour,
  evaluateWeatherAtHour,
  formatDurationHM,
  formatHour12,
} from '../core/almanac.js?v=34';

/**
 * Botanical HiDPI Canvas Renderer & Pointer Scrubber for the 365-Day Farmer's Almanac.
 * Renders:
 *  - Annual Daylight Wave (spherical solar curve across 53 weeks)
 *  - Continuous 53×7 365-day Season, Phenology & Weather Heatmap Ribbon
 *  - Milestone golden pips (First Blossom, Solstices, Harvest Peak, First Snowfall)
 *  - Dynamic per-day Astronomical Solar Time-of-Day CSS gradient
 */

const COLS = 53; // ceil(365 / 7)
const ROWS = 7;

function tileFillForDay(d) {
  if (d.season === 'winter') {
    if (d.weather === 'blizzard') return '#8db6d8';
    if (d.weather === 'snow') return '#b6d5ec';
    return d.phaseLabel === 'Deep Winter' ? '#c8dff0' : '#dcebf7';
  }
  if (d.season === 'spring') {
    if (d.blossomActive) {
      return d.phaseLabel === 'Peak Blossom' ? '#f79fba' : '#fbb8cc';
    }
    return d.phaseLabel === 'Early Thaw' ? '#a6dd78' : '#7fd062';
  }
  if (d.season === 'summer') {
    if (d.phaseLabel === 'High Summer') return '#3fa352';
    return d.phaseLabel === 'Early Summer' ? '#56b562' : '#58ad56';
  }
  // Autumn
  if (d.phaseLabel === 'Peak Foliage') return '#df6d38';
  if (d.phaseLabel === 'Early Autumn') return '#e3b24a';
  return '#b87640';
}

export function buildSolarBarGradient(dayInfo) {
  if (!dayInfo) {
    return 'linear-gradient(90deg, #1b2c47 0%, #f0a458 26%, #7cc8ea 40%, #7cc8ea 65%, #e8844c 78%, #1b2c47 100%)';
  }
  const pct = (h) => `${Math.max(0, Math.min(100, (h / 24) * 100)).toFixed(2)}%`;
  const stops = [
    `#182a45 0%`,
    `#1d3354 ${pct(Math.max(0, dayInfo.dawnGoldenStart - 0.5))}`,
    `#d97856 ${pct(dayInfo.dawnGoldenStart)}`,
    `#ffd076 ${pct(dayInfo.sunriseHour)}`,
    `#97d9f2 ${pct(dayInfo.dawnGoldenEnd)}`,
    `#7bc6eb ${pct(12.2)}`,
    `#97d9f2 ${pct(dayInfo.duskGoldenStart)}`,
    `#ffd076 ${pct(dayInfo.sunsetHour)}`,
    `#cf6b4d ${pct(dayInfo.duskGoldenEnd)}`,
    `#1d3354 ${pct(Math.min(24, dayInfo.duskGoldenEnd + 0.5))}`,
    `#182a45 100%`,
  ];
  return `linear-gradient(90deg, ${stops.join(', ')})`;
}

export function createAlmanacGridController(canvas, callbacks = {}) {
  const { onSelectDay, onHoverDay } = callbacks;
  let almanac = null;
  let activeDay = 1; // 1..365
  let hoverDay = null; // 1..365 or null
  let eventFilter = 'all'; // 'all' | 'holiday' | 'guest' | 'wildlife'
  let dragging = false;
  let layout = null;

  function computeLayout(cssW, cssH) {
    const padL = 10;
    const padR = 38;
    const monthH = 14;
    const waveH = 26;
    const waveGap = 5;
    const padB = 6;
    const gridTop = monthH + waveH + waveGap;
    const gridW = Math.max(200, cssW - padL - padR);
    const gridH = Math.max(48, cssH - gridTop - padB);
    const gap = 2;
    const cellW = (gridW - gap * (COLS - 1)) / COLS;
    const cellH = (gridH - gap * (ROWS - 1)) / ROWS;
    return { padL, padR, monthH, waveH, waveGap, gridTop, gridW, gridH, gap, cellW, cellH, cssW, cssH };
  }

  function dayAtClientPos(clientX, clientY) {
    if (!almanac || !layout) return null;
    const rect = canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    const { padL, gridTop, gridW, gridH, cellW, cellH, gap, monthH, waveH } = layout;
    if (x < padL - 2 || x > padL + gridW + 2) return null;

    const col = Math.max(0, Math.min(COLS - 1, Math.floor((x - padL) / (cellW + gap))));
    // Allow scrubbing along the daylight wave strip too (snaps to mid-week of that column!)
    if (y >= monthH && y < gridTop) {
      const idx = Math.min(364, col * 7 + 3);
      return idx + 1;
    }
    if (y < gridTop || y > gridTop + gridH + 2) return null;
    const row = Math.max(0, Math.min(ROWS - 1, Math.floor((y - gridTop) / (cellH + gap))));
    const idx = col * 7 + row;
    if (idx < 0 || idx >= 365) return null;
    return idx + 1;
  }

  function render() {
    if (!almanac) return;
    const rect = canvas.getBoundingClientRect();
    const cssW = Math.max(320, Math.round(rect.width || 620));
    const cssH = Math.max(106, Math.round(rect.height || 122));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (canvas.width !== Math.round(cssW * dpr) || canvas.height !== Math.round(cssH * dpr)) {
      canvas.width = Math.round(cssW * dpr);
      canvas.height = Math.round(cssH * dpr);
    }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssW, cssH);

    layout = computeLayout(cssW, cssH);
    const { padL, monthH, waveH, gridTop, gridW, gap, cellW, cellH } = layout;
    const colStep = cellW + gap;
    const rowStep = cellH + gap;

    // 1. Month labels aligned cleanly to exact week columns
    ctx.font = '700 9.5px ui-sans-serif, system-ui, sans-serif';
    ctx.fillStyle = '#4e6d58';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    for (let m = 0; m < 12; m++) {
      const col = Math.floor(MONTH_STARTS[m] / 7);
      const mx = padL + col * colStep;
      ctx.fillText(MONTH_NAMES[m], mx, 1);
    }

    // 2. Annual Daylight Wave Strip (visualizing latitude & seasonal day-length swell!)
    const waveTop = monthH + 1;
    const waveBottom = monthH + waveH;
    const minH = 5.5;
    const maxH = 19.0;
    const yForHours = (h) => {
      const t = Math.max(0, Math.min(1, (h - minH) / (maxH - minH)));
      return waveBottom - t * (waveH - 4) - 2;
    };

    // Subtle 12h equinox dashed guide line
    const eqY = yForHours(12);
    ctx.save();
    ctx.strokeStyle = 'rgba(48, 92, 62, 0.16)';
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(padL, eqY);
    ctx.lineTo(padL + gridW, eqY);
    ctx.stroke();
    ctx.setLineDash([]);

    // Filled warm sunlit daylight curve
    const waveGrad = ctx.createLinearGradient(0, waveTop, 0, waveBottom);
    waveGrad.addColorStop(0, 'rgba(246, 188, 66, 0.42)');
    waveGrad.addColorStop(1, 'rgba(246, 188, 66, 0.05)');
    ctx.beginPath();
    for (let c = 0; c < COLS; c++) {
      const dIdx = Math.min(364, c * 7 + 3);
      const wx = padL + c * colStep + cellW * 0.5;
      const wy = yForHours(almanac.days[dIdx].daylightHours);
      if (c === 0) ctx.moveTo(wx, wy);
      else ctx.lineTo(wx, wy);
    }
    ctx.lineTo(padL + (COLS - 1) * colStep + cellW * 0.5, waveBottom);
    ctx.lineTo(padL + cellW * 0.5, waveBottom);
    ctx.closePath();
    ctx.fillStyle = waveGrad;
    ctx.fill();

    // Crisp amber curve stroke
    ctx.beginPath();
    for (let c = 0; c < COLS; c++) {
      const dIdx = Math.min(364, c * 7 + 3);
      const wx = padL + c * colStep + cellW * 0.5;
      const wy = yForHours(almanac.days[dIdx].daylightHours);
      if (c === 0) ctx.moveTo(wx, wy);
      else ctx.lineTo(wx, wy);
    }
    ctx.strokeStyle = '#d48c28';
    ctx.lineWidth = 1.65;
    ctx.stroke();

    // Right-margin max/min daylight labels
    ctx.font = '700 8.5px ui-sans-serif, system-ui, sans-serif';
    ctx.fillStyle = '#5c7864';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const labelX = padL + gridW + 5;
    ctx.fillText(`${almanac.maxDaylight.toFixed(1)}h`, labelX, waveTop + 4);
    ctx.fillText(`${almanac.minDaylight.toFixed(1)}h`, labelX, waveBottom - 4);

    // Active day sun marker on daylight curve
    const actIdx = Math.max(0, Math.min(364, activeDay - 1));
    const actCol = Math.floor(actIdx / 7);
    const actWaveX = padL + actCol * colStep + cellW * 0.5;
    const actWaveY = yForHours(almanac.days[actIdx].daylightHours);
    ctx.strokeStyle = 'rgba(27, 56, 38, 0.35)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(actWaveX, waveTop);
    ctx.lineTo(actWaveX, waveBottom + 3);
    ctx.stroke();

    ctx.fillStyle = '#f5a623';
    ctx.strokeStyle = '#1b3826';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(actWaveX, actWaveY, 3.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // 3. 365-Day Botanical Heatmap Ribbon (53 cols × 7 rows)
    const r = Math.min(2.6, Math.min(cellW, cellH) * 0.28);
    for (let i = 0; i < 365; i++) {
      const d = almanac.days[i];
      const col = Math.floor(i / 7);
      const row = i % 7;
      const x = padL + col * colStep;
      const y = gridTop + row * rowStep;

      ctx.fillStyle = tileFillForDay(d);
      ctx.beginPath();
      ctx.roundRect(x, y, cellW, cellH, r);
      ctx.fill();

      // Subtle crisp weather micro-pip inside the tile
      if (d.weather === 'storm') {
        ctx.fillStyle = '#1b3570';
        ctx.beginPath();
        ctx.arc(x + cellW * 0.5, y + cellH * 0.52, Math.max(1.5, Math.min(cellW, cellH) * 0.24), 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ffe56e';
        ctx.beginPath();
        ctx.arc(x + cellW * 0.5, y + cellH * 0.52, Math.max(0.8, Math.min(cellW, cellH) * 0.10), 0, Math.PI * 2);
        ctx.fill();
      } else if (d.weather === 'rain') {
        ctx.fillStyle = '#256fb8';
        ctx.beginPath();
        ctx.arc(x + cellW * 0.5, y + cellH * 0.52, Math.max(1.2, Math.min(cellW, cellH) * 0.19), 0, Math.PI * 2);
        ctx.fill();
      } else if (d.weather === 'blizzard') {
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(x + cellW * 0.5, y + cellH * 0.5, Math.max(1.7, Math.min(cellW, cellH) * 0.27), 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#3b6d9e';
        ctx.lineWidth = 0.8;
        ctx.stroke();
      } else if (d.weather === 'snow') {
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(x + cellW * 0.5, y + cellH * 0.5, Math.max(1.3, Math.min(cellW, cellH) * 0.21), 0, Math.PI * 2);
        ctx.fill();
      } else if (d.weather === 'blossoms') {
        ctx.fillStyle = d.season === 'autumn' ? '#9e281d' : '#ffffff';
        ctx.beginPath();
        ctx.arc(x + cellW * 0.5, y + cellH * 0.5, Math.max(1.1, Math.min(cellW, cellH) * 0.17), 0, Math.PI * 2);
        ctx.fill();
      }

      // Rare Event highlight badge (distinct category marker + accent border!)
      if (d.event) {
        const matchesFilter = eventFilter === 'all' || d.event.kind === eventFilter;
        ctx.save();
        ctx.globalAlpha = matchesFilter ? 1 : 0.28;
        ctx.strokeStyle = d.event.accent || '#8c3b9e';
        ctx.lineWidth = matchesFilter ? 1.7 : 1.0;
        ctx.beginPath();
        ctx.roundRect(x + 0.4, y + 0.4, cellW - 0.8, cellH - 0.8, r);
        ctx.stroke();

        ctx.fillStyle =
          d.event.kind === 'guest'
            ? '#ffe566'
            : d.event.kind === 'wildlife'
            ? '#7ef5c8'
            : d.event.kind === 'crop'
            ? d.event.polarity === 'mishap'
              ? '#ffb0a0'
              : '#ffd866'
            : '#fffdf0';
        ctx.strokeStyle = d.event.accent || '#8c3b9e';
        ctx.lineWidth = 0.85;
        ctx.beginPath();
        ctx.arc(x + cellW * 0.5, y + cellH * 0.5, Math.max(1.8, Math.min(cellW, cellH) * 0.28), 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      } else if (d.birthdays && d.birthdays.length > 0) {
        // Festive rose-gold birthday candle pip on crew birthday cells!
        ctx.save();
        ctx.strokeStyle = '#d94872';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.roundRect(x + 0.45, y + 0.45, cellW - 0.9, cellH - 0.9, r);
        ctx.stroke();
        ctx.fillStyle = '#ffe1ec';
        ctx.strokeStyle = '#c4315c';
        ctx.lineWidth = 0.85;
        ctx.beginPath();
        ctx.arc(x + cellW * 0.5, y + cellH * 0.5, Math.max(1.8, Math.min(cellW, cellH) * 0.27), 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      } else if (d.milestone) {
        // Golden milestone border pip (First Blossom, Solstices, Harvest Peak, First Snowfall)
        ctx.strokeStyle = '#c97e12';
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        ctx.roundRect(x + 0.5, y + 0.5, cellW - 1, cellH - 1, r);
        ctx.stroke();
      }
      // If a crew birthday lands on an existing event day, draw a bright pink corner pip too!
      if (d.event && d.birthdays && d.birthdays.length > 0) {
        ctx.fillStyle = '#e04278';
        ctx.beginPath();
        ctx.arc(x + cellW - 2.4, y + 2.4, 2.0, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 4. Hover highlight
    if (hoverDay && hoverDay !== activeDay) {
      const hi = hoverDay - 1;
      const hx = padL + Math.floor(hi / 7) * colStep;
      const hy = gridTop + (hi % 7) * rowStep;
      ctx.strokeStyle = 'rgba(27, 56, 38, 0.72)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(hx - 0.5, hy - 0.5, cellW + 1, cellH + 1, r + 0.5);
      ctx.stroke();
    }

    // 5. Crisp Active Day Selection Frame
    const ax = padL + Math.floor(actIdx / 7) * colStep;
    const ay = gridTop + (actIdx % 7) * rowStep;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.roundRect(ax - 1.2, ay - 1.2, cellW + 2.4, cellH + 2.4, r + 1);
    ctx.stroke();
    ctx.strokeStyle = '#153220';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.roundRect(ax - 1.2, ay - 1.2, cellW + 2.4, cellH + 2.4, r + 1);
    ctx.stroke();
  }

  function handlePointer(e, commit) {
    const day = dayAtClientPos(e.clientX, e.clientY);
    if (day === null) return;
    if (commit) {
      if (day !== activeDay) {
        activeDay = day;
        render();
        if (onSelectDay) onSelectDay(day);
      }
    } else if (day !== hoverDay) {
      hoverDay = day;
      render();
      if (onHoverDay) onHoverDay(day);
    }
  }

  canvas.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    dragging = true;
    canvas.setPointerCapture(e.pointerId);
    handlePointer(e, true);
  });

  canvas.addEventListener('pointermove', (e) => {
    handlePointer(e, dragging);
  });

  const endDrag = () => {
    dragging = false;
  };
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);
  canvas.addEventListener('pointerleave', () => {
    if (!dragging && hoverDay !== null) {
      hoverDay = null;
      render();
      if (onHoverDay) onHoverDay(null);
    }
  });

  return {
    setData(nextAlmanac, nextActiveDay) {
      almanac = nextAlmanac;
      activeDay = Math.max(1, Math.min(365, Math.round(nextActiveDay || 1)));
      render();
    },
    setActiveDay(nextActiveDay) {
      const clamped = Math.max(1, Math.min(365, Math.round(nextActiveDay || 1)));
      if (clamped === activeDay) return;
      activeDay = clamped;
      render();
    },
    setEventFilter(nextFilter) {
      const f = nextFilter || 'all';
      if (f === eventFilter) return;
      eventFilter = f;
      render();
    },
    render,
  };
}

export function renderHourlyWeatherStrip(canvas, dayInfo, activeHour = 12) {
  if (!canvas || !dayInfo || !dayInfo.hourlyWeather) return;
  const rect = canvas.getBoundingClientRect();
  const cssW = Math.max(160, Math.round(rect.width || 240));
  const cssH = Math.max(7, Math.round(rect.height || 8));
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  if (canvas.width !== Math.round(cssW * dpr) || canvas.height !== Math.round(cssH * dpr)) {
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, cssW, cssH);

  // Rounded pill track clip
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(0, 0, cssW, cssH, cssH * 0.5);
  ctx.clip();

  const segW = cssW / 24;
  for (let h = 0; h < 24; h++) {
    const w = dayInfo.hourlyWeather[h];
    const x = h * segW;
    if (w === 'rain') {
      ctx.fillStyle = '#388ce0';
      ctx.fillRect(x, 0, segW + 0.5, cssH);
      ctx.strokeStyle = 'rgba(220, 244, 255, 0.72)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x + segW * 0.65, 1);
      ctx.lineTo(x + segW * 0.35, cssH - 1);
      ctx.stroke();
    } else if (w === 'snow') {
      ctx.fillStyle = '#a8d1f0';
      ctx.fillRect(x, 0, segW + 0.5, cssH);
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(x + segW * 0.5, cssH * 0.5, 1.8, 0, Math.PI * 2);
      ctx.fill();
    } else if (w === 'blossoms') {
      ctx.fillStyle = dayInfo.season === 'autumn' ? '#e6722c' : '#f58cb2';
      ctx.fillRect(x, 0, segW + 0.5, cssH);
      ctx.fillStyle = 'rgba(255, 250, 236, 0.75)';
      ctx.beginPath();
      ctx.arc(x + segW * 0.5, cssH * 0.5, 1.3, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillStyle = 'rgba(48, 92, 62, 0.09)';
      ctx.fillRect(x, 0, segW + 0.5, cssH);
    }
  }

  // Crisp active-hour marker hairline
  const curX = Math.max(1, Math.min(cssW - 1, (activeHour / 24) * cssW));
  ctx.fillStyle = '#163320';
  ctx.fillRect(curX - 1, 0, 2, cssH);
  ctx.restore();
}

export function describeAlmanacMoment(dayInfo, hour) {
  if (!dayInfo) return '';
  const { timeLabel } = evaluateLightingAtHour(dayInfo, hour);
  const hourWeather = evaluateWeatherAtHour(dayInfo, hour);
  const { tempC, tempF, feelLabel } = evaluateTemperatureAtHour(dayInfo, hour);
  const wLabel =
    hourWeather === 'blossoms'
      ? dayInfo.season === 'autumn'
        ? 'Falling Leaves'
        : 'Drifting Petals'
      : hourWeather === 'rain'
      ? 'Rain Showers'
      : hourWeather === 'snow'
      ? 'Snowfall'
      : 'Clear Skies';
  const tempText = `${tempF}°F (${Math.round(tempC)}°C · ${feelLabel})`;
  const bdayNames =
    Array.isArray(dayInfo.birthdays) && dayInfo.birthdays.length > 0
      ? dayInfo.birthdays.map((b) => b.shortName || b.name).join(' & ')
      : '';
  const bdayTag = bdayNames ? `🎂 ${bdayNames}'s Birthday` : '';
  const eventTag = dayInfo.event
    ? `★ ${dayInfo.event.name}${bdayTag ? ` · ${bdayTag}` : ''}`
    : bdayTag
    ? bdayTag
    : dayInfo.milestone
    ? `★ ${dayInfo.milestone.label}`
    : '';
  return {
    title: eventTag ? `${dayInfo.dateLabel} · ${eventTag}` : `${dayInfo.dateLabel} · Day ${dayInfo.dayOfYear}/365`,
    sub: dayInfo.event
      ? `${dayInfo.event.description} · ${tempText}`
      : bdayNames
      ? `Crew gathers to celebrate ${bdayNames}'s birthday! · ${wLabel} · ${tempText}`
      : `${dayInfo.phaseLabel} · ${wLabel} · ${tempText}`,
    solar: `${formatHour12(hour)} · ${tempF}°F · ${wLabel} · ${timeLabel} (${formatDurationHM(dayInfo.daylightHours)} sun)`,
  };
}
