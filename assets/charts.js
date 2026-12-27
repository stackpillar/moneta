/* Moneta — dependency-free SVG charts */
window.M = window.M || {};
(function (M) {
  'use strict';
  const U = M.U;

  /* The palette is read from the active theme instead of being frozen at
     load: every colour the charts paint already exists as a CSS variable, so
     a theme switch repaints the charts with everything else. Getters, not
     values, because the theme can change while the app is running. */
  function cssVar(name, fallback) {
    try {
      const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
      return value || fallback;
    } catch (e) { return fallback; }
  }
  const P = {
    get teal() { return cssVar('--teal', '#0E9F9A'); },
    get orange() { return cssVar('--orange', '#F2994A'); },
    get navy() { return cssVar('--navy', '#1B3A5C'); },
    get green() { return cssVar('--green', '#27AE60'); },
    get red() { return cssVar('--red', '#E5484D'); },
    get purple() { return cssVar('--purple', '#7C5CFC'); },
    get yellow() { return cssVar('--amber', '#EAB308'); },
    get blue() { return '#3B82F6'; },
    get pink() { return '#EC4899'; },
    get gray() { return cssVar('--muted', '#94A3B8'); },
    get slate() { return cssVar('--muted', '#64748B'); },
  };
  const seriesColors = () => [P.teal, P.orange, P.purple, P.blue, P.green, P.yellow, P.red, P.pink, P.gray];

  function niceStep(rough) {
    if (rough <= 0) return 1;
    const mag = Math.pow(10, Math.floor(Math.log10(rough)));
    const norm = rough / mag;
    const nice = norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10;
    return nice * mag;
  }

  function scaleFor(values, ticks) {
    ticks = ticks || 4;
    const finite = values.filter((v) => isFinite(v));
    const max = finite.length ? Math.max.apply(null, finite) : 0;
    const min = finite.length ? Math.min.apply(null, finite) : 0;
    const step = niceStep(Math.max((max - Math.min(0, min)) / ticks, 1));
    const top = Math.ceil(Math.max(max, 0) / step) * step || step;
    const bottom = Math.floor(Math.min(min, 0) / step) * step;
    return { min: bottom, max: top === bottom ? top + step : top, step, ticks };
  }

  function yTicks(scale) {
    const out = [];
    for (let v = scale.min; v <= scale.max + 1e-9; v += scale.step) out.push(v);
    return out;
  }

  function svgOpen(width, height, label) {
    return `<svg class="chart-svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="${U.esc(label || 'Chart')}" preserveAspectRatio="xMidYMid meet">`;
  }

  function barChart(el, opts) {
    if (!el) return;
    const labels = opts.labels || [];
    const series = (opts.series || []).map((s, i) => Object.assign({ color: seriesColors()[i % seriesColors().length] }, s));
    const format = opts.format || ((v) => U.fmtCompact(v));
    const width = 820, height = opts.height || 300;
    const pad = { l: 58, r: 14, t: 18, b: 38 };
    const innerW = width - pad.l - pad.r;
    const innerH = height - pad.t - pad.b;
    const all = series.reduce((a, s) => a.concat(s.values || []), []);
    const scale = scaleFor(all, 4);
    const ticks = yTicks(scale);
    const y = (v) => pad.t + innerH - ((v - scale.min) / (scale.max - scale.min)) * innerH;
    const groupW = labels.length ? innerW / labels.length : innerW;
    const clusterW = Math.min(groupW * 0.62, 54);
    const barW = series.length ? Math.max(3, (clusterW - (series.length - 1) * 3) / series.length) : 8;

    let out = svgOpen(width, height, opts.label || 'Bar chart');
    out += `<g class="chart-grid">`;
    ticks.forEach((t) => {
      const yy = y(t);
      out += `<line x1="${pad.l}" y1="${yy}" x2="${width - pad.r}" y2="${yy}" class="${t === 0 ? 'zero' : ''}"/>`;
      out += `<text x="${pad.l - 10}" y="${yy + 4}" text-anchor="end" class="axis-label">${U.esc(format(t))}</text>`;
    });
    out += `</g>`;
    labels.forEach((label, i) => {
      const gx = pad.l + i * groupW + groupW / 2;
      const start = gx - (series.length * barW + (series.length - 1) * 3) / 2;
      const tip = [`${label}`].concat(series.map((s) => `${s.name}: ${U.fmtMoney(s.values[i] || 0)}`)).join('|');
      out += `<rect class="chart-hover" x="${pad.l + i * groupW}" y="${pad.t}" width="${groupW}" height="${innerH}" data-tip="${U.esc(tip)}"/>`;
      series.forEach((s, si) => {
        const v = s.values[i] || 0;
        const yy = y(v);
        const h = Math.max(0, pad.t + innerH - yy);
        out += `<rect class="chart-bar" x="${start + si * (barW + 3)}" y="${yy}" width="${barW}" height="${h}" rx="3" fill="${s.color}" style="animation-delay:${i * 24 + si * 40}ms" data-tip="${U.esc(tip)}"/>`;
      });
      out += `<text x="${gx}" y="${height - 14}" text-anchor="middle" class="axis-label">${U.esc(label)}</text>`;
    });
    out += `</svg>`;
    el.innerHTML = out;
  }

  function donutChart(el, opts) {
    if (!el) return;
    const segments = (opts.segments || []).map((s, i) => Object.assign({ color: seriesColors()[i % seriesColors().length] }, s));
    const total = U.sum(segments, (s) => s.value);
    const size = opts.size || 300;
    const r = 104, cx = size / 2, cy = size / 2, stroke = opts.thickness || 30;
    const circ = 2 * Math.PI * r;
    let out = svgOpen(size, size, opts.label || 'Donut chart');
    out += `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#EEF2F7" stroke-width="${stroke}"/>`;
    if (total > 0) {
      let offset = 0;
      segments.forEach((s, i) => {
        const frac = s.value / total;
        const dash = Math.max(0, frac * circ - 2.5);
        const tip = `${s.name}|${U.fmtMoney(s.value)}|${U.pct(frac)} of total`;
        out += `<circle class="donut-seg" cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${s.color}" stroke-width="${stroke}" stroke-linecap="butt" stroke-dasharray="${dash} ${circ - dash}" stroke-dashoffset="${-offset}" transform="rotate(-90 ${cx} ${cy})" style="animation-delay:${i * 60}ms" data-tip="${U.esc(tip)}"/>`;
        offset += frac * circ;
      });
    }
    const centerValue = opts.centerValue != null ? opts.centerValue : U.fmtMoney(total, { compact: true });
    const centerLabel = opts.centerLabel || 'Total';
    out += `<text x="${cx}" y="${cy - 6}" text-anchor="middle" class="donut-value">${U.esc(centerValue)}</text>`;
    out += `<text x="${cx}" y="${cy + 18}" text-anchor="middle" class="donut-label">${U.esc(centerLabel)}</text>`;
    out += `</svg>`;
    el.innerHTML = out;
  }

  function donutLegend(segments, total, format) {
    format = format || ((v) => U.fmtMoney(v));
    const rows = (segments || []).map((s, i) => {
      const color = s.color || seriesColors()[i % seriesColors().length];
      return `<div class="legend-row">
        <span class="legend-dot" style="background:${color}"></span>
        <span class="legend-name">${U.esc(s.name)}</span>
        <span class="legend-val">${U.esc(format(s.value))}</span>
        <span class="legend-pct">${total > 0 ? U.pct(s.value / total, 0) : '0%'}</span>
      </div>`;
    }).join('');
    return `<div class="donut-legend">${rows || '<div class="muted small">No spending recorded yet.</div>'}</div>`;
  }

  function hBarList(el, items, opts) {
    if (!el) return;
    opts = opts || {};
    const format = opts.format || ((v) => U.fmtMoney(v));
    const max = Math.max.apply(null, (items || []).map((i) => i.value).concat([1]));
    const rows = (items || []).map((item, i) => {
      const color = item.color || seriesColors()[i % seriesColors().length];
      const w = Math.max(2, (item.value / max) * 100);
      return `<div class="hbar-row">
        <div class="hbar-top">
          <span class="hbar-label">${U.esc(item.name)}${item.meta ? `<span class="hbar-meta">${U.esc(item.meta)}</span>` : ''}</span>
          <span class="hbar-value">${U.esc(format(item.value))}</span>
        </div>
        <div class="hbar-track"><div class="hbar-fill" style="width:${w}%;background:${color};animation-delay:${i * 50}ms"></div></div>
      </div>`;
    }).join('');
    el.innerHTML = rows || '<div class="empty-inline">No data for this period.</div>';
  }

  function smoothPath(points) {
    if (!points.length) return '';
    if (points.length === 1) return `M${points[0].x},${points[0].y}`;
    let d = `M${points[0].x},${points[0].y}`;
    for (let i = 0; i < points.length - 1; i++) {
      const p0 = points[i - 1] || points[i];
      const p1 = points[i];
      const p2 = points[i + 1];
      const p3 = points[i + 2] || p2;
      const c1x = p1.x + (p2.x - p0.x) / 6;
      const c1y = p1.y + (p2.y - p0.y) / 6;
      const c2x = p2.x - (p3.x - p1.x) / 6;
      const c2y = p2.y - (p3.y - p1.y) / 6;
      d += ` C${c1x.toFixed(2)},${c1y.toFixed(2)} ${c2x.toFixed(2)},${c2y.toFixed(2)} ${p2.x.toFixed(2)},${p2.y.toFixed(2)}`;
    }
    return d;
  }

  function lineChart(el, opts) {
    if (!el) return;
    const labels = opts.labels || [];
    const series = (opts.series || []).map((s, i) => Object.assign({ color: seriesColors()[i % seriesColors().length] }, s));
    const format = opts.format || ((v) => U.fmtCompact(v));
    const width = 820, height = opts.height || 300;
    const pad = { l: 58, r: 18, t: 18, b: 38 };
    const innerW = width - pad.l - pad.r;
    const innerH = height - pad.t - pad.b;
    const all = series.reduce((a, s) => a.concat(s.values || []), []);
    const scale = scaleFor(all, 4);
    const ticks = yTicks(scale);
    const x = (i) => labels.length <= 1 ? pad.l + innerW / 2 : pad.l + (i / (labels.length - 1)) * innerW;
    const y = (v) => pad.t + innerH - ((v - scale.min) / (scale.max - scale.min)) * innerH;
    /* Receipt markers if provided in opts.receipts array */
    const receiptMarkers = opts.receipts || [];
    let out = svgOpen(width, height, opts.label || 'Line chart');
    out += `<defs>`;
    series.forEach((s, i) => {
      out += `<linearGradient id="lineGrad${i}" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="${s.color}" stop-opacity=".22"/><stop offset="100%" stop-color="${s.color}" stop-opacity="0"/></linearGradient>`;
    });
    out += `</defs>`;
    out += `<g class="chart-grid">`;
    ticks.forEach((t) => {
      const yy = y(t);
      out += `<line x1="${pad.l}" y1="${yy}" x2="${width - pad.r}" y2="${yy}" class="${t === 0 ? 'zero' : ''}"/>`;
      out += `<text x="${pad.l - 10}" y="${yy + 4}" text-anchor="end" class="axis-label">${U.esc(format(t))}</text>`;
    });
    out += `</g>`;
    series.forEach((s, si) => {
      const pts = (s.values || []).map((v, i) => ({ x: x(i), y: y(v), v, i }));
      const d = smoothPath(pts);
      if (opts.area !== false) {
        const area = d + ` L${pts[pts.length - 1].x},${pad.t + innerH} L${pts[0].x},${pad.t + innerH} Z`;
        out += `<path d="${area}" fill="url(#lineGrad${si})" class="chart-area"/>`;
      }
      out += `<path d="${d}" fill="none" stroke="${s.color}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" class="chart-line"/>`;
      const step = labels.length > 24 ? Math.ceil(labels.length / 16) : 1;
      pts.forEach((p, i) => {
        if (i % step !== 0 && i !== pts.length - 1) return;
        const tip = `${labels[p.i]}|${s.name}: ${U.fmtMoney(p.v)}`;
        out += `<circle cx="${p.x}" cy="${p.y}" r="${opts.dotRadius || 3}" fill="#fff" stroke="${s.color}" stroke-width="2" class="chart-dot" data-tip="${U.esc(tip)}"/>`;
      });
    });

    /* Draw receipt markers on the chart */
    receiptMarkers.forEach((rm) => {
      if (!rm || rm.idx < 0 || rm.idx >= labels.length) return;
      const rx = x(rm.idx);
      const rv = series[0]?.values?.[rm.idx] || 0;
      const ry = y(rv);
      out += `<g class="receipt-marker">`;
      out += `<circle cx="${rx}" cy="${ry}" r="8" fill="${P.purple}" fill-opacity="0.8"/>`;
      out += `<text x="${rx}" y="${ry - 16}" text-anchor="middle" class="axis-label" font-size="12" fill="${P.purple}">🧾</text>`;
      out += `</g>`;
    });

    labels.forEach((label, i) => {
      const show = labels.length <= 14 || i % Math.ceil(labels.length / 10) === 0 || i === labels.length - 1;
      if (!show) return;
      out += `<text x="${x(i)}" y="${height - 14}" text-anchor="middle" class="axis-label">${U.esc(label)}</text>`;
    });
    out += `</svg>`;
    el.innerHTML = out;
  }

  function comboChart(el, opts) {
    if (!el) return;
    const labels = opts.labels || [];
    const bars = Object.assign({ color: P.orange }, opts.bars || {});
    const line = Object.assign({ color: P.navy }, opts.line || {});
    const format = opts.format || ((v) => U.fmtCompact(v));
    const width = 820, height = opts.height || 300;
    const pad = { l: 58, r: 18, t: 18, b: 38 };
    const innerW = width - pad.l - pad.r;
    const innerH = height - pad.t - pad.b;
    const all = (bars.values || []).concat(line.values || []);
    const scale = scaleFor(all, 4);
    const ticks = yTicks(scale);
    const x = (i) => labels.length <= 1 ? pad.l + innerW / 2 : pad.l + (i / (labels.length - 1)) * innerW;
    const y = (v) => pad.t + innerH - ((v - scale.min) / (scale.max - scale.min)) * innerH;
    const bw = Math.max(2, (innerW / Math.max(labels.length, 1)) * 0.55);
    let out = svgOpen(width, height, opts.label || 'Combo chart');
    out += `<g class="chart-grid">`;
    ticks.forEach((t) => {
      const yy = y(t);
      out += `<line x1="${pad.l}" y1="${yy}" x2="${width - pad.r}" y2="${yy}" class="${t === 0 ? 'zero' : ''}"/>`;
      out += `<text x="${pad.l - 10}" y="${yy + 4}" text-anchor="end" class="axis-label">${U.esc(format(t))}</text>`;
    });
    out += `</g>`;
    (bars.values || []).forEach((v, i) => {
      const yy = y(v);
      const h = Math.max(0, pad.t + innerH - yy);
      const tip = `${labels[i]}|${bars.name}: ${U.fmtMoney(v)}|${line.name}: ${U.fmtMoney(line.values[i] || 0)}`;
      out += `<rect class="chart-bar" x="${x(i) - bw / 2}" y="${yy}" width="${bw}" height="${h}" rx="3" fill="${bars.color}" style="animation-delay:${i * 18}ms" data-tip="${U.esc(tip)}"/>`;
    });
    const pts = (line.values || []).map((v, i) => ({ x: x(i), y: y(v), v, i }));
    out += `<path d="${smoothPath(pts)}" fill="none" stroke="${line.color}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" class="chart-line"/>`;
    const step = labels.length > 24 ? Math.ceil(labels.length / 16) : 1;
    pts.forEach((p, i) => {
      if (i % step !== 0 && i !== pts.length - 1) return;
      out += `<circle cx="${p.x}" cy="${p.y}" r="3" fill="#fff" stroke="${line.color}" stroke-width="2" class="chart-dot" data-tip="${U.esc(`${labels[p.i]}|${line.name}: ${U.fmtMoney(p.v)}`)}"/>`;
    });
    labels.forEach((label, i) => {
      const show = labels.length <= 14 || i % Math.ceil(labels.length / 10) === 0 || i === labels.length - 1;
      if (!show) return;
      out += `<text x="${x(i)}" y="${height - 14}" text-anchor="middle" class="axis-label">${U.esc(label)}</text>`;
    });
    out += `</svg>`;
    el.innerHTML = out;
  }

  function sparkline(values, opts) {
    opts = opts || {};
    const width = opts.width || 110, height = opts.height || 34;
    const vals = (values || []).filter((v) => isFinite(v));
    if (vals.length < 2) return '';
    const max = Math.max.apply(null, vals), min = Math.min.apply(null, vals);
    const span = max - min || 1;
    const pts = vals.map((v, i) => ({
      x: (i / (vals.length - 1)) * (width - 4) + 2,
      y: height - 3 - ((v - min) / span) * (height - 6),
    }));
    const d = smoothPath(pts);
    const area = d + ` L${pts[pts.length - 1].x},${height} L${pts[0].x},${height} Z`;
    const color = opts.color || P.teal;
    return `<svg class="sparkline" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" aria-hidden="true">
      <path d="${area}" fill="${color}" opacity=".10"/>
      <path d="${d}" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round"/>
    </svg>`;
  }

  function chartLegend(series) {
    return `<div class="chart-legend">${(series || []).map((s, i) =>
      `<span class="legend-inline"><span class="legend-dot" style="background:${s.color || seriesColors()[i % seriesColors().length]}"></span>${U.esc(s.name)}</span>`
    ).join('')}</div>`;
  }

  /* ------------------------------------------------------------ tooltips */
  function initTooltips() {
    let tip = document.getElementById('chartTooltip');
    if (!tip) {
      tip = document.createElement('div');
      tip.id = 'chartTooltip';
      tip.className = 'chart-tooltip';
      document.body.appendChild(tip);
    }
    document.addEventListener('mousemove', (e) => {
      const target = e.target.closest && e.target.closest('[data-tip]');
      if (!target) { tip.classList.remove('show'); return; }
      const lines = target.getAttribute('data-tip').split('|');
      tip.innerHTML = lines.map((l, i) => `<div class="${i === 0 ? 'tip-title' : ''}">${U.esc(l)}</div>`).join('');
      tip.classList.add('show');
      const x = Math.min(window.innerWidth - tip.offsetWidth - 12, e.clientX + 14);
      const y = Math.max(8, e.clientY - tip.offsetHeight - 12);
      tip.style.transform = `translate(${x}px, ${y}px)`;
    }, { passive: true });
    document.addEventListener('mouseleave', () => tip.classList.remove('show'));
  }

  /* Forecast chart with trend line and confidence interval */
  function forecastChart(el, opts) {
    if (!el) return;
    const labels = opts.labels || [];
    const actual = opts.actual || [];
    const forecast = opts.forecast || [];
    const confidence = opts.confidence || 0.8;
    const format = opts.format || ((v) => U.fmtCompact(v));
    const width = 820, height = 300;
    const pad = { l: 58, r: 18, t: 18, b: 38 };
    const innerW = width - pad.l - pad.r;
    const innerH = height - pad.t - pad.b;
    const all = [...actual, ...forecast];
    const scale = scaleFor(all, 4);
    const ticks = yTicks(scale);
    const x = (i) => labels.length <= 1 ? pad.l + innerW / 2 : pad.l + (i / (labels.length - 1)) * innerW;
    const yVal = (v) => pad.t + innerH - ((v - scale.min) / (scale.max - scale.min)) * innerH;

    let out = svgOpen(width, height, opts.label || 'Forecast chart');
    out += `<g class="chart-grid">`;
    ticks.forEach((t) => {
      const yy = yVal(t);
      out += `<line x1="${pad.l}" y1="${yy}" x2="${width - pad.r}" y2="${yy}" class="${t === 0 ? 'zero' : ''}"/>`;
      out += `<text x="${pad.l - 10}" y="${yy + 4}" text-anchor="end" class="axis-label">${U.esc(format(t))}</text>`;
    });
    out += `</g>`;

    /* Draw actual data points and line */
    if (actual.length) {
      const pts = actual.map((v, i) => ({ x: x(i), y: yVal(v), v, i }));
      const d = smoothPath(pts);
      out += `<path d="${d}" fill="none" stroke="${P.teal}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" class="chart-line"/>`;
      pts.forEach((p, i) => {
        const tip = `${labels[p.i]}: ${U.fmtMoney(p.v)}`;
        out += `<circle cx="${p.x}" cy="${p.y}" r="4" fill="${P.teal}" stroke="#fff" stroke-width="2" class="chart-dot" data-tip="${U.esc(tip)}"/>`;
      });
    }

    /* Draw forecast with confidence interval */
    if (forecast.length && labels.length > actual.length) {
      const startIdx = actual.length;
      const forecastPts = forecast.map((v, i) => ({ x: x(startIdx + i), y: yVal(v), v, i }));
      const forecastD = smoothPath(forecastPts);
      const actualLastVal = actual.length > 0 ? actual[actual.length - 1] : 0;
      const actualLastIdx = Math.max(0, actual.length - 1);
      const connectionD = actual.length > 0 ? ` L${x(actualLastIdx)},${yVal(actualLastVal)}` : '';

      /* Confidence interval shading */
      const upper = forecastPts.map((p) => ({ x: p.x, y: p.y - Math.abs(p.v - actualLastVal) * (1 - confidence) }));
      const lower = forecastPts.map((p) => ({ x: p.x, y: p.y + Math.abs(p.v - actualLastVal) * (1 - confidence) }));
      const upperD = smoothPath(upper);
      const lowerD = smoothPath(lower);
      const areaD = upperD + lowerD.split(' L').reverse().join(' L') + ' Z';

      out += `<path d="${areaD}" fill="${P.teal}" fill-opacity="0.15"/>`;
      out += `<path d="${forecastD + connectionD}" fill="none" stroke="${P.purple}" stroke-width="2" stroke-dasharray="8 4" stroke-linecap="round" class="chart-line"/>`;
      forecastPts.forEach((p, i) => {
        const tip = `${labels[startIdx + i]} (forecast): ${U.fmtMoney(p.v)}`;
        out += `<circle cx="${p.x}" cy="${p.y}" r="3" fill="${P.purple}" fill-opacity="0.7" stroke="#fff" stroke-width="1.5" class="chart-dot" data-tip="${U.esc(tip)}"/>`;
      });
    }

    labels.forEach((label, i) => {
      const show = labels.length <= 14 || i % Math.ceil(labels.length / 10) === 0 || i === labels.length - 1;
      if (!show) return;
      out += `<text x="${x(i)}" y="${height - 14}" text-anchor="middle" class="axis-label">${U.esc(label)}</text>`;
    });

    /* Add confidence interval legend */
    out += `<text x="${width - 100}" y="${pad.t + 12}" text-anchor="end" class="axis-label" font-size="11" fill="${P.gray}">Forecast</text>`;
    out += `<line x1="${width - 100}" y1="${pad.t + 22}" x2="${width - 85}" y2="${pad.t + 22}" stroke="${P.purple}" stroke-width="2" stroke-dasharray="8 4"/>`;

    out += `</svg>`;
    el.innerHTML = out;
  }

  M.Charts = {
    P,
    /* Kept as a live view of the palette for callers that index it. */
    get SERIES() { return seriesColors(); },
    barChart, donutChart, donutLegend, hBarList, lineChart, comboChart,
    sparkline, chartLegend, initTooltips, forecastChart,
  };
})(window.M);
