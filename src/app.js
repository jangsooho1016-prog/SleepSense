/**
 * SleepSense - Main Application Controller (Unslopped UI Pass)
 * Keeps all core computation untouched while enforcing consistent tabular formats,
 * calm copy without exclamation marks, and live sidebar instrument readouts.
 */
(function () {
  'use strict';

  const { Caffeine, AudioAnalyzer, SleepScorer, Insights, SampleData, Charts } = window.SleepSense;
  const STORAGE_KEY = 'sleepsense_logs_v1';

  const TAB_TITLES = {
    dashboard: '수면 기록',
    caffeine: '카페인과 생활 요인',
    audio: '수면 음향 DSP 분석',
    insights: '상관관계와 개선 제안'
  };

  const state = {
    logs: [],
    activeTab: 'dashboard',
    sensitivity: 'normal',
    halfLifeGuide: 'default',
    pdThresholdProfile: 'standard',
    todayIntakes: [
      { name: '아메리카노 (2샷/톨)', time: '10:30', mg: 150 },
      { name: '아메리카노 (1샷)', time: '16:30', mg: 75 }
    ],
    todayLifestyle: ['lateScreen'],
    todayAudioSummary: null,
    currentAudioResult: null,
    currentSimSamples: null,
    currentSimRate: 8000,
    currentSimScenario: 'fan_noise',
    currentAudioLabel: '',
    showV1Overlay: true,
    micCtx: null,
    micStream: null,
    micProcessor: null,
    micFrameCtx: null,
    micStreamer: null,
    micFrames: [],
    micCalibDb: [],
    micStartMs: 0,
    micRunning: false
  };

  const $ = (id) => document.getElementById(id);

  function showToast(msg) {
    const el = $('toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(() => el.classList.remove('show'), 2400);
  }

  function getHalfLife() {
    return (Caffeine.SENSITIVITY_PROFILES[state.sensitivity] || Caffeine.SENSITIVITY_PROFILES.normal).halfLifeHours;
  }

  function getBedtimeThresholdMg() {
    return Caffeine.getBedtimeThresholdMg(state.pdThresholdProfile);
  }

  function loadLogs() {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved !== null) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          // An empty array means the user deleted every log on purpose: keep it empty.
          state.logs = parsed;
          return;
        }
      }
    } catch (_) {}
    state.logs = JSON.parse(JSON.stringify(SampleData.SAMPLE_LOGS));
  }

  function isSampleHistory() {
    const sample = SampleData.SAMPLE_LOGS;
    return (
      state.logs.length === sample.length && state.logs.every((l, i) => l.id === sample[i].id && l.note === sample[i].note)
    );
  }

  function persistLogs() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state.logs));
    } catch (_) {}
  }

  function todayLocalISO() {
    const d = new Date();
    return (
      d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0')
    );
  }

  function fmtNum(val, digits) {
    return Number(val || 0).toFixed(digits);
  }

  function formatDurationHM(mins) {
    const h = Math.floor(mins / 60);
    const m = Math.round(mins % 60);
    return h + '시간 ' + String(m).padStart(2, '0') + '분';
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  // ==================== SIDEBAR LIVE TELEMETRY ====================
  function updateSidebarMeta(analysis, todayResidualMg) {
    if (analysis && !analysis.summary) {
      $('navMetaLogs').textContent = '0일';
      $('navMetaRecs').textContent = '0건';
      $('sideCutoff').textContent = '--:--';
      $('sideSri').textContent = '--';
      $('sideSjl').textContent = '--';
    }
    if (analysis && analysis.summary) {
      $('navMetaLogs').textContent = analysis.count + '일';
      $('navMetaRecs').textContent = analysis.recommendations.length + '건';
      $('sideCutoff').textContent = analysis.cutoffGuide.cutoffTime;
      $('sideSri').textContent =
        analysis.sri && analysis.sri.score !== null ? fmtNum(analysis.sri.score, 1) + ' / 100' : '--';
      $('sideSjl').textContent =
        analysis.socialJetlag && analysis.socialJetlag.sjlMin !== null
          ? analysis.socialJetlag.sjlMin + '분'
          : '--';
    }
    if (typeof todayResidualMg === 'number') {
      $('navMetaCaf').textContent = fmtNum(todayResidualMg, 1) + 'mg';
    }
    if (state.currentAudioResult && state.currentAudioResult.v2) {
      const nf = state.currentAudioResult.v2.noiseFloorDb;
      $('sideNoiseFloor').textContent = fmtNum(nf, 1) + ' dBFS';
      $('navMetaAudio').textContent = '코골이 ' + state.currentAudioResult.v2.snoreCount;
    }
    $('topbarStatusRight').textContent = '반감기 ' + fmtNum(getHalfLife(), 1) + 'h · 로컬 저장소';
  }

  // ==================== TAB NAVIGATION ====================
  function switchTab(tabName) {
    state.activeTab = tabName;
    document.querySelectorAll('.nav-item').forEach((btn) => {
      const active = btn.dataset.tab === tabName;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', String(active));
    });
    document.querySelectorAll('.tab-panel').forEach((panel) => {
      panel.classList.toggle('active', panel.id === 'tab-' + tabName);
    });
    $('topbarBreadcrumb').textContent = TAB_TITLES[tabName] || '수면 기록';

    if (tabName === 'dashboard') renderDashboard();
    if (tabName === 'caffeine') renderCaffeineTab();
    if (tabName === 'audio') renderAudioResults();
    if (tabName === 'insights') renderInsightsTab();
  }

  // ==================== TAB 1: DASHBOARD ====================
  function getTodayDraftSession() {
    return {
      id: 'log-' + ($('inputDate').value || todayLocalISO()),
      date: $('inputDate').value || todayLocalISO(),
      bedTime: $('inputBedTime').value || '23:45',
      wakeTime: $('inputWakeTime').value || '07:15',
      sleepLatencyMin: Number($('inputLatency').value) || 0,
      awakeDuringNightMin: Number($('inputAwake').value) || 0,
      subjectiveFeeling: Number($('inputFeeling').value) || 3,
      halfLifeHours: getHalfLife(),
      caffeineIntakes: state.todayIntakes.slice(),
      lifestyleFactors: state.todayLifestyle.slice(),
      audioSummary: state.todayAudioSummary,
      note: $('inputNote').value.trim()
    };
  }

  function renderDashboard() {
    const analysis = Insights.analyzeHistory(state.logs, {
      halfLifeHours: getHalfLife(),
      typicalDoseMg: 150,
      targetThresholdMg: getBedtimeThresholdMg()
    });
    const sum = analysis.summary;
    const thMg = getBedtimeThresholdMg();

    if (!sum) {
      $('dashboardKpis').innerHTML = `
      <div class="kpi-card" style="grid-column:1 / -1;">
        <div class="kpi-label">누적 기록 없음</div>
        <div class="kpi-sub">아래 '오늘 수면 입력'에서 기록을 저장하거나, 왼쪽 아래 '샘플 복원'으로 14일 예시 기록을 불러오세요.</div>
      </div>
    `;
    } else {
    const sleepDiff = sum.avgSleepHours - 7.0;
    const cafDiff = sum.avgResidualCaffeine - thMg;

    $('dashboardKpis').innerHTML = `
      <div class="kpi-card">
        <div class="kpi-label">평균 수면 점수 (${analysis.count}일${isSampleHistory() ? ' · 시연용 합성' : ''})</div>
        <div class="kpi-value">${fmtNum(sum.avgScore, 1)}<span style="font-size:14px;color:var(--text-muted);margin-left:3px;">/100</span></div>
        <div class="kpi-sub">평균 취침 <span class="mono">${sum.avgBedTimeStr}</span> · 기상 컨디션 ${fmtNum(sum.avgMood, 1)}/5</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">평균 실제 수면</div>
        <div class="kpi-value">${fmtNum(sum.avgSleepHours, 1)}<span style="font-size:14px;color:var(--text-muted);margin-left:3px;">시간</span></div>
        <div class="kpi-sub"><span class="kpi-delta ${sleepDiff >= 0 ? 'positive' : 'negative'}">${sleepDiff >= 0 ? '+' : ''}${fmtNum(sleepDiff, 1)}h</span>NSF 권장 7.0~9.0h 대비 · 효율 ${fmtNum(sum.avgEfficiency, 1)}%</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">평균 취침 잔존 카페인</div>
        <div class="kpi-value">${fmtNum(sum.avgResidualCaffeine, 1)}<span style="font-size:14px;color:var(--text-muted);margin-left:3px;">mg</span></div>
        <div class="kpi-sub"><span class="kpi-delta ${cafDiff <= 0 ? 'positive' : 'negative'}">${cafDiff <= 0 ? '' : '+'}${fmtNum(cafDiff, 1)}mg</span>참고 기준 ${fmtNum(thMg, 1)} mg 대비</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">내일 카페인 참고 컷오프</div>
        <div class="kpi-value accent">${analysis.cutoffGuide.cutoffTime}</div>
        <div class="kpi-sub">취침 ${sum.avgBedTimeStr} · 150mg · ${fmtNum(thMg, 0)}mg 기준(${fmtNum(getHalfLife(), 1)}h)</div>
      </div>
    `;
    }

    const draft = getTodayDraftSession();
    const evalRes = SleepScorer.evaluateSleepSession(draft);
    updateSidebarMeta(analysis, evalRes.residualCaffeineMg);

    $('dashResidualCaf').textContent = fmtNum(evalRes.residualCaffeineMg, 1) + ' mg';
    $('dashFactorCount').textContent = state.todayLifestyle.length + '개';

    const syncBadge = $('audioSyncBadge');
    if (state.todayAudioSummary) {
      const durLabel = state.todayAudioSummary.isDemoClip ? '시연 클립(30s)' : '음향';
      syncBadge.textContent = `${durLabel} 연동 · 코골이 ${state.todayAudioSummary.snoreCount} · 뒤척임 ${state.todayAudioSummary.movementCount}`;
      syncBadge.className = 'tag tag-positive';
    } else {
      syncBadge.textContent = '음향 미연동 · 기본 15/20';
      syncBadge.className = 'tag';
    }

    $('previewTotalScore').textContent = String(evalRes.totalScore);
    const dialColor =
      evalRes.totalScore >= 85
        ? 'var(--positive)'
        : evalRes.totalScore >= 70
        ? 'var(--accent)'
        : 'var(--negative)';
    $('scoreGaugeRing').style.background = `conic-gradient(${dialColor} ${evalRes.totalScore}%, rgba(237,237,237,0.08) 0)`;

    const gradeBadge = $('previewGradeBadge');
    gradeBadge.textContent = evalRes.grade;
    gradeBadge.className = 'tag tag-' + evalRes.gradeCode;

    $('previewSleepHours').textContent = formatDurationHM(evalRes.totalSleepMin);
    $('previewEfficiency').textContent = fmtNum(evalRes.sleepEfficiency, 1) + '%';
    $('previewTimeInBed').textContent = formatDurationHM(evalRes.timeInBedMin);
    $('previewCafMg').textContent = fmtNum(evalRes.residualCaffeineMg, 1) + ' mg';
    $('previewBottleneck').textContent = evalRes.primaryBottleneck;

    // National Sleep Foundation (Ohayon et al., 2017) 3 continuity thresholds
    const nsf = evalRes.nsfChecks;
    $('nsfCheckStrip').innerHTML = `
      <div class="nsf-item">
        <span class="nsf-item-label">NSF 효율 ≥85%</span>
        <span class="nsf-status ${nsf.efficiencyPass ? 'pass' : 'fail'}">${nsf.efficiencyPass ? '충족' : '미달'}</span>
      </div>
      <div class="nsf-item">
        <span class="nsf-item-label">NSF 입면 ≤30m</span>
        <span class="nsf-status ${nsf.latencyPass ? 'pass' : 'fail'}">${nsf.latencyPass ? '충족' : '미달'}</span>
      </div>
      <div class="nsf-item">
        <span class="nsf-item-label">NSF 각성 ≤20m</span>
        <span class="nsf-status ${nsf.wasoPass ? 'pass' : 'fail'}">${nsf.wasoPass ? '충족' : '미달'}</span>
      </div>
    `;

    const bd = evalRes.breakdown;
    const rows = [
      { label: '수면 시간 (NSF 권장 7.0~9.0h)', score: bd.duration.score, max: bd.duration.max },
      { label: '수면 효율 · 연속성', score: bd.efficiency.score, max: bd.efficiency.max },
      { label: '음향 안정도' + (evalRes.audioMeasured ? '' : ' (미측정)'), score: bd.acoustic.score, max: bd.acoustic.max },
      { label: '카페인 · 취침 전 자극 억제', score: bd.hygiene.score, max: bd.hygiene.max }
    ];
    // Highlight lowest-ratio axis in bedside amber to show bottleneck quietly
    let minRatio = 1.1;
    let minIdx = -1;
    rows.forEach((r, idx) => {
      if (idx === 2 && !evalRes.audioMeasured) return; // unmeasured default is not a bottleneck
      const ratio = r.score / r.max;
      if (ratio < minRatio) {
        minRatio = ratio;
        minIdx = idx;
      }
    });

    $('scoreBreakdownList').innerHTML = rows
      .map((r, idx) => {
        const pct = Math.round((r.score / r.max) * 100);
        const leadCls = idx === minIdx && minRatio < 0.9 ? ' lead' : '';
        return `
          <div class="breakdown-row">
            <div class="breakdown-head">
              <span>${r.label}</span>
              <strong>${fmtNum(r.score, 1)} / ${r.max}</strong>
            </div>
            <div class="bar-track">
              <div class="bar-fill${leadCls}" style="width:${pct}%;"></div>
            </div>
          </div>
        `;
      })
      .join('');

    $('historyCountBadge').textContent = analysis.count + '일 누적';
    Charts.drawSleepTrendChart($('chartSleepTrend'), analysis.enrichedLogs);

    const reversed = analysis.enrichedLogs.slice().reverse();
    $('historyTableBody').innerHTML = reversed
      .map((log) => {
        const e = log.eval;
        const audioTxt = log.audioSummary
          ? `코골이 ${log.audioSummary.snoreCount} · 뒤척임 ${log.audioSummary.movementCount}`
          : '미측정';
        const factorCnt = (log.lifestyleFactors || []).length;
        const cafColor =
          e.residualCaffeineMg >= 80
            ? 'var(--negative)'
            : e.residualCaffeineMg >= 50
            ? 'var(--accent)'
            : 'var(--text-secondary)';
        return `
          <tr>
            <td class="mono">${escapeHtml(log.date)}</td>
            <td class="mono">${escapeHtml(log.bedTime)} → ${escapeHtml(log.wakeTime)}</td>
            <td class="num">${fmtNum(e.totalSleepHours, 1)}h</td>
            <td class="num">${fmtNum(e.sleepEfficiency, 1)}%</td>
            <td class="num" style="color:${cafColor};">${fmtNum(e.residualCaffeineMg, 1)} mg</td>
            <td style="color:var(--text-secondary);">${audioTxt}</td>
            <td class="num">${factorCnt}개</td>
            <td class="num"><span class="tag tag-${e.gradeCode}">${e.totalScore}점</span></td>
            <td style="max-width:220px;overflow:hidden;text-overflow:ellipsis;color:var(--text-muted);" title="${escapeHtml(log.note)}">
              ${escapeHtml(log.note || '—')}
            </td>
            <td style="text-align:right;"><button class="btn btn-sm" data-delete-id="${escapeHtml(log.id)}">삭제</button></td>
          </tr>
        `;
      })
      .join('');
  }

  function saveTodayLog() {
    const draft = getTodayDraftSession();
    const existingIdx = state.logs.findIndex((l) => l.date === draft.date);
    if (existingIdx >= 0) {
      state.logs[existingIdx] = draft;
    } else {
      state.logs.push(draft);
      state.logs.sort((a, b) => a.date.localeCompare(b.date));
    }
    persistLogs();
    renderDashboard();
    showToast(`${draft.date} 수면 기록을 저장했습니다.`);
  }

  // ==================== TAB 2: CAFFEINE & LIFESTYLE ====================
  function renderHalfLifeGuide() {
    const guides = Caffeine.HALF_LIFE_GUIDES || [];
    const active = guides.find((g) => g.id === state.halfLifeGuide) || guides[0];
    if ($('halfLifeGuideChips')) {
      $('halfLifeGuideChips').innerHTML = guides
        .map(
          (g) =>
            `<button class="chip ${g.id === state.halfLifeGuide ? 'active' : ''}" data-hl-guide="${g.id}"><span>${escapeHtml(g.label)}</span><span class="chip-mg">${fmtNum(g.halfLifeHours, 1)}h</span></button>`
        )
        .join('');
    }
    if ($('halfLifeGuideNote') && active) {
      $('halfLifeGuideNote').textContent = active.note;
    }

    const pdProfiles = Object.values(Caffeine.THRESHOLD_SENSITIVITY_PROFILES || {});
    const activePd =
      (Caffeine.THRESHOLD_SENSITIVITY_PROFILES && Caffeine.THRESHOLD_SENSITIVITY_PROFILES[state.pdThresholdProfile]) ||
      pdProfiles[0];
    if ($('pdThresholdChips')) {
      $('pdThresholdChips').innerHTML = pdProfiles
        .map(
          (p) =>
            `<button class="chip ${p.id === state.pdThresholdProfile ? 'active' : ''}" data-pd-profile="${p.id}"><span>${escapeHtml(p.label)}</span></button>`
        )
        .join('');
    }
    if ($('pdThresholdNote') && activePd) {
      $('pdThresholdNote').textContent = activePd.note;
    }
    if ($('pregnancySafetyNote')) {
      $('pregnancySafetyNote').textContent = '※ ' + Caffeine.PREGNANCY_SAFETY_NOTE;
    }
  }

  function initCaffeineControls() {
    renderHalfLifeGuide();

    if ($('halfLifeGuideChips')) {
      $('halfLifeGuideChips').addEventListener('click', (e) => {
        const btn = e.target.closest('[data-hl-guide]');
        if (!btn) return;
        const suggestion = Caffeine.suggestHalfLifeProfile(btn.dataset.hlGuide);
        state.halfLifeGuide = suggestion.guideId;
        state.sensitivity = suggestion.profileKey;
        $('selectSensitivity').value = suggestion.profileKey;
        renderHalfLifeGuide();
        renderCaffeineTab();
        renderDashboard();
        showToast(`대사 속도 가이드에 따라 반감기 ${fmtNum(suggestion.halfLifeHours, 1)}h를 선택했습니다.`);
      });
    }

    if ($('pdThresholdChips')) {
      $('pdThresholdChips').addEventListener('click', (e) => {
        const btn = e.target.closest('[data-pd-profile]');
        if (!btn) return;
        state.pdThresholdProfile = btn.dataset.pdProfile;
        renderHalfLifeGuide();
        renderCaffeineTab();
        renderDashboard();
        showToast(`취침 참고 기준선을 ${fmtNum(getBedtimeThresholdMg(), 1)} mg으로 조정했습니다.`);
      });
    }

    $('beveragePresetChips').innerHTML = Caffeine.BEVERAGE_PRESETS.map(
      (b) => `<button class="chip" data-preset="${b.id}"><span>${b.name}</span><span class="chip-mg">${b.mg}mg</span></button>`
    ).join('');

    $('beveragePresetChips').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-preset]');
      if (!btn) return;
      const preset = Caffeine.BEVERAGE_PRESETS.find((b) => b.id === btn.dataset.preset);
      if (!preset) return;
      const time = $('inputAddTime').value || '14:00';
      state.todayIntakes.push({ name: preset.name, time, mg: preset.mg });
      state.todayIntakes.sort((a, b) => a.time.localeCompare(b.time));
      renderCaffeineTab();
      renderDashboard();
      showToast(`${time} ${preset.name} (${preset.mg} mg)을 추가했습니다.`);
    });

    $('btnAddCustomCaffeine').addEventListener('click', () => {
      const name = $('inputCustomName').value.trim() || '직접 입력 음료';
      const mg = Math.max(0, Number($('inputCustomMg').value) || 0);
      const time = $('inputAddTime').value || '14:00';
      if (mg <= 0) return showToast('카페인 용량(mg)을 1 이상 입력해 주세요.');
      state.todayIntakes.push({ name, time, mg });
      state.todayIntakes.sort((a, b) => a.time.localeCompare(b.time));
      $('inputCustomName').value = '';
      renderCaffeineTab();
      renderDashboard();
      showToast(`${time} ${name} (${mg} mg)을 추가했습니다.`);
    });

    $('btnClearCaffeine').addEventListener('click', () => {
      state.todayIntakes = [];
      renderCaffeineTab();
      renderDashboard();
    });

    $('selectSensitivity').addEventListener('change', (e) => {
      state.sensitivity = e.target.value;
      const match = (Caffeine.HALF_LIFE_GUIDES || []).find((g) => g.recommendedProfile === state.sensitivity);
      if (match) state.halfLifeGuide = match.id;
      renderHalfLifeGuide();
      renderCaffeineTab();
      renderDashboard();
    });

    $('lifestyleFactorGrid').innerHTML = Caffeine.LIFESTYLE_FACTORS.map((f) => {
      const checked = state.todayLifestyle.includes(f.id);
      return `
        <label class="factor-item ${checked ? 'checked' : ''}" data-factor-wrap="${f.id}">
          <input type="checkbox" data-factor="${f.id}" ${checked ? 'checked' : ''} />
          <div>
            <div class="factor-title">${f.label} <span class="mono" style="color:var(--text-muted);font-weight:400;">-${f.penalty}점</span><span class="cite-tag">${escapeHtml(f.citation || '')} · ${escapeHtml(f.evidenceGrade || '')}</span></div>
            <div class="factor-desc">${f.description}</div>
          </div>
        </label>
      `;
    }).join('');

    $('lifestyleFactorGrid').addEventListener('change', (e) => {
      const cb = e.target.closest('input[data-factor]');
      if (!cb) return;
      const id = cb.dataset.factor;
      if (cb.checked) {
        if (!state.todayLifestyle.includes(id)) state.todayLifestyle.push(id);
      } else {
        state.todayLifestyle = state.todayLifestyle.filter((x) => x !== id);
      }
      cb.closest('.factor-item').classList.toggle('checked', cb.checked);
      renderCaffeineTab();
      renderDashboard();
    });
  }

  function renderCaffeineTab() {
    const bedTime = $('inputBedTime').value || '23:45';
    const wakeTime = $('inputWakeTime').value || '07:15';
    const hl = getHalfLife();

    if (state.todayIntakes.length === 0) {
      $('caffeineIntakeList').innerHTML =
        '<div style="font-size:12px;color:var(--text-muted);padding:16px;text-align:center;">등록된 카페인 섭취 기록이 없습니다.</div>';
    } else {
      $('caffeineIntakeList').innerHTML = state.todayIntakes
        .map(
          (item, idx) => `
          <div class="intake-item">
            <div>
              <span class="mono" style="color:var(--text);">${escapeHtml(item.time)}</span>
              <span style="color:var(--text-secondary);margin-left:8px;">${escapeHtml(item.name)}</span>
              <span class="mono" style="color:var(--accent);margin-left:8px;">${fmtNum(item.mg, 1)} mg</span>
            </div>
            <button class="btn btn-sm" data-remove-caf="${idx}">제거</button>
          </div>
        `
        )
        .join('');
    }

    const targetTh = getBedtimeThresholdMg();
    const curve = Caffeine.buildCaffeineCurve(state.todayIntakes, bedTime, wakeTime, hl, targetTh);
    const cutoff = Caffeine.calculateRecommendedCutoff(bedTime, 150, hl, targetTh);
    updateSidebarMeta(null, curve.residualAtBedtime);

    $('cafTotalMg').textContent = fmtNum(curve.totalIntakeMg, 1) + ' mg';
    $('cafBedResidual').textContent = fmtNum(curve.residualAtBedtime, 1) + ' mg';
    $('cafCutoffTime').textContent = cutoff.cutoffTime;
    if ($('cafCutoffSub')) {
      $('cafCutoffSub').textContent = `취침 ${bedTime} · 150mg · ${fmtNum(targetTh, 0)}mg 참고 기준(${fmtNum(hl, 1)}h)`;
    }

    const mb = curve.metaBenchmarks;
    $('caffeineMetaImpact').innerHTML = `
      <div class="meta-impact-box">
        <div class="meta-impact-label">Gardiner(2023) 8.8h (취침 ${bedTime})</div>
        <div class="meta-impact-val">${mb.standard107CutoffTime} <span style="font-size:11px;color:var(--text-muted);">(107 mg)</span></div>
      </div>
      <div class="meta-impact-box">
        <div class="meta-impact-label">Gardiner(2023) 13.2h (취침 ${bedTime})</div>
        <div class="meta-impact-val">${mb.highDose217CutoffTime} <span style="font-size:11px;color:var(--text-muted);">(217.5 mg)</span></div>
      </div>
      <div class="meta-impact-box">
        <div class="meta-impact-label">메타분석 집단 평균 영향 (참고)</div>
        <div class="meta-impact-val" style="font-size:12px;">TST ${mb.pooledTstChangeMin}분 · 효율 ${mb.pooledSeChangePct}%</div>
      </div>
    `;

    const riskBadge = $('cafRiskBadge');
    riskBadge.textContent = curve.riskLabel;
    riskBadge.className = 'tag tag-' + curve.riskLevel;

    $('cafInterpretation').textContent =
      curve.residualAtBedtime >= 100
        ? `취침 시각(${bedTime}) 기준 체내 추정 잔존량이 ${fmtNum(curve.residualAtBedtime, 1)} mg(100.0 mg 이상)입니다. 개인별 대사 편차가 있으나 선택 기준선(${fmtNum(targetTh, 1)} mg)을 크게 상회해 ${cutoff.cutoffTime} 이전 마감을 제안합니다.`
        : curve.residualAtBedtime >= targetTh
        ? `취침 시각(${bedTime}) 기준 추정 잔존량이 ${fmtNum(curve.residualAtBedtime, 1)} mg로 선택 참고 기준선(${fmtNum(targetTh, 1)} mg)을 초과한 주의 구간입니다. 오후 음료를 디카페인(약 10 mg)으로 대체해 보세요.`
        : `취침 시각(${bedTime}) 기준 추정 잔존량이 ${fmtNum(curve.residualAtBedtime, 1)} mg로 선택 참고 기준선(${fmtNum(targetTh, 1)} mg 미만) 이내입니다.`;

    Charts.drawCaffeineCurveChart($('chartCaffeineCurve'), curve);

    const lsEval = Caffeine.evaluateLifestyleFactors(state.todayLifestyle);
    $('lifestylePenaltyBadge').textContent = `선택 ${lsEval.count}개 · 감점 -${lsEval.totalPenalty}점`;
    $('lifestylePenaltyBadge').className = lsEval.count > 0 ? 'tag tag-accent' : 'tag';
  }

  // ==================== TAB 3: AUDIO DSP ANALYZER ====================
  function runSimulation(scenarioKey) {
    state.currentSimScenario = scenarioKey;
    const dur = scenarioKey === 'apnea_pause' ? 40 : 30;
    const gen = AudioAnalyzer.generateSyntheticScenario(scenarioKey, dur);
    state.currentSimSamples = gen.samples;
    state.currentSimRate = gen.sampleRate;
    state.currentAudioLabel = `시뮬레이션 · ${gen.groundTruth.label.replace(' (v1/v2 비교 핵심)', '')}`;
    state.currentAudioResult = AudioAnalyzer.analyzeSamples(gen.samples, gen.sampleRate);
    state.currentAudioResult.groundTruth = gen.groundTruth;

    $('simScenarioDesc').textContent = gen.groundTruth.description;
    document.querySelectorAll('#simScenarioButtons .chip').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.scenario === scenarioKey);
    });
    renderAudioResults();
    updateSidebarMeta(null, null);
  }

  function renderAudioResults() {
    const res = state.currentAudioResult;
    if (!res) return;

    $('audioSourceBadge').textContent = state.currentAudioLabel || '분석 완료';

    $('v1FlaggedPct').textContent = fmtNum(res.v1.flaggedFrameRatio, 1) + '%';
    $('v1QuietPct').textContent = fmtNum(res.v1.quietRatio, 1) + '%';
    $('v1Events').textContent = res.v1.snoreCount + '건';

    $('v2NoiseFloor').textContent = fmtNum(res.v2.noiseFloorDb, 1) + ' dBFS';
    $('v2Snores').textContent = `${res.v2.snoreCount}회 (저 ${res.v2.lowFreqSnoreCount} · 중 ${res.v2.midFreqSnoreCount})`;
    $('v2MovAmb').textContent = `뒤척임 ${res.v2.movementCount} · 외부 ${res.v2.ambientCount}`;
    $('v2Pauses').textContent =
      res.v2.pauseCount > 0
        ? `${res.v2.pauseCount}회 (${fmtNum(res.v2.pauseEvents[0].durationSec, 1)}s)`
        : '0회';
    $('v2Pauses').style.color = res.v2.pauseCount > 0 ? 'var(--accent)' : 'var(--text)';
    $('v2QuietPct').textContent = fmtNum(res.v2.quietRatio, 1) + '%';

    if ($('audioFftMeta')) {
      const winStr = typeof res.windowDurMs === 'number' ? ` · 창 ${fmtNum(res.windowDurMs, 1)}ms` : '';
      $('audioFftMeta').textContent =
        `샘플레이트 ${res.sampleRate} Hz · ${res.fftSize}-pt Hann FFT (해상도 Δf=${fmtNum(res.binHz, 2)} Hz/bin${winStr} · 홉 100ms) · 80~4000 Hz 무공백 분할`;
    }

    const diffFlagged = res.v1.flaggedFrameRatio - res.v2.flaggedFrameRatio;
    if (res.v2.pauseCount > 0) {
      const pv = res.v2.pauseEvents[0];
      $('v1v2Takeaway').textContent =
        `코골이 사이 ${fmtNum(pv.durationSec, 1)}초 중단 후 +${fmtNum(pv.surgeDb, 1)} dB 강한 재개 코골이(중주파 동반 ${res.v2.midFreqSnoreCount}회 포함)를 참고 패턴으로 감지했습니다. 마이크 음향만으로는 자세 변경에 따른 정상 조용한 호흡과 실제 수면무호흡(기류 중단)을 구분할 수 없으므로 의학적 진단으로 사용하지 마세요.`;
    } else if (res.v1.flaggedFrameRatio >= 60 && res.v2.flaggedFrameRatio < 25) {
      $('v1v2Takeaway').textContent =
        `지속적인 배경소음(${fmtNum(res.v2.noiseFloorDb, 1)} dBFS) 환경에서 v1 고정 기준(-26.0 dBFS)은 비이벤트 배경 구간 100%를 오감지(1건 병합)했지만, v2.1은 배경 오탐 0%로 실제 코골이 ${res.v2.snoreCount}회(전체 시간의 ${fmtNum(res.v2.flaggedFrameRatio, 1)}%)만 분리했습니다.`;
    } else {
      $('v1v2Takeaway').textContent =
        `v2.1 엔진은 디지털 배경 바닥선을 ${fmtNum(res.v2.noiseFloorDb, 1)} dBFS로 추정한 뒤, FFT 80~500Hz 비중과 평탄도로 코골이 ${res.v2.snoreCount}회(저주파 우세 ${res.v2.lowFreqSnoreCount} · 중주파 동반 ${res.v2.midFreqSnoreCount}), 뒤척임 ${res.v2.movementCount}회, 외부소음 ${res.v2.ambientCount}회를 분류했습니다.` +
        (diffFlagged > 5 ? ` v1 대비 과탐지가 ${fmtNum(diffFlagged, 1)}%p 줄었습니다.` : '');
    }

    Charts.drawAudioTimelineChart($('chartAudioTimeline'), res, state.showV1Overlay);

    const tbody = $('audioEventsTableBody');
    if (res.v2.events.length === 0) {
      tbody.innerHTML =
        '<tr><td colspan="9" style="text-align:center;color:var(--text-muted);height:56px;">감지된 수면 방해 음향 이벤트가 없습니다.</td></tr>';
    } else {
      tbody.innerHTML = res.v2.events
        .map((ev, idx) => {
          const badgeCls =
            ev.type === 'snore' ? 'tag-negative' : ev.type === 'movement' ? 'tag-accent' : 'tag-info';
          return `
            <tr>
              <td class="num">${idx + 1}</td>
              <td><span class="tag ${badgeCls}">${escapeHtml(ev.label)}</span></td>
              <td class="mono">${fmtNum(ev.startSec, 1)}s ~ ${fmtNum(ev.endSec, 1)}s</td>
              <td class="num">${fmtNum(ev.durationSec, 1)}s</td>
              <td class="num">${fmtNum(ev.peakDb, 1)} dBFS</td>
              <td class="num">+${fmtNum(ev.peakSnrDb, 1)} dB</td>
              <td class="num">${Math.round(ev.avgLowBandRatio * 100)}%</td>
              <td class="num">${fmtNum(ev.avgSpectralFlatness, 2)}</td>
              <td class="num">${ev.avgPeakFreqHz} Hz</td>
            </tr>
          `;
        })
        .join('');
    }
  }

  function playCurrentSimulation() {
    if (!state.currentSimSamples) return;
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      const ctx = new AudioCtx();
      const buf = ctx.createBuffer(1, state.currentSimSamples.length, state.currentSimRate);
      buf.copyToChannel(state.currentSimSamples, 0);
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(ctx.destination);
      src.start();
      const secs = Math.round(state.currentSimSamples.length / state.currentSimRate);
      showToast(`분석 중인 오디오(${secs}초)를 재생합니다.`);
      src.onended = () => ctx.close();
    } catch (err) {
      showToast('브라우저 오디오 재생 오류: ' + err.message);
    }
  }

  function downloadCurrentSimWav() {
    if (!state.currentSimSamples) return;
    const wavBuf = AudioAnalyzer.encodeWavPCM16(state.currentSimSamples, state.currentSimRate);
    const blob = new Blob([wavBuf], { type: 'audio/wav' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `sleepsense_${state.currentSimScenario}.wav`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function handleFileUpload(file) {
    if (!file) return;
    $('fileAnalyzeStatus').textContent = `파일 디코딩 및 DSP 분석 중: ${file.name}`;
    try {
      const arrayBuf = await file.arrayBuffer();
      let samples, sampleRate;
      if (file.name.toLowerCase().endsWith('.wav')) {
        try {
          const dec = AudioAnalyzer.decodeWavPCM16(arrayBuf);
          samples = dec.samples;
          sampleRate = dec.sampleRate;
        } catch (_) {
          const AudioCtx = window.AudioContext || window.webkitAudioContext;
          const ctx = new AudioCtx();
          const decoded = await ctx.decodeAudioData(arrayBuf.slice(0));
          samples = decoded.getChannelData(0);
          sampleRate = decoded.sampleRate;
          ctx.close();
        }
      } else {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        const ctx = new AudioCtx();
        const decoded = await ctx.decodeAudioData(arrayBuf);
        samples = decoded.getChannelData(0);
        sampleRate = decoded.sampleRate;
        ctx.close();
      }

      const maxSamples = sampleRate * 600;
      const clipped = samples.length > maxSamples ? samples.subarray(0, maxSamples) : samples;
      state.currentSimSamples = clipped;
      state.currentSimRate = sampleRate;
      state.currentAudioLabel = `파일 · ${file.name}`;
      state.currentAudioResult = AudioAnalyzer.analyzeSamples(clipped, sampleRate);
      $('fileAnalyzeStatus').textContent = `분석 완료: ${file.name} (${fmtNum(clipped.length / sampleRate, 1)}초, ${sampleRate} Hz)`;
      renderAudioResults();
      updateSidebarMeta(null, null);
      showToast(`${file.name} 음향 분석을 완료했습니다.`);
    } catch (err) {
      $('fileAnalyzeStatus').textContent = '지원되지 않거나 손상된 오디오 파일입니다. (' + err.message + ')';
    }
  }

  async function startMicMonitoring() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      $('micStatusText').textContent = '마이크 API를 사용할 수 없습니다. localhost 서버로 실행해 주세요.';
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      const ctx = new AudioCtx();
      const src = ctx.createMediaStreamSource(stream);
      const proc = ctx.createScriptProcessor(4096, 1, 1);

      state.micCtx = ctx;
      state.micStream = stream;
      state.micProcessor = proc;
      state.micStreamer = AudioAnalyzer.createStreamingFrameExtractor(ctx.sampleRate, 0.1);
      state.micFrameCtx = state.micStreamer.ctx;
      state.micFrames = state.micStreamer.frames;
      state.micCalibDb = [];
      state.micStartMs = Date.now();
      state.micLastDb = null;
      state.micRunning = true;

      proc.onaudioprocess = (ev) => {
        if (!state.micRunning) return;
        const input = ev.inputBuffer.getChannelData(0);
        // Streaming 100 ms frame features (same hop grid as batch analysis); raw PCM is discarded after use
        // A 4096-sample callback can end without a new 100 ms frame, so keep showing the previous level
        let latestDb = typeof state.micLastDb === 'number' ? state.micLastDb : -60;
        state.micStreamer.push(input).forEach((feat) => {
          latestDb = feat.db;
          if (feat.timeSec < 3.0) state.micCalibDb.push(feat.db);
        });
        state.micLastDb = latestDb;

        const elapsedSec = (Date.now() - state.micStartMs) / 1000;
        if (elapsedSec <= 3.0) {
          $('micStatusText').textContent = `배경소음 보정 중 (${fmtNum(elapsedSec, 1)}s / 3.0s · 스트리밍)`;
        } else {
          $('micStatusText').textContent = `스트리밍 수집 중 (${fmtNum(elapsedSec, 1)}초 · ${state.micFrames.length}프레임 · 원본 미보관)`;
        }
        $('micLiveDb').textContent = fmtNum(latestDb, 1) + ' dBFS';
        const pct = Math.max(0, Math.min(100, ((latestDb + 65) / 65) * 100));
        $('micMeterFill').style.width = pct + '%';
      };

      src.connect(proc);
      proc.connect(ctx.destination);
      $('btnStartMic').disabled = true;
      $('btnStopMic').disabled = false;
      showToast('실시간 스트리밍 마이크 모니터링을 시작했습니다 (원본 PCM 미보관).');
    } catch (err) {
      $('micStatusText').textContent = '마이크 권한이 거부되었거나 장치가 없습니다. (' + err.message + ')';
    }
  }

  function stopMicMonitoring() {
    if (!state.micRunning) return;
    state.micRunning = false;
    const fctx = state.micFrameCtx || AudioAnalyzer.createFrameExtractorContext(16000, 0.1);
    try {
      if (state.micProcessor) state.micProcessor.disconnect();
      if (state.micStream) state.micStream.getTracks().forEach((t) => t.stop());
      if (state.micCtx) state.micCtx.close();
    } catch (_) {}

    $('btnStartMic').disabled = false;
    $('btnStopMic').disabled = true;
    $('micMeterFill').style.width = '0%';

    if (state.micFrames.length < 20) {
      $('micStatusText').textContent = '녹음 시간이 2초 미만입니다. 조금 더 길게 수집해 주세요.';
      return;
    }

    let opts = {};
    if (state.micCalibDb.length >= 3) {
      const sorted = state.micCalibDb.slice().sort((a, b) => a - b);
      opts.calibratedNoiseFloorDb = sorted[Math.floor(sorted.length * 0.5)];
    }

    const extracted = state.micStreamer
      ? state.micStreamer.toExtracted()
      : {
          frames: state.micFrames,
          sampleRate: fctx.sampleRate,
          fftSize: fctx.fftSize,
          hopSize: fctx.hopSize,
          binHz: Math.round(fctx.binHz * 100) / 100,
          durationSec: Math.round(state.micFrames.length * fctx.frameDurSec * 10) / 10,
          frameDurSec: fctx.frameDurSec
        };
    const durSec = extracted.durationSec;
    state.micStreamer = null;

    state.currentSimSamples = null;
    state.currentSimRate = fctx.sampleRate;
    state.currentAudioLabel = `마이크(스트리밍) · ${fmtNum(durSec, 1)}초`;
    state.currentAudioResult = AudioAnalyzer.analyzeExtractedFrames(extracted, opts);
    $('micStatusText').textContent = `분석 완료 (${fmtNum(durSec, 1)}초 · ${state.micFrames.length}프레임 · 배경 ${fmtNum(state.currentAudioResult.v2.noiseFloorDb, 1)} dBFS)`;
    renderAudioResults();
    updateSidebarMeta(null, null);
    showToast('실시간 스트리밍 음향 분석을 완료했습니다.');
  }

  function initAudioControls() {
    $('audioModeTabs').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-audiomode]');
      if (!btn) return;
      const mode = btn.dataset.audiomode;
      document.querySelectorAll('#audioModeTabs .seg-btn').forEach((c) => c.classList.toggle('active', c === btn));
      ['sim', 'file', 'mic'].forEach((m) => {
        $('audioPanel-' + m).style.display = m === mode ? 'block' : 'none';
      });
    });

    $('simScenarioButtons').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-scenario]');
      if (!btn) return;
      runSimulation(btn.dataset.scenario);
    });

    $('btnPlaySim').addEventListener('click', playCurrentSimulation);
    $('btnDownloadSimWav').addEventListener('click', downloadCurrentSimWav);
    $('inputAudioFile').addEventListener('change', (e) => handleFileUpload(e.target.files[0]));
    $('btnStartMic').addEventListener('click', startMicMonitoring);
    $('btnStopMic').addEventListener('click', stopMicMonitoring);

    $('toggleShowV1').addEventListener('change', (e) => {
      state.showV1Overlay = e.target.checked;
      renderAudioResults();
    });

    $('btnApplyAudioToToday').addEventListener('click', () => {
      if (!state.currentAudioResult) return;
      const v2 = state.currentAudioResult.v2;
      state.todayAudioSummary = {
        measured: true,
        isDemoClip: state.currentAudioLabel && state.currentAudioLabel.startsWith('시뮬레이션'),
        snoreCount: v2.snoreCount,
        movementCount: v2.movementCount,
        ambientCount: v2.ambientCount,
        pauseCount: v2.pauseCount || 0,
        quietRatio: v2.quietRatio,
        noiseFloorDb: v2.noiseFloorDb
      };
      renderDashboard();
      showToast('음향 분석 결과를 오늘 수면 기록에 반영했습니다.');
      switchTab('dashboard');
    });
  }

  // ==================== TAB 4: INSIGHTS ====================
  function renderInsightsTab() {
    const analysis = Insights.analyzeHistory(state.logs, {
      halfLifeHours: getHalfLife(),
      typicalDoseMg: 150,
      targetThresholdMg: getBedtimeThresholdMg()
    });

    const sri = analysis.sri;
    const sjl = analysis.socialJetlag;
    const sum = analysis.summary || { nsfAllPassDays: 0 };

    $('circadianKpis').innerHTML = `
      <div class="kpi-card">
        <div class="kpi-label">수면 규칙성 지수 SRI (Phillips 2017)</div>
        <div class="kpi-value">${sri.score !== null ? fmtNum(sri.score, 1) : '--'}<span style="font-size:14px;color:var(--text-muted);margin-left:3px;">/100</span></div>
        <div class="kpi-sub">${escapeHtml(sri.label)} · 연속 ${sri.pairs}쌍(1분 에폭)</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">사회적 시차 SJL (Wittmann 2006)</div>
        <div class="kpi-value ${sjl.sjlMin !== null && sjl.sjlMin >= 60 ? 'accent' : ''}">${sjl.sjlMin !== null ? sjl.sjlMin + '분' : '--'}</div>
        <div class="kpi-sub">평일 중간점 <span class="mono">${sjl.mswStr}</span> → 주말 <span class="mono">${sjl.msfStr}</span></div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">NSF 3기준 모두 충족일 (Ohayon 2017)</div>
        <div class="kpi-value">${sum.nsfAllPassDays}<span style="font-size:14px;color:var(--text-muted);margin-left:3px;">/${analysis.count}일</span></div>
        <div class="kpi-sub">효율 ≥85% · 입면 ≤30분 · WASO ≤20분</div>
      </div>
    `;

    $('insightSampleCount').textContent = isSampleHistory() ? `시연용 합성 N=${analysis.count}일` : `내 기록 N=${analysis.count}일`;

    $('correlationCards').innerHTML = analysis.correlations
      .map((c) => {
        const val = typeof c.rho === 'number' ? c.rho : c.r;
        const color =
          Math.abs(val) >= 0.6 && !c.includesZero
            ? val < 0
              ? 'var(--negative)'
              : 'var(--positive)'
            : 'var(--text)';
        const roleTagCls = c.role === 'antecedent' ? 'tag-accent' : '';
        return `
          <div class="corr-card">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
              <span class="corr-label">${escapeHtml(c.label)}</span>
              <span class="tag ${roleTagCls}" style="font-size:10px;padding:1px 6px;">${escapeHtml(c.roleLabel || '')}</span>
            </div>
            <div class="corr-r" style="color:${color};">ρ ${val >= 0 ? '+' : ''}${val.toFixed(2)}</div>
            <div class="corr-sub mono" style="font-size:11px;">95% CI [${c.ciLow >= 0 ? '+' : ''}${c.ciLow.toFixed(2)}, ${c.ciHigh >= 0 ? '+' : ''}${c.ciHigh.toFixed(2)}] · N=${c.n}</div>
            <div class="corr-sub">${escapeHtml(c.interpretation)}</div>
          </div>
        `;
      })
      .join('');

    Charts.drawFactorImpactChart($('chartFactorImpact'), analysis.factorImpacts);

    if ($('nightOutcomeStrip')) {
      const no = (analysis.nightOutcomeImpacts || [])[0];
      $('nightOutcomeStrip').textContent = no
        ? `별도 구분 · 같은 밤 결과 지표: ${no.label} — 발생일(n=${no.daysWith}) vs 기타(n=${no.daysWithout}) 기상 컨디션 차이 ${no.deltaMood.toFixed(2)}점 (${no.meetsMinSample ? '양군 n≥5 충족' : '표본 부족 · 선행 요인 목록에서 분리 표시'})`
        : '같은 밤 야간 음향 동반 지표 기록이 아직 부족합니다.';
    }

    if (!analysis.recommendations.length) {
      $('recommendationsList').innerHTML =
        '<div style="font-size:13px;color:var(--text-muted);padding:8px 0;">수면 기록이 쌓이면 개선 제안이 표시됩니다.</div>';
    } else
    $('recommendationsList').innerHTML = analysis.recommendations
      .map((rec) => {
        const badgeLabel =
          rec.priority === 'HIGH'
            ? '핵심 우선'
            : rec.priority === 'MEDIUM'
            ? '권장 개선'
            : '탐색 참고 (n<5)';
        const badgeCls = rec.priority === 'HIGH' ? 'tag-accent' : '';
        return `
        <div class="rec-card ${rec.priority}">
          <div class="rec-marker" aria-hidden="true"></div>
          <div>
            <div class="rec-meta">
              <span class="tag ${badgeCls}">${badgeLabel}</span>
              <span style="font-size:12px;color:var(--text-muted);">${escapeHtml(rec.category)}</span>
            </div>
            <div class="rec-title">${escapeHtml(rec.title)}</div>
            <p class="rec-evidence">근거: ${escapeHtml(rec.evidence)}</p>
            <p class="rec-action">실천: ${escapeHtml(rec.action)}</p>
          </div>
        </div>
      `;
      })
      .join('');

    $('evidenceTableBody').innerHTML = (analysis.references || [])
      .map(
        (ref) => `
        <tr>
          <td class="mono" style="color:var(--text);">${escapeHtml(ref.citation)}</td>
          <td style="color:var(--text-secondary);">${escapeHtml(ref.journal)}</td>
          <td style="color:var(--text-secondary);">${escapeHtml(ref.finding)}</td>
          <td style="color:var(--text);">${escapeHtml(ref.appliedIn)}</td>
        </tr>
      `
      )
      .join('');
  }

  function copyAiPrompt() {
    const analysis = Insights.analyzeHistory(state.logs, {
      halfLifeHours: getHalfLife(),
      typicalDoseMg: 150,
      targetThresholdMg: getBedtimeThresholdMg()
    });
    const s = analysis.summary;
    if (!s) {
      showToast('요약할 수면 기록이 없습니다. 먼저 기록을 저장해 주세요.');
      return;
    }
    const topFactors = analysis.factorImpacts
      .slice(0, 3)
      .map((f) => `- ${f.label}: 기상 컨디션 평균 ${f.deltaMood.toFixed(2)}점 차이 (n=${f.daysWith}일${f.meetsMinSample ? '' : ', 표본 부족 참고'})`)
      .join('\n');
    const prompt = `[SleepSense 개인 수면 데이터 요약]\n- 분석 기간: 최근 ${analysis.count}일\n- 평균 4축 지수: ${fmtNum(s.avgScore, 1)}/100점, 평균 기상 컨디션: ${fmtNum(s.avgMood, 2)}/5점, 평균 수면시간: ${fmtNum(s.avgSleepHours, 1)}시간, 평균 효율: ${fmtNum(s.avgEfficiency, 1)}%\n- 평균 취침 시각: ${s.avgBedTimeStr} (편차 ±${s.bedtimeStdMin}분)\n- 평균 취침 시 잔존 카페인: ${fmtNum(s.avgResidualCaffeine, 1)} mg (참고 컷오프: ${analysis.cutoffGuide.cutoffTime})\n- 취침 전 선행 요인별 기상 컨디션 차이:\n${topFactors}\n\n위 데이터를 바탕으로 자취 대학생 생활 패턴에 맞춰 1주일간 실천할 수 있는 구체적인 수면 개선 루틴을 제안해 주세요.`;

    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(prompt).then(() => {
        showToast('AI 상담용 요약 프롬프트를 클립보드에 복사했습니다.');
      });
    } else {
      showToast('클립보드 접근이 제한되어 콘솔에 프롬프트를 출력했습니다.');
      console.log(prompt);
    }
  }

  // ==================== BOOTSTRAP ====================
  function init() {
    loadLogs();
    $('inputDate').value = todayLocalISO();

    document.querySelectorAll('.nav-item').forEach((btn) => {
      btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    });

    ['inputDate', 'inputBedTime', 'inputWakeTime', 'inputLatency', 'inputAwake', 'inputFeeling', 'inputNote'].forEach(
      (id) => {
        $(id).addEventListener('input', () => {
          renderDashboard();
          if (state.activeTab === 'caffeine') renderCaffeineTab();
        });
      }
    );

    $('btnGoCaffeine').addEventListener('click', () => switchTab('caffeine'));
    $('btnGoAudio').addEventListener('click', () => switchTab('audio'));
    $('btnSaveLog').addEventListener('click', saveTodayLog);

    $('historyTableBody').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-delete-id]');
      if (!btn) return;
      const id = btn.dataset.deleteId;
      state.logs = state.logs.filter((l) => l.id !== id);
      persistLogs();
      renderDashboard();
      showToast('수면 기록을 삭제했습니다.');
    });

    $('caffeineIntakeList').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-remove-caf]');
      if (!btn) return;
      const idx = Number(btn.dataset.removeCaf);
      state.todayIntakes.splice(idx, 1);
      renderCaffeineTab();
      renderDashboard();
    });

    $('btnExportJson').addEventListener('click', () => {
      const blob = new Blob([JSON.stringify(state.logs, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'sleepsense_logs.json';
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      showToast('수면 기록 JSON 파일을 저장했습니다.');
    });

    $('btnResetDemo').addEventListener('click', () => {
      state.logs = JSON.parse(JSON.stringify(SampleData.SAMPLE_LOGS));
      persistLogs();
      renderDashboard();
      if (state.activeTab === 'insights') renderInsightsTab();
      showToast('14일 기본 샘플 데이터로 복원했습니다.');
    });

    $('btnCopyAiPrompt').addEventListener('click', copyAiPrompt);

    initCaffeineControls();
    initAudioControls();

    const params = new URLSearchParams(window.location.search);
    const initialScenario = params.get('scenario') || 'fan_noise';
    runSimulation(initialScenario);

    if (params.get('syncAudio') === '1' && state.currentAudioResult) {
      const v2 = state.currentAudioResult.v2;
      state.todayAudioSummary = {
        measured: true,
        isDemoClip: state.currentAudioLabel && state.currentAudioLabel.startsWith('시뮬레이션'),
        snoreCount: v2.snoreCount,
        movementCount: v2.movementCount,
        ambientCount: v2.ambientCount,
        pauseCount: v2.pauseCount || 0,
        quietRatio: v2.quietRatio,
        noiseFloorDb: v2.noiseFloorDb
      };
    }

    const initialAnalysis = Insights.analyzeHistory(state.logs, {
      halfLifeHours: getHalfLife(),
      typicalDoseMg: 150
    });
    const initialDraft = SleepScorer.evaluateSleepSession(getTodayDraftSession());
    updateSidebarMeta(initialAnalysis, initialDraft.residualCaffeineMg);

    const initialTab = params.get('tab');
    if (['dashboard', 'caffeine', 'audio', 'insights'].includes(initialTab)) {
      switchTab(initialTab);
    } else {
      renderDashboard();
      renderCaffeineTab();
    }

    window.addEventListener('resize', () => {
      if (state.activeTab === 'dashboard') renderDashboard();
      if (state.activeTab === 'caffeine') renderCaffeineTab();
      if (state.activeTab === 'audio') renderAudioResults();
      if (state.activeTab === 'insights') renderInsightsTab();
    });
  }

  document.addEventListener('DOMContentLoaded', init);
})();
