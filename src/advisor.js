// 사건 → 참모의 말 (기획서 5-2: 결과 → 사건 하나 → 질문 하나, 최대 3문장)
// 출진 확인과 전투 보고, 다음 달 변보는 따로 끊어 말한다 → narrate 는 「말 덩어리」 목록을 돌려준다.
import LINES from "../data/lines.json" with { type: "json" };
import { STAT_NAME } from "./parse.js";
import { frontier, lordTitle, myCastles } from "./state.js";
import { countWord, fill, joinNames, korNum, sentences } from "./text.js";

export const line = (key, vars = {}) => fill(LINES[key] ?? "", vars);

/** 참모의 말 검사 (테스트·개발용): 문제가 있으면 이유 목록 */
export function checkSpeech(speech) {
  const bad = [];
  const ss = speech.flatMap(sentences);
  if (ss.length > 3) bad.push(`문장 ${ss.length}개`);
  for (const s of ss) {
    if (/\d/.test(s)) bad.push(`숫자: ${s}`);
    if (/음\.\.\.|음…|^음 |혹시|잠시만/.test(s)) bad.push(`금지어: ${s}`);
    if (s.length > 60) bad.push(`너무 김(${s.length}): ${s}`);
  }
  return bad;
}

const TACTIC = { auto: "tactic_auto", attack: "tactic_attack", defend: "tactic_defend" };

/** 사건 목록 → 말 덩어리들 (각 덩어리 0~3문장) */
export function narrate(events, state) {
  const V = { 군주: lordTitle(state) };
  const chunks = [];
  let cur = [];
  const flush = () => { if (cur.length) chunks.push(cur.slice(0, 3)); cur = []; };
  const find = type => events.find(e => e.type === type);

  // 1) 출진 확인 (따로 한 덩어리)
  const dispatch = find("dispatch");
  if (dispatch) {
    cur.push(...sentences(line("dispatch", { ...V, 장수들: joinNames(dispatch.generals), 수: korNum(dispatch.troops), 전법: line(TACTIC[dispatch.tactic] ?? "tactic_auto"), 성: dispatch.target })));
    flush();
  }

  // 2) 결과 보고
  const win = find("battle_win"), lose = find("battle_lose");
  const final = find("game_win"), gameLose = find("game_lose");
  const died = events.filter(e => e.type === "general_died").map(e => e.name);
  const wounded = events.filter(e => e.type === "general_wounded").map(e => e.name);
  const captured = find("captured");
  const done = find("prisoners_done");

  if (final) {
    cur.push(...sentences(line("game_win", { ...V, 성: final.target })));
    flush();
    return chunks;
  }

  if (win || lose) {
    const sideNote = died.length ? line("died", { 장수: joinNames(died.slice(0, 2)) }) : wounded.length ? line("wounded", { 장수: joinNames(wounded.slice(0, 2)) }) : null;
    const question = captured?.ask ? line("captured_ask", { 수: countWord(captured.names.length) }) : null;
    const prisonerNote = captured && !captured.ask && done ? prisonerSummary(done.outcomes, true)[0] : null;
    if (win) cur.push(!sideNote && !question && !prisonerNote ? line("win_retreat", { 성: win.target }) : line("win", { 성: win.target }));
    else cur.push(line("lose", { 성: lose.target }));
    for (const s of [sideNote, prisonerNote, question]) if (s) cur.push(...sentences(s));
    // 결과 → 사건 하나 → 질문 하나: 넘치면 가운데(사건)를 버린다
    if (cur.length > 3) cur = [cur[0], ...cur.slice(-2)];
    flush();
  } else if (done) {
    // 포로 처리 명령 / 칙명
    if (find("edict_set")) cur.push(...sentences(line("edict_set")));
    const room = 3 - cur.length;
    cur.push(...prisonerSummary(done.outcomes, done.byEdict).slice(0, Math.max(1, room)));
    flush();
  } else if (find("edict_set")) { cur.push(...sentences(line("edict_set"))); flush(); }

  // 3) 그 밖의 한 줄짜리
  for (const e of events) {
    switch (e.type) {
      case "ask_target": cur.push(line("ask_target")); break;
      case "ask_generals": cur.push(...sentences(line(e.leader ? "ask_generals" : "ask_generals_empty", { 성: e.target, 적장: e.leader }))); break;
      case "already_mine": cur.push(line("already_mine", { 성: e.target })); break;
      case "not_adjacent": cur.push(...sentences(line("not_adjacent", { 성: e.target, 옆: e.near ?? "가까운 성" }))); break;
      case "no_troops": cur.push(...sentences(line("no_troops"))); break;
      case "no_generals": cur.push(line("no_generals")); break;
      case "no_grain": cur.push(...sentences(line("no_grain"))); break;
      case "no_gold": cur.push(...sentences(line("no_gold"))); break;
      case "drafted": cur.push(line("drafted", { 수: korNum(e.count) })); break;
      case "developed": cur.push(line(e.focus === "gold" ? "developed_gold" : "developed_grain")); break;
      case "defend_ok": cur.push(line("defend_ok")); if (e.leader) cur.push(line("defend_ok_enemy", { 적장: e.leader })); break;
      case "territory_lost":
        if (gameLose) cur.push(...sentences(line("game_lose", { ...V, 성: e.target })));
        else cur.push(line("defend_fail", { 성: e.target }));
        break;
      case "no_raid": cur.push(line("no_raid")); break;
      case "edict_cleared": cur.push(line("edict_cleared")); break;
      case "delegated": if (events.length === 1) cur.push(line("delegated")); break;
      case "saved": cur.push(...sentences(line("saved"))); break;
      case "game_over": cur.push(...sentences(line("game_over"))); break;
      case "info": cur.push(...info(e, state)); break;
      case "repeat": for (const s of state.lastSpeech ?? []) cur.push(s); break;
      case "unknown": cur.push(...sentences(line("unknown", { 예시: example(state) }))); break;
    }
  }
  // 싸움 중 장수가 다쳤는데 결과 보고에서 못 말했으면 (막기 싸움) 한 줄
  if (!win && !lose && (died.length || wounded.length) && cur.length < 3) cur.push(died.length ? line("died", { 장수: joinNames(died.slice(0, 2)) }).replace(/^다만 /, "") : line("wounded", { 장수: joinNames(wounded.slice(0, 2)) }));
  flush();

  // 4) 다음 달: 변보(참모가 먼저 말하는 유일한 경우) 또는 군량 걱정
  const raid = find("raid_incoming");
  if (raid) { cur.push(...sentences(line("raid", { 적성: raid.from, 성: raid.target }))); flush(); }
  else if (find("low_grain") && !chunks.length) { cur.push(...sentences(line("low_grain"))); flush(); }
  return chunks;
}

