/* 成績管理サイト：個人ページ（player.html?name=選手名&month=月） */
(() => {
  'use strict';
  const {
    SERIES, $, esc, round1, fmtPt, fmtPct, signCls, isDark, cssVar, playerUrl,
    loadData, aggregate, filterMonth, monthFromQuery, renderMonthTabs,
  } = window.Seiseki;

  const state = {
    name: new URLSearchParams(location.search).get('name') || '',
    games: [],
    months: [],
    month: 'all',
    chartMode: 'cumulative',
    logLimit: 20,
    vsLimit: 10,
    vsSort: 'games',
  };
  const MIN_VS_GAMES = 3; // 得意／苦手の並び替えで上位に出す最低同卓数
  const mqNarrow = window.matchMedia('(max-width: 640px)');
  let chart = null;

  const periodLabel = () => state.month === 'all' ? '全期間' : state.months.find((m) => m.key === state.month)?.label;
  const myGames = (games) => games.filter((g) => g.results.some((r) => r.name === state.name));
  const myResult = (g) => g.results.find((r) => r.name === state.name);
  const link = (name) => `<a class="plink" href="${esc(playerUrl(name, state.month))}">${esc(name)}</a>`;

  function syncUrl() {
    history.replaceState(null, '', playerUrl(state.name, state.month));
    $('backLink').href = state.month === 'all' ? 'index.html' : `index.html?month=${state.month}`;
  }

  /* ---------- 描画 ---------- */
  function renderHeader(stats, me) {
    document.title = `${state.name}｜個人成績`;
    $('playerName').textContent = state.name;
    $('heroTotalLabel').textContent = `${periodLabel()}の合計`;
    if (me) {
      $('heroRank').innerHTML = `${esc(periodLabel())} <b>${stats.length}名中 ${me.rank}位</b>`;
      $('heroTotal').innerHTML = `<span class="${signCls(me.total)}">${fmtPt(me.total)}</span>`;
    } else {
      $('heroRank').textContent = `${periodLabel()}は対局なし`;
      $('heroTotal').textContent = '—';
    }
  }

  function renderPlayerSelect() {
    const names = aggregate(state.games).map((s) => s.name);
    $('playerSelect').innerHTML = names.map((n) => `<option value="${esc(n)}" ${n === state.name ? 'selected' : ''}>${esc(n)}</option>`).join('');
  }

  function renderTiles(me) {
    const t = me ? [
      { label: '対局数', value: `${me.games}<small>局</small>` },
      { label: '平均点', value: `<span class="${signCls(me.avg)}">${fmtPt(me.avg)}</span>` },
      { label: '平均順位', value: me.avgRank.toFixed(2) },
      { label: 'トップ率', value: fmtPct(me.topRate) },
      { label: '連対率', value: fmtPct(me.rentaiRate), note: '1・2着の割合' },
      { label: 'ラス率', value: fmtPct(me.lastRate) },
      { label: '最高点', value: `<span class="${signCls(me.best)}">${fmtPt(me.best)}</span>` },
      { label: '最低点', value: `<span class="${signCls(me.worst)}">${fmtPt(me.worst)}</span>` },
    ] : [];
    $('tiles').innerHTML = t.map((x) => `<div class="tile"><div class="label">${x.label}</div><div class="value">${x.value}</div>${x.note ? `<div class="note">${x.note}</div>` : ''}</div>`).join('');
    $('tiles').hidden = !me;
  }

  function renderDist(me) {
    $('distLabel').textContent = periodLabel();
    if (!me) {
      $('distBar').innerHTML = '';
      $('distLegend').innerHTML = '<li class="empty">この期間の対局はありません</li>';
      return;
    }
    const counts = [me.r1, me.r2, me.r3, me.r4];
    $('distBar').innerHTML = counts.map((c, i) => c ? `<span class="seg-r r${i + 1}" style="flex:${c}" title="${i + 1}着 ${c}回"></span>` : '').join('');
    $('distLegend').innerHTML = counts.map((c, i) => `
      <li><span class="key r${i + 1}"></span><span class="k">${i + 1}着</span><b>${c}</b><span class="pct">${fmtPct(c / me.games)}</span></li>`).join('');
  }

  function renderMonthTable() {
    const rows = state.months.map((m) => {
      const games = filterMonth(state.games, m.key);
      const stats = aggregate(games);
      const me = stats.find((s) => s.name === state.name);
      return { m, me, players: stats.length };
    }).filter((x) => x.me);

    $('monthTable').querySelector('tbody').innerHTML = rows.length ? rows.map(({ m, me, players }) => `
      <tr data-key="${m.key}" class="${m.key === state.month ? 'current' : ''}">
        <td><b>${esc(m.label)}</b></td>
        <td class="num">${me.games}</td>
        <td class="num ${signCls(me.total)}"><b>${fmtPt(me.total)}</b></td>
        <td class="num pc ${signCls(me.avg)}">${fmtPt(me.avg)}</td>
        <td class="num">${me.avgRank.toFixed(2)}</td>
        <td class="num pc">${me.r1}-${me.r2}-${me.r3}-${me.r4}</td>
        <td class="num"><span class="rank-badge ${me.rank <= 3 ? 'rank-' + me.rank : ''}">${me.rank}</span><small class="of">/${players}</small></td>
      </tr>`).join('') : '<tr><td colspan="7" class="empty">対局がありません</td></tr>';
  }

  function renderVs(games) {
    const map = new Map();
    for (const g of games) {
      const me = myResult(g);
      if (!me) continue;
      for (const r of g.results) {
        if (r.name === state.name) continue;
        let v = map.get(r.name);
        if (!v) { v = { name: r.name, games: 0, ahead: 0, myTotal: 0, oppTotal: 0 }; map.set(r.name, v); }
        v.games += 1;
        if (me.rank < r.rank) v.ahead += 1;
        v.myTotal += me.score;   // 同卓した対局での自分の点
        v.oppTotal += r.score;   // 同じ対局での相手の点
      }
    }
    // 自分と相手の合計は両方プラスになりうる（同じ卓の残り2人がマイナスを負うため）
    const all = [...map.values()];
    all.forEach((v) => { v.diff = round1(v.myTotal - v.oppTotal); v.rate = v.ahead / v.games; });

    // 並び替え。「得意／苦手」は同卓が少ない相手で順位が振れやすいので、MIN_VS_GAMES 未満は後ろへ
    const few = (v) => v.games < MIN_VS_GAMES;
    const sorters = {
      games: (a, b) => b.games - a.games || b.diff - a.diff,
      diffDesc: (a, b) => few(a) - few(b) || b.diff - a.diff,
      diffAsc: (a, b) => few(a) - few(b) || a.diff - b.diff,
    };
    const list = all.sort(sorters[state.vsSort]);
    document.querySelectorAll('#vsSort button').forEach((b) => b.classList.toggle('active', b.dataset.sort === state.vsSort));

    $('vsLabel').textContent = `${periodLabel()}・${list.length}名`;
    const shown = list.slice(0, state.vsLimit);
    $('vsMore').hidden = list.length <= shown.length;
    $('vsMore').textContent = `すべて表示（残り${list.length - shown.length}名）`;

    // 差のバーは、この期間の相手の中で一番大きい差を端として描く
    const maxAbs = Math.max(...list.map((v) => Math.abs(v.diff)), 1);
    $('vsList').innerHTML = shown.length ? shown.map((v) => {
      const w = (Math.abs(v.diff) / maxAbs) * 50; // 片側の最大は50%
      const bar = v.diff >= 0 ? `left:50%;width:${w}%` : `left:${50 - w}%;width:${w}%`;
      return `<li class="vs-row ${few(v) ? 'few' : ''}">
        <div class="vs-name">
          ${link(v.name)}
          <small>${v.games}局・先着 ${fmtPct(v.rate)}</small>
        </div>
        <div class="vs-pts">
          <span><em>自分</em><span class="${signCls(v.myTotal)}">${fmtPt(v.myTotal)}</span></span>
          <span><em>相手</em><span class="${signCls(v.oppTotal)}">${fmtPt(v.oppTotal)}</span></span>
        </div>
        <div class="vs-diff">
          <b class="${signCls(v.diff)}"><em>差</em>${fmtPt(v.diff)}</b>
          <span class="dbar" aria-hidden="true"><i class="${v.diff >= 0 ? 'pos' : 'neg'}" style="${bar}"></i></span>
        </div>
      </li>`;
    }).join('') : '<li class="empty">この期間の対局はありません</li>';
  }

  function renderLog(games) {
    const list = myGames(games).reverse();
    $('logLabel').textContent = `${periodLabel()}・${list.length}局`;
    const shown = list.slice(0, state.logLimit);
    $('logMore').hidden = list.length <= shown.length;
    $('logMore').textContent = `さらに表示（残り${list.length - shown.length}局）`;
    $('gameLog').innerHTML = shown.length ? shown.map((g) => {
      const me = myResult(g);
      const others = g.results.filter((r) => r.name !== state.name);
      return `<li>
        <span class="pl-rank r${me.rank}">${me.rank}<small>着</small></span>
        <div class="pl-body">
          <div class="pl-top"><span class="pl-when">${esc(g.month.label)} 第${g.noInMonth}戦</span><b class="${signCls(me.score)}">${fmtPt(me.score)}</b></div>
          <div class="pl-others">${others.map((r) => `<span>${r.rank}着 ${link(r.name)} <span class="${signCls(r.score)}">${fmtPt(r.score)}</span></span>`).join('')}</div>
        </div>
      </li>`;
    }).join('') : '<li class="empty">この期間の対局はありません</li>';
  }

  /* ---------- グラフ ---------- */
  function buildChart() {
    const mode = state.chartMode;
    const blue = SERIES[isDark() ? 'dark' : 'light'][0];
    const plus = cssVar('--plus'), minus = cssVar('--minus');

    if (mode === 'cumulative') {
      const games = myGames(filterMonth(state.games, state.month));
      let acc = 0;
      const data = [0, ...games.map((g) => (acc = round1(acc + myResult(g).score)))];
      const multi = state.month === 'all' && state.months.length > 1;
      const labels = ['開始', ...games.map((g, i) => multi ? `${g.month.label}` : `${i + 1}局目`)];
      return {
        type: 'line', labels, yTitle: '累計点', xTitle: '対局',
        datasets: [{ label: '累計点', data, borderColor: blue, backgroundColor: blue, borderWidth: 2, tension: 0, pointRadius: data.length <= 40 ? 3 : 0, pointHoverRadius: 5 }],
        title: `累計点の推移（${periodLabel()}）`,
        // 全期間表示では月の変わり目だけ目盛りを出す（狭い画面で重なる分は間引く）
        tickCallback: multi ? (() => {
          const width = Math.max($('trendChart').parentElement.clientWidth - 50, 100);
          const minGap = 34; // px
          const show = new Set();
          let last = -Infinity;
          labels.forEach((l, i) => {
            if (i === 0 || l === labels[i - 1]) return;
            const x = (i / (labels.length - 1)) * width;
            if (x - last >= minGap) { show.add(i); last = x; }
          });
          return (v, i) => (show.has(i) ? labels[i] : null);
        })() : null,
        tooltipTitle: (i) => (i === 0 ? '開始' : `${games[i - 1].month.label} 第${games[i - 1].noInMonth}戦`),
        fmt: fmtPt,
      };
    }

    const perMonth = state.months.map((m) => {
      const stats = aggregate(filterMonth(state.games, m.key));
      return { m, me: stats.find((s) => s.name === state.name), players: stats.length };
    });
    const labels = state.months.map((m) => m.label);

    if (mode === 'monthly') {
      const data = perMonth.map((x) => (x.me ? x.me.total : null));
      return {
        type: 'bar', labels, yTitle: '月間合計点', xTitle: '月',
        datasets: [{ label: '月間合計', data, backgroundColor: data.map((v) => (v >= 0 ? plus : minus)), borderRadius: 4, maxBarThickness: 36 }],
        title: '月別合計点',
        fmt: fmtPt,
      };
    }

    // 月間順位（1位が上）
    const data = perMonth.map((x) => (x.me ? x.me.rank : null));
    return {
      type: 'line', labels, yTitle: '月間順位', xTitle: '月', reverse: true, yMin: 1,
      datasets: [{ label: '月間順位', data, borderColor: blue, backgroundColor: blue, borderWidth: 2, tension: 0, spanGaps: true, pointRadius: 4, pointHoverRadius: 6 }],
      title: '月間順位の推移',
      fmt: (v, i) => `${v}位 / ${perMonth[i].players}名`,
    };
  }

  function renderChart() {
    document.querySelectorAll('#chartMode button').forEach((b) => b.classList.toggle('active', b.dataset.mode === state.chartMode));
    const c = buildChart();
    $('chartTitle').textContent = c.title;
    const note = state.chartMode !== 'cumulative' && state.month !== 'all' ? '月別のグラフは全期間を表示します。' : '';
    $('chartNote').textContent = note;
    $('chartNote').hidden = !note;

    const ink2 = cssVar('--ink-2'), line = cssVar('--line'), axis = cssVar('--axis'), surface = cssVar('--surface'), ink = cssVar('--ink');
    const narrow = mqNarrow.matches;
    const tickFont = { size: narrow ? 10 : 12 };
    const cfg = {
      type: c.type,
      data: { labels: c.labels, datasets: c.datasets.map((d) => ({ ...d, pointBorderColor: surface, pointBorderWidth: 2 })) },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: { duration: 250 },
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: surface, titleColor: ink, bodyColor: ink, borderColor: axis, borderWidth: 1, padding: 10, displayColors: false,
            callbacks: {
              title: (items) => (c.tooltipTitle ? c.tooltipTitle(items[0].dataIndex) : items[0].label),
              label: (ctx) => `${ctx.dataset.label}  ${ctx.parsed.y == null ? '—' : c.fmt(ctx.parsed.y, ctx.dataIndex)}`,
            },
          },
        },
        scales: {
          x: {
            title: { display: !narrow, text: c.xTitle, color: ink2 },
            ticks: c.tickCallback
              ? { color: ink2, maxRotation: 0, autoSkip: false, font: tickFont, callback: c.tickCallback }
              : { color: ink2, maxRotation: 0, autoSkip: true, autoSkipPadding: narrow ? 14 : 8, font: tickFont },
            grid: { display: false }, border: { color: axis },
          },
          y: {
            title: { display: !narrow, text: c.yTitle, color: ink2 },
            reverse: !!c.reverse,
            min: c.yMin,
            ticks: {
              color: ink2, font: tickFont, maxTicksLimit: narrow ? 7 : 10,
              precision: c.reverse ? 0 : undefined,
              callback: (v) => (c.reverse ? `${v}位` : (v > 0 ? '+' : '') + v),
            },
            grid: { color: (ctx) => (!c.reverse && ctx.tick.value === 0 ? axis : line) },
            border: { display: false },
          },
        },
      },
    };
    if (chart) chart.destroy();
    chart = new Chart($('trendChart'), cfg);
  }

  function renderAll() {
    const games = filterMonth(state.games, state.month);
    const stats = aggregate(games);
    const me = stats.find((s) => s.name === state.name);
    renderMonthTabs($('monthTabs'), state.months, state.month);
    renderHeader(stats, me);
    renderTiles(me);
    renderDist(me);
    renderChart();
    renderMonthTable();
    renderVs(games);
    renderLog(games);
  }

  /* ---------- イベント ---------- */
  function setMonth(k) {
    state.month = k;
    state.logLimit = 20;
    syncUrl();
    renderAll();
  }
  $('monthTabs').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (b) setMonth(b.dataset.key === 'all' ? 'all' : Number(b.dataset.key));
  });
  $('monthTable').addEventListener('click', (e) => {
    if (e.target.closest('a')) return;
    const tr = e.target.closest('tr[data-key]');
    if (!tr) return;
    const k = Number(tr.dataset.key);
    setMonth(state.month === k ? 'all' : k); // もう一度タップで全期間へ
    $('monthTabs').scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
  $('chartMode').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    state.chartMode = b.dataset.mode;
    renderChart();
  });
  $('playerSelect').addEventListener('change', (e) => { location.href = playerUrl(e.target.value, state.month); });
  $('logMore').addEventListener('click', () => { state.logLimit += 40; renderLog(filterMonth(state.games, state.month)); });
  $('vsSort').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    state.vsSort = b.dataset.sort;
    renderVs(filterMonth(state.games, state.month));
  });
  $('vsMore').addEventListener('click',() => { state.vsLimit = Infinity; renderVs(filterMonth(state.games, state.month)); });
  mqNarrow.addEventListener('change', () => { if (state.games.length) renderChart(); });
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { if (state.games.length) renderAll(); });

  /* ---------- 起動 ---------- */
  (async () => {
    try {
      const data = await loadData();
      state.games = data.games;
      state.months = data.months;
      state.month = monthFromQuery(data.months);
      $('sourceInfo').textContent = `${data.source}｜${data.games.length}対局`;
      const exists = data.games.some((g) => g.results.some((r) => r.name === state.name));
      if (!exists) { $('notFound').hidden = false; return; }
      $('content').hidden = false;
      renderPlayerSelect();
      syncUrl();
      renderAll();
    } catch (e) {
      console.error(e);
      $('sourceInfo').textContent = 'データを取得できませんでした。';
      $('notFound').hidden = false;
    }
  })();
})();
