import { useEffect, useMemo, useRef, useState } from 'react';
import { BOT_PROFILES, BotStyle, decide } from '../ai/bot';
import { handLabel } from '../engine/cards';
import { equityVsRandom, preflopPercentile } from '../engine/equity';
import {
  applyAction, GameState, legalActions, PlayerAction, positionName, potSize, startHand, STREET_NAMES,
} from '../engine/game';
import { ctxFromGame, Decision, gradePostflop, gradePreflop, villainRange } from '../coach/coach';
import { betSpot, gradeBetCheck } from '../coach/betting';
import { EquityCalc, PlayerSpec } from '../engine/calc';
import { OPP_BY_TAG } from '../opponents/types';
import { addToHud, Hud, hudLine, SeatStats } from '../opponents/hud';
import { BlindRound, BlindStats, gradeGuess, loadBlindStats, loadRound, newRound, saveBlindStats, saveRound } from '../opponents/blind';
import BlindPanel from './BlindPanel';
import { drawsOf, drawText, madeHand, rule24 } from '../postflop/hand';
import { CLASSES, Dist } from '../postflop/board';
import { lineFromActions, readLine } from '../postflop/readrange';
import { CLASS_SHORT, ClassBar, ClassLegend } from './questions';
import { freqOf, spotForGame } from '../gto/ranges';
import { addHand, recordFromGame } from '../storage';
import { learnFromHand } from '../train/record';
import { CoachSummary, DecisionItem, DecisionList } from './Coach';
import { describeFreq, FreqBar, RangeFocus } from './Ranges';
import { CardView, describeAction, fmtBB, fmtSigned, SeatView, TableView } from './common';

const SB = 50, BB = 100;
export const DEPTH_CHOICES = [20, 40, 100, 200];
const hudText = (s: SeatStats | undefined) => `${hudLine(s)} · ${s?.hands ?? 0} 手`;
const NAMES = ['你', '阿杰', '小美', '老王', 'Lucy', '大刘'];

export const LINEUPS: Record<string, { label: string; styles: BotStyle[] }> = {
  mixed: { label: '混合桌（各种风格）', styles: ['tag', 'lag', 'nit', 'station', 'fish'] },
  soft: { label: '软桌（新手多）', styles: ['fish', 'station', 'fish', 'nit', 'station'] },
  tough: { label: '硬桌（常规玩家）', styles: ['tag', 'lag', 'tag', 'lag', 'tag'] },
};

const TABLE_KEY = 'poker.table.v1';
interface SavedTable {
  stacks: number[]; button: number; handNo: number; game: GameState | null; session: { hands: number; net: number };
  /** Old saves: the lineup name of the hand on the table. */
  handLineup?: string;
  /** The opponents' styles and blind mode the hand on the table was dealt with. */
  handStyles?: BotStyle[];
  handBlind?: boolean;
  /** HUD stats and the lineup they belong to (they reset when the opponents change). */
  hud?: Hud;
  hudKey?: string;
}
function loadTable(): SavedTable | null {
  try {
    const t = JSON.parse(localStorage.getItem(TABLE_KEY) || 'null');
    return t && Array.isArray(t.stacks) && t.stacks.length === 6 ? t : null;
  } catch {
    return null;
  }
}

const SETTINGS_KEY = 'poker.settings.v1';
/** depth: starting stack in BB (the charts and the coach switch tables by stack size). */
interface Settings { lineup: string; hints: boolean; coach: boolean; autoNext: boolean; fast: boolean; reset100: boolean; hud: boolean; blind: boolean; depth: number }
const loadSettings = (): Settings => ({
  lineup: 'mixed', hints: true, coach: true, autoNext: false, fast: false, reset100: true, hud: true, blind: false, depth: 100,
  ...JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}'),
});