/** 포로 결과를 짧게: 항복 → 거절 → 벰 → 놓아줌, 많으면 「나머지도 그리」 */
function prisonerSummary(outcomes, byEdict) {
  if (byEdict && outcomes.length > 1) return [line("captured_edict")];
  const order = ["recruit_ok", "recruit_refused", "executed", "released"];
  // 같은 결과끼리 묶는다: 「진궁과 장료는 놓아주었습니다.」
  const groups = order.map(type => ({ type, names: outcomes.filter(o => o.type === type).map(o => o.name) })).filter(g => g.names.length);
  const out = groups.slice(0, 2).map(g => line(g.type, { 장수: joinNames(g.names) }));
  if (groups.length > 2) out.push(line("rest_done"));
  return out;
}

function info(e, s) {
  const r = s.resources;
  switch (e.topic) {
    case "gold": return [line("status_gold", { 수: korNum(r.gold) })];
    case "grain": return [line("status_grain", { 수: korNum(r.grain) })];
    case "generals": {
      const all = Object.keys(s.generals);
      const out = [line("generals_list", { 이름들: joinNames(all.slice(0, 3)) })];
      if (all.length > 3) out.push(line("generals_more", { 수: countWord(all.length - 3) }));
      const resting = all.filter(n => s.generals[n].status === "wounded");
      if (resting.length && out.length < 3) out.push(line("generals_resting", { 장수: joinNames(resting.slice(0, 2)) }));
      return out;
    }
    case "territory": {
      const t = s.territories[e.target];
      return [t.owner === "me" ? line("territory_mine", { 성: e.target }) : line("territory_enemy", { 성: e.target, 수: korNum(t.troops) })];
    }
    case "prisoners": return [s.prisoners.length ? line("prisoners_list", { 이름들: joinNames(s.prisoners.slice(0, 3)) }) : line("prisoners_none")];
    case "edicts": return [s.edicts.length ? line("edict_list", { 내용: edictText(s.edicts[0]) }) : line("edict_none")];
    default: return [
      line("status_castles", { 수: countWord(myCastles(s).length) }),
      line("status_troops", { 수: korNum(r.troops) }),
      line("status_grain", { 수: korNum(r.grain) })
    ];
  }
}

const OP = { ">=": "이상", ">": "넘으면", "<=": "이하", "<": "미만" };
function edictText(rule) {
  const w = rule.when ?? {};
  if (w.stat && w.stat !== "any") return `${STAT_NAME[w.stat]} ${korNum(w.value)} ${OP[w.op] ?? "이상"} ${rule.then}`;
  return `포로는 모두 ${rule.then}`;
}

/** 못 알아들었을 때 보여 줄 예시: 지금 칠 수 있는 성 */
function example(s) {
  const near = frontier(s)[0];
  if (s.pending?.type === "prisoners") return "등용해";
  if (s.pending?.type === "raid") return "막아";
  return `${near ?? "팽성"} 쳐`;
}

/** 말 덩어리를 한 줄 목록으로 (화면 기록용) */
export const flat = chunks => chunks.flat();

