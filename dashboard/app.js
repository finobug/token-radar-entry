// Token Launch Radar — the page. Static: reads window.RADAR (written by main.ts beside this
// folder as ../data.js), renders the board, one detail view per protocol, and the method view.
// No network, no framework; sorting and filtering happen here, in the reader's browser.

const R = window.RADAR;
const app = document.getElementById('app');
const metaLine = document.getElementById('meta-line');

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

function fmtUsd(v) {
  if (v >= 1e9) return `$${(v / 1e9).toFixed(2)}B`;
  if (v >= 1e6) return `$${(v / 1e6).toFixed(1)}M`;
  if (v >= 1e3) return `$${(v / 1e3).toFixed(0)}K`;
  return `$${v}`;
}
function fmtPct(v) {
  if (v === null) return '<span class="flat">n/a</span>';
  const cls = v > 0.05 ? 'up' : v < -0.05 ? 'down' : 'flat';
  return `<span class="${cls}">${v > 0 ? '+' : ''}${v.toFixed(1)}%</span>`;
}
function fmtAge(days) {
  if (days === null) return 'unlisted date';
  if (days >= 730) return `${(days / 365).toFixed(1)} yrs`;
  if (days >= 60) return `${Math.round(days / 30)} mo`;
  return `${days} d`;
}
function fmtMult(x) { return `x${Number(x).toFixed(3)}`; }

metaLine.textContent =
  `Snapshot as of ${R.as_of} (DefiLlama via the sealed competition input) · ${R.counts.protocols} protocols scanned · ` +
  `${R.counts.tokenised} already record a token (${R.counts.yardsticks} carry market caps and serve as yardsticks) · board of ${R.counts.board} · watchlist ${R.counts.watchlist}/${R.counts.watchlist} covered`;

/* ---------------------------------- board view ---------------------------------- */

const state = { q: '', cat: '', chain: '', wl: false, sort: 'rank', dir: 1 };

function parseBoardQuery(hash) {
  const q = new URLSearchParams(hash.includes('?') ? hash.slice(hash.indexOf('?') + 1) : '');
  state.q = q.get('q') ?? '';
  state.cat = q.get('cat') ?? '';
  state.chain = q.get('chain') ?? '';
  state.wl = q.get('wl') === '1';
  state.sort = q.get('sort') ?? 'rank';
}

function categories() { return [...new Set(R.rows.map((r) => r.category ?? 'Uncategorised'))].sort(); }
function chains() { return [...new Set(R.rows.flatMap((r) => r.chains))].sort(); }

function visibleRows() {
  let rows = R.rows.filter((r) =>
    (state.cat === '' || (r.category ?? 'Uncategorised') === state.cat) &&
    (state.chain === '' || r.chains.includes(state.chain)) &&
    (!state.wl || r.watchlist) &&
    (state.q === '' || r.name.toLowerCase().includes(state.q.toLowerCase()) || r.slug.includes(state.q.toLowerCase())),
  );
  const key = state.sort;
  const val = (r) => (key === 'rank' ? r.rank : key === 'implied' ? r.implied_value_usd : key === 'tvl' ? r.tvl_usd : key === 'change' ? (r.change_7d ?? -Infinity) : key === 'age' ? (r.age_days ?? -1) : r.name);
  rows = [...rows].sort((a, b) => {
    const va = val(a), vb = val(b);
    const cmp = typeof va === 'string' ? va.localeCompare(vb) : va - vb;
    return cmp * (key === 'rank' ? 1 : state.dir);
  });
  return rows;
}