export default function PlayTable({ onHandSaved, onOpenRange }: { onHandSaved: () => void; onOpenRange: (f: RangeFocus) => void }) {
  const [settings, setSettings] = useState<Settings>(loadSettings);
  const set = (patch: Partial<Settings>) => {
    const s = { ...settings, ...patch };
    setSettings(s);
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
  };
  const START = settings.depth * BB;
  // A new depth applies from the next hand for everyone.
  const depthChanged = useRef(false);

  // Table state survives page refreshes (stacks, button, the hand in progress, session totals).
  const [saved] = useState(loadTable);
  const [stacks, setStacks] = useState<number[]>(saved?.stacks ?? Array(6).fill(START));
  const [button, setButton] = useState(saved?.button ?? Math.floor(Math.random() * 6));
  const [handNo, setHandNo] = useState(saved?.handNo ?? 0);
  const [game, setGame] = useState<GameState | null>(saved?.game ?? null);
  const [session, setSession] = useState(saved?.session ?? { hands: 0, net: 0 });
  // 盲猜: hidden random opponent types, read from the HUD and guessed in the side panel.
  const [round, setRoundState] = useState<BlindRound | null>(loadRound);
  const setRound = (r: BlindRound | null) => { saveRound(r); setRoundState(r); };
  const [blindStats, setBlindStats] = useState<BlindStats>(loadBlindStats);
  const chosenStyles: BotStyle[] = settings.blind && round ? round.styles : LINEUPS[settings.lineup].styles;
  const chosenKey = settings.blind && round ? `blind:${round.id}` : `lineup:${chosenStyles.join()}`;
  const [handStyles, setHandStyles] = useState<BotStyle[]>(
    saved?.handStyles ?? (saved?.handLineup && LINEUPS[saved.handLineup] ? LINEUPS[saved.handLineup].styles : chosenStyles));
  const [handBlind, setHandBlind] = useState(saved?.handBlind ?? settings.blind);
  const [handKey, setHandKey] = useState(saved?.hudKey ?? chosenKey);
  // The opponents of the hand on the table; a different choice applies from the next hand.
  const activeStyles = game ? handStyles : chosenStyles;
  const activeKey = game ? handKey : chosenKey;
  const blindNow = game ? handBlind : settings.blind;
  const hideTypes = blindNow && !!round && !round.revealed;
  const styles: (BotStyle | 'hero')[] = useMemo(() => ['hero', ...activeStyles], [activeStyles.join()]); // eslint-disable-line react-hooks/exhaustive-deps
  const pendingLineup = !!game && chosenKey !== handKey;
  const [hudAll, setHudAll] = useState<{ key: string; hud: Hud }>({ key: saved?.hudKey ?? '', hud: saved?.hud ?? {} });
  // Stats only describe the opponents they were collected on.
  const hud: Hud = hudAll.key === activeKey ? hudAll.hud : {};
  // A finished hand restored from storage was already saved to the history.
  const savedHand = useRef(saved?.game?.result ? saved.game.handNo : -1);

  useEffect(() => {
    const t: SavedTable = { stacks, button, handNo, game, session, handStyles, handBlind, hud: hudAll.hud, hudKey: hudAll.key };
    localStorage.setItem(TABLE_KEY, JSON.stringify(t));
  }, [stacks, button, handNo, game, session, handStyles, handBlind, hudAll]);

  const resetTable = () => {
    if (game && !game.result && !confirm('这手牌还没打完，确定要重新开局吗？（已保存的手牌记录不受影响）')) return;
    setStacks(Array(6).fill(START));
    setGame(null);
    setHandNo(0);
    setSession({ hands: 0, net: 0 });
    setHudAll({ key: '', hud: {} });
    savedHand.current = -1;
  };
  // With "每手 100BB" every hand starts fresh, so you can never be broke between hands.
  const heroBroke = !settings.reset100 && stacks[0] < BB;

  const deal = () => {
    if (heroBroke) return;
    // 每手重置: everyone starts every hand at the chosen depth (what the charts for that depth assume).
    // Otherwise stacks carry over, and bots that drop below 40% of it reload so the table keeps its depth.
    const st = settings.reset100 || depthChanged.current ? Array(6).fill(START) : stacks.map((s, i) => (i > 0 && s < START * 0.4 ? START : s));
    depthChanged.current = false;
    const btn = (button + 1) % 6;
    setStacks(st);
    setButton(btn);
    setHandNo(handNo + 1);
    setHandStyles(chosenStyles);
    setHandBlind(settings.blind);
    setHandKey(chosenKey);
    setGame(startHand(st.map((s, i) => ({ name: NAMES[i], stack: s })), btn, SB, BB, handNo + 1));
  };

  const rebuy = () => setStacks((s) => [START, ...s.slice(1)]);
  const betweenHands = !game || !!game.result;

  // Drive bots and finish hands.
  useEffect(() => {
    if (!game) return;
    if (game.result) {
      if (savedHand.current !== game.handNo) {
        savedHand.current = game.handNo;
        const rec = recordFromGame(game, styles);
        addHand(rec);
        // Postflop decisions the coach already graded during the hand are reused; otherwise graded now, off the click.
        const post = settings.coach && graded.current.hand === game.handNo
          ? [...graded.current.byIndex.entries()].filter(([i, d]) => d && game.actions[i].street !== 'preflop').map(([, d]) => d!)
          : undefined;
        const allPost = !!post && game.actions.every((a, i) => a.seat !== 0 || a.street === 'preflop' || a.type === 'post' || graded.current.byIndex.has(i));
        setTimeout(() => learnFromHand(rec, allPost ? post : undefined), 0);
        setStacks(game.players.map((p) => p.stack));
        setSession((s) => ({ hands: s.hands + 1, net: s.net + game.result!.net[0] }));
        setHudAll((h) => ({ key: handKey, hud: addToHud(h.key === handKey ? h.hud : {}, game) }));
        onHandSaved();
      }
      return;
    }
    if (game.toAct !== null && game.toAct !== 0) {
      const heroOut = game.players[0].folded || game.players[0].allIn;
      const delay = settings.fast || heroOut ? 250 : 750;
      const t = setTimeout(() => {
        const g2 = structuredClone(game);
        applyAction(g2, decide(g2, styles[g2.toAct!] as BotStyle));
        setGame(g2);
      }, delay);
      return () => clearTimeout(t);
    }
  }, [game, styles, settings.fast, onHandSaved]);

  // Auto-deal the next hand.
  useEffect(() => {
    if (!game?.result || !settings.autoNext || heroBroke) return;
    const t = setTimeout(deal, 2500);
    return () => clearTimeout(t);
  });

  const act = (a: PlayerAction) => {
    if (!game || game.toAct !== 0) return;
    const g2 = structuredClone(game);
    applyAction(g2, a);
    setGame(g2);
  };

  const legal = game && game.toAct === 0 ? legalActions(game) : null;

  // Coach: grade each hero decision once (postflop grading runs a simulation, so results are cached per action).
  const graded = useRef<{ hand: number; byIndex: Map<number, Decision | null> }>({ hand: -1, byIndex: new Map() });
  const heroActs = game ? game.actions.filter((a) => a.seat === 0 && a.type !== 'post').length : 0;
  const decisions: Decision[] = useMemo(() => {
    if (!game || !settings.coach) return [];
    if (graded.current.hand !== game.handNo) graded.current = { hand: game.handNo, byIndex: new Map() };
    const ctx = ctxFromGame(game);
    const out: Decision[] = [];
    ctx.actions.forEach((a, i) => {
      if (a.seat !== 0 || a.type === 'post') return;
      if (!graded.current.byIndex.has(i)) graded.current.byIndex.set(i, a.street === 'preflop' ? gradePreflop(ctx, i) : gradePostflop(ctx, i) ?? gradeBetCheck(ctx, i));
      const d = graded.current.byIndex.get(i);
      if (d) out.push(d);
    });
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game?.handNo, heroActs, settings.coach, !!game?.result]);
  const lastDecision = decisions[decisions.length - 1];

  // ---- Seats ----
  const seats: SeatView[] = (game ? game.players : stacks.map((s, i) => ({ seat: i, name: NAMES[i], stack: s }))).map((p, i) => {
    const gp = game?.players[i];
    const res = game?.result;
    const streetActions = game ? game.actions.filter((a) => a.seat === i && a.street === game.street && a.type !== 'post') : [];
    const last = streetActions[streetActions.length - 1];
    const shown = res?.shown[i];
    const winner = !!res && res.pots.some((pot) => pot.winners.includes(i));
    return {
      name: p.name,
      tag: i === 0 ? undefined : hideTypes ? '?' : BOT_PROFILES[styles[i] as BotStyle].label,
      hud: settings.hud || hideTypes ? hudText(hud[i]) : undefined,
      stack: fmtBB(game?.result ? stacks[i] : p.stack, BB),
      cards: gp?.hole ?? [],
      faceUp: i === 0 || (!!res && !!shown),
      folded: !!gp?.folded,
      bet: gp && gp.bet > 0 && !res ? fmtBB(gp.bet, BB) : undefined,
      position: positionName(i, game ? game.button : button),
      isButton: (game ? game.button : button) === i,
      acting: game?.toAct === i,
      winner,
      actionText: res ? (res.net[i] > 0 ? fmtSigned(res.net[i], BB) : undefined) : gp?.folded ? 'Fold' : last ? describeAction(last, BB) : undefined,
      handName: shown?.name,
      bestCards: shown?.best,
      isHero: i === 0,
    };
  });

  const resultText = game?.result
    ? game.result.pots.map((pot, k) => {
        const names = pot.winners.map((w) => game.players[w].name).join('、');
        const how = game.result!.showdown ? `（${game.result!.shown[pot.winners[0]].name}）` : '';
        const label = game.result!.pots.length > 1 ? (k === 0 ? 'Main Pot' : `Side Pot ${k}`) : 'Pot';
        return `${names} 赢得 ${label} ${fmtBB(pot.amount, BB)}${how}`;
      })
    : [];

  return (
    <div className="play">
      <div className="play-main">
        <div className="toolbar">
          <label>
            对手：
            <select value={settings.lineup} onChange={(e) => set({ lineup: e.target.value })} disabled={settings.blind} title={settings.blind ? '盲猜模式下对手类型随机' : undefined}>
              {Object.entries(LINEUPS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
            </select>
            {pendingLineup && <span className="toolbar-note">下一手生效</span>}
          </label>
          <label title="对手头像下显示 VPIP/PFR 和手数，在这张桌上打得越多越准"><input type="checkbox" checked={settings.hud} onChange={(e) => set({ hud: e.target.checked })} /> HUD 数据</label>
          <label title="对手类型随机并隐藏，靠 HUD 和他们的打法来猜，猜完揭晓">
            <input type="checkbox" checked={settings.blind} onChange={(e) => { set({ blind: e.target.checked }); if (e.target.checked && !round) setRound(newRound()); }} /> 盲猜对手
          </label>
          <label title="行动前显示 GTO 范围和胜率"><input type="checkbox" checked={settings.hints} onChange={(e) => set({ hints: e.target.checked })} /> 显示提示</label>
          <label title="每次行动后点评，这手结束后总结"><input type="checkbox" checked={settings.coach} onChange={(e) => set({ coach: e.target.checked })} /> 教练点评</label>
          <label><input type="checkbox" checked={settings.autoNext} onChange={(e) => set({ autoNext: e.target.checked })} /> 自动下一手</label>
          <label><input type="checkbox" checked={settings.fast} onChange={(e) => set({ fast: e.target.checked })} /> 快速</label>
          <label title="每手开始时所有人都重置为 100BB（GTO 范围表按 100BB 计算）。关掉后筹码会一手手延续。">
            <input type="checkbox" checked={settings.reset100} onChange={(e) => set({ reset100: e.target.checked })} /> 每手重置筹码
          </label>
          <label title="所有人的起始筹码。范围表、提示和教练会按筹码深度换表：20BB 以下看全下或弃牌，40BB 和 200BB 有各自的表">
            筹码
            <select value={settings.depth} onChange={(e) => {
              const d = Number(e.target.value);
              set({ depth: d });
              if (betweenHands) setStacks(Array(6).fill(d * BB)); else depthChanged.current = true;
            }}>
              {DEPTH_CHOICES.map((d) => <option key={d} value={d}>{d}BB</option>)}
            </select>
          </label>
          {!settings.reset100 && betweenHands && stacks[0] < START && stacks[0] >= BB && (
            <button onClick={rebuy}>补码到 {settings.depth}BB</button>
          )}
          {betweenHands && session.hands > 0 && <button onClick={resetTable}>重新开局</button>}
          <span className="session" title="从打开牌桌或「重新开局」起累计的手数和盈亏（不受每手重置影响）">本次：{session.hands} 手，<b className={session.net >= 0 ? 'pos' : 'neg'}>{fmtSigned(session.net, BB)}</b></span>
        </div>

        <TableView
          seats={seats}
          board={game?.board ?? []}
          potText={game ? `Pot ${fmtBB(potSize(game), BB)}` : ''}
          center={
            !game ? (
              <button className="primary big" onClick={deal}>开始发牌</button>
            ) : game.result ? (
              <div className="result">
                {resultText.map((t, i) => <div key={i}>{t}</div>)}
                {heroBroke ? (
                  <button className="primary" onClick={rebuy}>筹码输光了，重新买入 100BB</button>
                ) : (
                  <button className="primary" onClick={deal}>下一手 ▶</button>
                )}
              </div>
            ) : null
          }
        />

        <ActionBar game={game} legal={legal} act={act} />
      </div>

      <aside className="play-side">
        {settings.coach && game?.result && (
          <div className="panel coach-panel">
            <h3>这手牌点评</h3>
            <CoachSummary decisions={decisions} />
            <DecisionList decisions={decisions} onOpenRange={onOpenRange} />
          </div>
        )}
        {settings.coach && game && !game.result && lastDecision && (
          <div className="panel coach-panel">
            <h3>刚才这一步</h3>
            <ul className="coach-list"><DecisionItem d={lastDecision} onOpenRange={onOpenRange} /></ul>
          </div>
        )}
        {(settings.blind || blindNow) && round && (
          <BlindPanel
            round={round}
            hud={blindNow && activeKey === `blind:${round.id}` ? hud : {}}
            names={NAMES}
            positions={NAMES.map((_, i) => positionName(i, game ? game.button : button))}
            canStartNew={betweenHands}
            stats={blindStats}
            onGuess={(seat, v) => setRound({ ...round, guesses: { ...round.guesses, [seat]: v } })}
            onReveal={() => {
              const res = round.styles.map((st, k) => gradeGuess(round.guesses[k + 1], st));
              const st: BlindStats = {
                rounds: blindStats.rounds + 1,
                seats: blindStats.seats + res.filter((r) => r !== 'none').length,
                right: blindStats.right + res.filter((r) => r === 'right').length,
                close: blindStats.close + res.filter((r) => r === 'close').length,
              };
              saveBlindStats(st);
              setBlindStats(st);
              setRound({ ...round, revealed: true });
            }}
            onNew={() => setRound(newRound())}
          />
        )}
        {settings.hints && game && !game.result && !game.players[0].folded && <Hints game={game} onOpenRange={onOpenRange} styles={styles} hideTypes={hideTypes} hud={hud} />}
        <HandLog game={game} />
      </aside>
    </div>
  );
}

function ActionBar({ game, legal, act }: { game: GameState | null; legal: ReturnType<typeof legalActions>; act: (a: PlayerAction) => void }) {
  const [to, setTo] = useState(0);
  const key = game ? `${game.handNo}-${game.actions.length}` : '';
  useEffect(() => {
    if (legal) setTo(legal.minTo);
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!game || !legal) {
    return <div className="action-bar waiting">{game && !game.result ? '等待其他玩家行动…' : ' '}</div>;
  }
  const pot = potSize(game);
  const facing = game.currentBet;
  const presets: [string, number][] =
    game.street === 'preflop'
      ? facing <= game.bb
        ? [['2.5BB', 2.5 * game.bb], ['3BB', 3 * game.bb], ['4BB', 4 * game.bb]]
        : [['3x', facing * 3], ['4x', facing * 4]]
      : [
          ['1/3 Pot', facing + (pot + legal.callAmount) / 3],
          ['1/2 Pot', facing + (pot + legal.callAmount) / 2],
          ['2/3 Pot', facing + ((pot + legal.callAmount) * 2) / 3],
          ['Pot', facing + pot + legal.callAmount],
        ];
  const clamp = (v: number) => Math.max(legal.minTo, Math.min(legal.maxTo, Math.round(v / game.sb) * game.sb));
  const isBet = facing === 0;
  const allIn = to >= legal.maxTo;

  return (
    <div className="action-bar">
      <div className="buttons">
        {legal.canFold && <button className="fold" onClick={() => act({ type: 'fold' })}>Fold</button>}
        {legal.canCheck ? (
          <button className="call" onClick={() => act({ type: 'check' })}>Check</button>
        ) : (
          <button className="call" onClick={() => act({ type: 'call' })}>
            Call {fmtBB(legal.callAmount, game.bb)}
            {legal.callAmount >= game.players[0].stack ? ' (All-in)' : ''}
          </button>
        )}
        {legal.canRaise && (
          <button className="raise" onClick={() => act({ type: 'raise', to })}>
            {allIn ? 'All-in' : isBet ? 'Bet' : 'Raise to'} {fmtBB(to, game.bb)}
          </button>
        )}
      </div>
      {legal.canRaise && (
        <div className="sizing">
          {presets.map(([label, v]) => (
            <button key={label} className="preset" onClick={() => setTo(clamp(v))}>{label}</button>
          ))}
          <button className="preset" onClick={() => setTo(legal.maxTo)}>All-in</button>
          <input
            type="range"
            min={legal.minTo}
            max={legal.maxTo}
            step={game.sb}
            value={to}
            onChange={(e) => setTo(Number(e.target.value))}
          />
        </div>
      )}
    </div>
  );
}

function Hints({ game, onOpenRange, styles, hideTypes, hud }: { game: GameState; onOpenRange: (f: RangeFocus) => void; styles: (BotStyle | 'hero')[]; hideTypes: boolean; hud: Hud }) {
  const hero = game.players[0];
  const live = game.players.filter((p) => !p.folded && p.seat !== 0);
  const opponents = live.length;
  const boardKey = game.board.join(',');
  const post = game.board.length >= 3;
  // Equity against what the opponents' preflop actions say they hold (6-max charts), or random hands.
  const eq = useMemo(() => {
    const random = equityVsRandom(hero.hole, game.board, Math.max(1, opponents), 2000);
    if (!post || !opponents) return { value: random, vsRange: false };
    const ctx = ctxFromGame(game);
    const ranges = live.map((p) => villainRange(ctx, p.seat));
    if (ranges.every((r) => !r)) return { value: random, vsRange: false };
    try {
      const specs: PlayerSpec[] = [{ kind: 'cards', cards: hero.hole }, ...ranges.map((text) => ({ kind: 'range' as const, text }))];
      return { value: new EquityCalc(specs, game.board, 2000).runAll().equity[0], vsRange: true };
    } catch {
      return { value: random, vsRange: false };
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game.handNo, boardKey, opponents]);
  // What each live opponent's line says about his hand (charts preflop, rules of thumb after).
  const reads = useMemo(() => {
    const out = new Map<number, Dist>();
    if (!post) return out;
    const ctx = ctxFromGame(game);
    for (const p of live) {
      const range = villainRange(ctx, p.seat);
      if (!range) continue;
      const r = readLine(range, game.board, lineFromActions(game.actions, p.seat), hero.hole, '');
      if (r.combos.length) out.set(p.seat, r.steps[r.steps.length - 1].dist);
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game.handNo, boardKey, game.actions.length]);
  // Nobody has bet yet and it is heads-up: what checking and two bet sizes are worth, roughly.
  const bet = useMemo(() => {
    if (!post || game.toAct !== 0) return null;
    return betSpot(ctxFromGame(game), game.actions, game.street);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game.handNo, boardKey, game.actions.length, game.toAct]);
  const pos = positionName(0, game.button);
  const label = handLabel(hero.hole[0], hero.hole[1]);
  const pct = preflopPercentile(hero.hole[0], hero.hole[1]);
  const legal = game.toAct === 0 ? legalActions(game) : null;
  const pot = potSize(game);
  const chart = game.street === 'preflop' && game.toAct === 0 ? spotForGame(game) : null;
  const made = post ? madeHand(hero.hole, game.board) : null;
  const draws = post && game.board.length < 5 ? drawsOf(hero.hole, game.board) : null;
  const need = legal && legal.callAmount > 0 ? legal.callAmount / (pot + legal.callAmount) : null;
  const P = (x: number) => `${(x * 100).toFixed(0)}%`;

  return (
    <div className="panel hints">
      <h3>提示</h3>
      <div className="hint-row"><span>你的位置</span><b>{pos}</b></div>
      <div className="hint-row"><span>Hand</span><b>{label}（前 {(pct * 100).toFixed(0)}%）</b></div>
      {chart?.spot && (() => {
        const f = freqOf(chart.spot, label);
        return (
          <div className="gto-hint">
            <div className="gto-hint-head">
              <span>GTO 范围 · {chart.spot.title}</span>
              <button className="link" onClick={() => onOpenRange({ spotId: chart.spot.id, hand: label })}>查看范围表</button>
            </div>
            <FreqBar f={f} className="lg" />
            <div className="gto-hint-action">{f.fold >= 0.999 ? 'Fold' : describeFreq(chart.spot, f)}</div>
            <div className="gto-hint-size">{f.raise > 0 ? chart.spot.sizing : ''}</div>
            {chart.caveat && <div className="hint-note">{chart.caveat}</div>}
          </div>
        );
      })()}
      {chart && !chart.spot && <div className="hint-note">{chart.reason}</div>}

      {made && (
        <div className="hint-block">
          <div className="hint-label">你现在的牌</div>
          <div className="hint-main">{made.text}</div>
        </div>
      )}
      {draws && draws.kind !== 'none' && (
        <div className="hint-block">
          <div className="hint-label">听牌</div>
          <div className="hint-main">{drawText(draws)}</div>
          <div className="hint-sub">
            2/4 法则：下一张约 {rule24(draws.outs.length, 1)}%
            {game.board.length === 3 && <>，到 River 约 {rule24(draws.outs.length, 2)}%（只在全下、一定能看到两张时用）</>}
          </div>
        </div>
      )}

      <div className="hint-row">
        <span>Equity（{eq.vsRange ? `对 ${opponents} 个对手可能的范围` : `对 ${opponents} 个随机手牌`}）</span>
        <b>{(eq.value * 100).toFixed(1)}%</b>
      </div>
      {need !== null && legal && (
        <>
          <div className="hint-row">
            <span>Pot Odds（需要的 Equity）</span>
            <b>{(need * 100).toFixed(1)}%</b>
          </div>
          {post && <div className={`hint-verdict ${eq.value >= need ? 'ok' : 'bad'}`}>
            {eq.value >= need + 0.05
              ? `胜率 ${P(eq.value)} 高于需要的 ${P(need)}，跟注长期是赚的。`
              : eq.value >= need
                ? `胜率 ${P(eq.value)} 刚好够（需要 ${P(need)}），跟或弃差别不大。`
                : `胜率 ${P(eq.value)} 低于需要的 ${P(need)}，${game.street === 'river' ? '跟注长期亏钱' : '光靠胜率不够跟，除非对手常诈唬或后面能多赢'}。`}
          </div>}
          <div className="hint-note">
            Call {fmtBB(legal.callAmount, game.bb)} 去赢 {fmtBB(pot, game.bb)}。
            {eq.vsRange ? '范围按对手翻前的动作从范围表估计，没算他翻后的下注：他下注后通常比这更强。' : '对手 Bet 时手牌通常比随机牌强，实际 Equity 会更低。'}
          </div>
        </>
      )}

      {bet && (() => {
        const best = bet.options.reduce((x, y) => (y.ev > x.ev ? y : x));
        return (
          <div className="hint-block">
            <div className="hint-label">下注还是 Check</div>
            <ul className="hint-bets">
              {bet.options.map((o) => (
                <li key={o.key} className={o === best ? 'best' : undefined}>
                  <span>{o.key === 'check' ? 'Check' : `${o.label}（${fmtBB(o.bet, game.bb)}）`}</span>
                  <b>{fmtBB(o.ev, game.bb)}</b>
                </li>
              ))}
            </ul>
            <div className="hint-sub">
              按他到现在的动作缩窄后，你对他的范围约 {P(bet.eqAll)}。{best.key === 'check'
                ? (bet.eqAll >= 0.5 ? '中等牌：下注后跟你的多是更好的牌，Check 更好。' : '下注他弃得不够多，Check 更好。')
                : best.eq >= 0.5 ? `他跟注的牌里你仍有 ${P(best.eq)}，下注拿价值。` : `他约 ${P(1 - best.cont)} 会弃牌，可以诈唬。`}
            </div>
            <div className="hint-note">数字是粗算的「平均能从底池拿回多少」，没算后面几条街，只供参考。</div>
          </div>
        );
      })()}

      {live.length > 0 && (
        <div className="hint-block">
          <div className="hint-label">还在牌局里的对手</div>
          <ul className="hint-opps">
            {live.map((p) => {
              const st = styles[p.seat];
              const o = st !== 'hero' ? OPP_BY_TAG.get(BOT_PROFILES[st].label) : undefined;
              const d = reads.get(p.seat);
              const read = d && (
                <div className="hint-read">
                  <ClassBar dist={d} className="sm" />
                  <div className="hint-sub">范围估计：{CLASSES.filter((k) => d[k] >= 0.01).sort((a, b) => d[b] - d[a]).slice(0, 3).map((k) => `${CLASS_SHORT[k]} ${Math.round(d[k] * 100)}%`).join('、')}</div>
                </div>
              );
              if (hideTypes) {
                return (
                  <li key={p.seat}>
                    <b>{p.name}</b> <span className="hint-tag">类型待猜</span>
                    <div className="hint-sub">HUD {hudText(hud[p.seat])}。先判断他是哪类，再想怎么针对。</div>
                    {read}
                  </li>
                );
              }
              return (
                <li key={p.seat}>
                  <b>{p.name}</b> <span className="hint-tag">{o ? o.name : st !== 'hero' ? BOT_PROFILES[st].label : ''}</span>
                  {o && <div className="hint-sub">{o.vs}</div>}
                  {read}
                </li>
              );
            })}
          </ul>
        </div>
      )}
      {reads.size > 0 && <ClassLegend />}
      <div className="hint-foot">GTO 范围按你的筹码换表：100BB 是近似 Solver 范围，40BB、200BB 由它按筹码深度调整推出，20BB 及以下用全下或弃牌表；Equity 是模拟结果。范围估计按常规玩家的打法从他翻前和翻后的动作推算，对跟注站、疯狂玩家会偏。</div>
    </div>
  );
}

function HandLog({ game }: { game: GameState | null }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.scrollTo({ top: ref.current.scrollHeight });
  }, [game?.actions.length, game?.result]);
  if (!game) return <div className="panel log"><h3>本手记录</h3><div className="muted">点击「开始发牌」开始游戏</div></div>;
  let street = '';
  return (
    <div className="panel log" ref={ref}>
      <h3>第 {game.handNo} 手</h3>
      {game.actions.map((a, i) => {
        const header = a.street !== street;
        street = a.street;
        const boardN = { preflop: 0, flop: 3, turn: 4, river: 5 }[a.street];
        return (
          <div key={i}>
            {header && (
              <div className="log-street">
                {STREET_NAMES[a.street]}
                {boardN > 0 && <span className="log-board">{game.board.slice(0, boardN).map((c) => <CardView key={c} card={c} small />)}</span>}
              </div>
            )}
            <div className="log-line">
              <span className="log-name">{game.players[a.seat].name}</span> {describeAction(a, game.bb)}
            </div>
          </div>
        );
      })}
      {game.result && (
        <div className="log-result">
          {game.result.net.map((n, i) => (n !== 0 ? <div key={i}>{game.players[i].name}：<b className={n > 0 ? 'pos' : 'neg'}>{fmtSigned(n, game.bb)}</b></div> : null))}
        </div>
      )}
    </div>
  );
}
