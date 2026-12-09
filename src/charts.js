/**
 * SleepSense - Custom High-DPI Canvas Instrument Charts (Unslopped Graphite + Bedside Amber)
 * Quiet muted grids, mono axis ticks, single accent leadership, clear visual hierarchy.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.SleepSense = root.SleepSense || {};
    root.SleepSense.Charts = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const MONO = '"IBM Plex Mono", "JetBrains Mono", "Cascadia Mono", Consolas, monospace';
  const SANS = '"Pretendard Variable", "Pretendard", "Malgun Gothic", sans-serif';

  const C = {
    grid: 'rgba(237, 237, 237, 0.06)',
    axis: '#7e7e85',
    text: '#ededed',
    secondary: '#a1a1a6',
    bg: '#141415',
    surface: '#19191b',
    accent: '#e0a458',
    accentFillTop: 'rgba(224, 164, 88, 0.16)',
    accentFillBot: 'rgba(224, 164, 88, 0.0)',
    positive: '#4cc38a',
    negative: '#e5484d',
    info: '#7c9ce5',
    barMuted: 'rgba(237, 237, 237, 0.08)',
    trace: '#d4d4d8'
  };

  function setupCanvas(canvas, cssHeight) {
    const parentW = canvas.parentElement ? canvas.parentElement.clientWidth : 0;
    if (parentW === 0) return null;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = Math.max(300, Math.round(parentW));
    const height = cssHeight || 280;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    canvas.style.width = '100%';
    canvas.style.height = height + 'px';
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { ctx, width, height };
  }

  /**
   * 1. Hero Chart: 14-Day Sleep Score Curve & Sleep Duration Bars
   */
  function clearCanvas(canvas) {
    if (!canvas || !canvas.getContext) return;
    const ctx = canvas.getContext('2d');
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
  }

  function drawSleepTrendChart(canvas, enrichedLogs) {
    if (!canvas) return;
    if (!enrichedLogs || !enrichedLogs.length) return clearCanvas(canvas);
    const setup = setupCanvas(canvas, 288);
    if (!setup) return;
    const { ctx, width, height } = setup;

    const pad = { top: 28, right: 44, bottom: 36, left: 40 };
    const plotW = width - pad.left - pad.right;
    const plotH = height - pad.top - pad.bottom;
    ctx.clearRect(0, 0, width, height);

    // Horizontal gridlines (0..100)
    ctx.strokeStyle = C.grid;
    ctx.lineWidth = 1;
    ctx.fillStyle = C.axis;
    ctx.font = '11px ' + MONO;
    ctx.textAlign = 'right';
    [0, 25, 50, 75, 100].forEach((val) => {
      const y = Math.round(pad.top + plotH - (val / 100) * plotH) + 0.5;
      ctx.beginPath();
      ctx.moveTo(pad.left, y);
      ctx.lineTo(width - pad.right, y);
      ctx.stroke();
      ctx.fillText(String(val), pad.left - 10, y + 4);
    });

    // Right axis ticks (0h..10h)
    ctx.textAlign = 'left';
    [0, 5, 10].forEach((h) => {
      const y = pad.top + plotH - (h / 10) * plotH;
      ctx.fillText(h + 'h', width - pad.right + 10, y + 4);
    });

    const n = enrichedLogs.length;
    const stepX = n > 1 ? plotW / (n - 1) : 0;
    const barW = Math.max(10, Math.min(22, (plotW / Math.max(n, 1)) * 0.36));

    // Quiet neutral duration bars
    enrichedLogs.forEach((log, idx) => {
      const x = n > 1 ? pad.left + idx * stepX : pad.left + plotW / 2;
      const hrs = Math.min(10, log.eval.totalSleepHours);
      const bh = (hrs / 10) * plotH;
      ctx.fillStyle = C.barMuted;
      ctx.beginPath();
      ctx.roundRect(x - barW / 2, pad.top + plotH - bh, barW, bh, [3, 3, 0, 0]);
      ctx.fill();
    });

    // Soft bedside-amber area wash under score line
    const grad = ctx.createLinearGradient(0, pad.top, 0, pad.top + plotH);
    grad.addColorStop(0, C.accentFillTop);
    grad.addColorStop(1, C.accentFillBot);

    const coords = enrichedLogs.map((log, idx) => ({
      x: n > 1 ? pad.left + idx * stepX : pad.left + plotW / 2,
      y: pad.top + plotH - (log.eval.totalScore / 100) * plotH,
      score: log.eval.totalScore,
      date: log.date
    }));

    ctx.beginPath();
    coords.forEach((p, idx) => {
      if (idx === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    });
    ctx.lineTo(coords[coords.length - 1].x, pad.top + plotH);
    ctx.lineTo(coords[0].x, pad.top + plotH);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();

    // Primary bedside-amber score line
    ctx.beginPath();
    ctx.strokeStyle = C.accent;
    ctx.lineWidth = 2;
    coords.forEach((p, idx) => {
      if (idx === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    });
    ctx.stroke();

    // Calm neutral dots (highlight only low outlier <55 in muted red and latest point in accent)
    coords.forEach((p, idx) => {
      const isLast = idx === coords.length - 1;
      const isLow = p.score < 55;
      ctx.fillStyle = isLow ? C.negative : isLast ? C.accent : C.text;
      ctx.beginPath();
      ctx.arc(p.x, p.y, isLast || isLow ? 4 : 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = C.surface;
      ctx.lineWidth = 1.5;
      ctx.stroke();

      // Thin out date labels so they never overlap on narrow (mobile) widths; the latest date is always shown.
      const minLabelGap = 46;
      const every = stepX > 0 ? Math.max(1, Math.ceil(minLabelGap / stepX)) : 1;
      const showLabel = isLast || (idx % every === 0 && (n - 1 - idx) * stepX >= minLabelGap);
      if (showLabel) {
        ctx.fillStyle = C.axis;
        ctx.font = '11px ' + MONO;
        ctx.textAlign = 'center';
        ctx.fillText(p.date.slice(5), p.x, height - 10);
      }
    });

    // Quiet top-left legend
    ctx.font = '11px ' + SANS;
    ctx.textAlign = 'left';
    ctx.fillStyle = C.accent;
    ctx.fillRect(pad.left, 10, 12, 2);
    ctx.fillStyle = C.secondary;
    ctx.fillText('수면 점수', pad.left + 18, 14);

    ctx.fillStyle = 'rgba(237, 237, 237, 0.22)';
    ctx.fillRect(pad.left + 84, 6, 10, 10);
    ctx.fillStyle = C.secondary;
    ctx.fillText('수면 시간', pad.left + 100, 14);
  }

  /**
   * 2. Hero Chart: Caffeine Pharmacokinetic Decay Curve
   */
  function drawCaffeineCurveChart(canvas, curveData) {
    if (!canvas || !curveData || !curveData.points.length) return;
    const setup = setupCanvas(canvas, 292);
    if (!setup) return;
    const { ctx, width, height } = setup;

    const pad = { top: 28, right: 20, bottom: 36, left: 52 };
    const plotW = width - pad.left - pad.right;
    const plotH = height - pad.top - pad.bottom;
    ctx.clearRect(0, 0, width, height);

    const pts = curveData.points;
    const maxMg = Math.max(160, Math.ceil((curveData.peakMg + 30) / 50) * 50);
    const minM = pts[0].minute;
    const maxM = pts[pts.length - 1].minute;
    const spanM = Math.max(60, maxM - minM);

    const xOf = (m) => pad.left + ((m - minM) / spanM) * plotW;
    const yOf = (mg) => pad.top + plotH - (mg / maxMg) * plotH;

    // Sleep window (quiet surface step)
    const bedX = xOf(curveData.bedMin);
    const wakeX = Math.min(width - pad.right, xOf(curveData.wakeMin));
    ctx.fillStyle = 'rgba(237, 237, 237, 0.035)';
    ctx.fillRect(bedX, pad.top, Math.max(0, wakeX - bedX), plotH);

    if (wakeX - bedX > 48) {
      ctx.fillStyle = C.axis;
      ctx.font = '11px ' + SANS;
      ctx.textAlign = 'center';
      ctx.fillText('수면 구간', (bedX + wakeX) / 2, pad.top + 16);
    }

    // Horizontal grid
    ctx.strokeStyle = C.grid;
    ctx.lineWidth = 1;
    ctx.fillStyle = C.axis;
    ctx.font = '11px ' + MONO;
    ctx.textAlign = 'right';
    const stepMg = maxMg <= 200 ? 50 : 100;
    for (let mg = 0; mg <= maxMg; mg += stepMg) {
      const y = Math.round(yOf(mg)) + 0.5;
      ctx.beginPath();
      ctx.moveTo(pad.left, y);
      ctx.lineTo(width - pad.right, y);
      ctx.stroke();
      ctx.fillText(mg + 'mg', pad.left - 8, y + 4);
    }

    // Reference hairlines (active PD bedtime threshold 35mg or 20mg, 100mg caution)
    const activeTh = typeof curveData.safeThresholdMg === 'number' ? curveData.safeThresholdMg : 35;
    [
      { mg: activeTh, color: C.positive, label: '참고 ' + activeTh.toFixed(0) + 'mg' },
      { mg: 100, color: C.negative, label: '주의 100mg' }
    ].forEach((th) => {
      if (th.mg <= maxMg) {
        const y = Math.round(yOf(th.mg)) + 0.5;
        ctx.save();
        ctx.setLineDash([4, 4]);
        ctx.strokeStyle = th.color;
        ctx.globalAlpha = 0.65;
        ctx.beginPath();
        ctx.moveTo(pad.left, y);
        ctx.lineTo(width - pad.right, y);
        ctx.stroke();
        ctx.restore();
        ctx.fillStyle = th.color;
        ctx.font = '11px ' + SANS;
        ctx.textAlign = 'left';
        ctx.fillText(th.label, pad.left + 8, y - 5);
      }
    });

    // Area under decay curve
    const grad = ctx.createLinearGradient(0, pad.top, 0, pad.top + plotH);
    grad.addColorStop(0, 'rgba(224, 164, 88, 0.22)');
    grad.addColorStop(1, 'rgba(224, 164, 88, 0.0)');
    ctx.beginPath();
    pts.forEach((p, idx) => {
      const x = xOf(p.minute);
      const y = yOf(p.mg);
      if (idx === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.lineTo(xOf(pts[pts.length - 1].minute), pad.top + plotH);
    ctx.lineTo(xOf(pts[0].minute), pad.top + plotH);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();

    // Decay line
    ctx.beginPath();
    ctx.strokeStyle = C.accent;
    ctx.lineWidth = 2;
    pts.forEach((p, idx) => {
      const x = xOf(p.minute);
      const y = yOf(p.mg);
      if (idx === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();

    // Bedtime vertical hairline + marker
    const bedY = yOf(curveData.residualAtBedtime);
    ctx.strokeStyle = 'rgba(237, 237, 237, 0.24)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(Math.round(bedX) + 0.5, pad.top);
    ctx.lineTo(Math.round(bedX) + 0.5, pad.top + plotH);
    ctx.stroke();

    const dotColor =
      curveData.residualAtBedtime >= 100
        ? C.negative
        : curveData.residualAtBedtime >= activeTh
        ? C.accent
        : C.positive;
    ctx.fillStyle = dotColor;
    ctx.beginPath();
    ctx.arc(bedX, bedY, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = C.surface;
    ctx.lineWidth = 2;
    ctx.stroke();

    // Crisp mono readout tag
    const badgeText = curveData.residualAtBedtime.toFixed(1) + ' mg';
    ctx.font = '500 11px ' + MONO;
    const tw = ctx.measureText(badgeText).width + 16;
    const bx = Math.min(width - pad.right - tw - 4, Math.max(pad.left + 4, bedX - tw / 2));
    const by = Math.max(pad.top + 4, bedY - 30);
    ctx.fillStyle = '#222326';
    ctx.beginPath();
    ctx.roundRect(bx, by, tw, 22, 6);
    ctx.fill();
    ctx.strokeStyle = 'rgba(237, 237, 237, 0.16)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = C.text;
    ctx.textAlign = 'center';
    ctx.fillText(badgeText, bx + tw / 2, by + 15);

    // X-axis ticks (3h interval, mono)
    ctx.fillStyle = C.axis;
    ctx.font = '11px ' + MONO;
    ctx.textAlign = 'center';
    for (let m = minM; m <= maxM; m += 180) {
      const h = Math.floor((((m % 1440) + 1440) % 1440) / 60);
      ctx.fillText(String(h).padStart(2, '0') + ':00', xOf(m), height - 10);
    }
  }

  /**
   * 3. Hero Chart: Audio dB Timeline & v1 vs v2 Event Overlay
   */
  function drawAudioTimelineChart(canvas, analysis, showV1Overlay) {
    if (!canvas || !analysis || !analysis.frames.length) return;
    const setup = setupCanvas(canvas, 288);
    if (!setup) return;
    const { ctx, width, height } = setup;

    const pad = { top: 28, right: 20, bottom: 36, left: 66 };
    const plotW = width - pad.left - pad.right;
    const plotH = height - pad.top - pad.bottom;
    ctx.clearRect(0, 0, width, height);

    const frames = analysis.frames;
    const dur = Math.max(1, analysis.durationSec);
    const minDb = -65;
    const maxDb = 0;

    const xOf = (sec) => pad.left + (sec / dur) * plotW;
    const yOf = (db) => {
      const clamped = Math.max(minDb, Math.min(maxDb, db));
      return pad.top + plotH - ((clamped - minDb) / (maxDb - minDb)) * plotH;
    };

    // Gridlines (digital dBFS, relative to full-scale PCM)
    ctx.strokeStyle = C.grid;
    ctx.lineWidth = 1;
    ctx.fillStyle = C.axis;
    ctx.font = '11px ' + MONO;
    ctx.textAlign = 'right';
    [-60, -45, -30, -15, 0].forEach((db) => {
      const y = Math.round(yOf(db)) + 0.5;
      ctx.beginPath();
      ctx.moveTo(pad.left, y);
      ctx.lineTo(width - pad.right, y);
      ctx.stroke();
      ctx.fillText(db + ' dBFS', pad.left - 6, y + 4);
    });

    // Optional v1 fixed-threshold wash
    if (showV1Overlay && analysis.v1 && analysis.v1.events) {
      ctx.fillStyle = 'rgba(229, 72, 77, 0.08)';
      analysis.v1.events.forEach((ev) => {
        const x1 = xOf(ev.startSec);
        const x2 = xOf(ev.endSec);
        ctx.fillRect(x1, pad.top, Math.max(2, x2 - x1), plotH);
      });
      const yV1 = Math.round(yOf(analysis.v1.thresholdDb)) + 0.5;
      ctx.save();
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = 'rgba(229, 72, 77, 0.55)';
      ctx.beginPath();
      ctx.moveTo(pad.left, yV1);
      ctx.lineTo(width - pad.right, yV1);
      ctx.stroke();
      ctx.restore();
      ctx.fillStyle = 'rgba(229, 72, 77, 0.85)';
      ctx.font = '11px ' + SANS;
      ctx.textAlign = 'right';
      ctx.fillText('v1 고정 기준 (' + analysis.v1.thresholdDb.toFixed(1) + ' dBFS)', width - pad.right - 6, yV1 + 14);
    }

    // v2 classified events
    const fillMap = {
      snore: 'rgba(229, 72, 77, 0.22)',
      movement: 'rgba(224, 164, 88, 0.22)',
      ambient: 'rgba(124, 156, 229, 0.22)'
    };
    const capMap = {
      snore: C.negative,
      movement: C.accent,
      ambient: C.info
    };

    analysis.v2.events.forEach((ev) => {
      const x1 = xOf(ev.startSec);
      const x2 = xOf(ev.endSec);
      const w = Math.max(3, x2 - x1);
      ctx.fillStyle = fillMap[ev.type] || fillMap.ambient;
      ctx.fillRect(x1, pad.top, w, plotH);
      ctx.fillStyle = capMap[ev.type] || capMap.ambient;
      ctx.fillRect(x1, pad.top, w, 3);
    });

    // Highlight >=10s breathing pause-restart screening spans (Pevernagie 2010)
    if (Array.isArray(analysis.v2.pauseEvents)) {
      analysis.v2.pauseEvents.forEach((pv) => {
        const x1 = xOf(pv.startSec);
        const x2 = xOf(pv.endSec);
        const w = Math.max(8, x2 - x1);
        ctx.save();
        ctx.fillStyle = 'rgba(224, 164, 88, 0.08)';
        ctx.fillRect(x1, pad.top, w, plotH);
        ctx.setLineDash([4, 3]);
        ctx.strokeStyle = C.accent;
        ctx.lineWidth = 1.2;
        ctx.strokeRect(x1 + 0.5, pad.top + 18, w - 1, plotH - 32);
        ctx.restore();
        ctx.fillStyle = C.accent;
        ctx.font = '500 11px ' + SANS;
        ctx.textAlign = 'center';
        ctx.fillText('10초+ 코골이 중단 (' + pv.durationSec.toFixed(1) + 's)', (x1 + x2) / 2, pad.top + 34);
      });
    }

    // v2 calibrated noise floor line
    const yFloor = Math.round(yOf(analysis.v2.noiseFloorDb)) + 0.5;
    ctx.save();
    ctx.setLineDash([5, 3]);
    ctx.strokeStyle = C.positive;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(pad.left, yFloor);
    ctx.lineTo(width - pad.right, yFloor);
    ctx.stroke();
    ctx.restore();
    ctx.fillStyle = C.positive;
    ctx.font = '11px ' + SANS;
    ctx.textAlign = 'left';
    ctx.fillText('v2.1 배경 보정 (' + analysis.v2.noiseFloorDb.toFixed(1) + ' dBFS)', pad.left + 8, yFloor - 6);

    // Calm high-precision dB trace
    ctx.beginPath();
    ctx.strokeStyle = C.trace;
    ctx.lineWidth = 1.6;
    frames.forEach((f, idx) => {
      const x = xOf(f.timeSec);
      const y = yOf(f.db);
      if (idx === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();

    // X-axis seconds (mono)
    ctx.fillStyle = C.axis;
    ctx.font = '11px ' + MONO;
    ctx.textAlign = 'center';
    const stepSec = dur <= 35 ? 5 : Math.ceil(dur / 6);
    for (let s = 0; s <= dur; s += stepSec) {
      ctx.fillText(s + 's', xOf(s), height - 10);
    }

    // Quiet top legend
    const legends = [
      { color: C.negative, text: '코골이' },
      { color: C.accent, text: '뒤척임' },
      { color: C.info, text: '외부소음' },
      { color: C.trace, text: '음량 (dBFS)' }
    ];
    let lx = pad.left;
    ctx.textAlign = 'left';
    ctx.font = '11px ' + SANS;
    legends.forEach((lg) => {
      ctx.fillStyle = lg.color;
      ctx.fillRect(lx, 7, 10, 10);
      ctx.fillStyle = C.secondary;
      ctx.fillText(lg.text, lx + 14, 15);
      lx += ctx.measureText(lg.text).width + 28;
    });
  }

  /**
   * 4. Ranked Pre-Sleep Antecedent Impact Bar Chart
   * Distinguishes minimum-sample qualified factors (both groups n >= 5) from exploratory small-sample factors (n < 5).
   */
  function drawFactorImpactChart(canvas, factorImpacts) {
    if (!canvas) return;
    if (!factorImpacts || !factorImpacts.length) return clearCanvas(canvas);
    const topItems = factorImpacts.slice(0, 6);
    const rowH = 40;
    const setup = setupCanvas(canvas, Math.max(200, topItems.length * rowH + 24));
    if (!setup) return;
    const { ctx, width, height } = setup;

    const pad = { top: 12, right: 146, bottom: 12, left: 214 };
    const plotW = Math.max(70, width - pad.left - pad.right);
    ctx.clearRect(0, 0, width, height);

    const maxAbs = Math.max(2.5, ...topItems.map((it) => Math.abs(typeof it.deltaMood === 'number' ? it.deltaMood : 0)));
    const qualified = topItems.filter((it) => it.meetsMinSample);
    const topQualVal = qualified.length ? qualified[0].deltaMood : null;

    topItems.forEach((item, idx) => {
      const y = pad.top + idx * rowH;
      const barH = 10;
      const val = typeof item.deltaMood === 'number' ? item.deltaMood : 0;
      const absVal = Math.abs(val);
      const bw = Math.max(4, (absVal / maxAbs) * plotW);
      const isQual = Boolean(item.meetsMinSample);
      const isLead = isQual && topQualVal !== null && val <= topQualVal + 0.05;

      // Full untruncated Korean label
      ctx.fillStyle = isLead ? C.text : isQual ? C.secondary : C.axis;
      ctx.font = (isLead ? '500 ' : '400 ') + '12px ' + SANS;
      ctx.textAlign = 'right';
      ctx.fillText(item.label, pad.left - 14, y + 16);

      // Track
      ctx.fillStyle = 'rgba(237, 237, 237, 0.06)';
      ctx.beginPath();
      ctx.roundRect(pad.left, y + 7, plotW, barH, 3);
      ctx.fill();

      // Bar: qualified lead disruptor gets negative red; qualified other gets amber; small-sample exploratory stays muted
      ctx.fillStyle = isLead ? C.negative : isQual ? C.accent : '#3f3f46';
      ctx.beginPath();
      ctx.roundRect(pad.left, y + 7, bw, barH, 3);
      ctx.fill();

      // Right mono figure (independent morning mood delta + subgroup count n + sample status)
      ctx.fillStyle = isLead ? C.text : isQual ? C.secondary : C.axis;
      ctx.font = '500 11px ' + MONO;
      ctx.textAlign = 'left';
      const suffix = isQual ? '(n=' + item.daysWith + ')' : '(n=' + item.daysWith + '·참고)';
      const txt = (val > 0 ? '+' : '') + val.toFixed(2) + '점 ' + suffix;
      ctx.fillText(txt, pad.left + bw + 8, y + 16);
    });
  }

  return {
    drawSleepTrendChart,
    drawCaffeineCurveChart,
    drawAudioTimelineChart,
    drawFactorImpactChart
  };
});
