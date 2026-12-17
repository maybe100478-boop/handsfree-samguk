// 명령 실행: apply(상태, 명령) → { state: 새 상태, events: [사건] }. 원래 상태는 건드리지 않는다.
// 한 달에 명령 하나: 출진·모병·내정을 하면 한 달이 지난다. 묻고 답하기·포로 처리·변보 막기·조회는 달이 안 지난다.
import { basePower, bestTactic, deathChance, fight, recruitChance, strength, woundChance } from "./combat.js";
import { BAL, MAP, activeGenerals, clone, enemyCastles, frontier, levelOf, myCastles, roadsOf, statOf } from "./state.js";

/** 상태 안의 seed 로 돌리는 난수 (같은 상태 + 같은 명령 → 같은 결과) */
function rng(s) {
  return () => {
    s.seed = (s.seed + 0x6d2b79f5) >>> 0;
    let t = s.seed;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const byStrength = names => [...names].sort((a, b) => strength(b) - strength(a));
const topGenerals = s => byStrength(activeGenerals(s)).slice(0, BAL.maxGeneralsPerMarch);

export function apply(state, cmd) {
  const s = clone(state);
  const ev = [];
  const rand = rng(s);

  if (s.over && !["info", "repeat", "wait", "empty", "quit"].includes(cmd.type)) {
    ev.push({ type: "game_over" });
    return { state: s, events: ev };
  }

  // 변보가 와 있으면: 막는 명령 말고 다른 일을 시켜도 먼저 막는다 (그 명령은 막는 걸로 끝난다)
  if (s.pending?.type === "raid" && ["attack", "recruit", "develop", "delegate", "delegate_once"].includes(cmd.type)) cmd = { type: "defend", generals: [] };
  // 포로를 물어봤는데 다른 일을 시키면: 포로는 놓아준다 (다시 묻지 않는다)
  if (s.pending?.type === "prisoners" && ["attack", "recruit", "develop", "defend"].includes(cmd.type)) {
    s.prisoners = [];
    s.pending = null;
  }
  // 묻던 게 있는데 상관없는 명령이면 물음은 접는다
  if ((s.pending?.type === "ask_target" || s.pending?.type === "ask_generals") && ["recruit", "develop", "defend", "prisoner", "edict"].includes(cmd.type)) s.pending = null;

  switch (cmd.type) {
    case "attack": attack(s, cmd, ev, rand); break;
    case "defend": defend(s, cmd, ev, rand); break;
    case "prisoner": handlePrisoners(s, cmd.rules, ev, rand); break;
    case "edict": edict(s, cmd.rules, ev, rand); break;
    case "edict_clear": s.edicts = []; ev.push({ type: "edict_cleared" }); break;
    case "recruit": recruit(s, cmd.count, ev, rand); break;
    case "develop": develop(s, cmd.focus, ev, rand); break;
    case "info": ev.push({ type: "info", topic: cmd.topic, target: cmd.target ?? null, name: cmd.name ?? null, best: cmd.best ?? null }); break;
    case "chat": ev.push({ type: "chat", kind: cmd.kind }); break;
    case "delegate_once": {
      // 「응」: 이번 한 번만 참모가 고른다 (앞으로 계속 맡기는 「알아서 해」와 다르다)
      const p = s.pending;
      s.pending = null;
      attack(s, { type: "attack", target: p?.target ?? null, adjacent: !p?.target, generals: "auto", troops: p?.troops ?? null, tactics: p?.tactics ?? "auto" }, ev, rand);
      break;
    }
    case "delegate": delegate(s, ev, rand); break;
    case "repeat": ev.push({ type: "repeat" }); break;
    case "quit": ev.push({ type: "saved" }); break;
    case "wait": case "empty": break;
    default: ev.push({ type: "unknown", guess: cmd.guess ?? null, example: cmd.example ?? null, noPrisoner: !!cmd.noPrisoner });
  }
  return { state: s, events: ev };
}

/* ---------- 출진 ---------- */

function attack(s, cmd, ev, rand) {
  let target = cmd.target;
  const front = frontier(s);
  if (target) {
    if (s.territories[target]?.owner === "me") { ev.push({ type: "already_mine", target }); s.pending = null; return; }
    if (!front.includes(target)) { ev.push({ type: "not_adjacent", target, near: weakest(s, front) }); s.pending = null; return; }
  } else if (cmd.adjacent || front.length === 1) {
    target = weakest(s, front);
  } else {
    // 갈 곳이 여럿이면 어디로 칠지만 묻는다 (장수는 참모가 고른다)
    s.pending = { type: "ask_target", generals: cmd.generals ?? null, troops: cmd.troops ?? null, tactics: cmd.tactics ?? "auto" };
    ev.push({ type: "ask_target" });
    return;
  }
  if (!target) { ev.push({ type: "unknown" }); return; }

  // 장수: 말 안 했으면 한 번 묻는다 (맡겼으면 안 묻는다)
  let generals;
  if (cmd.generals === "all" || cmd.generals === "auto" || (!cmd.generals && s.delegated)) generals = topGenerals(s);
  else if (Array.isArray(cmd.generals)) {
    generals = cmd.generals.filter(n => s.generals[n]?.status === "active").slice(0, BAL.maxGeneralsPerMarch);
    if (!generals.length) generals = topGenerals(s);
  } else {
    s.pending = { type: "ask_generals", target, troops: cmd.troops ?? null, tactics: cmd.tactics ?? "auto" };
    ev.push({ type: "ask_generals", target, leader: byStrength(s.territories[target].generals)[0] ?? null });
    return;
  }
  s.pending = null;
  if (!generals.length) { ev.push({ type: "no_generals" }); return; }

  // 병력: 말 안 하면 전부. 장수 한 명이 거느릴 수 있는 건 통솔 × 100
  const cap = generals.reduce((n, g) => n + (statOf(g)?.tong ?? 0) * BAL.troopsPerTong, 0);
  const pool = s.resources.troops;
  const want = cmd.troops === "half" ? Math.floor(pool / 2) : typeof cmd.troops === "number" ? cmd.troops : pool;
  const troops = Math.max(0, Math.min(pool, want, cap));
  if (troops <= 0) { ev.push({ type: "no_troops" }); return; }
  if (s.resources.grain < BAL.marchGrain) { ev.push({ type: "no_grain" }); return; }
  s.resources.grain -= BAL.marchGrain;

  const t = s.territories[target];
  const enemy = { troops: t.troops, generals: [...t.generals], tactic: null };
  const me = { troops, generals, tactic: cmd.tactics === "attack" || cmd.tactics === "defend" ? cmd.tactics : null };
  if (!me.tactic) me.tactic = bestTactic(me, enemy);
  // 참모 반응용: 우리 힘 / 적 힘 (난수 빼고)
  const odds = basePower(enemy) > 0 ? basePower(me) / basePower(enemy) : 9;
  ev.push({ type: "dispatch", generals, troops, tactic: cmd.tactics === "auto" || !cmd.tactics ? "auto" : me.tactic, target, odds });

  const r = fight(me, enemy, rand);
  const won = r.winner === "a";
  s.resources.troops = pool - r.lossA; // 살아남은 병사는 돌아온다
  casualties(s, generals, won, ev, rand);

  if (!won) {
    t.troops = Math.max(0, t.troops - r.lossB);
    ev.push({ type: "battle_lose", target });
    nextMonth(s, ev, rand);
    return;
  }
  // 점령: 적장은 70% 로 포로 (최대 3명), 나머지는 이웃 적 성으로 달아난다
  const caught = [], fled = [];
  for (const g of byStrength(t.generals)) {
    if (caught.length < BAL.capture.max && rand() < BAL.capture.chance) caught.push(g); else fled.push(g);
  }
  const escape = roadsOf(target).filter(c => s.territories[c].owner === "enemy");
  if (escape.length) for (const g of fled) s.territories[escape[0]].generals.push(g);
  t.owner = "me"; t.troops = 0; t.generals = [];
  const final = target === MAP.final;
  ev.push({ type: "battle_win", target, final });
  if (final) { s.over = "win"; ev.push({ type: "game_win", target }); return; }
  if (caught.length) {
    s.prisoners = caught;
    // 칙명이 있으면 묻지 않고 그대로, 맡겼으면 모두 등용을 시도한다
    if (s.edicts.length || s.delegated) {
      ev.push({ type: "captured", names: caught, ask: false });
      handlePrisoners(s, s.edicts.length ? s.edicts : [{ when: { stat: "any" }, then: "등용" }], ev, rand, true);
    } else {
      s.pending = { type: "prisoners" };
      ev.push({ type: "captured", names: caught, ask: true });
    }
  }
  nextMonth(s, ev, rand);
}

const weakest = (s, castles) => [...castles].sort((a, b) => s.territories[a].troops - s.territories[b].troops)[0] ?? null;

/** 전사·부상 */
function casualties(s, generals, won, ev, rand) {
  for (const g of generals) {
    if (rand() < deathChance(g, won)) { delete s.generals[g]; ev.push({ type: "general_died", name: g }); }
    else if (rand() < woundChance(won)) {
      s.generals[g] = { status: "wounded", until: s.turn + BAL.combat.woundMonths };
      ev.push({ type: "general_wounded", name: g });
    }
  }
}

/* ---------- 변보 막기 ---------- */

function defend(s, cmd, ev, rand) {
  const raid = s.pending?.type === "raid" ? s.pending : null;
  if (!raid) { ev.push({ type: "no_raid" }); return; }
  s.pending = null;
  let generals = (cmd.generals ?? []).filter(n => s.generals[n]?.status === "active");
  if (!generals.length) generals = topGenerals(s);
  const from = s.territories[raid.from];
  const force = Math.round(from.troops * BAL.raid.forceRatio);
  const enemy = { troops: force, generals: [...from.generals], tactic: null };
  const me = { troops: s.resources.troops, generals, tactic: null };
  me.tactic = bestTactic(me, enemy);
  const r = fight(me, enemy, rand);
  const won = r.winner === "a" && me.troops > 0;
  s.resources.troops = Math.max(0, me.troops - r.lossA);
  from.troops = Math.max(0, from.troops - r.lossB);
  if (generals.length && me.troops > 0) casualties(s, generals, won, ev, rand);
  if (won) { ev.push({ type: "defend_ok", from: raid.from, leader: byStrength(from.generals)[0] ?? null }); return; }
  // 성을 내줬다
  const lost = s.territories[raid.target];
  lost.owner = "enemy"; lost.troops = Math.max(0, force - r.lossB); lost.generals = [];
  from.troops = Math.max(0, from.troops - lost.troops);
  ev.push({ type: "territory_lost", target: raid.target });
  if (raid.target === BAL.start.home || !myCastles(s).length) { s.over = "lose"; ev.push({ type: "game_lose", target: raid.target }); }
}

/* ---------- 포로 ---------- */

/** 규칙 하나가 이 장수에게 맞나 */
const matches = (rule, name) => {
  const w = rule.when ?? {};
  if (w.stat === "any" || w.count) return true;
  const v = statOf(name)?.[w.stat];
  if (v === undefined) return false;
  return w.op === ">" ? v > w.value : w.op === "<=" ? v <= w.value : w.op === "<" ? v < w.value : v >= w.value;
};

/** 포로 처리: 규칙을 위에서부터, 먼저 맞는 규칙이 이긴다. 「한 명은」 은 남은 포로 중 가장 약한 한 명 */
function handlePrisoners(s, rules, ev, rand, byEdict = false) {
  if (!s.prisoners.length) { ev.push({ type: "unknown" }); return; }
  const left = byStrength(s.prisoners);
  const decided = new Map();
  for (const rule of rules ?? []) {
    if (rule.when?.count) {
      const pick = left.filter(n => !decided.has(n)).slice(-rule.when.count);
      for (const n of pick) decided.set(n, rule.then);
      continue;
    }
    for (const n of left) if (!decided.has(n) && matches(rule, n)) decided.set(n, rule.then);
  }
  const outcomes = [];
  for (const n of left) {
    const act = decided.get(n) ?? "석방";
    if (act === "등용") {
      if (rand() < recruitChance(n)) { s.generals[n] = { status: "active", until: 0 }; outcomes.push({ type: "recruit_ok", name: n }); }
      else outcomes.push({ type: "recruit_refused", name: n });
    } else outcomes.push({ type: act === "처형" ? "executed" : "released", name: n });
  }
  s.prisoners = [];
  if (s.pending?.type === "prisoners") s.pending = null;
  ev.push({ type: "prisoners_done", outcomes, byEdict });
}

function edict(s, rules, ev, rand) {
  s.edicts = rules;
  ev.push({ type: "edict_set" });
  // 지금 붙잡아 둔 포로에게도 바로 적용
  if (s.prisoners.length) handlePrisoners(s, rules, ev, rand, true);
}

function delegate(s, ev, rand) {
  s.delegated = true;
  ev.push({ type: "delegated" });
  if (s.pending?.type === "ask_generals" || s.pending?.type === "ask_target") {
    const p = s.pending;
    s.pending = null;
    attack(s, { type: "attack", target: p.target ?? null, adjacent: !p.target, generals: "auto", troops: p.troops, tactics: p.tactics }, ev, rand);
  } else if (s.pending?.type === "prisoners") {
    handlePrisoners(s, [{ when: { stat: "any" }, then: "등용" }], ev, rand);
  }
}

/* ---------- 모병 · 내정 ---------- */

function recruit(s, count, ev, rand) {
  const D = BAL.draft;
  const afford = Math.min(Math.floor(s.resources.gold / D.gold), Math.floor(s.resources.grain / D.grain)) * D.troops;
  const want = count ? Math.ceil(count / D.troops) * D.troops : D.maxPerMonth;
  const n = Math.min(afford, want, D.maxPerMonth);
  if (n <= 0) { ev.push({ type: s.resources.gold < D.gold ? "no_gold" : "no_grain" }); return; }
  const units = n / D.troops;
  s.resources.gold -= units * D.gold;
  s.resources.grain -= units * D.grain;
  s.resources.troops += n;
  ev.push({ type: "drafted", count: n });
  nextMonth(s, ev, rand);
}

function develop(s, focus, ev, rand) {
  if (focus === "gold") s.resources.gold += BAL.develop.gold;
  else s.resources.grain += BAL.develop.grain;
  ev.push({ type: "developed", focus: focus === "gold" ? "gold" : "grain" });
  nextMonth(s, ev, rand);
}

/* ---------- 한 달 넘기기 ---------- */

export function nextMonth(s, ev, rand) {
  s.turn++;
  s.month++;
  if (s.month > 12) { s.month = 1; s.year++; }
  const I = BAL.income;
  const extra = myCastles(s).length - 1;
  s.resources.grain += I.homeGrain + extra * I.perCastleGrain;
  s.resources.gold += I.homeGold + extra * I.perCastleGold;
  for (const g of Object.keys(s.generals)) if (s.generals[g].status === "wounded" && s.generals[g].until <= s.turn) s.generals[g] = { status: "active", until: 0 };
  if (s.over) return;
  // 변보: 포로를 묻는 중이면 이번 달은 쉰다 (한 턴에 질문은 하나)
  if (s.settings.raid && !s.pending && rand() < levelOf(s).raidChance) {
    const froms = enemyCastles(s).filter(c => roadsOf(c).some(r => s.territories[r].owner === "me") && s.territories[c].troops > 0);
    if (froms.length) {
      const from = froms[Math.floor(rand() * froms.length)];
      const targets = roadsOf(from).filter(r => s.territories[r].owner === "me");
      const target = targets[Math.floor(rand() * targets.length)];
      s.pending = { type: "raid", from, target };
      ev.push({ type: "raid_incoming", from, target });
      return;
    }
  }
  if (s.resources.grain < BAL.lowGrain) ev.push({ type: "low_grain" });
}
