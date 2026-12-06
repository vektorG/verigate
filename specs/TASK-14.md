# TASK #14 — console visual polish and final presentation

Status: implemented on 2026-12-04.

This task is presentation-only. It does not change verifier, decoder, ENS, or
provenance behaviour. Its goal is to make the recorded result legible within a
short demo while keeping every number and label traceable.

## Scope

- `AttackReel` — an autoplaying replay of the nine recorded attacks. A token
  walks the eight verifier steps, the first failing step turns red with its
  reason code, and the reel advances. Hover, focus, or click pauses it; reduced
  motion never autoplays.
- Live `eth_blockNumber` header polling — the header reads Sepolia block height
  from the public RPC pool every 12 seconds. A failed read marks the value stale
  instead of inventing a number.
- Cross-highlight — hovering a trace row, decoder field, or diff row highlights
  the corresponding step or field across the page through `HighlightProvider`.
- Merged “The two payloads” table — raw and hardened payloads share one row per
  field in `PayloadTable`, so the one-field `minHopPriceX36` difference is read
  left-to-right rather than in two separate panels.
- Hero copy fix — “The payload the chain accepts is not the one you signed.”
  plus a short explanation of the empty per-hop floor field.
- Hero KPI values are printed statically and immediately: `8`, `9/9`, `264`,
  `0`. There is no count-up animation, so screenshots, headless crawlers, and
  judges never see an intermediate value such as `251`.
- Limitations section — testnet only, single-hop redundancy, runtime decoder vs
  CI parity reference, draft ENSIPs, and public-RPC fallback.
- Solo builder — explicit `Solo builder — kolit_vlom (GitHub: vektorG)` credit.

## Visual system

- A single accent colour for action/selection; green only for pass/allow and red
  only for blocked/failure.
- Shared tokens for background, surface, line, primary/secondary/muted text.
- Consistent drafting-grid corners, panel radii, monospace data surfaces, and
  restrained motion.
- Fixed dark-on-dark contrast issues; typography and spacing scale cleanly from
  mobile to desktop.

## Behavioural guarantees

- Static hero KPIs are the final recorded values from first paint; no animation
  frame can show a lower number.
- The attack replay reads the same captured attack verdicts as the attack
  console; it does not synthesise outcomes.
- Header block polling is read-only and never blocks the page.
- Cross-highlight is presentation state only; it never mutates a verdict.
- The merged payload table preserves the exact raw/hardened provenance badges.

## Implementation files

| File | Change |
| --- | --- |
| `ui/src/components/AttackReel.tsx` | Autoplaying nine-attack replay with pause and reduced-motion support. |
| `ui/src/App.tsx` | 12-second `eth_blockNumber` polling and header block state. |
| `ui/src/components/Header.tsx` | Live/stale block display. |
| `ui/src/components/Highlight.tsx` | Cross-highlight provider. |
| `ui/src/lib/highlight.ts` | Step/field highlight matching. |
| `ui/src/components/PayloadTable.tsx` | Merged “The two payloads” table. |
| `ui/src/components/Guardrail.tsx` | Hero copy, static KPIs, trace/diff/attack integration. |
| `ui/src/components/Evidence.tsx` | Evidence presentation polish. |
| `ui/src/components/Fleet.tsx` | Fleet presentation polish. |
| `ui/src/components/BelowFold.tsx` | Limitations and solo-builder footer. |
| `ui/src/index.css`, `ui/tailwind.config.js` | Design tokens, contrast, and motion rules. |

## Related commits

- `232c04b` — design tokens and dark-on-dark contrast.
- `cfc89fd` — console hierarchy, spacing, and data surfaces.
- `aa38c35` — live guardrail widget and single-accent pipeline.
- `0908a47` — drafting grid, live calldata inspector, tamper diff.
- `55b1eb2` — final pre-video copy, limitations, solo builder, trace fix.
- `a69f52f` — attack reel, live block polling, cross-highlight, layout polish.
- Final pre-submit follow-up — hero KPIs rendered statically (no CountUp).

## Acceptance

- [x] Hero KPI values render `8`, `9/9`, `264`, `0` immediately and statically.
- [x] `AttackReel` replays all nine recorded attacks and pauses on hover/focus.
- [x] Header block height polls live every 12 seconds and marks stale on failure.
- [x] Cross-highlight links trace, decoder, and diff rows.
- [x] Raw and hardened payloads share one merged table.
- [x] Hero copy explains the empty per-hop field.
- [x] Limitations and solo-builder credit are present.
- [x] No verifier, decoder, ENS, or provenance behaviour changed.
