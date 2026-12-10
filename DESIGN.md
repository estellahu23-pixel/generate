# DESIGN.md — 德州扑克练习室 ("Ice Deck")

This file is the source of truth for the look of the app. If `src/styles.css` drifts from it, this file wins.

## Context
- **Artifact:** a single-player training tool (an app, not a marketing site): a 6-max table, hand history with stats, and rules.
- **Audience:** one person (the owner), on desktop and phone, using it for long sessions.
- **Primary action:** decide Fold / Call / Raise quickly and read the hints.
- **Adjectives:** calm, precise, premium, quiet, blue.
- **Essence:** *ice-blue precision deck*.
- **Brief:** "蓝色简约高级", choosing light ice blue over the dark green casino felt (felt reads as 土, i.e. tacky).

## Aesthetic
Swiss-leaning minimalism on a cool, near-white field. Colour is reserved for the information that matters: your hand, the pot, money won or lost, and the primary action.
- **Rejected:** dark navy "pro terminal" (too heavy for long sessions) and a glassy fintech look (decorative).
- **Signature move:** serif numerals (Fraunces) on crisp white cards and stack values, set against a flat ice-blue oval table with one hairline inner rail. There is no felt, no texture and no glow.

## Typography
- **Display / numerals / card ranks / wordmark:** Fraunces Variable, self-hosted (latin woff2).
- **UI / body:** Instrument Sans Variable, self-hosted.
- **CJK** falls back to PingFang SC / YaHei / Songti.
- **Scale:** base 16px, ratio about 1.2 (minor third). Sizes: 13, 14, 15 (minimum for controls), 16, 19, 24, 34. Nothing smaller than 12px except inside the range-grid cells and the miniature cards in the hand log.
- Tabular numerals are on everywhere.

## Color (OKLCH)
- **Split:** 60 ice neutral, 30 navy ink, 10 cobalt.
- **Accent:** cobalt `oklch(0.5 0.15 248)` ≈ #0066b3. It is kept at hue 248, below the indigo/violet band.
- **Semantic colours:** success green (money won, winners), error red (money lost), and suit red/ink for the four suits.
- **Colour is never the only signal:** amounts always carry a +/− sign, and winners are also labelled with a hand name.

## Spacing, radius, shadow
- **Spacing:** 4px base (4, 8, 12, 16, 24, 32, 48). Spacing is tight inside a seat or card and generous between panels.
- **Radius:** two values only, 6px (controls, cards) and 14px (panels, seats).
- **Shadow:** soft elevation only (`--elev-1`, `--elev-2`). A border and a shadow are never stacked on the same element.

## Layout
- **Desktop:** the table with the action bar sits on the left, and the hand log is a sticky panel on the right.
- **Mobile:** a single column with the table first.
- **History:** a stat grid, then a position strip, then a table. Numbers are right-aligned; text is left-aligned.

## Components
- **Buttons are ranked by importance, not by meaning:**
  - Raise is filled cobalt (primary).
  - Call is outlined in ink (secondary).
  - Fold is a ghost button (tertiary).
- **States:** every button has hover, active (1px press), focus-visible (2px cobalt outline) and disabled states.
- **Presets** are quiet surface-2 chips.
- **Cards:** white with a Fraunces rank. The back is cobalt with a white border and an inset hairline.
- **Seats:**
  - The active seat gets an accent ring.
  - Folded seats fade to 45%.
  - A winner's hand name turns green; losing hand names stay muted.

### Range charts (GTO 范围)
- **Grid:** a 13×13 grid with square cells, suited hands in the upper-right half and offsuit hands in the lower-left.
- **Fill:** each cell is a left-to-right split in proportion to the frequencies: raise uses cobalt `--range-raise`, call uses sky `--range-call`, and fold uses surface-2. A halo in the colour behind the label keeps mixed cells readable.
- **Colour is never the only signal:**
  - each cell has a title and an aria-label giving the exact frequencies
  - the side panel shows the numbers
  - the legend lists the totals
