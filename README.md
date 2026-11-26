# Token Launch Radar — peer-multiple edition

[![token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/finobug/token-radar-entry/rank.svg)](https://make.fun/bounty/token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/finobug/token-radar-entry/reward.svg)](https://make.fun/bounty/token-radar-01)

An entry for make.fun's [token-radar-01](https://make.fun/bounty/token-radar-01) bounty, "Build the best token launch radar".

It reads the sealed DefiLlama snapshot of every protocol, sets aside the ones that already record a token, and ranks the rest — the pre-token protocols — by what a token launch would be worth, each with a concrete plan for farming it. The result is a static web dashboard: a sortable, filterable board, a detail view for every protocol on it, and a method view that shows its working.

## The model

One formula scores every row; no protocol name is ever special-cased.

1. **Yardsticks.** For each tokenised protocol the snapshot carries a market cap and a TVL. Their ratio is what the market pays today for one dollar of that kind of protocol's TVL. Per category the model takes the median ratio (winsorised to [0.02, 8]) and shrinks it toward the global median with weight 5, so thin categories lean on the market's overall answer.
2. **Base value.** A pre-token protocol's base is its own TVL × its category's multiple.
3. **Adjustments**, each bounded and read from the snapshot alone: momentum from the 7-day TVL change (saturating, ±35% at most), seasoning from how long the protocol has run with no token (log-scaled, about +26% at most), and breadth from its chain count (+25% at most). A field the snapshot does not report adjusts by exactly 1: absent evidence is neutral.

`implied value = TVL × category peer multiple × momentum × seasoning × breadth`

An implied value is not a forecast that a token will exist. It is the value the protocol's own figures would support if a launch were priced the way its tokenised peers are priced today. Protocols are described as *recording* no token in the snapshot, never as having none.

Wrapped, staked and bridged products of tokens that already trade, versioned re-launches and exchange products are excluded from the ranking, for the same reason the house watchlist excludes them: their token, in substance, already exists.

## Run it

Needs Node.js 22.18 or later; standard library only, nothing to install.

```
mkdir -p out
MAKEFUN_OUTPUT_DIR=out node main.ts --input <path-to-snapshot.json>
```

Writes `out/board.json` (the ranked board), `out/data.js` (the dashboard's data), `out/dashboard/` and `out/screenshots/` (copied from this repository) and `out/dossier.json` (built with `vendor/makefun-board.ts`). Open `out/dashboard/index.html` in a browser to read the radar. Two runs write the same bytes.

## Layout

- `main.ts` — the program: snapshot in, board + dashboard + dossier out.
- `lib/model.ts` — the peer-multiple model, the farm-plan generator and the local gate checks.
- `vendor/makefun-board.ts` — the kit's dossier library, vendored unchanged.
- `dashboard/` — the static page (index.html, app.css, app.js); renders with no network.
- `screenshots/` — the board, a protocol's detail view and a filtered view, rendered from this dashboard.

MIT licensed; see LICENSE.
