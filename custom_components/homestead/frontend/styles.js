// The panel's CSS (and the one of the printed season report).

const { ZONE_COLOR } = await import(`./core.js${new URL(import.meta.url).search}`);

export const STYLE = `
  :host { display: block; height: 100%; background: var(--primary-background-color); color: var(--primary-text-color); }
  /* HA gives custom panels no definite height: size on the viewport instead of 100%, without the room HA leaves
     around the panel for the phone's own bars (--safe-area-inset-*): with it the menu went below the screen. */
  .layout { --hs-bars: calc(var(--safe-area-inset-top, 0px) + var(--safe-area-inset-bottom, 0px));
    display: flex; flex-direction: column; height: calc(100vh - var(--hs-bars)); height: calc(100dvh - var(--hs-bars)); }
  header { display: flex; align-items: center; gap: 8px; height: var(--header-height, 56px); padding: 0 12px;
    background: var(--app-header-background-color, var(--primary-color)); color: var(--app-header-text-color, #fff);
    box-sizing: border-box; flex: none; }
  header h1 { font-size: 20px; font-weight: 400; margin: 0; flex: 1; }
  .body { flex: 1; display: flex; min-height: 0; }
  .side { display: contents; }
  .topbar { display: none; }
  .side-toggle { display: none; }
  .left-col { flex: 1; min-width: 0; display: flex; flex-direction: column; }
  .map { flex: 1; min-width: 0; position: relative; }
  .plan-mini[hidden] { display: none; }
  /* A tapped zone is marked by its own border: no black box of the browser around it. */
  .map path.leaflet-interactive:focus { outline: none; }
  .map.placing .leaflet-container { cursor: crosshair; }
  aside { width: 440px; max-width: 45%; flex: none; overflow-y: auto; border-left: 1px solid var(--divider-color);
    background: var(--card-background-color); box-sizing: border-box; padding: 12px; }
  .narrow .body { flex-direction: column; }
  .narrow .left-col { flex: 0 0 33%; min-height: 0; }
  .narrow .map { flex: 1; min-height: 0; }
  .narrow aside { width: auto; max-width: none; height: auto; flex: 1; border-left: none; border-top: 1px solid var(--divider-color); }
  .wide-tab .map, .wide-tab .left-col { display: none !important; }
  .wide-tab aside { width: auto; max-width: none; flex: 1; border: none; padding: 12px max(12px, calc((100% - 1100px) / 2)); }
  .map-toggle { background: none; border: none; color: inherit; font-size: 20px; padding: 4px 8px; }
  .event.start { opacity: .85; }
  .banner { position: absolute; z-index: 1000; top: 10px; left: 50%; transform: translateX(-50%);
    background: var(--primary-color); color: var(--text-primary-color, #fff); padding: 8px 12px; border-radius: 8px;
    display: flex; gap: 8px; align-items: center; flex-wrap: wrap; justify-content: center;
    box-shadow: 0 2px 6px rgba(0,0,0,.3); width: max-content; max-width: 90%; }
  button { font: inherit; cursor: pointer; border-radius: 6px; padding: 6px 12px; border: 1px solid var(--divider-color);
    background: var(--card-background-color); color: var(--primary-text-color); }
  button:disabled { opacity: .5; cursor: default; }
  button.primary { background: var(--primary-color); color: var(--text-primary-color, #fff); border-color: transparent; }
  button.danger { color: var(--error-color, #db4437); }
  .banner button { background: transparent; color: inherit; border-color: currentColor; }
  .tabs-bar { display: flex; gap: 2px; padding: 0 12px; flex: none; overflow-x: auto; scrollbar-width: none;
    background: var(--card-background-color); border-bottom: 1px solid var(--divider-color); }
  .tabs-bar button { border: none; border-bottom: 3px solid transparent; border-radius: 0; background: none; flex: none;
    padding: 11px 14px 8px; font-size: 15px; color: var(--secondary-text-color); }
  .tabs-bar button.active { border-bottom-color: var(--homestead-accent, #3a7d44); color: var(--homestead-accent, #3a7d44); font-weight: 700; }
  .tab-icon { margin-right: 6px; }
  /* Phone: the menu at the bottom, icons over labels, clear of the gesture bar (an older HA leaves no room for it). */
  .narrow .tabs-bar { order: 3; display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 0; padding: 0 0 max(0px, env(safe-area-inset-bottom, 0px) - var(--safe-area-inset-bottom, 0px));
    border-bottom: none; border-top: 1px solid var(--divider-color); overflow: hidden; }
  .narrow .tabs-bar button { display: flex; flex-direction: column; align-items: center; gap: 1px; padding: 6px 0 7px; font-size: 12px;
    border-bottom: none; border-top: 3px solid transparent; min-height: 56px; justify-content: center; }
  .narrow .tabs-bar button.active { border-top-color: var(--homestead-accent, #3a7d44); }
  .narrow .tab-icon { margin: 0; font-size: 20px; line-height: 1.1; }
  .narrow.typing .tabs-bar { display: none; }
  /* Shortcuts (pinned zones, modules): one row under the header, the same in every tab. */
  .chips-bar { display: flex; gap: 6px; align-items: center; padding: 6px 12px; overflow-x: auto; scrollbar-width: none; flex: none;
    background: var(--secondary-background-color, #f2f2ee); border-bottom: 1px solid var(--divider-color); }
  .chips-bar[hidden] { display: none; }
  .chips-label { font-size: 12px; font-weight: 600; color: var(--secondary-text-color); flex: none; }
  .chip-short { flex: none; display: flex; align-items: center; gap: 6px; min-height: 34px; padding: 0 12px; border-radius: 999px; font-weight: 600; }
  .chip-short.active { background: var(--homestead-accent, #3a7d44); color: #fff; border-color: transparent; }
  .chip-short.add { border-style: dashed; min-width: 34px; padding: 0; justify-content: center; font-size: 18px; }
  .narrow .chips-label { display: none; }
  .narrow.typing .chips-bar { display: none; }
  /* Home of a pinned zone: the map beside it on a computer, two columns. */
  .home-tab .left-col { flex: 0 0 440px; }
  .home-tab aside { width: auto; max-width: none; flex: 1; }
  .home-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-bottom: 8px; }
  .home-head h2 { margin: 0; flex: 1; min-width: 0; }
  .home-head .sub { flex-basis: 100%; }
  .home-actions { display: grid; grid-template-columns: repeat(auto-fit, minmax(110px, 1fr)); gap: 8px; margin-bottom: 12px; }
  .home-actions button { min-height: 48px; font-weight: 600; }
  .home-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; align-items: start; }
  .narrow .home-grid { grid-template-columns: minmax(0, 1fr); }
  .home-card { border: 1px solid var(--divider-color); border-radius: 12px; padding: 10px 12px; min-width: 0; }
  .home-card.span { grid-column: 1 / -1; }
  .storm-ask { margin-bottom: 12px; border-left: 4px solid var(--homestead-accent, #3a7d44); }
  .storm-ask .actions button { min-height: 44px; }
  .storm-card { margin-bottom: 12px; }
  .storm-head { display: grid; gap: 2px; margin: 10px 0 12px; padding: 12px 14px; border-radius: 12px; background: var(--homestead-accent, #3a7d44); color: #fff; }
  .storm-head strong { font-size: 19px; }
  .storm-hail { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
  .storm-hail button { min-height: 48px; }
  .storm-hail button.active { background: var(--homestead-accent, #3a7d44); border-color: var(--homestead-accent, #3a7d44); color: #fff; }
  .storm-row { display: flex; align-items: center; gap: 4px; border-bottom: 1px solid var(--divider-color); }
  .storm-row:last-child { border-bottom: none; }
  .storm-toggle { flex: none; width: 36px; min-height: 48px; padding: 0; border: none; background: none; color: inherit; font-size: 18px; }
  .storm-item { flex: 1; min-width: 0; min-height: 50px; display: flex; align-items: center; gap: 10px; padding: 4px 0; border: none; background: none; color: inherit; font: inherit; text-align: left; cursor: pointer; }
  .storm-item .main { flex: 1; min-width: 0; display: grid; overflow-wrap: anywhere; }
  .storm-level { flex: none; min-width: 64px; padding: 5px 10px; border-radius: 15px; font-size: 14px; font-weight: 500; text-align: center; background: var(--secondary-background-color); }
  .storm-level.light { background: color-mix(in srgb, var(--warning-color, #ffa600) 45%, var(--card-background-color, #fff)); }
  .storm-level.heavy { background: var(--error-color, #b3261e); color: #fff; }
  .storm-photo { flex: none; min-width: 48px; min-height: 44px; padding: 0 8px; }
  .storm-hurt { font-weight: 600; }
  .storm-hurt.heavy { color: var(--error-color, #b3261e); }
  .home-card h3 { margin: 0 0 6px; }
  .week-nav { display: flex; align-items: center; gap: 8px; text-align: center; margin-left: auto; }
  .week-nav > div { min-width: 130px; }
  .narrow .week-nav { width: 100%; justify-content: space-between; }
  .week-arrow { min-width: 44px; min-height: 44px; font-size: 20px; }
  .week-cards { columns: 1; margin-top: 10px; }
  .layout:not(.narrow) .week-cards { columns: 2 380px; column-gap: 16px; }
  .week-card { break-inside: avoid; margin: 0 0 12px; display: flex; flex-direction: column; gap: 8px; }
  .week-head, .week-ends { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
  .home-card .week-head h3 { margin: 0; }
  .week-item + .week-item { border-top: 1px solid var(--divider-color); }
  .week-row { display: flex; align-items: center; gap: 10px; width: 100%; min-height: 48px; padding: 4px 0; border: none; background: none; color: inherit; font: inherit; text-align: left; cursor: pointer; }
  .week-row .main { flex: 1; min-width: 0; display: grid; }
  .week-row .sub { white-space: normal; }
  .week-icon { width: 26px; font-size: 20px; text-align: center; flex: none; }
  .week-item .week-actions, .week-item .plan-actions { flex-wrap: wrap; justify-content: flex-start; margin: 0 0 8px 36px; }
  .week-item .week-actions > *, .week-item .plan-actions > * { flex: 0 1 auto; min-height: 44px; }
  .week-chart, .week-eggs { display: flex; }
  .week-day { flex: 1; min-width: 0; display: flex; flex-direction: column; align-items: center; gap: 3px; padding: 0; border: none; background: none; color: inherit; font: inherit; cursor: pointer; }
  .week-day:disabled { cursor: default; opacity: 0.6; }
  .week-day b, .week-eggs b { font-size: 12px; }
  .week-temp { position: relative; width: 100%; height: 120px; }
  .week-temp i, .week-temp b { position: absolute; left: 50%; transform: translateX(-50%); }
  .week-temp i { width: 14px; border-radius: 4px; background: var(--deep-orange-color, #ff6f22); }
  .week-rain { width: 100%; height: 52px; display: flex; flex-direction: column; justify-content: flex-end; align-items: center; border-bottom: 1px solid var(--divider-color); }
  .week-rain i { width: 14px; border-radius: 4px 4px 0 0; background: var(--info-color, #039be5); }
  .week-wrong { color: var(--error-color, #c62828); font-weight: 700; }
  .week-legend { display: flex; flex-wrap: wrap; gap: 4px 14px; white-space: normal; }
  .week-legend i { display: inline-block; width: 10px; height: 10px; border-radius: 3px; margin-right: 4px; }
  .week-legend .temp { background: var(--deep-orange-color, #ff6f22); }
  .week-legend .rain { background: var(--info-color, #039be5); }
  .week-total { display: flex; align-items: baseline; flex-wrap: wrap; gap: 4px 10px; }
  .week-total strong { font-size: 28px; }
  .week-bar { display: flex; align-items: center; gap: 10px; width: 100%; min-height: 44px; padding: 0; border: none; background: none; color: inherit; font: inherit; text-align: left; cursor: pointer; }
  .week-bar-name { width: 38%; flex: none; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .week-bar-line { flex: 1; min-width: 0; display: flex; align-items: center; gap: 8px; }
  .week-bar-line i { height: 14px; min-width: 2px; border-radius: 0 4px 4px 0; background: var(--homestead-accent, #43a047); }
  .week-bar-line b { font-size: 13px; white-space: nowrap; }
  .week-eggs { border-bottom: 1px solid var(--divider-color); }
  .week-eggs span { flex: 1; height: 74px; display: flex; flex-direction: column; justify-content: flex-end; align-items: center; gap: 3px; }
  .week-eggs i { width: 16px; border-radius: 4px 4px 0 0; background: var(--homestead-accent, #43a047); opacity: 0.4; }
  .week-eggs i.now { opacity: 1; }
  .home-bed { display: flex; gap: 10px; justify-content: space-between; border-top: 1px solid var(--divider-color); padding: 6px 0; }
  .home-bed .plants { display: flex; flex-wrap: wrap; gap: 4px; justify-content: flex-end; }
  .home-bed .plants button { padding: 2px 8px; }
  .home-zone { width: 100%; text-align: left; display: flex; gap: 10px; align-items: center; min-height: 52px; margin-bottom: 8px; }
  .module-row, .short-row { display: flex; align-items: center; gap: 8px; min-height: 48px; border-top: 1px solid var(--divider-color); }
  .module-row input { width: 22px; height: 22px; flex: none; }
  .module-row .main, .short-row .main { flex: 1; display: grid; min-width: 0; }
  .short-row button { min-width: 40px; min-height: 40px; padding: 0; }
  .back { border: none; background: none; color: var(--primary-color); padding: 4px 0; margin-bottom: 6px; font-size: 15px; }
  .map-switch { margin-bottom: 10px; }
  .repeat-card { display: grid; gap: 2px; width: 100%; text-align: left; border: 2px solid #26a69a; background: rgba(38, 166, 154, .08);
    border-radius: 12px; padding: 10px 12px; margin: 8px 0; }
  .repeat-card .sub { white-space: normal; }
  .repeat-box { border: 2px solid #26a69a; border-radius: 12px; padding: 10px 12px; margin: 8px 0; display: grid; gap: 6px; }
  .repeat-row { display: flex; align-items: center; gap: 10px; min-height: 44px; border-bottom: 1px solid var(--divider-color); }
  .repeat-row input { width: 22px; height: 22px; flex: none; }
  .repeat-name { flex: 1; display: grid; }
  .care { border: 1px solid var(--divider-color); border-radius: 10px; padding: 6px 10px; display: grid; gap: 6px; }
  .care legend { font-weight: 700; padding: 0 4px; }
  .po-grid { display: grid; grid-template-columns: minmax(0, 1fr) 48px 48px; gap: 4px 6px; align-items: center; text-align: center; }
  .po-grid > span:nth-child(3n + 1) { text-align: left; }
  .sub.ok { color: #1f5e24; }
  .chill-line { display: flex; flex-direction: column; gap: 4px; margin: 6px 0; }
  .chill-bar { height: 8px; border-radius: 4px; background: var(--secondary-background-color, #eef0ec); overflow: hidden; }
  .chill-bar i { display: block; height: 8px; background: #3f7fbf; }
  .pest-row { display: flex; gap: 10px; align-items: flex-start; padding: 4px 0; border-bottom: 1px solid var(--divider-color); }
  .pest-row .main { flex: 1; display: flex; flex-direction: column; }
  .worked { font-weight: 700; font-size: 12px; } .worked.yes { color: #1f5e24; } .worked.partly { color: #8a5a00; } .worked.no { color: #8f2b17; }
  .judge { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; }
  .rot-grid { display: grid; gap: 4px; align-items: center; font-size: 13px; }
  .rot-cell { border-radius: 6px; padding: 4px; text-align: center; background: #f4f5f2; }
  .rot-cell.next { font-weight: 700; outline: 2px dashed var(--homestead-accent, #3a7d44); }
  .report { display: flex; flex-direction: column; gap: 8px; margin-top: 8px; }
  .report-tiles { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
  .report-tile { border: 1px solid var(--divider-color); border-radius: 8px; padding: 8px; display: flex; flex-direction: column; }
  .report-tile strong { font-size: 18px; }
  .report-cols { display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: 12px; }
  .report-line { display: flex; justify-content: space-between; gap: 8px; border-bottom: 1px solid var(--divider-color); }
  .today-box { border: 1px solid var(--divider-color); border-radius: 12px; padding: 10px 12px; margin: 8px 0; display: flex; flex-direction: column; gap: 8px; }
  .today-box h3 { margin: 0; }
  .today-group { display: flex; flex-direction: column; gap: 2px; }
  .today-row { display: flex; align-items: center; gap: 8px; min-height: 40px; background: none; border: none; border-bottom: 1px solid var(--divider-color); border-radius: 0; text-align: left; padding: 4px 0; color: inherit; font: inherit; }
  .today-row .main { flex: 1; }
  .water-chip { border-radius: 12px; padding: 2px 10px; font-size: 12px; font-weight: 700; white-space: nowrap; background: #e7f2e8; color: #1f4d26; }
  .water-chip.water { background: #e3eefb; color: #1f4f8a; }
  .water-chip.soon { background: #fff1dc; color: #7a4a00; }
  .water-tiles { display: grid; grid-template-columns: repeat(auto-fit, minmax(74px, 1fr)); gap: 6px; }
  .water-box { grid-template-columns: minmax(0, 1fr); } .water-box .sub { white-space: normal; }
  .water-suggestion { display: flex; flex-direction: column; align-items: flex-start; gap: 6px; padding: 10px 12px; border-radius: 8px; background: var(--secondary-background-color); }
  .water-suggestion button { min-height: 44px; }
  .water-tiles > div { display: flex; flex-direction: column; padding: 6px 8px; border-radius: 8px; background: var(--secondary-background-color, #f4f5f2); }
  .water-bars { display: flex; align-items: flex-end; gap: 2px; height: 80px; border-bottom: 1px solid var(--divider-color); }
  .water-day { flex: 1; display: flex; gap: 1px; align-items: flex-end; height: 100%; }
  .water-day.future { opacity: .45; }
  .water-day i { flex: 1; border-radius: 2px 2px 0 0; min-height: 1px; }
  .water-day i.rain { background: #3f7fbf; }
  .water-day i.et { background: #e08a2c; }
  .plan-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
  .plan-wrap { position: relative; border: 1px solid var(--divider-color); border-radius: 12px; overflow: hidden; background: #fbfbf8; margin: 8px 0; }
  .plan-north { position: absolute; top: 8px; right: 8px; display: inline-flex; flex-direction: column; align-items: center; font-size: 12px; font-weight: 700; line-height: 1.1; color: #2e5a1e; pointer-events: none; width: 1.6em; text-align: center; }
  .plan-plant.faded { opacity: 0.2; }
  .photo-order { align-items: center; flex-wrap: wrap; gap: 6px; margin: 4px 0; }
  .photo-order button.on { border-color: var(--primary-color); font-weight: 600; }
  .order-buttons { display: inline-flex; gap: 4px; }
  .order-buttons button { min-width: 36px; min-height: 36px; }
  .growth-line { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin: 8px 0; }
  .growth-bar { flex: 1; min-width: 80px; height: 8px; border-radius: 4px; background: var(--divider-color); overflow: hidden; }
  .growth-bar i { display: block; height: 100%; background: #3a7d44; }
  .growth-line .row { flex-basis: 100%; }
  .plan-legend { display: grid; gap: 4px; margin: 6px 0; }
  .plan-legend-row { display: flex; align-items: center; gap: 8px; min-height: 40px; text-align: left; background: none; border: 1px solid var(--divider-color); border-radius: 10px; padding: 2px 8px; color: inherit; font: inherit; }
  .plan-legend-row.on { border-color: var(--primary-color); background: rgba(3, 169, 244, 0.08); }
  .plan-legend-row .main { flex: 1; }
  .plan-swatch { display: inline-flex; align-items: center; justify-content: center; width: 30px; height: 30px; border-radius: 50%; border: 3px solid; background: #fff; flex: none; }
  .plan-zoom button.on { border-color: var(--primary-color); }
  .plan-dot.new { stroke: #c77700; stroke-width: 3; stroke-dasharray: 4 3; vector-effect: non-scaling-stroke; }
  .plan-draw-pt { fill: #fff; stroke: #c77700; stroke-width: 2; vector-effect: non-scaling-stroke; }
  svg.plan { display: block; width: 100%; height: min(62vh, 560px); touch-action: none; user-select: none; }
  svg.plan.placing { cursor: crosshair; }
  .plan-grid { fill: none; stroke: #e6e9e2; stroke-width: 1; vector-effect: non-scaling-stroke; }
  .plan-grid.major { stroke: #cfd5c8; }
  .plan-zone { fill: rgba(122, 163, 90, .12); stroke: #3a7d44; stroke-width: 2.5; vector-effect: non-scaling-stroke; }
  .plan-bed { fill: rgba(122, 163, 90, .22); stroke: #7aa35a; stroke-width: 1.5; stroke-dasharray: 5 4; vector-effect: non-scaling-stroke; }
  .plan-bed.new { fill: rgba(255, 166, 0, .18); stroke: #c77700; }
  .plan-side, .plan-label { fill: #1f2420; font-weight: 700; paint-order: stroke; stroke: #fbfbf8; stroke-width: 3px; vector-effect: non-scaling-stroke; }
  .plan-plant { cursor: grab; }
  .plan-dot { fill: #fff; stroke: #3a7d44; stroke-width: 3; vector-effect: non-scaling-stroke; }
  .plan-plant.selected .plan-dot { stroke: #f9a825 !important; stroke-width: 5; }
  .plan-reach { fill: rgba(58, 125, 68, .07); stroke: #3a7d44; stroke-opacity: .45; stroke-dasharray: 3 3; vector-effect: non-scaling-stroke; }
  .plan-row { stroke: #6a8f2a; stroke-width: 5; stroke-linecap: round; vector-effect: non-scaling-stroke; }
  .plan-bad { stroke: #c0392b; stroke-width: 2; stroke-dasharray: 5 3; vector-effect: non-scaling-stroke; }
  .plan-bad-text { fill: #8f2b17; font-weight: 700; paint-order: stroke; stroke: #fff; stroke-width: 3px; vector-effect: non-scaling-stroke; }
  .plan-measure { stroke: #5b6358; stroke-width: 1.5; stroke-dasharray: 3 2; vector-effect: non-scaling-stroke; }
  .plan-zoom { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; }
  .plan-zoom button { min-width: 44px; min-height: 40px; }
  .plan-bar { display: flex; flex-direction: column; gap: 8px; margin-top: 8px; }
  .plan-tools { display: flex; gap: 6px; flex-wrap: wrap; }
  .plan-tools button { flex: 1 1 100px; min-height: 44px; }
  .plan-info { display: flex; flex-direction: column; gap: 2px; padding: 8px; border: 1px solid var(--divider-color); border-radius: 10px; }
  .plan-sides { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px; }
  .seg { display: flex; border: 1px solid var(--divider-color); border-radius: 10px; overflow: hidden; }
  .seg button { flex: 1; border: none; border-radius: 0; min-height: 40px; }
  .seg button.on { background: var(--homestead-accent, #3a7d44); color: #fff; font-weight: 700; }
  .sow-button { flex: none; border-radius: 20px; font-weight: 700; align-self: center; }
  .seed-filters input[type=search] { flex: 1 1 140px; min-width: 0; }
  .bulk-bar { position: sticky; top: 0; z-index: 2; display: flex; flex-wrap: wrap; gap: 6px; align-items: center; padding: 8px; margin: 6px 0; border-radius: 10px; background: var(--secondary-background-color, #eef0ec); }
  .bulk-bar .check { margin-right: auto; }
  .bulk-form { margin: 0 0 8px; padding: 8px; border: 1px solid var(--divider-color, #dfe3dc); border-radius: 10px; }
  li input.pick { width: 22px; height: 22px; flex: none; align-self: center; }
  .nursery { display: grid; gap: 8px; margin: 12px 0; }
  .batch { border: 2px solid var(--divider-color); border-radius: 12px; padding: 8px 10px; display: grid; gap: 6px; }
  .batch.late { border-color: #e69100; background: rgba(230, 145, 0, .07); }
  .batch.ready { border-color: #2f7d32; background: rgba(47, 125, 50, .07); }
  .batch-head { display: flex; gap: 8px; align-items: center; }
  .batch-head .main { flex: 1; display: grid; min-width: 0; }
  .batch .sub { white-space: normal; }
  .batch-state { font-size: 13px; font-weight: 700; text-align: right; }
  .batch.late .batch-state { color: #8a4b00; }
  .batch.ready .batch-state { color: #1f5e24; }
  .batch-bar { position: relative; height: 10px; border-radius: 5px; background: var(--secondary-background-color, #e6e9e1); }
  .batch-bar i { position: absolute; top: 0; bottom: 0; border-radius: 5px; background: #b9d7b4; }
  .batch-bar b { position: absolute; top: -3px; width: 4px; height: 16px; border-radius: 2px; background: var(--primary-text-color); }
  .batch .row button { flex: 1; border-radius: 20px; font-weight: 700; min-height: 40px; }
  .stepper { display: flex; align-items: center; gap: 8px; }
  .stepper button { width: 44px; height: 44px; border-radius: 22px; font-size: 22px; padding: 0; flex: none; }
  .stepper input { flex: 1; text-align: center; font-size: 20px; font-weight: 700; min-width: 0; }
  .expect { font-size: 14px; background: rgba(58, 125, 68, .1); border-radius: 10px; padding: 8px 12px; display: grid; gap: 2px; }
  .zone-tap { display: grid; gap: 10px; }
  .zone-tap .big { min-height: 52px; font-size: 17px; font-weight: 700; border-radius: 12px; background: #2f7d32; color: #fff; border-color: transparent; }
  .zone-tap .outline { min-height: 46px; font-weight: 700; border-radius: 12px; border: 2px solid #2f7d32; color: #1f5e24; }
  .show-gone { display: flex; align-items: center; gap: 8px; margin: 6px 0; font-size: 14px; color: var(--secondary-text-color); }
  .more-list { display: grid; border: 1px solid var(--divider-color); border-radius: 12px; overflow: hidden; margin-bottom: 12px; }
  .more-item { display: flex; align-items: center; gap: 12px; text-align: left; border: none; border-bottom: 1px solid var(--divider-color);
    border-radius: 0; background: var(--card-background-color); min-height: 60px; padding: 6px 14px; font-size: 18px; color: var(--secondary-text-color); }
  .more-item:last-child { border-bottom: none; }
  .more-icon { font-size: 24px; width: 32px; text-align: center; }
  .more-text { flex: 1; display: grid; font-size: 15px; color: var(--primary-text-color); }
  .more-text .sub { white-space: normal; }
  .sub.warn { color: var(--error-color, #db4437); }
  .link-plain { border: none; background: none; padding: 0; text-align: left; color: inherit; }
  .reset-box { margin-top: 16px; border: 1px solid #e3b5ab; background: rgba(179, 38, 30, .06); border-radius: 12px; padding: 10px 12px; display: grid; gap: 8px; }
  .reset-box h3 { margin: 0; color: #8f2b17; }
  .reset-box label { display: grid; gap: 4px; }
  .danger-fill { background: #a02a14; color: #fff; border-color: transparent; font-weight: 700; }
  .tabs { display: flex; gap: 4px; margin-bottom: 12px; border-bottom: 1px solid var(--divider-color); }
  .tabs { overflow-x: auto; scrollbar-width: none; }
  .tabs button { border: none; border-bottom: 2px solid transparent; border-radius: 0; background: none; flex: 1 0 auto;
    padding: 6px 8px; font-size: 14px; }
  .tabs button.active { border-bottom-color: var(--primary-color); color: var(--primary-color); font-weight: 500; }
  .actions { display: flex; gap: 8px; flex-wrap: wrap; }
  ul { list-style: none; padding: 0; margin: 12px 0 0; }
  li { padding: 8px; border-radius: 6px; cursor: pointer; display: flex; gap: 8px; align-items: center; }
  li:hover, li.selected { background: var(--secondary-background-color); }
  li .dot { width: 10px; height: 10px; border-radius: 50%; flex: none; }
  li .swatch { width: 12px; height: 12px; border-radius: 2px; flex: none; border: 2px solid ${ZONE_COLOR}; }
  li .main { flex: 1; min-width: 0; }
  .sub { font-size: 12px; color: var(--secondary-text-color); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .warn { color: var(--warning-color, #ffa600); }
  form { display: grid; gap: 10px; }
  h2 { margin: 0; font-size: 18px; font-weight: 500; }
  label { display: grid; gap: 4px; font-size: 13px; color: var(--secondary-text-color); }
  input, select, textarea { font: inherit; padding: 6px 8px; border-radius: 6px; border: 1px solid var(--divider-color);
    background: var(--primary-background-color); color: var(--primary-text-color); min-width: 0; }
  .row { display: flex; gap: 8px; flex-wrap: wrap; }
  .row > * { flex: 1; }
  .hint, .error, .info { font-size: 13px; margin: 0 0 8px; }
  .hint { color: var(--secondary-text-color); }
  .error { color: var(--error-color, #db4437); }
  .info { color: var(--success-color, #43a047); }
  .species { position: relative; }
  .suggest { position: absolute; z-index: 10; left: 0; right: 0; top: 100%; margin-top: 2px; max-height: 260px;
    overflow-y: auto; background: var(--card-background-color); border: 1px solid var(--divider-color);
    border-radius: 6px; box-shadow: 0 4px 10px rgba(0,0,0,.25); }
  .suggest button { display: block; width: 100%; text-align: left; border: none; border-radius: 0; padding: 6px 10px; }
  .suggest button:hover, .suggest button:focus { background: var(--secondary-background-color); }
  .suggest .msg { padding: 8px 10px; font-size: 13px; color: var(--secondary-text-color); }
  .taxon { display: flex; gap: 8px; align-items: center; font-size: 13px; color: var(--secondary-text-color); }
  .taxon button { padding: 0 8px; font-size: 12px; }
  .dates { display: grid; gap: 10px; }
  .dates [hidden] { display: none; }
  form + .taxon { margin-top: 16px; }
  .stars { display: flex; gap: 4px; }
  .star { font-size: 26px; line-height: 1; padding: 0 4px; border: none; background: none; color: var(--disabled-text-color, #bbb); }
  .star.on, .stars-read { color: #ffb300; }
  .review { display: grid; gap: 10px; }
  .weather { color: var(--secondary-text-color); }
  .seasons { margin-top: 16px; display: grid; gap: 8px; }
  .care-notes { margin-top: 12px; }
  details.why { margin-top: 4px; } details.why summary { cursor: pointer; color: var(--secondary-text-color); font-size: 13px; } details.why[open] { display: grid; gap: 2px; }
  .shelter-heated { display: grid; gap: 8px; } .shelter-heated[hidden] { display: none; }
  .sensor-field { display: grid; gap: 4px; }
  .sensor-label { font-size: 13px; color: var(--secondary-text-color); }
  .sensor-pick { display: grid; gap: 2px; max-height: 180px; overflow-y: auto; border: 1px solid var(--divider-color); border-radius: 8px; padding: 4px 8px; }
  .sensor-option { display: flex; align-items: center; gap: 8px; min-height: 36px; font-size: 14px; }
  .sensor-option input { width: 20px; height: 20px; flex: none; }
  .care-notes summary { cursor: pointer; color: var(--secondary-text-color); font-size: 14px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .care-notes[open] { display: grid; gap: 8px; }
  .care-notes textarea { width: 100%; box-sizing: border-box; font: inherit; }
  .season { padding: 8px 10px; border-radius: 6px; border: 1px solid var(--divider-color); display: grid; gap: 3px; }
  .season.current { border-color: var(--primary-color); }
  .season-head { display: flex; gap: 8px; align-items: baseline; flex-wrap: wrap; }
  .review-ask { border-color: #ffb300; text-align: left; }
  .todo { display: grid; gap: 4px; margin: 12px 0; }
  .task { display: flex; gap: 6px; align-items: stretch; }
  .list-task { border: 1px solid var(--divider-color); border-radius: 12px; padding: 8px 10px; margin: 6px 0; display: grid; gap: 4px; }
  .list-task.late .sub { color: var(--error-color, #db4437); }
  .list-task .list-head { display: flex; gap: 8px; align-items: flex-start; }
  .list-task .task-main { flex: 1; }
  .list-count { flex: none; background: rgba(47, 125, 50, .12); color: var(--homestead-accent, #3a7d44); border-radius: 12px; padding: 2px 10px; font-weight: 700; font-size: 13px; }
  .list-bar { height: 6px; border-radius: 3px; background: var(--divider-color); overflow: hidden; }
  .list-bar i { display: block; height: 6px; background: var(--homestead-accent, #3a7d44); }
  .list-item { display: flex; align-items: center; gap: 10px; min-height: 40px; border-bottom: 1px solid var(--divider-color); }
  .list-item.done span { text-decoration: line-through; color: var(--secondary-text-color); }
  .list-item input { width: 20px; height: 20px; flex: none; }
  .list-actions { flex-wrap: wrap; margin-top: 4px; }
  .work-box { border: 1px solid var(--divider-color); border-radius: 12px; padding: 10px 12px; margin-bottom: 12px; display: grid; gap: 8px; }
  .work-box h3 { margin: 0; }
  .work-chips { display: flex; flex-wrap: wrap; gap: 6px; }
  .work-chips button { border-radius: 18px; }
  .work-chips button.active { border: 2px solid var(--homestead-accent, #3a7d44); font-weight: 700; }
  .work-days { display: grid; grid-template-columns: repeat(auto-fill, minmax(140px, 200px)); gap: 6px; }
  .work-day .sub { white-space: normal; }
  .list-item > span { color: var(--primary-text-color); }
  .work-day { display: grid; text-align: left; border: 2px solid var(--divider-color); border-radius: 10px; padding: 4px 8px; background: none; }
  .work-day.good { border-color: #2f7d32; }
  .work-day.warn { border-color: #c77700; }
  .work-day.chosen { box-shadow: 0 0 0 2px var(--primary-text-color) inset; }
  .tl-row.faded { opacity: .35; }
  .soil-now { margin: 4px 0 8px; font-size: 14px; color: var(--secondary-text-color); }
  .light-line { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 10px; }
  .light-line.warn .sub { color: var(--warning-color, #e65100); }
  .bg-card { border-color: var(--primary-color); margin: 8px 0 12px; }
  .bg-section { margin: 12px 0; }
  .bg-section > button { margin-top: 8px; }
  .bg-row { display: flex; align-items: center; gap: 10px; min-height: 44px; padding: 4px 0; border-bottom: 1px solid var(--divider-color, #e0e0e0); }
  .bg-row .main, .bg-item .main { display: flex; flex-direction: column; flex: 1; min-width: 0; }
  .bg-item { display: flex; align-items: center; gap: 8px; min-height: 48px; padding: 4px 0; border-bottom: 1px solid var(--divider-color, #e0e0e0); }
  .bg-item button { min-height: 40px; }
  .bg-preview { width: 100%; max-width: 320px; border-radius: 8px; display: block; margin: 8px 0; }
  .align-step { display: flex; align-items: center; gap: 10px; margin: 8px 0; font-size: 15px; line-height: 1.4; }
  .step-dot, .align-pin { flex-shrink: 0; width: 28px; height: 28px; border-radius: 14px; background: #2e7d32; color: #fff; font-weight: 700; display: flex; align-items: center; justify-content: center; box-shadow: 0 0 0 3px #fff; }
  .step-dot.two, .align-pin.two { background: #e8711c; }
  .align-box { position: relative; display: inline-block; max-width: 100%; cursor: crosshair; }
  .align-photo { display: block; max-width: 100%; max-height: 70vh; border-radius: 8px; }
  .align-marks .align-pin { position: absolute; transform: translate(-50%, -50%); pointer-events: none; }
  .align-map { height: min(60vh, 520px); border-radius: 12px; margin: 8px 0; cursor: crosshair; }
  .leaflet-marker-icon.align-pin { box-sizing: border-box; }
  button.lamp { min-height: 36px; border-radius: 18px; padding: 4px 12px; filter: grayscale(1); opacity: 0.75; }
  button.lamp.on { filter: none; opacity: 1; background: color-mix(in srgb, var(--warning-color, #ffb300) 22%, transparent); border-color: var(--warning-color, #ffb300); }
  button.lamp.lost { filter: none; opacity: 1; color: var(--error-color, #c62828); border-color: var(--error-color, #c62828); }
  .shot-thumb { width: 56px; height: 42px; flex: none; border-radius: 6px; overflow: hidden; background: var(--secondary-background-color, #eee);
    display: flex; align-items: center; justify-content: center; }
  .shot-thumb img { width: 100%; height: 100%; object-fit: cover; }
  .shot-group > .list-item:first-child { border-bottom: none; }
  .list-item.shot-view { padding-left: 24px; }
  .sub.error { color: var(--error-color, #db4437); }
  .pending-box { display: grid; gap: 8px; margin: 8px 0; padding: 12px 14px; border-radius: 14px; border: 1px solid #f1d58a; background: rgba(255, 193, 7, .12); }
  .pending-row { display: grid; grid-template-columns: auto 1fr; align-items: center; gap: 6px 10px; }
  .pending-row .main { display: grid; min-width: 0; }
  .pending-row .main .sub, .pending-row .actions .sub { white-space: normal; overflow-wrap: anywhere; }
  .pending-row .actions { grid-column: 2; display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
  .pending-row button { min-width: 44px; min-height: 44px; }
  .view-chips { margin: 6px 0; }
  .view-choice { width: 100%; text-align: start; min-height: 64px; }
  .view-new { border-style: dashed; }
  .view-group { display: grid; gap: 8px; padding: 10px 12px; margin: 8px 0; border: 1px solid var(--divider-color, #ddd); border-radius: 12px; }
  .view-tiles { display: flex; flex-wrap: wrap; gap: 6px; }
  .view-tile { padding: 0; width: 72px; height: 54px; border: 2px solid transparent; border-radius: 6px; overflow: hidden; position: relative; background: var(--secondary-background-color, #eee); }
  .view-tile img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .view-tile span { position: absolute; right: 2px; bottom: 1px; font-size: 10px; color: #fff; text-shadow: 0 0 3px #000; }
  .view-tile.doubt { border-color: #e07a2e; }
  .view-tile.picked { border-color: var(--homestead-accent, #3a7d44); box-shadow: 0 0 0 2px var(--homestead-accent, #3a7d44); }
  .shot-stage { position: relative; background: #111; border-radius: 12px; overflow: hidden; aspect-ratio: 3 / 4; max-height: 62vh; margin: 8px auto; width: 100%; }
  .shot-video, .shot-ghost { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
  .shot-ghost { pointer-events: none; }
  .shot-buttons { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin: 8px 0; }
  .shot-buttons .shutter { width: 72px; height: 72px; border-radius: 50%; border: 4px solid var(--primary-text-color); background: var(--homestead-accent, #3a7d44); flex: none; }
  .history-grid { display: grid; gap: 4px; align-items: center; text-align: center; }
  .history-cell { padding: 0; border: 2px solid transparent; border-radius: 6px; overflow: hidden; position: relative; background: var(--secondary-background-color, #eee); aspect-ratio: 4 / 3; }
  .history-cell img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .history-cell span { position: absolute; right: 2px; bottom: 1px; font-size: 10px; color: #fff; text-shadow: 0 0 3px #000; }
  .history-more { position: absolute; left: 2px; top: 1px; font-size: 11px; color: #fff; background: rgba(0, 0, 0, .55); border-radius: 8px; padding: 0 5px; }
  .history-cell.picked { border-color: var(--homestead-accent, #3a7d44); }
  .history-empty { aspect-ratio: 4 / 3; border: 1px dashed var(--divider-color); border-radius: 6px; }
  .compare-stage { position: relative; max-width: 92vw; max-height: 70vh; }
  .compare-stage img { display: block; max-width: 92vw; max-height: 70vh; }
  .compare-stage .compare-top { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
  .task .tick { flex: none; width: 36px; padding: 0; color: var(--success-color, #43a047); font-size: 18px; }
  .task-main { flex: 1; display: grid; gap: 2px; text-align: left; }
  .task.late .sub { color: var(--error-color, #db4437); }
  button.link { font: inherit; background: none; border: none; padding: 0; color: var(--primary-color, #03a9f4); cursor: pointer; }
  .coop { margin-bottom: 16px; }
  .quick-eggs { align-items: center; }
  .quick-eggs button { flex: none; white-space: nowrap; }
  .coop-recent button.link, .coop-flock button.link { font-size: 13px; }
  .quick-eggs input { flex: 1 1 8em; min-width: 0; }
  .coop-stats { display: grid; grid-template-columns: repeat(auto-fill, minmax(96px, 1fr)); gap: 6px; }
  .coop-stat { display: flex; flex-direction: column; background: var(--secondary-background-color, #f4f5f0); border-radius: 8px; padding: 6px 8px; }
  .coop-stat strong { font-size: 18px; }
  .coop-stat .sub { white-space: normal; }
  .coop-recent, .coop-flock { display: flex; flex-wrap: wrap; gap: 4px 8px; align-items: baseline; }
  .coop-flock strong { flex-basis: 100%; }
  .animal-cards { display: flex; flex-direction: column; gap: 6px; margin: 8px 0; }
  .card-tiles { display: flex; flex-wrap: wrap; gap: 8px; }
  .card-tile { display: flex; flex-direction: column; align-items: center; gap: 4px; width: 76px; min-height: 44px; padding: 4px; border: none; background: none; color: inherit; font: inherit; font-size: 13px; cursor: pointer; }
  .card-tile > span:last-child { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .card-tile.gone, .card-head.gone { opacity: 0.5; }
  .card-cover { display: flex; align-items: center; justify-content: center; width: 64px; height: 64px; border-radius: 50%; overflow: hidden; background: var(--hs-soft, var(--secondary-background-color)); font-size: 30px; flex: none; }
  .card-cover img { width: 100%; height: 100%; object-fit: cover; }
  .card-tile.add .card-cover { border: 2px dashed var(--divider-color); background: none; font-size: 24px; color: var(--secondary-text-color); }
  .card-cover.big { width: 104px; height: 104px; font-size: 52px; }
  .card-head { display: flex; gap: 14px; align-items: center; margin: 8px 0; }
  .card-head h2 { margin: 0; }
  .card-notes { white-space: pre-wrap; }
  .yard-animals { display: grid; gap: 6px; margin: 6px 0; }
  .hive-table { display: grid; gap: 2px; margin: 6px 0; }
  .hive-head, .hive-row { display: grid; grid-template-columns: minmax(0, 1fr) 56px 76px 56px; gap: 6px; align-items: center; }
  .hive-row { padding: 8px 4px; border: none; border-top: 1px solid var(--divider-color); background: none; text-align: left; color: inherit; font: inherit; min-height: 44px; }
  .hive-row:has(> strong:last-child) { grid-template-columns: minmax(0, 1fr) auto; }
  .hive-name { display: grid; }
  .hive-force { display: flex; gap: 2px; }
  .hive-force i { display: block; width: 7px; height: 12px; border-radius: 2px; background: var(--divider-color, #ddd); }
  .hive-force i.on { background: var(--homestead-accent, #3a7d44); }
  .hive-varroa { font-weight: 600; color: #2f7d3a; }
  .hive-varroa.over { color: #a3341a; }
  .varroa-chart { display: flex; align-items: flex-end; gap: 4px; height: 130px; padding-bottom: 2px; border-bottom: 1px solid var(--divider-color); }
  .varroa-bar { position: relative; flex: 1 1 0; display: flex; flex-direction: column; align-items: center; justify-content: flex-end; gap: 2px; height: 100%; border: none; background: none; padding: 0; color: inherit; }
  .varroa-bar i { display: block; width: 100%; border-radius: 3px 3px 0 0; background: #d9a441; }
  .varroa-bar i.over { background: #c0583a; }
  .varroa-bar .limit { position: absolute; left: 0; right: 0; border-top: 2px dashed #a3341a; }
  .mel-grid { display: grid; grid-template-columns: minmax(80px, 1.6fr) repeat(12, minmax(0, 1fr)); gap: 2px; align-items: center; }
  .mel-name { font-size: 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .mel-month { text-align: center; }
  .mel-cell { display: block; height: 16px; border-radius: 3px; border: none; padding: 0; background: var(--secondary-background-color, #efede6); }
  .mel-cell.nectar { background: #d99a1e; }
  .mel-cell.pollen { background: #f2d99a; }
  .mel-total { text-align: center; font-size: 11px; font-weight: 700; color: #2f7d3a; }
  .mel-total.zero { color: #a3341a; }
  .coop-stat.off strong { color: #a3341a; }
  .varroa-months { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 4px; }
  .varroa-months input { width: 100%; box-sizing: border-box; }
  .yard-animal { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 0 8px; padding-top: 6px; border-top: 1px solid var(--divider-color); }
  .yard-animal .sub { grid-column: 1 / -1; white-space: normal; }
  .check { display: flex; gap: 8px; align-items: center; color: var(--primary-text-color); }
  .income { color: var(--success-color, #43a047); }
  .kinds { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; }
  .kinds button { display: grid; justify-items: center; gap: 2px; padding: 6px 2px; font-size: 12px; }
  .kinds button span { font-size: 22px; }
  .kinds button.active { border-color: var(--primary-color); background: var(--secondary-background-color); font-weight: 500; }
  .date-moon { align-items: end; }
  .filters { margin-top: 8px; }
  .filters select { flex: 1 1 100px; min-width: 100px; }
  .diary-box { margin-top: 16px; }
  .diary-box .header { align-items: center; justify-content: space-between; }
  .diary-box .header > * { flex: none; }
  .timeline { display: grid; gap: 10px; margin-top: 8px; }
  .day { display: grid; gap: 2px; }
  .event { display: flex; gap: 8px; align-items: flex-start; text-align: left; border: none; padding: 6px; background: none; }
  .event:hover { background: var(--secondary-background-color); }
  .event .icon { font-size: 18px; }
  .event .main { display: grid; gap: 2px; }
  [hidden] { display: none !important; }
  .summary { margin: 12px 0; padding: 8px 10px; border-radius: 6px; background: var(--secondary-background-color); }
  h3 { margin: 8px 0 6px; font-size: 14px; font-weight: 500; }
  .photos { display: grid; grid-template-columns: repeat(auto-fill, minmax(90px, 1fr)); gap: 6px; margin-bottom: 8px; }
  .thumb { padding: 0; border: none; background: none; display: grid; gap: 2px; font-size: 11px; color: var(--secondary-text-color); }
  .thumb img { width: 100%; aspect-ratio: 1; object-fit: cover; border-radius: 6px; background: var(--secondary-background-color); }
  .lightbox { position: fixed; inset: 0; z-index: 2000; background: rgba(0,0,0,.85); display: flex; flex-direction: column;
    align-items: center; justify-content: center; gap: 12px; padding: calc(16px + var(--safe-area-inset-top, 0px)) 16px calc(16px + var(--safe-area-inset-bottom, 0px)); box-sizing: border-box; color: #fff; }
  .lightbox img { max-width: 100%; max-height: 80vh; object-fit: contain; border-radius: 6px; }
  .lightbox .row { align-items: center; flex: none; }
  .backup { margin-top: 24px; padding-top: 12px; border-top: 1px solid var(--divider-color); }
  .backup h3 { margin: 0 0 4px; font-size: 14px; font-weight: 500; }
  .pin { width: 18px; height: 18px; border-radius: 50%; border: 3px solid #fff; box-sizing: border-box;
    box-shadow: 0 0 4px rgba(0,0,0,.6); }
  .pin.selected { width: 26px; height: 26px; border-color: #ffeb3b; }
  .pin.icon { width: 28px; height: 28px; display: grid; place-items: center; font-size: 15px; line-height: 1;
    background: var(--card-background-color, #fff) !important; border-width: 3px; }
  .pin.icon.selected { width: 36px; height: 36px; font-size: 20px; }
  .pin { position: relative; }
  .hs-ring { position: absolute; inset: -8px; border: 5px solid var(--hs-alert); border-radius: 50%; box-sizing: border-box; box-shadow: 0 0 8px var(--hs-alert); }
  .hs-badge { position: absolute; right: -14px; top: -14px; width: 20px; height: 20px; border-radius: 50%; background: var(--card-background-color, #fff);
    box-shadow: 0 1px 3px rgba(0,0,0,.5); display: grid; place-items: center; font-size: 12px; line-height: 1; }
  .hs-cold { --hs-alert: var(--error-color, #db4437); }
  .hs-heat, .hs-late { --hs-alert: var(--warning-color, #ffa600); }
  .hs-water { --hs-alert: var(--info-color, #039be5); }
  path.hs-cold, path.hs-heat, path.hs-late, path.hs-water { stroke: var(--hs-alert); stroke-width: 5px; fill: var(--hs-alert); }
  @keyframes hs-glow { 0%, 100% { opacity: 1; stroke-opacity: 1; } 50% { opacity: var(--hs-low, .12); stroke-opacity: .12; } }
  .hs-blink { animation: hs-glow 2s ease-in-out infinite; }
  path.hs-blink { --hs-low: 1; }
  @media (prefers-reduced-motion: reduce) { .hs-blink { animation: none; } }
  .hs-zone-label span { position: absolute; transform: translate(-50%, -50%); white-space: nowrap; padding: 3px 9px; border-radius: 12px; font: 600 12px/1.4 inherit;
    font-family: inherit; background: var(--card-background-color, #fff); color: var(--primary-text-color); box-shadow: 0 1px 4px rgba(0,0,0,.5); pointer-events: none; }
  .sub.hs-text { white-space: normal; font-weight: 600; color: var(--primary-text-color); border-left: 3px solid var(--hs-alert); padding-left: 6px; margin: 2px 0; }
  .hs-cards { display: grid; gap: 8px; margin-bottom: 12px; }
  .hs-card { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; border: 2px solid var(--hs-alert); border-radius: 12px; padding: 8px 12px; font-weight: 600;
    background: color-mix(in srgb, var(--hs-alert) 10%, var(--card-background-color, #fff)); }
  .hs-card > :first-child { flex: 1 1 200px; white-space: normal; text-align: left; font-weight: 600; }
  button.skip { flex: none; }
  button.skip.short { width: 44px; padding: 0; }
  .list-item button.skip.short { min-height: 44px; margin-left: auto; }
  .list-item em.sub { margin-left: auto; }
  li .badge { width: 24px; height: 24px; border-radius: 50%; border: 2px solid; box-sizing: border-box; flex: none;
    display: grid; place-items: center; font-size: 13px; line-height: 1; }
  .last-time { font-size: 13px; color: var(--secondary-text-color); }
  .balance-table { display: grid; grid-template-columns: auto 1fr 1fr; gap: 2px 12px; font-size: 13px; margin-top: 6px; }
  .balance-table .num { text-align: right; }
  .crop-months { display: grid; grid-template-columns: minmax(90px, auto) repeat(12, 1fr); gap: 2px; font-size: 11px;
    align-items: center; margin-top: 6px; }
  .crop-months .m { text-align: center; color: var(--secondary-text-color); }
  .crop-months .cell { height: 12px; border-radius: 2px; background: var(--secondary-background-color); }
  .crop-months .cell.now { outline: 1px solid var(--primary-text-color); }
  .crop-months button.cell { height: 22px; border: none; padding: 0; }
  .suggest button { display: flex; gap: 8px; align-items: center; }
  .suggest img, .taxon img { width: 40px; height: 40px; object-fit: cover; border-radius: 4px; flex: none;
    background: var(--secondary-background-color); }
  .csv-row { border: 1px solid var(--divider-color); border-radius: 6px; padding: 8px; display: grid; gap: 6px; }
  .csv-row.issue { border-color: var(--warning-color, #ffa600); }
  .csv-row.off { opacity: .5; }
  .csv-row .err { font-size: 12px; color: var(--warning-color, #ffa600); }
  .csv-list { display: grid; gap: 8px; margin: 12px 0; }
  .calendar { display: grid; gap: 10px; }
  .cal-box { background: var(--card-background-color); border: 1px solid var(--divider-color); border-radius: 10px;
    padding: 10px 12px; margin-bottom: 10px; display: grid; gap: 8px; }
  .cal-head { display: flex; align-items: center; gap: 8px; }
  .cal-head h3 { flex: 1; margin: 0; font-size: 16px; font-weight: 700; }
  .cal-head .tabs { flex: 1; margin: 0; }
  .action-cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(210px, 1fr)); gap: 8px; }
  .action-card { display: flex; border: 2px solid var(--divider-color); border-radius: 10px; background: var(--card-background-color); }
  .action-card.good { border-color: #2f7d32; background: rgba(47, 125, 50, .07); }
  .action-card.warn { border-color: #e69100; background: rgba(230, 145, 0, .08); }
  .action-card.late { border-color: #b3261e; background: rgba(179, 38, 30, .07); }
  .action-main { flex: 1; min-width: 0; text-align: left; border: none; background: none; display: grid; gap: 2px; padding: 8px 10px; }
  .action-date { font-size: 12px; font-weight: 700; color: var(--secondary-text-color); }
  .action-title { font-size: 15px; font-weight: 700; }
  .action-verdict { font-size: 12px; }
  .action-card.warn .action-verdict { color: #8a4b00; }
  .action-card.good .action-verdict { color: #1f5e24; }
  .action-card.late .action-verdict { color: #8c1d15; font-weight: 700; }
  .action-card .tick { border: none; background: none; width: 44px; color: #2f7d32; font-size: 18px; border-radius: 0 8px 8px 0; }
  .an-tiles { display: grid; grid-template-columns: repeat(auto-fill, minmax(175px, 1fr)); gap: 8px; margin: 8px 0; }
  .an-tile { background: var(--card-background-color, #fff); border: 1px solid var(--divider-color, #e1e4dc); border-radius: 10px; padding: 8px 10px; display: flex; flex-direction: column; gap: 2px; }
  .an-tile .sub { white-space: normal; }
  .an-tile-head { display: flex; align-items: center; gap: 6px; justify-content: space-between; }
  .an-badge { white-space: nowrap; font-size: 11px; font-weight: 700; border-radius: 10px; padding: 1px 7px; }
  .an-badge.good, .an-cell.good { background: #e3f2e1; color: #1f5e24; }
  .an-badge.mid, .an-cell.mid { background: #fff1d6; color: #7a4a00; }
  .an-badge.bad, .an-cell.bad { background: #fbe1dc; color: #8f2b17; }
  .segmented { display: inline-flex; border: 1px solid var(--divider-color, #c9cec4); border-radius: 8px; overflow: hidden; }
  .segmented button { font: inherit; font-size: 13px; border: none; background: transparent; padding: 4px 10px; cursor: pointer; color: inherit; }
  .segmented button.active { background: var(--homestead-accent, #3a7d44); color: #fff; }
  .map-switch-row { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
  .plan-toggle { cursor: pointer; border: 1px solid var(--divider-color); background: var(--card-background-color); min-height: 32px; padding: 2px 12px; }
  .plan-toggle.on { background: #fff4e5; border-color: #e0a458; color: #8a4b08; font-weight: 600; }
  .pin.plan { border-style: dashed !important; opacity: .8; }
  .plan-note { color: #8a4b08; }
  .plan-box { display: flex; flex-direction: column; gap: 8px; }
  .plan-stage { display: flex; }
  .plan-stage label { flex: 1; display: flex; margin: 0; }
  .plan-stage input { position: absolute; opacity: 0; pointer-events: none; }
  .plan-stage span { flex: 1; text-align: center; padding: 10px; cursor: pointer; font-size: 14px; }
  .plan-stage input:checked + span { background: var(--homestead-accent, #3a7d44); color: #fff; font-weight: 600; }
  .plan-stage input:focus-visible + span { outline: 2px solid var(--primary-color); outline-offset: -2px; }
  .plan-starts { display: flex; flex-direction: column; gap: 6px; }
  .plan-start { display: flex !important; flex-direction: row !important; gap: 8px; align-items: center; min-height: 40px; padding: 0 10px;
    border: 1px solid var(--divider-color); border-radius: 10px; }
  .plan-starts > .sub { margin: -2px 0 0 34px; }
  .plan-item { padding: 8px 0; border-top: 1px solid var(--divider-color); }
  .plan-item:first-of-type { border-top: none; }
  .plan-actions { margin-top: 6px; }
  .zone-plan .plan-row { display: grid; grid-template-columns: 9em 1fr; gap: 8px; padding: 4px 0; font-size: 14px; }
  .plan-when { color: var(--secondary-text-color); text-transform: capitalize; }
  .period-box { display: flex; flex-direction: column; gap: 6px; }
  .period-kind button { min-height: 36px; }
  .task-list { display: flex; flex-direction: column; }
  .task-month { font-size: 12px; font-weight: 700; text-transform: uppercase; color: var(--secondary-text-color); padding: 12px 4px 4px; }
  .task-month.warn { color: #b3261e; }
  .task-row { display: grid; grid-template-columns: 28px minmax(0, 1fr) auto 44px; gap: 8px; align-items: center; padding: 6px 4px;
    border-top: 1px solid var(--divider-color); }
  .task-row.picked { background: var(--hs-soft, rgba(58, 125, 68, .12)); }
  .task-row.done { opacity: .6; }
  .task-main { display: flex; flex-direction: column; align-items: flex-start; text-align: left; border: none; background: none;
    padding: 4px 0; min-height: 44px; justify-content: center; color: inherit; font: inherit; cursor: pointer; min-width: 0; }
  .task-title { font-size: 14px; }
  .task-when { font-size: 13px; white-space: nowrap; }
  .task-when.warn { color: #b3261e; }
  .task-row .tick { min-width: 44px; min-height: 44px; border: none; background: none; color: var(--homestead-accent, #3a7d44); font-size: 18px; cursor: pointer; }
  .target-more summary { cursor: pointer; padding: 8px 0; font-weight: 600; }
  .target-group { display: flex; flex-direction: column; padding: 4px 0 6px; border-top: 1px solid var(--divider-color); }
  .target-group .target-pick { min-height: 36px; }
  .target-group .target-pick + .target-pick { padding-left: 22px; }
  .target-group > .target-pick:first-child { padding-left: 0; }
  .task-product { display: flex; flex-direction: column; gap: 6px; }
  .done-now { align-self: flex-start; min-height: 44px; font-weight: 600; color: var(--homestead-accent, #3a7d44); }
  .task-filters { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
  .an-box { background: var(--card-background-color, #fff); border: 1px solid var(--divider-color, #e1e4dc); border-radius: 10px; padding: 10px 12px; margin: 8px 0; display: flex; flex-direction: column; gap: 8px; }
  .an-box h3 { margin: 0; font-size: 16px; }
  .an-table { display: grid; gap: 3px; font-size: 13px; overflow-x: auto; align-items: center; }
  .an-th { font-weight: 700; text-align: center; color: var(--secondary-text-color, #5b6560); }
  .an-zone { grid-column: 1 / -1; font-weight: 700; background: #eef1ea; color: #1d2320; border-radius: 6px; padding: 4px 8px; margin-top: 4px; }
  .an-name { font: inherit; text-align: left; border: none; background: none; padding: 2px 4px 2px 12px; cursor: pointer; color: inherit; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .an-name:hover { text-decoration: underline; }
  .an-cell { text-align: center; border-radius: 6px; padding: 4px 2px; white-space: nowrap; }
  .an-cost { text-align: right; white-space: nowrap; color: var(--secondary-text-color, #5b6560); }
  .an-bars { display: flex; gap: 10px; align-items: flex-end; overflow-x: auto; }
  .an-bar { display: flex; flex-direction: column; align-items: center; gap: 2px; min-width: 70px; flex: 1; }
  .an-bar .sub { font-size: 11px; min-height: 13px; text-align: center; }
  .an-bar i { display: block; width: 70%; max-width: 46px; border-radius: 4px 4px 0 0; background: #9bb59e; }
  .an-bar i.good { background: #4f9a57; } .an-bar i.mid { background: #e0a030; } .an-bar i.bad { background: #c9563c; } .an-bar i.moon { background: #7c86b8; }
  .an-timing { display: flex; flex-direction: column; gap: 3px; }
  .an-cmp { display: grid; grid-template-columns: 90px 1fr 90px; gap: 6px; align-items: center; font-size: 13px; }
  .an-cmp i { display: block; height: 10px; border-radius: 5px; background: #c9cec4; }
  .an-cmp i.good { background: #4f9a57; }
  .an-lessons .keep, .an-lessons .avoid { display: flex; flex-direction: column; gap: 2px; }
  .alert-line { font-size: 13px; background: #fff4e0; color: #6b3e00; border-radius: 8px; padding: 6px 10px; }
  .days { display: grid; grid-auto-flow: column; grid-auto-columns: minmax(52px, 1fr); gap: 4px; text-align: center; font-size: 13px;
    overflow-x: auto; margin-bottom: 8px; padding-bottom: 2px; }
  .day-col { display: grid; gap: 1px; align-content: start; padding: 5px 2px; border-radius: 8px; background: var(--card-background-color);
    border: 2px solid var(--divider-color); }
  .day-col.today { border-color: var(--homestead-accent, #3a7d44); }
  .day-col.alert { border-color: #7fa7d9; }
  .day-col .day-name { font-weight: 700; font-size: 12px; }
  .day-col .wx { font-size: 22px; }
  .day-col .t-max { font-weight: 700; font-size: 15px; }
  .day-col .sub { white-space: normal; }
  .day-col .rain { color: #1e64c8; min-height: 15px; }
  .trust-bars { display: flex; gap: 2px; justify-content: center; padding: 4px 0; min-height: 16px; border: none; background: none; cursor: pointer; }
  .trust-bars i { display: block; width: 7px; height: 5px; border-radius: 2px; background: var(--divider-color, #ddd); }
  .trust-bars.s4 i.on, .trust-bars.s5 i.on { background: #2f7d3a; }
  .trust-bars.s3 i.on { background: #b07800; }
  .trust-bars.s1 i.on, .trust-bars.s2 i.on { background: #b3401f; }
  .trust-today { margin: 8px 0; padding: 10px; border-radius: 10px; background: var(--card-background-color); border: 1px solid var(--divider-color); }
  .trust-today h3 { margin: 0; font-size: 14px; }
  .trust-verdict { font-size: 12px; font-weight: 600; padding: 2px 10px; border-radius: 999px; background: #e3f0e4; color: #1f5a28; flex: none; }
  .trust-verdict.off { background: #fbe4d5; color: #8a3b0b; }
  .trust-items { display: grid; grid-template-columns: repeat(auto-fit, minmax(90px, 1fr)); gap: 6px; margin-top: 8px; }
  .trust-item { display: grid; gap: 1px; padding: 6px; border-radius: 8px; background: var(--secondary-background-color); }
  .trust-item b { font-size: 16px; }
  .trust-item .sub { white-space: normal; overflow: visible; }
  .trust-item .verdict { font-weight: 600; color: #2f7d3a; }
  .trust-item.off .verdict { color: #a3341a; }
  .trust-past { display: flex; gap: 8px; align-items: baseline; flex-wrap: wrap; width: 100%; text-align: left; margin-top: 8px;
    background: var(--secondary-background-color); border: none; border-radius: 8px; padding: 6px 8px; font-size: 13px; }
  .trust-past b { min-width: 52px; }
  .trust-past .off { color: #a3341a; font-weight: 600; }
  .supply-row { display: flex; gap: 8px; align-items: center; border-top: 1px solid var(--divider-color); padding: 6px 0; }
  .supply-main { flex: 1; min-width: 0; display: grid; gap: 2px; text-align: left; border: none; background: none; padding: 4px 0; color: inherit; }
  .supply-act { flex: none; min-height: 40px; }
  .supply-history { display: grid; gap: 2px; margin-top: 8px; }
  .supply-period { display: grid; grid-template-columns: 1.4fr 1fr 1fr; gap: 6px; font-size: 13px; border-top: 1px solid var(--divider-color); padding: 4px 0; }
  .supply-period.warn { color: var(--warning-color, #b26a00); }
  /* Projects: the list, the page, the sheets. */
  .project-section { margin-bottom: 16px; }
  .project-section .header h3, .project-section .header { margin: 0 0 6px; }
  .project-section .header, .project-head .header { align-items: center; justify-content: space-between; flex-wrap: nowrap; }
  .project-cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 12px; }
  .project-card { overflow: hidden; }
  .project-main { display: grid; gap: 8px; width: 100%; padding: 0; border: none; background: none; color: inherit; font: inherit; text-align: left; cursor: pointer; }
  .project-photo { display: flex; align-items: center; justify-content: center; height: 132px; border-radius: 10px; overflow: hidden; font-size: 40px; background: var(--hs-soft, var(--secondary-background-color)); }
  .project-photo img { width: 100%; height: 100%; object-fit: cover; }
  .project-title { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; }
  .project-title strong { font-size: 18px; overflow-wrap: anywhere; }
  .project-title > span { white-space: nowrap; }
  .project-title .over, .project-sum.over b { color: var(--warning-color, #b26a00); }
  .project-bar { height: 8px; border-radius: 4px; overflow: hidden; background: var(--secondary-background-color); }
  .project-bar span { display: block; height: 100%; border-radius: 4px; background: var(--homestead-accent, #3a7d44); }
  .project-bar.over span { background: var(--warning-color, #ffa600); }
  .project-main .sub, .project-row .sub { white-space: normal; }
  .project-buttons { margin-top: 10px; }
  .project-buttons button { flex: 1; min-height: 44px; }
  .project-columns { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; align-items: start; }
  .narrow .project-columns { grid-template-columns: minmax(0, 1fr); gap: 0; }
  .project-row { display: flex; align-items: center; gap: 10px; flex: 1; width: 100%; min-width: 0; min-height: 56px; padding: 6px 0; border: none; border-radius: 0; background: none; color: inherit; font: inherit; text-align: left; cursor: pointer; }
  .project-row .main { flex: 1; min-width: 0; display: grid; overflow-wrap: anywhere; }
  .project-list > * + *, .project-fold > .project-row { border-top: 1px solid var(--divider-color); }
  .project-row.abandoned { opacity: 0.7; }
  .project-thumb { flex: none; display: flex; align-items: center; justify-content: center; width: 52px; height: 52px; border-radius: 10px; overflow: hidden; font-size: 20px; background: var(--hs-soft, var(--secondary-background-color)); }
  .project-thumb img { width: 100%; height: 100%; object-fit: cover; }
  .project-sum { flex: none; display: grid; text-align: right; }
  .project-idea { display: flex; align-items: center; gap: 10px; }
  .project-idea > button:last-child { flex: none; min-height: 44px; }
  .project-fold summary { min-height: 32px; display: list-item; font-weight: 600; cursor: pointer; }
  .project-state { display: flex; align-items: center; flex-wrap: wrap; gap: 6px 10px; margin: 6px 0 10px; }
  .project-state button { min-height: 44px; }
  .project-pill { border-radius: 999px; font-weight: 600; background: var(--hs-soft, var(--secondary-background-color)); }
  .project-pill.paused { background: color-mix(in srgb, var(--warning-color, #ffa600) 22%, var(--card-background-color, #fff)); }
  .project-pair { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
  .project-shot { position: relative; padding: 0; border: none; border-radius: 10px; overflow: hidden; aspect-ratio: 4 / 3; cursor: pointer; background: var(--secondary-background-color); }
  .project-shot img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .project-shot span { position: absolute; left: 8px; bottom: 8px; padding: 2px 10px; border-radius: 999px; font-size: 13px; color: #fff; background: rgba(0, 0, 0, .6); }
  .project-facts { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; margin-top: 12px; text-align: center; }
  .project-facts > div { display: grid; }
  .project-facts strong { font-size: 19px; }
  .project-view { display: flex; align-items: baseline; justify-content: space-between; margin: 8px 0 4px; }
  .project-strip { display: flex; gap: 8px; overflow-x: auto; padding-bottom: 4px; }
  .project-strip button { flex: none; display: grid; gap: 4px; width: 128px; padding: 0; border: none; background: none; color: inherit; font: inherit; font-size: 13px; text-align: left; cursor: pointer; align-content: start; }
  .project-strip img { width: 128px; height: 96px; object-fit: cover; border-radius: 8px; background: var(--secondary-background-color); }
  .project-expense { display: flex; align-items: center; gap: 8px; width: 100%; min-height: 48px; padding: 4px 0; border: none; border-top: 1px solid var(--divider-color); border-radius: 0; background: none; color: inherit; font: inherit; text-align: left; cursor: pointer; }
  .project-expense .main { flex: 1; min-width: 0; display: grid; overflow-wrap: anywhere; }
  .project-receipt { flex: none; width: 24px; }
  .home-card textarea { width: 100%; box-sizing: border-box; }
  .project-option { grid-template-columns: auto minmax(0, 1fr) !important; align-items: center; gap: 10px !important; min-height: 48px; }
  .project-option > span { display: grid; }
  .project-option .sub { white-space: normal; }
  .project-zones { display: grid; max-height: 240px; overflow-y: auto; }
  .project-zones .check { min-height: 40px; }
  .project-receipt-row { display: flex; align-items: center; gap: 10px; }
  .project-receipt-photo:empty { display: none; }
  .project-receipt-photo img { width: 56px; height: 56px; object-fit: cover; border-radius: 8px; }
  .project-receipt-photo button { padding: 0; border: none; background: none; }
  .fish-sheet [hidden] { display: none; }
  .fish-sheet { gap: 8px; }
  .fish-sheet label { display: grid; gap: 2px; }
  .fish-sheet label.check { display: flex; align-items: center; gap: 8px; }
  .targets-grid { display: grid; grid-template-columns: minmax(0, 1fr) 80px 80px; gap: 4px 8px; align-items: center; font-size: 14px; }
  .targets-grid input { width: 100%; box-sizing: border-box; }
  .parent-list { display: flex; flex-wrap: wrap; gap: 4px 14px; }
  .trust-sheet { justify-content: flex-start; overflow-y: auto; }
  .trust-card { background: var(--card-background-color, #fff); color: var(--primary-text-color, #222); border-radius: 12px; padding: 14px;
    width: min(420px, 100%); box-sizing: border-box; display: grid; gap: 4px; }
  .trust-card h3 { margin: 0; font-size: 16px; }
  .trust-version { display: grid; grid-template-columns: minmax(0, 1.4fr) 28px 1fr 64px; gap: 6px; align-items: center; padding: 6px 0;
    border-top: 1px solid var(--divider-color); font-size: 13px; }
  .trust-version > span:first-child { display: grid; }
  .trust-version.actual { font-weight: 700; }
  .trust-version .rain { color: #1e64c8; text-align: right; }
  .trust-table-wrap { overflow-x: auto; margin: 6px 0; }
  .trust-table { border-collapse: collapse; font-size: 14px; font-variant-numeric: tabular-nums; min-width: 100%; max-width: 640px; }
  .layout:not(.narrow) .trust-table { min-width: 0; width: 640px; }
  .trust-table th, .trust-table td { padding: 6px 10px; text-align: right; white-space: nowrap; }
  .trust-table thead th { font-size: 12px; font-weight: 600; color: var(--secondary-text-color, #5b6560); border-bottom: 1px solid var(--divider-color, #ddd); }
  .trust-table thead th:first-child, .trust-table tbody th { text-align: left; }
  .trust-table tbody th { font-weight: 500; color: var(--primary-text-color); }
  .trust-table tbody tr:nth-child(even) { background: var(--secondary-background-color, rgba(0, 0, 0, .04)); }
  .trust-pct.good { color: #2f7d3a; font-weight: 600; }
  .trust-pct.mid { color: #8a5a00; font-weight: 600; }
  .trust-pct.bad { color: #a3341a; font-weight: 600; }
  .day-chips { display: flex; flex-wrap: wrap; justify-content: center; gap: 1px; min-height: 18px; }
  .alert-chip { font-size: 14px; }
  .task-chip { padding: 0 1px; border: none; background: none; font-size: 15px; border-radius: 4px; }
  .task-chip.good { box-shadow: inset 0 -3px 0 #43a047; }
  .task-chip.warn { box-shadow: inset 0 -3px 0 #ffa600; }
  .task-chip.better { font-weight: 700; color: #2f7d32; }
  .quick-buttons { display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); gap: 6px; margin: 12px 0; }
  .quick-button { display: grid; justify-items: center; gap: 2px; min-height: 64px; border-radius: 12px; font-size: 12px; font-weight: 600; padding: 6px 2px;
    overflow: hidden; text-overflow: ellipsis; }
  .quick-button span { font-size: 24px; line-height: 1.1; }
  .quick-box { border: 1px solid var(--divider-color); border-radius: 12px; padding: 8px 12px; margin-bottom: 12px; }
  .quick-box .search { display: flex; align-items: center; gap: 8px; border: 1px solid var(--divider-color); border-radius: 10px; padding: 0 10px; }
  .quick-box .search input { flex: 1; border: none; outline: none; height: 42px; background: transparent; font: inherit; color: inherit; }
  .quick-title { font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: .03em; color: var(--secondary-text-color); padding: 12px 0 2px; }
  .quick-row { border-bottom: 1px solid var(--divider-color); padding: 6px 0; display: grid; gap: 6px; }
  .quick-line { display: flex; align-items: center; gap: 8px; }
  .quick-icon { font-size: 22px; width: 30px; text-align: center; flex: none; }
  .quick-name { flex: 1; min-width: 0; display: grid; text-align: left; border: none; background: none; padding: 2px 0; }
  .quick-name strong, .quick-name .sub { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .quick-saved { font-size: 13px; font-weight: 700; color: #1f5e24; white-space: nowrap; }
  .quick-action { flex: none; border-radius: 20px; min-height: 40px; font-weight: 700; white-space: nowrap; }
  .quick-stepper { display: flex; align-items: center; gap: 8px; background: rgba(58, 125, 68, .08); border-radius: 10px; padding: 6px; }
  .quick-stepper button:not(.primary) { width: 44px; height: 44px; border-radius: 22px; font-size: 22px; padding: 0; flex: none; }
  .quick-stepper .primary { height: 44px; font-weight: 700; flex: none; }
  .quick-value { flex: 1; text-align: center; font-size: 20px; }
  .quick-more { padding: 10px 0; }
  .todo-later { margin: -6px 0 8px; }
  .timeline-grid { position: relative; --lab: 208px; }
  .narrow .timeline-grid { --lab: 128px; }
  .tl-row { display: grid; grid-template-columns: calc(var(--lab) - 8px) minmax(0, 1fr); column-gap: 8px; align-items: center; }
  .tl-track { position: relative; height: 30px; border-bottom: 1px solid var(--divider-color); }
  .tl-months .tl-track { border: none; }
  .tl-month { position: absolute; top: 2px; font-size: 11px; color: var(--secondary-text-color); padding-left: 3px;
    border-left: 1px solid var(--divider-color); }
  .tl-label { text-align: left; border: none; background: none; padding: 4px 4px 4px 22px; font-size: 13px; white-space: nowrap;
    overflow: hidden; text-overflow: ellipsis; border-radius: 4px; }
  .tl-label.static { color: var(--secondary-text-color); padding-left: 4px; }
  .tl-group { grid-column: 1 / -1; display: flex; gap: 8px; align-items: center; width: 100%; text-align: left; margin-top: 8px;
    border: none; border-radius: 6px; padding: 6px 8px; background: var(--secondary-background-color); font-size: 14px; }
  .tl-arrow { width: 14px; }
  .tl-group-row { grid-column: 1 / -1; display: flex; align-items: center; gap: 4px; }
  .tl-group-row .tl-group { flex: 1; }
  .tl-add { flex: none; width: 36px; height: 34px; margin-top: 8px; padding: 0; font-size: 20px; font-weight: 700; border: none;
    background: var(--secondary-background-color); color: var(--homestead-accent, #3a7d44); border-radius: 6px; }
  .tl-band { position: absolute; height: 5px; border-radius: 3px; }
  .tl-pill { position: absolute; transform: translateX(-50%); z-index: 2; white-space: nowrap; font-size: 11px;
    font-weight: 700; color: #fff; background: #c0522f; border: 2px solid var(--card-background-color); border-radius: 11px;
    padding: 1px 7px; box-shadow: 0 1px 3px rgba(0, 0, 0, .3); }
  .tl-pill.span { transform: none; overflow: hidden; text-overflow: ellipsis; min-width: 18px; box-sizing: border-box; text-align: left; }
  .tl-pill.plan { background: #fff4e5; color: #8a4b08; border: 2px dashed #e0a458; box-shadow: none; }
  .tl-pill.warn { background: #a35c00; }
  .tl-pill.late { background: #b3261e; }
  .tl-pill-sample { display: inline-block; width: 22px; height: 10px; border-radius: 5px; background: #c0522f; margin-right: 4px; }
  .tl-pill-sample.plan { background: #fff4e5; border: 2px dashed #e0a458; box-sizing: border-box; }
  .cal-controls { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin: 6px 0; }
  .cal-controls .cal-arrow { min-width: 44px; min-height: 44px; font-size: 20px; padding: 0; }
  .cal-range { min-width: 170px; text-align: center; font-size: 16px; }
  .cal-controls .cal-list { margin-left: auto; }
  .narrow .cal-range { flex: 1; min-width: 0; }
  .narrow .cal-controls .cal-span, .narrow .cal-controls .cal-list { flex-basis: 100%; }
  .cal-filters { margin: 4px 0 8px; align-items: center; }
  .cal-filters .chip { cursor: pointer; border: 1px solid var(--divider-color); background: var(--card-background-color); min-height: 34px; }
  .cal-filters .chip.on { background: var(--homestead-accent, #3a7d44); color: #fff; border-color: transparent; }
  .tl-mark { position: absolute; top: 50%; transform: translateY(-50%); font-size: 14px; border: none; border-bottom: 3px solid transparent;
    background: none; padding: 0; line-height: 1; white-space: nowrap; }
  .tl-mark.event { transform: translate(-50%, -50%); }
  .tl-now { position: absolute; top: 0; bottom: -1px; width: 2px; margin-left: -1px; background: #1d4fd8; pointer-events: none; z-index: 1; }
  .tl-months .tl-track { height: 34px; }
  .tl-now-label { position: absolute; top: 18px; transform: translateX(-50%); font-size: 10px; font-weight: 700; color: #fff;
    background: #1d4fd8; border-radius: 4px; padding: 0 5px; white-space: nowrap; }
  .tl-row.planned .tl-label { font-style: italic; color: #8a4b08; }
  .legend { margin-bottom: 6px; }
  .legend button.chip { cursor: pointer; border: none; background: none; font: inherit; font-size: 13px; color: inherit; min-height: 32px; }
  .legend button.chip.off { opacity: .45; text-decoration: line-through; }
  .legend i { display: inline-block; width: 12px; height: 6px; border-radius: 2px; margin-right: 4px; }
  .chips { display: flex; flex-wrap: wrap; gap: 6px; }
  .chip { display: inline-flex; gap: 4px; align-items: center; padding: 2px 4px 2px 10px; border-radius: 14px; font-size: 13px;
    background: var(--secondary-background-color); color: var(--primary-text-color); }
  .chip button { border: none; background: none; padding: 0 6px; font-size: 14px; }
  /* ---------- Computer (0.27): menu on the left, grey ground, white cards ---------- */
  .layout:not(.narrow) { --hs-ground: color-mix(in srgb, var(--primary-background-color, #fafafa) 90%, #7b8aa3);
    --hs-soft: color-mix(in srgb, var(--homestead-accent, #2f7d4f) 14%, var(--card-background-color, #fff));
    display: grid; grid-template-columns: 232px minmax(0, 1fr); grid-template-rows: auto minmax(0, 1fr); }
  .layout:not(.narrow) header { grid-column: 1; grid-row: 1; height: auto; min-height: 64px; padding: 12px 10px 8px 14px;
    background: var(--card-background-color); color: var(--primary-text-color); border-right: 1px solid var(--divider-color); }
  .layout:not(.narrow) header h1 { font-size: 18px; font-weight: 700; }
  .layout:not(.narrow) .side-toggle { display: inline-block; color: var(--secondary-text-color); }
  .layout:not(.narrow) .side { grid-column: 1; grid-row: 2; display: flex; flex-direction: column; gap: 4px; min-height: 0; overflow-y: auto;
    background: var(--card-background-color); border-right: 1px solid var(--divider-color); padding: 4px 12px 16px; }
  .layout:not(.narrow) .body { grid-column: 2; grid-row: 2; background: var(--hs-ground); }
  .layout:not(.narrow) .topbar { grid-column: 2; grid-row: 1; display: flex; align-items: center; gap: 12px; padding: 14px 28px 6px 24px;
    background: var(--hs-ground); }
  .topbar h1 { flex: 1; margin: 0; font-size: 24px; font-weight: 700; color: var(--primary-text-color); min-width: 0;
    overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .top-actions { display: flex; gap: 8px; }
  .top-icon { position: relative; width: 42px; height: 42px; padding: 0; border-radius: 21px; border: none; background: var(--card-background-color);
    box-shadow: 0 1px 3px rgba(16, 24, 40, .1); font-size: 18px; }
  .top-icon .badge { position: absolute; top: -4px; right: -4px; min-width: 18px; height: 18px; border-radius: 9px; padding: 0 4px; box-sizing: border-box;
    background: var(--error-color, #db4437); color: #fff; font-size: 11px; font-weight: 700; line-height: 18px; }
  .layout:not(.narrow) header .map-toggle:not(.side-toggle) { display: none; }
  .notice-row { display: flex; align-items: center; gap: 10px; width: 100%; text-align: left; min-height: 48px; border: none; border-radius: 0;
    border-top: 1px solid var(--divider-color); background: none; padding: 6px 2px; }
  .notice-row .main { flex: 1; display: grid; min-width: 0; }
  .notice-row .main .sub { white-space: normal; }
  .notice-row.late .sub { color: var(--error-color, #b3261e); font-weight: 600; }
  .notice-row.warn strong { color: var(--warning-color, #b26a00); }
  .notice-icon { font-size: 20px; width: 28px; text-align: center; }
  .layout:not(.narrow) .tabs-bar { flex-direction: column; gap: 2px; padding: 0; border: none; background: none; overflow: visible; }
  .layout:not(.narrow) .tabs-bar button { display: flex; align-items: center; gap: 4px; min-height: 42px; padding: 0 12px; border: none; border-radius: 10px;
    text-align: left; font-size: 15px; font-weight: 500; color: var(--primary-text-color); }
  .layout:not(.narrow) .tabs-bar button:hover { background: var(--hs-ground); }
  .layout:not(.narrow) .tabs-bar button.active { background: var(--hs-soft); color: var(--homestead-accent, #2f7d4f); font-weight: 700; }
  .layout:not(.narrow) .tab-icon { width: 26px; margin-right: 6px; text-align: center; }
  .layout:not(.narrow) .chips-bar { flex-direction: column; align-items: stretch; gap: 2px; padding: 16px 0 0; border: none; background: none; overflow: visible; }
  .layout:not(.narrow) .chips-label { font-size: 11px; letter-spacing: .06em; text-transform: uppercase; padding: 0 12px 4px; }
  .layout:not(.narrow) .chip-short { justify-content: flex-start; gap: 10px; min-height: 38px; border: none; border-radius: 10px; background: none;
    font-weight: 500; padding: 0 12px; text-align: left; }
  .layout:not(.narrow) .chip-short:hover { background: var(--hs-ground); }
  .layout:not(.narrow) .chip-short.active { background: var(--hs-soft); color: var(--homestead-accent, #2f7d4f); font-weight: 700; }
  .layout:not(.narrow) .chip-short.add { border: 1px dashed var(--divider-color); justify-content: center; margin-top: 4px; }
  .layout.side-collapsed:not(.narrow) { grid-template-columns: 64px minmax(0, 1fr); }
  .side-collapsed:not(.narrow) header h1, .side-collapsed:not(.narrow) header .map-toggle:not(.side-toggle), .side-collapsed:not(.narrow) .tab-label,
  .side-collapsed:not(.narrow) .chip-label, .side-collapsed:not(.narrow) .chips-label { display: none; }
  .side-collapsed:not(.narrow) .side-toggle { transform: rotate(180deg); }
  .side-collapsed:not(.narrow) header, .side-collapsed:not(.narrow) .side { padding-left: 8px; padding-right: 8px; }
  .side-collapsed:not(.narrow) .tabs-bar button, .side-collapsed:not(.narrow) .chip-short { justify-content: center; padding: 0; }
  .side-collapsed:not(.narrow) .tab-icon { margin: 0; }
  .layout:not(.narrow) aside { background: var(--hs-ground); border-left: none; padding: 8px 20px 16px; }
  .layout:not(.narrow) .left-col { padding: 8px 0 16px 20px; gap: 16px; box-sizing: border-box; }
  .layout:not(.narrow) .map { border-radius: 16px; overflow: hidden; box-shadow: 0 1px 3px rgba(16, 24, 40, .1); }
  .layout.wide-tab:not(.narrow) aside { padding: 8px max(20px, calc((100% - 1180px) / 2)) 20px; }
  .layout:not(.narrow) aside :is(.seasons, .summary, .todo, .diary-box, .trust-today, .today-box, .home-card, .work-box, .quick-box,
    .repeat-box, .more-list, .plan-mini-card):not(:is(.home-card, .seasons, .today-box) *) {
    background: var(--card-background-color); border: none; border-radius: 16px; box-shadow: 0 1px 3px rgba(16, 24, 40, .08); padding: 14px 16px; }
  .layout:not(.narrow) aside .backup, .layout:not(.narrow) aside .filters { background: var(--card-background-color); border-radius: 16px; padding: 12px 16px; border: none; }
  .layout:not(.narrow) aside .more-list { padding: 0; }
  .layout:not(.narrow) .home-card h3, .layout:not(.narrow) .today-box h3 { font-size: 16px; }
  .layout:not(.narrow) button.primary { background: var(--homestead-accent, #2f7d4f); border-radius: 10px; }
  .layout:not(.narrow) .home-actions button, .layout:not(.narrow) aside button { border-radius: 10px; }
  /* Compact weather: one line of numbers per day. */
  .layout:not(.narrow) .days { grid-auto-columns: minmax(58px, 1fr); gap: 6px; background: var(--card-background-color); border-radius: 16px;
    box-shadow: 0 1px 3px rgba(16, 24, 40, .08); padding: 10px; }
  .layout:not(.narrow) .day-col { padding: 4px 2px 2px; border-width: 1px; background: var(--hs-ground); border-radius: 10px; }
  .layout:not(.narrow) .day-col .wx { font-size: 17px; line-height: 1.2; }
  .layout:not(.narrow) .day-col .t-line { font-size: 13px; }
  .layout:not(.narrow) .day-col .t-max { display: inline; font-size: 13px; }
  .layout:not(.narrow) .day-col .t-min { display: inline; color: #2b6cb0; }
  .layout:not(.narrow) .day-col .rain { min-height: 0; font-size: 11px; }
  .layout:not(.narrow) .trust-bars { padding: 2px 0; min-height: 0; }
  .layout:not(.narrow) .day-chips { min-height: 0; }
  .t-line .t-min { display: block; font-weight: 400; color: var(--secondary-text-color); }
  /* Zone and plant pages: plan above the small map. */
  .plan-mini { flex: none; background: var(--card-background-color); border-radius: 16px; box-shadow: 0 1px 3px rgba(16, 24, 40, .08); overflow: hidden; }
  .plan-mini-head { display: flex; align-items: center; gap: 8px; padding: 8px 12px; border-bottom: 1px solid var(--divider-color); }
  .plan-mini-head strong { flex: 1; }
  .plan-mini svg { display: block; width: 100%; height: 260px; cursor: pointer; }
  .garden-tab aside { width: 560px; max-width: 50%; }
  .garden-tab .home-card { margin-top: 12px; }
  .layout:not(.narrow) .home-zone { border: none; background: var(--hs-ground); border-radius: 12px; }
  .plant-tab .left-col { flex: 0 0 320px; }
  .plant-tab .map { flex: 0 0 240px; }
  .plant-tab aside { width: auto; max-width: none; flex: 1; }
  .plant-tab .plan-mini svg { height: 200px; }
  .plant-tab .plan-mini-head .sub { display: none; }
  .home-zone .main { flex: 1; display: grid; min-width: 0; }
  .edit-card { margin-top: 12px; }
  .edit-card summary { cursor: pointer; font-weight: 600; min-height: 32px; display: flex; align-items: center; }
  .page-crumbs { font-size: 12px; color: var(--secondary-text-color); margin-bottom: 4px; }
  .page-crumbs button { border: none; background: none; padding: 0; color: var(--homestead-accent, #2f7d4f); font-size: 12px; }

`;

