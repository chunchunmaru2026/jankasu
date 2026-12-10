/* 成績管理サイト：一覧ページ */
(() => {
  'use strict';
  const {
    SERIES, ALLOW_UPLOAD, $, esc, round1, fmtPt, fmtPct, signCls, norm, isDark, cssVar, playerUrl,
    parseWorkbook, loadData, saveUploaded, clearUploaded, aggregate, filterMonth, monthFromQuery, renderMonthTabs,
  } = window.Seiseki;

  const MAX_SERIES = 8;

  const state = {
    games: [],          // {no, month:{key,label}, results:[{name, score, rank}]}
    months: [],         // [{key,label}]
    month: 'all',
    query: '',
    sortKey: 'total',
    sortDir: 'desc',
    chartMode: 'monthly',
    logLimit: 20,
    slots: new Map(),   // name -> 色スロット番号（色は選手に固定、順位では塗り替えない）
  };

  const mqNarrow = window.matchMedia('(max-width: 640px)');
  let chart = null;

  const matches = (name) => state.query !== '' && norm(name).includes(state.query);
  const highlight = (name) => {
    if (!state.query) return esc(name);
    const i = norm(name).indexOf(state.query);
    if (i < 0) return esc(name);
    // NFKCで文字数が変わらない前提（氏名ならほぼ問題なし）
    return esc(name.slice(0, i)) + '<mark>' + esc(name.slice(i, i + state.query.length)) + '</mark>' + esc(name.slice(i + state.query.length));
  };
  const colorOf = (name) => {
    const slot = state.slots.get(name);
    return slot == null ? null : SERIES[isDark() ? 'dark' : 'light'][slot];
  };
  const link = (name) => `<a class="plink" href="${esc(playerUrl(name, state.month))}">${highlight(name)}</a>`;

  /* ---------- 読み込み ---------- */
  function applyData(data, initialMonth = 'all') {
    state.games = data.games;
    state.months = data.months;
    state.month = initialMonth;
    state.slots.clear();
    state.chartMode = state.months.length >= 2 ? 'monthly' : 'games';
    const names = new Set(state.games.flatMap((g) => g.results.map((r) => r.name)));
    $('sourceInfo').innerHTML = `${esc(data.source)}｜${state.games.length}対局・${names.size}名・${state.months.length}か月`
      + (data.uploaded ? ` <button class="link-btn" id="resetData">元のデータに戻す</button>` : '');
    selectTop(5);
    renderAll();
  }

  function loadBuffer(buf, sourceName) {
    let parsed;
    try {
      parsed = parseWorkbook(buf);
    } catch (e) {
      console.error(e);
      $('sourceInfo').textContent = `読み込みに失敗しました：${sourceName}`;
      return;
    }
    if (!parsed.games.length) {
      $('sourceInfo').textContent = `対局データが見つかりませんでした：${sourceName}`;
      return;
    }
    const data = { ...parsed, source: sourceName };
    saveUploaded(data);
    applyData({ ...data, uploaded: true });
    syncUrl();
  }

  async function init() {
    try {
      const data = await loadData();
      applyData(data, monthFromQuery(data.months));
    } catch (e) {
      console.error(e);
      $('sourceInfo').textContent = 'データを取得できませんでした。';
    }
  }

  function loadFile(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => loadBuffer(new Uint8Array(reader.result), file.name);
    reader.readAsArrayBuffer(file);
  }

  // 選択中の月をURLに残す（個人ページから戻ったときに同じ月を表示）
  function syncUrl() {
    const url = state.month === 'all' ? location.pathname : `${location.pathname}?month=${state.month}`;
    history.replaceState(null, '', url);
  }

  /* ---------- 描画 ---------- */
  const gamesInPeriod = () => filterMonth(state.games, state.month);
  const periodLabel = () => state.month === 'all' ? '全期間' : state.months.find((m) => m.key === state.month)?.label;

  function renderSummary(games, stats) {
    const top = stats[0];
    const best = games.flatMap((g) => g.results.map((r) => ({ ...r, g }))).reduce((a, b) => (b.score > (a?.score ?? -Infinity) ? b : a), null);
    const tiles = [
      { label: '対局数', value: `${games.length}<small>局</small>` },
      { label: '参加人数', value: `${stats.length}<small>名</small>` },
      { label: '首位', value: top ? link(top.name) : '—', note: top ? fmtPt(top.total) : '' },
      { label: '1局最高点', value: best ? fmtPt(best.score) : '—', note: best ? `${esc(best.name)}（${esc(best.g.month.label)}）` : '' },
    ];
    $('summary').innerHTML = tiles.map((t) => `<div class="tile"><div class="label">${t.label}</div><div class="value">${t.value}</div>${t.note ? `<div class="note">${t.note}</div>` : ''}</div>`).join('');
  }

  function renderPodium(stats) {
    $('rankingLabel').textContent = `${periodLabel()}・合計点`;
    const medals = ['var(--gold)', 'var(--silver)', 'var(--bronze)'];
    const top = stats.filter((s) => s.rank <= 3).slice(0, 5);
    $('podium').innerHTML = top.length ? top.map((s) => `
      <li style="--medal:${medals[s.rank - 1]}" class="${matches(s.name) ? 'match' : ''}">
        <a class="podium-link" href="${esc(playerUrl(s.name, state.month))}">
          <div class="place"><span class="medal">${s.rank}</span></div>
          <div class="pname">${highlight(s.name)}</div>
          <div class="pscore ${signCls(s.total)}">${fmtPt(s.total)}</div>
          <div class="pmeta">${s.games}局・平均順位 ${s.avgRank.toFixed(2)}・トップ率 ${fmtPct(s.topRate)}</div>
        </a>
      </li>`).join('') : '<p class="empty">データがありません</p>';
  }

  function renderTable(stats) {
    const { sortKey, sortDir } = state;
    const dir = sortDir === 'asc' ? 1 : -1;
    const rows = stats
      .filter((s) => !state.query || matches(s.name))
      .sort((a, b) => {
        const av = a[sortKey], bv = b[sortKey];
        const c = typeof av === 'string' ? av.localeCompare(bv, 'ja') : av - bv;
        return c * dir || a.rank - b.rank;
      });

    document.querySelectorAll('#statsTable th').forEach((th) => {
      const on = th.dataset.key === sortKey;
      th.classList.toggle('sorted', on);
      th.classList.toggle('asc', on && sortDir === 'asc');
      th.setAttribute('aria-sort', on ? (sortDir === 'asc' ? 'ascending' : 'descending') : 'none');
    });
    const sel = $('sortSelect');
    const v = `${sortKey}:${sortDir}`;
    sel.value = [...sel.options].some((o) => o.value === v) ? v : '';

    $('tableEmpty').hidden = rows.length > 0;
    $('statsTable').querySelector('tbody').innerHTML = rows.map((s) => {
      const color = colorOf(s.name);
      const sw = color ? `style="background:${color};border-color:${color}"` : '';
      return `<tr data-name="${esc(s.name)}">
        <td class="num"><span class="rank-badge ${s.rank <= 3 ? 'rank-' + s.rank : ''}">${s.rank}</span></td>
        <td class="name-col"><span class="swatch" ${sw}></span>${link(s.name)}</td>
        <td class="num total ${signCls(s.total)}"><b>${fmtPt(s.total)}</b></td>
        <td class="num d">${s.games}</td>
        <td class="num d ${signCls(s.avg)}">${fmtPt(s.avg)}</td>
        <td class="num d">${s.avgRank.toFixed(2)}</td>
        <td class="num d">${s.r1}</td><td class="num d">${s.r2}</td><td class="num d">${s.r3}</td><td class="num d">${s.r4}</td>
        <td class="num d">${fmtPct(s.topRate)}</td>
        <td class="num d">${fmtPct(s.lastRate)}</td>
        <td class="num d ${signCls(s.best)}">${fmtPt(s.best)}</td>
        <td class="meta">
          <span>${s.games}局</span><span>平均 <b class="${signCls(s.avg)}">${fmtPt(s.avg)}</b></span><span>平均順位 <b>${s.avgRank.toFixed(2)}</b></span>
          <span>着順 ${s.r1}-${s.r2}-${s.r3}-${s.r4}</span><span>トップ ${fmtPct(s.topRate)}</span><span>ラス ${fmtPct(s.lastRate)}</span>
        </td>
        <td class="go" aria-hidden="true">›</td>
      </tr>`;
    }).join('');
  }

  function renderLog(games) {
    const list = state.query ? games.filter((g) => g.results.some((r) => matches(r.name))) : games;
    $('logLabel').textContent = `${periodLabel()}・${list.length}局${state.query ? '（検索中）' : ''}`;
    const shown = list.slice().reverse().slice(0, state.logLimit);
    const rest = list.length - shown.length;
    $('logMore').hidden = rest <= 0;
    $('logMore').textContent = `さらに表示（残り${rest}局）`;
    $('gameLog').innerHTML = shown.length ? shown.map((g) => `
      <div class="game">
        <div class="ghead">${esc(g.month.label)} 第${g.noInMonth}戦</div>
        <ol>${g.results.map((r) => `
          <li class="${matches(r.name) ? 'match' : ''}"><span class="pos">${r.rank}着</span><span class="n">${link(r.name)}</span><span class="${signCls(r.score)}">${fmtPt(r.score)}</span></li>`).join('')}
        </ol>
      </div>`).join('') : '<p class="empty">該当する対局がありません</p>';
  }

  /* ---------- グラフ（Chart.js） ---------- */
  const allPlayersByTotal = () => aggregate(state.games).map((s) => s.name);

  function selectTop(n) {
    state.slots.clear();
    allPlayersByTotal().slice(0, n).forEach((name, i) => state.slots.set(name, i));
  }

  function togglePlayer(name) {
    if (state.slots.has(name)) {
      state.slots.delete(name);
    } else {
      const used = new Set(state.slots.values());
      const free = [...Array(MAX_SERIES).keys()].find((i) => !used.has(i));
      if (free == null) {
        alert(`グラフに表示できるのは最大${MAX_SERIES}名までです`);
        return;
      }
      state.slots.set(name, free);
    }
    renderChips();
    renderChart();
    renderTable(aggregate(gamesInPeriod()));
  }

  function renderChips() {
    // 表示中の選手を先頭に（スマホでは横スクロール1行になるため）
    const all = allPlayersByTotal();
    const names = [...all.filter((n) => state.slots.has(n)), ...all.filter((n) => !state.slots.has(n))];
    $('playerChips').innerHTML = names.map((n) => {
      const c = colorOf(n);
      return `<button class="chip ${c ? 'on' : ''} ${matches(n) ? 'match' : ''}" data-name="${esc(n)}" aria-pressed="${!!c}">
        <span class="dot" style="${c ? `background:${c}` : ''}"></span>${highlight(n)}</button>`;
    }).join('');
  }

  function buildSeries() {
    const selected = [...state.slots.keys()];
    const mode = state.chartMode;

    if (mode === 'games') {
      const games = gamesInPeriod();
      const labels = games.map((g) => state.month === 'all' && state.months.length > 1 ? `${g.month.label}${g.noInMonth}` : `${g.noInMonth}`);
      const datasets = selected.map((name) => {
        let acc = 0;
        const played = [];
        const data = games.map((g) => {
          const r = g.results.find((x) => x.name === name);
          if (r) acc += r.score;
          played.push(!!r);
          return round1(acc);
        });
        return { name, data: [0, ...data], played: [false, ...played] };
      });
      return { labels: ['開始', ...labels], datasets, xTitle: '対局', yTitle: '累計点' };
    }

    const labels = state.months.map((m) => m.label);
    const datasets = selected.map((name) => {
      let acc = 0;
      const data = state.months.map((m) => {
        const rs = state.games.filter((g) => g.month.key === m.key).flatMap((g) => g.results.filter((r) => r.name === name));
        if (mode === 'monthly') return rs.length ? round1(rs.reduce((a, r) => a + r.score, 0)) : null;
        acc += rs.reduce((a, r) => a + r.score, 0);
        return round1(acc);
      });
      return { name, data };
    });
    return { labels, datasets, xTitle: '月', yTitle: mode === 'monthly' ? '月間合計点' : '累計点' };
  }

  function renderChart() {
    document.querySelectorAll('#chartMode button').forEach((b) => b.classList.toggle('active', b.dataset.mode === state.chartMode));
    const titles = { monthly: '月別推移（月間合計点）', cumulative: '月別推移（累計点）', games: `対局ごとの累計点推移（${periodLabel()}）` };
    $('chartTitle').textContent = titles[state.chartMode];

    let note = '';
    if (state.chartMode !== 'games' && state.months.length < 2) note = 'データが1か月分のため点のみ表示されます。「対局ごと」で月内の推移を確認できます。';
    else if (state.chartMode !== 'games' && state.month !== 'all') note = '月別グラフは全期間を表示します。';
    if (!state.slots.size) note = '選手を選ぶとグラフに表示されます。';
    $('chartNote').textContent = note;
    $('chartNote').hidden = !note;

    const { labels, datasets, xTitle, yTitle } = buildSeries();
    const ink2 = cssVar('--ink-2'), line = cssVar('--line'), axis = cssVar('--axis'), surface = cssVar('--surface'), ink = cssVar('--ink');
    const few = labels.length <= 24;
    const narrow = mqNarrow.matches; // スマホ幅：凡例はチップで代用し、軸タイトルも省略

    const cfg = {
      type: 'line',
      data: {
        labels,
        datasets: datasets.map((d) => {
          const c = colorOf(d.name);
          return {
            label: d.name, data: d.data,
            borderColor: c, backgroundColor: c, borderWidth: 2, tension: 0, spanGaps: true,
            pointRadius: d.played ? d.played.map((p) => (p && few ? 3 : 0)) : 4,
            pointHoverRadius: 5, pointBorderColor: surface, pointBorderWidth: 2,
          };
        }),
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: { duration: 250 },
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: { display: !narrow, position: 'bottom', labels: { color: ink2, usePointStyle: true, pointStyle: 'circle', boxWidth: 8, boxHeight: 8, padding: 14 } },
          tooltip: {
            backgroundColor: surface, titleColor: ink, bodyColor: ink, borderColor: axis, borderWidth: 1,
            padding: 10, boxPadding: 4, usePointStyle: true,
            itemSort: (a, b) => b.parsed.y - a.parsed.y,
            callbacks: { label: (ctx) => ` ${ctx.dataset.label}  ${ctx.parsed.y == null ? '—' : fmtPt(ctx.parsed.y)}` },
          },
        },
        scales: {
          x: { title: { display: !narrow, text: xTitle, color: ink2 }, ticks: { color: ink2, maxRotation: 0, autoSkip: true, autoSkipPadding: narrow ? 12 : 3, font: { size: narrow ? 10 : 12 } }, grid: { display: false }, border: { color: axis } },
          y: {
            title: { display: !narrow, text: yTitle, color: ink2 },
            ticks: { color: ink2, font: { size: narrow ? 10 : 12 }, maxTicksLimit: narrow ? 7 : 11, callback: (v) => (v > 0 ? '+' : '') + v },
            grid: { color: (ctx) => (ctx.tick.value === 0 ? axis : line) },
            border: { display: false },
          },
        },
      },
    };

    if (chart) chart.destroy();
    chart = new Chart($('trendChart'), cfg);
  }

  function renderAll() {
    const games = gamesInPeriod();
    const stats = aggregate(games);
    renderMonthTabs($('monthTabs'), state.months, state.month);
    renderSummary(games, stats);
    renderPodium(stats);
    renderTable(stats);
    renderChips();
    renderChart();
    renderLog(games);
  }

  function renderFiltered() {
    const games = gamesInPeriod();
    const stats = aggregate(games);
    renderPodium(stats);
    renderTable(stats);
    renderChips();
    renderLog(games);
  }

  /* ---------- イベント ---------- */
  $('monthTabs').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const k = b.dataset.key;
    state.month = k === 'all' ? 'all' : Number(k);
    state.logLimit = 20;
    syncUrl();
    renderAll();
  });

  let searchTimer;
  $('searchInput').addEventListener('input', (e) => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => { state.query = norm(e.target.value.trim()); state.logLimit = 20; renderFiltered(); }, 120);
  });

  document.querySelector('#statsTable thead').addEventListener('click', (e) => {
    const th = e.target.closest('th');
    if (!th || !th.dataset.key) return;
    let key = th.dataset.key;
    if (key === 'rank') key = 'total';
    // 1回目のクリックは「良い方」から
    const ascFirst = ['name', 'avgRank', 'r4', 'lastRate'].includes(key);
    if (state.sortKey === key) state.sortDir = state.sortDir === 'asc' ? 'desc' : 'asc';
    else { state.sortKey = key; state.sortDir = ascFirst ? 'asc' : 'desc'; }
    renderTable(aggregate(gamesInPeriod()));
  });

  $('sortSelect').addEventListener('change', (e) => {
    const [k, d] = e.target.value.split(':');
    state.sortKey = k; state.sortDir = d;
    renderTable(aggregate(gamesInPeriod()));
  });

  // 行のどこをタップしても個人ページへ
  $('statsTable').querySelector('tbody').addEventListener('click', (e) => {
    if (e.target.closest('a')) return; // リンク自体はそのまま
    const tr = e.target.closest('tr');
    if (tr) location.href = playerUrl(tr.dataset.name, state.month);
  });
  $('playerChips').addEventListener('click', (e) => {
    const b = e.target.closest('.chip');
    if (b) togglePlayer(b.dataset.name);
  });
  $('chipTop').addEventListener('click', () => { selectTop(5); renderChips(); renderChart(); renderTable(aggregate(gamesInPeriod())); });
  $('chipClear').addEventListener('click', () => { state.slots.clear(); renderChips(); renderChart(); renderTable(aggregate(gamesInPeriod())); });

  $('chartMode').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    state.chartMode = b.dataset.mode;
    renderChart();
  });

  // 画面からのExcel読み込み（common.js の ALLOW_UPLOAD が true のときだけ有効）
  if (ALLOW_UPLOAD) {
    if ($('fileInput')) $('fileInput').addEventListener('change', (e) => { loadFile(e.target.files[0]); e.target.value = ''; });
    $('sourceInfo').addEventListener('click', (e) => {
      if (e.target.id !== 'resetData') return;
      clearUploaded();
      state.month = 'all';
      syncUrl();
      init();
    });

    // ドラッグ＆ドロップ
    let dragDepth = 0;
    window.addEventListener('dragenter', (e) => { e.preventDefault(); dragDepth++; $('dropOverlay').classList.add('show'); });
    window.addEventListener('dragleave', () => { if (--dragDepth <= 0) { dragDepth = 0; $('dropOverlay').classList.remove('show'); } });
    window.addEventListener('dragover', (e) => e.preventDefault());
    window.addEventListener('drop', (e) => {
      e.preventDefault(); dragDepth = 0; $('dropOverlay').classList.remove('show');
      loadFile(e.dataTransfer.files[0]);
    });
  }

  $('logMore').addEventListener('click', () => { state.logLimit += 40; renderLog(gamesInPeriod()); });

  // 画面幅がスマホ⇔PCで切り替わったらグラフを作り直す
  mqNarrow.addEventListener('change', () => { if (state.games.length) renderChart(); });
  // ダークモード切替時にグラフ色を更新
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { if (state.games.length) renderAll(); });

  init();
})();