- **Hint panel:** shows the chart for the current spot (a FreqBar plus the action in plain words) and links to the full chart with the hand selected.

### Range drill
- **Question card:** the situation in plain words, large hole cards and the hand label. Underneath is the usual ranked button row (Fold ghost, Call outline, Raise filled) with F, C and R key hints.
- **After answering:**
  - the best action gets a success ring
  - a wrong pick gets an error ring
  - a minority mixed action gets a neutral ring
  - the result shows a ✓ or × mark plus a word, never colour alone
- **Side column:** session stats in Fraunces numerals, a compact chart with the hand outlined, and weak spots.

### Equity calculator
- **Card slots:** empty slots have a dashed outline; filled slots are the white card face; the active slot gets a cobalt ring.
- **Card picker:** a 4×13 deck grid. Cards already in use fade to 18% opacity.
- **Results:** each player has a Fraunces equity number and a thin bar (cobalt for you, sky for opponents), with Win and Tie in small type.
- **Status line:** says whether the run is exact or a simulation, with the ± margin.

### Manual hand entry
- **Two columns:** the setup forms (game, players, board, card picker) sit on the left; on the right are the live table preview, the action entry and save.
- **Player rows:** the hero's row has an accent-soft wash. The small card slots (38×52) reuse the slot and picker pieces from the equity calculator.
- **Prompts:** a "需要你操作" step (fill the board, pick the winner) uses the warning-soft surface. The action buttons use the same ranked trio as the play table.
- **Mobile:** the table preview is hidden, and the action log carries the same information.

### Today (daily training and learning path)
- **Home tab:** the app now opens on 今日, and the last-used tab is remembered. Two columns: the daily card (title, current stage, goal meter, the plan mix, a big primary start button, a goal seg-group) and the review-deck card (due/total and a bar per Leitner box).
- **Streak:** a single Fraunces numeral in accent. No flames or confetti.
- **Heatmap:** 16 weeks × 7 days of 14px cells, in four steps from surface-2 to accent. Today has an ink ring and future days are transparent. Summary numbers sit beside it so the panel isn't mostly empty on desktop.
- **Path:** a numbered vertical list. The number disc is surface-2 by default, accent for the current stage and success with ✓ when done. Each milestone row is label + muted progress text, a 4px meter and a text link (去练 / 去打 / 去读). Stages are never locked.
- **Session runner:** a progress bar header with a 暂停 button, and the shared question card (max 860px, centred) with a small "why" chip (复习 in accent-soft, 你的漏洞 in error-soft, others neutral). The finish screen shows three Fraunces numbers and one primary button.
- **Shared cards:** the range and postflop question cards are now single components (`src/ui/questions.tsx`), used by both drill pages and the daily session.

### Postflop drills
- **Shared layout:** it reuses the range-drill frame: a controls panel, the question card, and a 320px side column. The type chips are grouped by 读牌 / 算数 / 实战, with the group name as the picker label.
- **Cards:** shown in labelled rows (你 / 对手 / 公共牌) at 60×84, or 50×70 on mobile. After a showdown answer, hole cards outside the best five are dimmed and the ones in it get the success ring.
- **Money:** the pot and bet are Fraunces numerals, not buried in the prompt.
- **Answer buttons:** an equal-width grid (4, 3 or 2 columns), with 1–4 kbd hints that are hidden on mobile. They use the same success/error rings as the range drill.
- **Formula line:** a surface-2 strip with tabular numerals under the verdict, so the arithmetic is visible.
- **Side column:** per-type accuracy with 专练 links, and a cheat sheet (formulas plus a bet-size → required equity / MDF table).