export const REPORT_CSS = `
  body { font-family: Roboto, system-ui, sans-serif; color: #1f2420; margin: 24px; font-size: 13px; }
  h2 { font-size: 30px; margin: 4px 0 0; } h3 { font-size: 15px; margin: 14px 0 6px; }
  .sub { color: #5b6358; font-size: 12px; } .hint { color: #5b6358; }
  .report-head { border-bottom: 2px solid #3a7d44; padding-bottom: 10px; }
  .report-tiles { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin-top: 14px; }
  .report-tile { border: 1px solid #dfe3dc; border-radius: 8px; padding: 10px; display: flex; flex-direction: column; gap: 2px; }
  .report-tile strong { font-size: 20px; }
  .report-cols { display: grid; grid-template-columns: 1fr 1fr; gap: 20px; }
  .report-line { display: flex; justify-content: space-between; border-bottom: 1px solid #eef0ec; padding: 2px 0; }
  .report-foot { margin-top: 18px; border-top: 1px solid #dfe3dc; padding-top: 6px; }
  .report-climate table { border-collapse: collapse; width: 100%; } .report-climate th, .report-climate td { text-align: left; padding: 3px 8px; border-bottom: 1px solid #eef0ec; }
  .no-print { display: none; }
  @page { size: A4; margin: 14mm; }
`;
