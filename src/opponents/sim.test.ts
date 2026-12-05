import { expect, it } from 'vitest';
import { BOT_PROFILES, BotStyle, decide } from '../ai/bot';
import { applyAction, startHand } from '../engine/game';
import { addToHud, Hud, rate } from './hud';
import { OPP_BY_TAG } from './types';

// The bots' real VPIP/PFR must sit in the ranges the 认识对手类型 chapter teaches, or reading them is pointless.
it('bots play to the stats the guide gives for their type', { timeout: 60000 }, () => {
  const styles: BotStyle[] = ['tag', 'lag', 'nit', 'station', 'fish', 'tag'];
  let hud: Hud = {};
  for (let h = 0; h < 1200; h++) {
    const g = startHand(styles.map((s, i) => ({ name: s + i, stack: 10000 })), h % 6, 50, 100, h + 1);
    let guard = 0;
    while (!g.result && g.toAct !== null && guard++ < 500) applyAction(g, decide(g, styles[g.toAct]));
    hud = addToHud(hud, g);
  }
  styles.forEach((st, i) => {
    const o = OPP_BY_TAG.get(BOT_PROFILES[st].label)!;
    const s = hud[i];
    const vpip = rate(s.vpip, s.hands)!, pfr = rate(s.pfr, s.hands)!;
    expect(vpip, `${st} VPIP`).toBeGreaterThanOrEqual(o.vpip[0] - 4);
    expect(vpip, `${st} VPIP`).toBeLessThanOrEqual(o.vpip[1] + 4);
    expect(pfr, `${st} PFR`).toBeGreaterThanOrEqual(o.pfr[0] - 4);
    expect(pfr, `${st} PFR`).toBeLessThanOrEqual(o.pfr[1] + 4);
  });
});
