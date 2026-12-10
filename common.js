/* 成績管理サイト：一覧ページ・個人ページ共通の処理
 * Excel形式：1行目＝見出し、A列＝月、B列以降＝「選手名・得点」の組（1行＝1対局）
 * 着順は得点の高い順（同点は左の列が上位）
 */
window.Seiseki = (() => {
  'use strict';

  const DATA_URL = 'data/jankasu.xlsx';
  const STORE_KEY = 'seiseki:uploaded'; // 画面から読み込んだExcelをページ間で引き継ぐ
  // 画面からのExcel読み込み（ボタン・ドラッグ＆ドロップ）を許可するか
  const ALLOW_UPLOAD = false;

  // 系列色（ライト／ダーク）
  const SERIES = {
    light: ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'],
    dark:  ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#eb6263'],
  };

  /* ---------- ユーティリティ ---------- */
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const round1 = (n) => Math.round(n * 10) / 10;
  const fmtPt = (n) => (n > 0 ? '+' : n < 0 ? '−' : '±') + Math.abs(round1(n)).toFixed(1);
  const fmtPct = (n) => (n * 100).toFixed(1) + '%';
  const signCls = (n) => (n > 0 ? 'plus' : n < 0 ? 'minus' : '');
  // カタカナ→ひらがな・小文字化で検索のゆれを吸収
  const norm = (s) => String(s).normalize('NFKC').toLowerCase()
    .replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));
  const isDark = () => {
    const t = document.documentElement.dataset.theme;
    if (t) return t === 'dark';
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  };
  const cssVar = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
  const playerUrl = (name, month) =>
    `player.html?name=${encodeURIComponent(name)}${month != null && month !== 'all' ? `&month=${month}` : ''}`;

  /* ---------- Excel読み込み（SheetJS） ---------- */
  function parseMonth(v) {
    if (v == null || v === '') return null;
    if (v instanceof Date && !isNaN(v)) {
      const y = v.getFullYear(), m = v.getMonth() + 1;
      return { key: y * 100 + m, label: `${y}年${m}月` };
    }
    if (typeof v === 'number') {
      if (v >= 1 && v <= 12) return { key: v, label: `${v}月` };
      if (v >= 190001 && v <= 299912) { // 202601 形式
        const y = Math.floor(v / 100), m = v % 100;
        return { key: v, label: `${y}年${m}月` };
      }
      return null;
    }
    const s = String(v).normalize('NFKC').trim();
    let m = s.match(/^(\d{4})\s*[\/\-年.]\s*(\d{1,2})/);
    if (m) return { key: +m[1] * 100 + +m[2], label: `${+m[1]}年${+m[2]}月` };
    m = s.match(/^(\d{1,2})\s*月?$/);
    if (m && +m[1] >= 1 && +m[1] <= 12) return { key: +m[1], label: `${+m[1]}月` };
    return null;
  }

  function parseWorkbook(buf) {
    const wb = XLSX.read(buf, { type: 'array', cellDates: true });
    const ws = wb.Sheets[wb.SheetNames[0]];
    const rows = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null });
    const games = [];
    const monthMap = new Map();

    rows.forEach((row, idx) => {
      if (!row || !row.length) return;
      const month = parseMonth(row[0]);
      if (!month) return; // 見出し行・空行はスキップ
      const results = [];
      for (let c = 1; c < row.length; c += 2) {
        const name = row[c] == null ? '' : String(row[c]).trim();
        const score = typeof row[c + 1] === 'number' ? row[c + 1] : parseFloat(String(row[c + 1] ?? '').replace(/[^\d.\-−+]/g, '').replace('−', '-'));
        if (name && Number.isFinite(score)) results.push({ name, score: round1(score), col: c });
      }
      if (results.length < 2) return;
      results.sort((a, b) => b.score - a.score || a.col - b.col);
      results.forEach((r, i) => { r.rank = i + 1; delete r.col; });
      monthMap.set(month.key, month);
      games.push({ row: idx + 1, month, results });
    });

    // 月順に並べ（同じ月内は元の行順）、通し番号を振る
    games.sort((a, b) => a.month.key - b.month.key || a.row - b.row);
    const perMonth = new Map();
    games.forEach((g, i) => {
      g.no = i + 1;
      const k = (perMonth.get(g.month.key) || 0) + 1;
      perMonth.set(g.month.key, k);
      g.noInMonth = k;
    });
    const months = [...monthMap.values()].sort((a, b) => a.key - b.key);
    return { games, months };
  }

  /** 画面から読み込んだデータを保存（個人ページへ移動しても同じデータを使う） */
  function saveUploaded(data) {
    try { sessionStorage.setItem(STORE_KEY, JSON.stringify(data)); } catch (e) { /* 保存できなくても動作は続ける */ }
  }
  function clearUploaded() {
    try { sessionStorage.removeItem(STORE_KEY); } catch (e) { /* noop */ }
  }
  function readUploaded() {
    try {
      const s = sessionStorage.getItem(STORE_KEY);
      if (!s) return null;
      const d = JSON.parse(s);
      return d && Array.isArray(d.games) && d.games.length ? d : null;
    } catch (e) { return null; }
  }

  /** データ取得：読み込み済みのExcelがあればそれを、なければ data/ のExcelを使う */
  async function loadData() {
    const saved = ALLOW_UPLOAD ? readUploaded() : null;
    if (saved) return { ...saved, uploaded: true };
    if (!ALLOW_UPLOAD) clearUploaded();
    const res = await fetch(DATA_URL);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const parsed = parseWorkbook(await res.arrayBuffer());
    return { ...parsed, source: DATA_URL.split('/').pop(), uploaded: false };
  }

  /* ---------- 集計 ---------- */
  function aggregate(games) {
    const map = new Map();
    for (const g of games) {
      for (const r of g.results) {
        let s = map.get(r.name);
        if (!s) {
          s = { name: r.name, total: 0, games: 0, ranks: [0, 0, 0, 0, 0, 0, 0, 0], rankSum: 0, best: -Infinity, worst: Infinity };
          map.set(r.name, s);
        }
        s.total += r.score;
        s.games += 1;
        s.ranks[r.rank - 1] += 1;
        s.rankSum += r.rank;
        s.best = Math.max(s.best, r.score);
        s.worst = Math.min(s.worst, r.score);
      }
    }
    const list = [...map.values()].map((s) => ({
      ...s,
      total: round1(s.total),
      avg: s.total / s.games,
      avgRank: s.rankSum / s.games,
      r1: s.ranks[0], r2: s.ranks[1], r3: s.ranks[2], r4: s.ranks[3],
      topRate: s.ranks[0] / s.games,
      rentaiRate: (s.ranks[0] + s.ranks[1]) / s.games,
      lastRate: s.ranks[3] / s.games,
    }));
    // 合計点で順位付け（同点は同順位）
    list.sort((a, b) => b.total - a.total || a.avgRank - b.avgRank);
    list.forEach((s, i) => { s.rank = i > 0 && s.total === list[i - 1].total ? list[i - 1].rank : i + 1; });
    return list;
  }

  const filterMonth = (games, month) => (month === 'all' ? games : games.filter((g) => g.month.key === month));

  /** URLの ?month= を月キーに（存在しない月なら 'all'） */
  function monthFromQuery(months) {
    const v = new URLSearchParams(location.search).get('month');
    if (v == null) return 'all';
    const k = Number(v);
    return months.some((m) => m.key === k) ? k : 'all';
  }

  /** 月タブを描画（スマホでは折り返して全部表示） */
  function renderMonthTabs(el, months, current) {
    const tabs = [{ key: 'all', label: '全期間' }, ...months];
    el.innerHTML = tabs.map((m) =>
      `<button role="tab" data-key="${m.key}" class="${m.key === current ? 'active' : ''}" aria-selected="${m.key === current}">${esc(m.label)}</button>`
    ).join('');
    el.classList.toggle('long', months.some((m) => m.label.length > 3)); // 「2026年1月」形式は幅を広めに
    const active = el.querySelector('.active');
    if (active) el.scrollLeft = active.offsetLeft - el.offsetLeft - el.clientWidth / 2 + active.offsetWidth / 2;
  }

  return {
    DATA_URL, SERIES, ALLOW_UPLOAD,
    $, esc, round1, fmtPt, fmtPct, signCls, norm, isDark, cssVar, playerUrl,
    parseWorkbook, loadData, saveUploaded, clearUploaded,
    aggregate, filterMonth, monthFromQuery, renderMonthTabs,
  };
})();