### Board analyzer (翻后训练 → 牌面分析器)
- **Mode switch:** a 练习 / 牌面分析器 segmented control at the top of the 翻后训练 page, remembered between visits.
- **Controls panel:** a matchup select (grouped into single-raised and 3Bet pots), four card slots (three Flop, one Turn), 随机 Flop and 清空 buttons, then the shared card picker.
- **Side panels:** two equal columns, preflop raiser first. Each shows the position in Fraunces, its role, an 有位置 / 没位置 tag, the range equity as a 34px numeral (accent for the raiser), and the share of two pair or better. A full-width split bar under them shows the equity ratio; the sample count and margin of error sit under that.
- **Distribution table:** one row per hand class. Tabular numerals with a thin bar; the side that has at least 3 points more gets bold text and an accent bar. On mobile the bars are hidden and only the numbers remain.
- **Advice panel:** texture tags as small surface-2 chips, the C-bet plan in an accent-tinted strip, reason bullets with accent markers, and a muted caveat that this is a heuristic rather than a solver.
- **Progressive equity:** the equity refines over animation frames, and the plan appears only after 8,000 samples so it doesn't flicker.

### Sync (多设备同步)
- **Header button:** a secondary button with an 8px status dot: grey when off, success green when synced, cobalt while syncing, error red (with red text) when the last sync failed. The label changes the same way: 同步 / 已同步 / 同步中… / 同步出错. On mobile it sits at the right of the logo row, and the nav wraps below.
- **Dialog:** a native `<dialog>` (520px, r-lg, elev-2, a 35% dark backdrop). It enters with a 160ms fade-up, and no animation under reduced motion. Esc and a backdrop click close it.
- **Sync code:** monospace on accent-soft, select-all on tap. When sync is on, it's masked after the first group until 显示 is pressed.
- **Turning sync off:** a muted danger link below a divider that asks for confirmation inline; there's no second modal.

### Coach
- **Verdict marks:** a 22px round mark (✓ good on success, ~ ok on muted, ! mistake on error). It never relies on colour alone: each mark has a symbol and an aria label.
- **Decision rows:** the street label, what you did, then the reason in muted text. The leak name is in error colour, followed by two text links (范围表 / 专练). In the replay the active step's row gets an accent-soft wash, and clicking a title jumps to that step.
- **Report:** the leaks are a numbered list. The numerals are Fraunces in error colour, and the count sits right-aligned. Each leak has advice capped at 70ch, example hands as chips, and one filled "专练" button (the only primary action per leak). The rate tables are right-aligned with tabular numerals, and a gap of 10 points or more (with n ≥ 5) turns red.
- **Table:** the "刚才这一步" panel sits above the hints during a hand; at the end of the hand it is replaced by the full-hand review.

## Motion
- Timing: 120ms / 200ms, ease-out.
- New cards fade and lift in. Nothing bounces, pulses or animates layout properties.
- `prefers-reduced-motion` keeps only an opacity fade and drops every movement.

## Iconography
A single spade glyph (the logo, favicon and app icon) in cobalt and white. Controls use text labels instead of an icon set. The ⏮ ⏭ replay buttons have aria-labels.

## Imagery
None. The cards and the table are the visuals.

## Dark mode
Not in scope (the owner chose light ice). If added later, design it from these tokens rather than inverting them.