function renderBoard() {
  parseBoardQuery(location.hash);
  const rows = visibleRows();
  const head = `
    <section class="stats">
      <div class="stat"><b>${R.counts.board}</b><span>protocols on the board</span></div>
      <div class="stat"><b>${fmtUsd(R.rows[0].implied_value_usd)}</b><span>top implied launch value (${esc(R.rows[0].name)})</span></div>
      <div class="stat"><b>${R.counts.watchlist}/${R.counts.watchlist}</b><span>house watchlist covered</span></div>
      <div class="stat"><b>${fmtMult(R.global_multiple)}</b><span>median market cap / TVL across the yardsticks</span></div>
      <div class="stat"><b>${R.as_of}</b><span>snapshot date — the data never moves</span></div>
    </section>
    <section class="toolbar">
      <label>Search <input type="search" id="f-q" value="${esc(state.q)}" placeholder="name or slug"></label>
      <label>Category <select id="f-cat"><option value="">All</option>${categories().map((c) => `<option ${c === state.cat ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></label>
      <label>Chain <select id="f-chain"><option value="">All</option>${chains().map((c) => `<option ${c === state.chain ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></label>
      <label><input type="checkbox" id="f-wl" ${state.wl ? 'checked' : ''}> Watchlist only</label>
      <label>Sort <select id="f-sort">
        ${[['rank', 'Implied value rank'], ['tvl', 'TVL'], ['change', '7-day change'], ['age', 'Time with no token'], ['name', 'Name']].map(([v, t]) => `<option value="${v}" ${v === state.sort ? 'selected' : ''}>${t}</option>`).join('')}
      </select></label>
      <span class="count">${rows.length} shown</span>
    </section>`;
  const body = rows.length === 0
    ? '<p class="empty">No protocol on the board matches that filter. Loosen it — the radar only ranks what the snapshot holds.</p>'
    : `<table class="board"><thead><tr>
        <th data-k="rank" class="n">#</th><th data-k="name">Protocol</th><th>Category</th><th>Chains</th>
        <th data-k="tvl" class="n">TVL</th><th data-k="change" class="n">7d</th><th data-k="age" class="n">No token for</th>
        <th class="n">Peer multiple</th><th data-k="implied" class="n">Implied value</th></tr></thead>
       <tbody>${rows.map((r) => `
        <tr data-slug="${esc(r.slug)}" class="${r.rank <= 3 ? 'top' : ''}">
          <td class="n rank">${r.rank}</td>
          <td class="pname">${esc(r.name)}${r.watchlist ? '<span class="wl">watchlist</span>' : ''}</td>
          <td class="cat">${esc(r.category ?? 'Uncategorised')}</td>
          <td class="chains">${esc(r.chains.slice(0, 3).join(', '))}${r.chains.length > 3 ? ` +${r.chains.length - 3}` : ''}</td>
          <td class="n num">${fmtUsd(r.tvl_usd)}</td>
          <td class="n">${fmtPct(r.change_7d)}</td>
          <td class="n num">${fmtAge(r.age_days)}</td>
          <td class="n num">${fmtMult(r.peer_multiple)}</td>
          <td class="n implied">${fmtUsd(r.implied_value_usd)}</td>
        </tr>`).join('')}</tbody></table>`;
  app.innerHTML = head + body;

  const apply = () => {
    const q = new URLSearchParams();
    if (state.q) q.set('q', state.q);
    if (state.cat) q.set('cat', state.cat);
    if (state.chain) q.set('chain', state.chain);
    if (state.wl) q.set('wl', '1');
    if (state.sort !== 'rank') q.set('sort', state.sort);
    history.replaceState(null, '', `#/board${q.toString() ? `?${q}` : ''}`);
    renderBoardBodyOnly();
  };
  document.getElementById('f-q').addEventListener('input', (e) => { state.q = e.target.value; apply(); restoreFocus('f-q'); });
  document.getElementById('f-cat').addEventListener('change', (e) => { state.cat = e.target.value; apply(); });
  document.getElementById('f-chain').addEventListener('change', (e) => { state.chain = e.target.value; apply(); });
  document.getElementById('f-wl').addEventListener('change', (e) => { state.wl = e.target.checked; apply(); });
  document.getElementById('f-sort').addEventListener('change', (e) => { state.sort = e.target.value; state.dir = -1; apply(); });
  wireRows();
}

function restoreFocus(id) {
  const el = document.getElementById(id);
  if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); }
}

/** Re-render only the table + count after a filter change, keeping the toolbar (and focus) intact. */
function renderBoardBodyOnly() {
  const rows = visibleRows();
  const count = document.querySelector('.toolbar .count');
  if (count) count.textContent = `${rows.length} shown`;
  const table = document.querySelector('table.board');
  const empty = document.querySelector('.empty');
  const html = rows.length === 0
    ? '<p class="empty">No protocol on the board matches that filter. Loosen it — the radar only ranks what the snapshot holds.</p>'
    : `<table class="board"><thead><tr>
        <th data-k="rank" class="n">#</th><th data-k="name">Protocol</th><th>Category</th><th>Chains</th>
        <th data-k="tvl" class="n">TVL</th><th data-k="change" class="n">7d</th><th data-k="age" class="n">No token for</th>
        <th class="n">Peer multiple</th><th data-k="implied" class="n">Implied value</th></tr></thead>
       <tbody>${rows.map((r) => `
        <tr data-slug="${esc(r.slug)}" class="${r.rank <= 3 ? 'top' : ''}">
          <td class="n rank">${r.rank}</td>
          <td class="pname">${esc(r.name)}${r.watchlist ? '<span class="wl">watchlist</span>' : ''}</td>
          <td class="cat">${esc(r.category ?? 'Uncategorised')}</td>
          <td class="chains">${esc(r.chains.slice(0, 3).join(', '))}${r.chains.length > 3 ? ` +${r.chains.length - 3}` : ''}</td>
          <td class="n num">${fmtUsd(r.tvl_usd)}</td>
          <td class="n">${fmtPct(r.change_7d)}</td>
          <td class="n num">${fmtAge(r.age_days)}</td>
          <td class="n num">${fmtMult(r.peer_multiple)}</td>
          <td class="n implied">${fmtUsd(r.implied_value_usd)}</td>
        </tr>`).join('')}</tbody></table>`;
  if (table) table.outerHTML = html;
  else if (empty) empty.outerHTML = html;
  wireRows();
}

function wireRows() {
  document.querySelectorAll('table.board tbody tr').forEach((tr) =>
    tr.addEventListener('click', () => { location.hash = `#/p/${tr.dataset.slug}`; }));
  document.querySelectorAll('table.board thead th[data-k]').forEach((th) =>
    th.addEventListener('click', () => {
      const k = th.dataset.k;
      if (state.sort === k && k !== 'rank') state.dir *= -1;
      else { state.sort = k; state.dir = -1; }
      renderBoardBodyOnly();
    }));
}

/* ---------------------------------- detail view ---------------------------------- */

function renderDetail(slug) {
  const r = R.rows.find((x) => x.slug === slug);
  if (!r) { app.innerHTML = '<p class="empty">That protocol is not on this board.</p>'; return; }
  const cat = R.categories.find((c) => c.category === (r.category ?? '(uncategorised)'));
  const raw = r.tvl_usd * r.peer_multiple * r.momentum_mult * r.seasoning_mult * r.breadth_mult;
  app.innerHTML = `
    <a class="back" href="#/board">← Back to the board</a>
    <div class="detail-head">
      <h2>${esc(r.name)}</h2>
      <span class="badge">Rank #${r.rank} of ${R.counts.board}</span>
      ${r.watchlist ? '<span class="badge">On the house watchlist</span>' : '<span class="badge">Found below the watchlist floor</span>'}
    </div>
    <div class="chips">
      <span class="chip">${esc(r.category ?? 'Uncategorised')}</span>
      ${r.chains.map((c) => `<span class="chip">${esc(c)}</span>`).join('')}
    </div>
    <section class="kv stats">
      <div class="stat"><b>${fmtUsd(r.implied_value_usd)}</b><span>implied launch value</span></div>
      <div class="stat"><b>${fmtUsd(r.tvl_usd)}</b><span>TVL in the snapshot</span></div>
      <div class="stat"><b>${r.change_7d === null ? 'n/a' : `${r.change_7d > 0 ? '+' : ''}${r.change_7d.toFixed(1)}%`}</b><span>TVL change, 7 days</span></div>
      <div class="stat"><b>${fmtAge(r.age_days)}</b><span>tracked with no token</span></div>
    </section>
    <div class="grid">
      <section class="card">
        <h3>How this value is built</h3>
        <p class="formula">TVL ${fmtUsd(r.tvl_usd)} × peer ${fmtMult(r.peer_multiple)} × momentum ${fmtMult(r.momentum_mult)} × seasoning ${fmtMult(r.seasoning_mult)} × breadth ${fmtMult(r.breadth_mult)} ≈ ${fmtUsd(Math.round(raw))}</p>
        <table class="factors">
          <tr><th>Factor</th><th>What it reads</th><th class="n">Value</th></tr>
          <tr><td>Peer multiple</td><td>median market cap / TVL of tokenised ${esc(r.category ?? 'protocols')} ${cat ? `(${cat.peers} yardstick${cat.peers === 1 ? '' : 's'}, shrunk toward the market median)` : ''}</td><td class="n num">${fmtMult(r.peer_multiple)}</td></tr>
          <tr><td>Momentum</td><td>7-day TVL change of ${r.change_7d === null ? 'not reported — counted as neutral' : `${r.change_7d.toFixed(1)}%`}, saturated so one week cannot dominate</td><td class="n num">${fmtMult(r.momentum_mult)}</td></tr>
          <tr><td>Seasoning</td><td>${r.age_days === null ? 'no listing date in the snapshot — counted as neutral' : `${r.age_days} days tracked with no token, log-scaled`}</td><td class="n num">${fmtMult(r.seasoning_mult)}</td></tr>
          <tr><td>Breadth</td><td>live on ${r.chains.length} chain${r.chains.length === 1 ? '' : 's'} — a wider launch distribution</td><td class="n num">${fmtMult(r.breadth_mult)}</td></tr>
        </table>
        <p>The same four factors, with the same constants, score every row on the board. No name is special-cased. <a href="#/method">The full method</a>.</p>
      </section>
      <section class="card">
        <h3>Farm plan — ${esc(r.name)}</h3>
        <ol class="steps">${r.farm_steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ol>
      </section>
    </div>`;
  window.scrollTo(0, 0);
}

/* ---------------------------------- method view ---------------------------------- */

function renderMethod() {
  app.innerHTML = `
  <div class="method">
    <h2>How the values are built</h2>
    <section class="card">
      <h3>The model, in one paragraph</h3>
      <p>Start from the protocols that already have a token: for each of them the snapshot carries a market cap and a TVL, and their ratio is what the market pays today for one dollar of that kind of protocol's TVL. Take the <b>median ratio per category</b> (ratios first winsorised to [0.02, 8] so one outlier cannot bend a category), then <b>shrink it toward the global median</b> with weight 5, so a category with two yardsticks is mostly the market's overall answer and one with thirty is mostly its own. A pre-token protocol's base value is its own TVL times its category's multiple. Three bounded adjustments follow, each read from the snapshot alone: <b>momentum</b> from the 7-day TVL change (saturating tanh, at most ±35%), <b>seasoning</b> from how long it has run with no token (log-scaled, at most about +26%), and <b>breadth</b> from its chain count (at most +25%). A field the snapshot does not report adjusts by exactly 1 — absent evidence is neutral.</p>
      <p class="formula">implied value = TVL × category peer multiple × momentum × seasoning × breadth</p>
      <p>Global median market cap / TVL across the ${R.counts.yardsticks} tokenised protocols that carry a market cap: <b>${fmtMult(R.global_multiple)}</b>. The board holds ${R.counts.board} of ${R.counts.candidates} rankable pre-token protocols (the rest fall below the board's cut), covers all ${R.counts.watchlist} watchlist protocols, and sets the ${R.counts.tokenised} protocols that record a token aside — they are never ranked, because their launch already happened.</p>
    </section>
    <section class="card">
      <h3>Category yardsticks used on this board</h3>
      <table class="plain"><thead><tr><th>Category</th><th class="n">Tokenised yardsticks</th><th class="n">Median cap / TVL</th><th class="n">Multiple used</th></tr></thead>
      <tbody>${R.categories.map((c) => `<tr><td>${esc(c.category)}</td><td class="n num">${c.peers}</td><td class="n num">${fmtMult(c.median_ratio)}</td><td class="n num">${fmtMult(c.used_multiple)}</td></tr>`).join('')}</tbody></table>
      <p>Thin categories are visible on purpose: a multiple resting on one or two yardsticks is mostly the shrunk market median, and the table says so.</p>
    </section>
    <section class="card">
      <h3>The largest yardsticks (already launched — never ranked)</h3>
      <table class="plain"><thead><tr><th>Protocol</th><th>Category</th><th class="n">TVL</th><th class="n">Market cap</th><th class="n">Cap / TVL</th></tr></thead>
      <tbody>${R.peers.map((p) => `<tr><td>${esc(p.name)}</td><td class="cat">${esc(p.category ?? 'Uncategorised')}</td><td class="n num">${fmtUsd(p.tvl_usd)}</td><td class="n num">${fmtUsd(p.mcap_usd)}</td><td class="n num">${fmtMult(p.ratio)}</td></tr>`).join('')}</tbody></table>
    </section>
    <section class="card">
      <h3>What this board does not claim</h3>
      <p>An implied value is <b>not</b> a forecast that a token will exist, or a price target: it is the value the protocol's own figures would support if a launch were priced the way its tokenised peers are priced today. Protocols are described as <b>recording no token</b> in the snapshot, never as having none — a record can lag a launch. Wrapped, staked and bridged products of tokens that already trade, versioned re-launches and exchange products are excluded from ranking for the same reason the house watchlist excludes them: their token, in substance, already exists. Data: the sealed snapshot, ${esc(R.as_of)}, fetched from DefiLlama's public API by the house; it does not move between runs.</p>
    </section>
  </div>`;
  window.scrollTo(0, 0);
}

/* ---------------------------------- router ---------------------------------- */

function route() {
  const hash = location.hash || '#/board';
  document.querySelectorAll('.views a').forEach((a) => a.classList.toggle('on', hash.startsWith(`#/${a.dataset.nav}`)));
  if (hash.startsWith('#/p/')) renderDetail(decodeURIComponent(hash.slice(4)));
  else if (hash.startsWith('#/method')) renderMethod();
  else renderBoard();
}
window.addEventListener('hashchange', route);
route();