## Accessibility
- Lighthouse Accessibility scores 100. Text meets AA (`--faint` was darkened to #677380).
- Touch targets are 30px or larger.
- Focus is visible on every control.
- Language: `zh-CN`.

## Tokens
See the `:root` block in `src/styles.css`. Fonts live in `node_modules/@fontsource-variable/*` and are bundled by Vite.

## Slop audit (2026-12-04)
- **Passed:**
  - no Inter/Roboto
  - no purple gradient
  - no gradient text
  - no glassmorphism
  - no glow
  - no blob radius above 16px
  - no stacked border plus shadow
  - buttons ranked by importance
  - numeric columns right-aligned with tabular-nums
  - reduced motion honoured
  - no console errors in the rendered checks of the table, result, history, replay, rules and mobile views
- **Watch:**
  - the accent sits near the edge of the blue/indigo band, so keep the hue at 250 or below
  - the CJK text uses the platform font, not the brand faces

## Changelog
- 2026-12-10: stack depth. The range page and drill gain a 筹码深度 control (chips on the chart page, a segmented control in the drill) using the existing chip/seg styles; 40BB charts label the re-raise 'All-in' in the legend. The table toolbar gains a 筹码 select next to 每手重置筹码.
- 2026-12-10: own-hand mistakes join the review deck. In a training session they render with the 错题重练 card (SpotCard, now keyboard-aware on its own) and a '复习 · 你的牌' why-chip in front of the source tag; the plan summary counts how many reviews come from your own hands.
- 2026-12-10: added 线下记账 as a nav tab. Eight stat tiles in the existing 4-up hairline grid (2-up on phones), values in the display face, green/red only for signed money. One-series line chart: 2px accent line from (0h, 0) over cumulative hours, recessive grid, a stronger zero line, money ticks on the left, dashed crosshair plus a 10px dot and a bordered tooltip on hover/touch; no legend (single series), the session table below is the table view. Breakdown tables (stakes, venue, state tags) right-align tabular numbers. The live-session card uses an accent border and a static dot.
- 2026-12-08: coach grades heads-up checks and first bets. Table hints gain a 下注还是 Check block: three tabular rows (Check, 1/3, 3/4 pot) with the rough value right-aligned; the best row gets the accent-soft fill and accent text, no extra colour. 错题重练 reuses the three-option grid for these spots.
- 2026-12-07: added 错题重练 as a third tab in 手牌记录. A progress panel (three display-face counters: 待重练, 已改掉, 共发现) sits above a drill card that reuses the post-flop drill grammar: meta row, muted street-by-street context list, CardRow for hole and board, 底池/要跟 money row, numbered option buttons (keys 1–3, Enter for next) and the shared result block with accent-marker reason list.
- 2026-12-07: added 读范围. Range composition is drawn as a stacked class bar (22px, r-sm, six fills from deep cobalt for strong hands through cobalt, sky, teal and sand to a pale grey for air; percentages inside segments of 12% or more), one bar per action with the combo count on the right and a shared legend. The table hints reuse a 14px bar without labels under each live opponent. Added the 读对手范围 guide chapter with an action-to-range table and a worked example whose numbers come from the model.
- 2026-12-05: added a seat HUD line (11px muted tabular numerals, 「VPIP/PFR · n 手」) under each stack, and a 盲猜对手 side panel: one row per hidden opponent with a muted stat strip (VPIP, PFR, 3Bet, AF with their values in fg semibold), a full-width guess select, a thin cobalt progress bar towards 30 hands and the reveal button. After the reveal each row gets a round mark (success ✓, warning-soft ≈, error ✗) and the true type with its typical numbers; the score uses display numerals. Hidden types show 「?」 in the seat tag. Passive bots now limp most of what they play so their stats match the guide.
- 2026-12-04: table hints gained postflop blocks split by hairlines (a muted label over a semibold line): your made hand, your draw with outs and the 2/4 estimate, equity against the live opponents' chart ranges, a tinted verdict strip (success-soft or error-soft) comparing it with pot odds, and each live opponent's type with one adjustment. Added a 60-second 限时速练 mode: a sticky timer row (tabular display numerals, a thin cobalt bar that shrinks with scaleX), a compact question card whose ring flashes success or error for 250ms, and an end screen with three display-numeral stats and a numbered miss list. Added 认牌型, 认听牌 and 认对手 question types and a 认识对手类型 chapter (a 2×2 tight/loose × aggressive/passive table and a VPIP/PFR table whose ranges never wrap). Fixed the answered drill card overflowing on phones: the next-row now wraps and the single-column body uses minmax(0, 1fr).
- 2026-12-04: server.js shuts down cleanly on SIGTERM (exit 0) and Railway starts it with node directly, so redeploys stop sending "deployment crashed" emails.
- 2026-12-04: fixed horizontal overflow on phones. The hand list hides its time column under 640px, tightens cell padding, stacks the flags and sits in its own scroll wrapper; chart kind groups put the label above the tabs; the equity range select is capped at the column width. Every tab checked at 375 and 393px.
- 2026-12-04: the table drawing became a shared SeatTable component and appears in position questions: seat names can be hidden (the player's seat gets an accent-soft fill and a dark ring), folded seats fade to 35%, and a 你 label sits under the player's seat.
- 2026-12-04: added a position chapter to the preflop guide with two drawings: an SVG table (ice felt, seats tinted by group: early surface, middle sky, late cobalt, blinds surface-2, a D chip by the button) and an order strip for preflop and postflop with the last actor in cobalt.
- 2026-12-04: the rules page is now split into three tabs (基础规则, 翻前基础, 翻后基础). The guide tabs show one chapter at a time beside a sticky chapter list (read chapters get a green check disc, the open one an accent-soft row), with a previous/next pager; on phones the list collapses into a 目录 toggle. Learning-path stages start with a 先读讲解 requirement.
- 2026-12-04: added an 8-chapter preflop guide to the rules page, ahead of the postflop guide, with the same chapter layout; the table of contents gained a 翻前基础 row. Range drill cards link to their chapter.
- 2026-12-04: the rules page gained a table of contents and an 8-chapter postflop guide (numbered chapter heads with a soft accent disc, blocks split by hairlines, compact tables, accent-soft example boxes with small cards, a 练这一章 chip row). Postflop question cards link to their chapter.
- 2026-12-04: added three turn question types (转牌好坏, 转牌第二枪, 面对第二枪) and a 转牌 stage in the learning path between flop and river. They reuse the existing postflop card; no new styles.
- 2026-12-04: reworked the learning path (13 stages, optional stages tagged 可选), added the opponent notes page (list cards with a style pill and tag outlines, an editor with chip pickers, a side guide of collapsible styles) and four postflop question types.
- 2026-12-04: added the short-stack charts (a third kind group, with stack and ante chip rows) and the river sizing drill. Postflop questions can now accept a near-best answer, shown with the mixed ring, and the five-option grid stacks Check full width on phones.
- 2026-12-04: added the blind-vs-blind charts (SB limp strategy, BB facing an SB limp) as a fourth kind in the 6 人桌 group.
- 2026-12-04: added the live cash preflop charts (9-handed Open and facing limps). The range page now groups chart kinds as 6 人桌 and 线下现金局, each with its own segmented control, and live charts carry an adjustments panel in the side column. Answer buttons read the spot's own labels (Iso Raise, 跟着 Limp, Check, 补齐).
- 2026-12-04: the sync dialog now shows record counts for this device and for the server, pulls when the window gets focus, and warns before joining with a code that has no data on the server (usually a one-letter typo).
- 2026-12-04: added multi-device sync (header status button and dialog).
- 2026-12-04: added an 安装到桌面 secondary button in the header. It shows only when the browser offers to install the app (Chrome / Edge) and is hidden on mobile.
- 2026-12-04: added the board analyzer (牌面分析器) as a second mode of 翻后训练, and a 牌面优势 question type.
- 2026-12-04: added a "为什么" block (surface-2 panel with accent bullets) to range answers and the chart's hand panel. Fixed the why-chip in the daily session picking up the coach report's leak-list styles (the modifier classes are now `why-*`).
- 2026-12-04: raised the type scale by one step (base 15 → 16px, smallest 12 → 13px) after feedback that text was hard to read, and raised the 10–11px labels to 12px.
- 2026-12-04: added the Today tab (daily session, spaced-repetition review deck, heatmap and learning path), and extracted the question cards into shared components.
- 2026-12-04: added the postflop fundamentals drills page (翻后训练).
- 2026-12-04: added coach mode (live feedback at the table, a review section in the replay, and the leak report under hand history).
- 2026-12-04: added manual hand entry. The table layout now supports 2–9 seats with the hero rotated to the bottom.
- 2026-12-04: added the equity calculator, and the mobile nav now scrolls sideways instead of wrapping.
- 2026-12-04: added the range drill (question card, verdict states and the compact chart).
- 2026-12-04: added the GTO range-chart page and the chart-based preflop hint, plus the range-raise, range-call and range-fold tokens.
- **2026-12-04:** first version of the "Ice Deck" redesign, replacing the dark green felt.
