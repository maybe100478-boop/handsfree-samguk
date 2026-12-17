// 발화 → 명령 (규칙 기반, 기획서 5-4). 참모가 방금 물어본 게 있으면(state.pending) 그 대답으로 읽는다.
import { GEN, castleNames } from "./state.js";

const STAT = { 무력: "wu", 통솔: "tong", 지능: "ji", 지력: "ji", 속도: "sok", 방어: "bang" };
export const STAT_NAME = { wu: "무력", tong: "통솔", ji: "지능", sok: "속도", bang: "방어" };

const has = (text, re) => re.test(text);
const norm = t => String(t ?? "").replace(/[.,!?~·'"]/g, " ").replace(/\s+/g, " ").trim();

/* ---------- 숫자 ---------- */

const KD = { 일: 1, 이: 2, 삼: 3, 사: 4, 오: 5, 육: 6, 칠: 7, 팔: 8, 구: 9 };

/** "3천", "삼천", "만 이천", "3000", "천" → 숫자. 없으면 null */
export function readNumber(text) {
  const t = text.replace(/,/g, "");
  const m = t.match(/[\d일이삼사오육칠팔구십백천만][\d일이삼사오육칠팔구십백천만\s]*(?=\s*(명|만큼|정도|만|$|\s|병|을|를|으로|로))/g);
  if (!m) return null;
  for (const raw of m) {
    const s = raw.replace(/\s/g, "");
    if (!/[\d천백만]/.test(s)) continue; // "이", "오" 같은 한 글자는 숫자로 보지 않는다
    if (/^\d+$/.test(s)) return Number(s);
    let total = 0, part = 0, digit = 0, any = false;
    for (const ch of s) {
      if (/\d/.test(ch)) { digit = digit * 10 + Number(ch); any = true; continue; }
      if (KD[ch]) { digit = KD[ch]; any = true; continue; }
      const unit = ch === "십" ? 10 : ch === "백" ? 100 : ch === "천" ? 1000 : ch === "만" ? 10000 : 0;
      if (!unit) continue;
      if (unit === 10000) { total += (part + digit || 1) * 10000; part = 0; digit = 0; }
      else { part += (digit || 1) * unit; digit = 0; }
      any = true;
    }
    const n = total + part + digit;
    if (any && n > 0) return n;
  }
  return null;
}

/* ---------- 이름 ---------- */

export const findCastles = text => castleNames().filter(c => text.includes(c)).sort((a, b) => text.indexOf(a) - text.indexOf(b));

/** 말에 나온 장수 이름 (내 장수든 아니든, 나온 순서대로) */
export function findGenerals(text) {
  return Object.keys(GEN).filter(n => n !== "_설명" && text.includes(n)).sort((a, b) => text.indexOf(a) - text.indexOf(b));
}

const ALL_WORDS = /(셋|둘|넷)\s?다|전부|모두|몽땅|다 보내|다 데려|다 가/;

function troopsOf(text) {
  if (/꽉|전병력|병력 (전부|다|몽땅|모두)|다 데리고|전군/.test(text)) return "all";
  if (/반만|절반|반 /.test(text) || /반$/.test(text)) return "half";
  const ctx = text.match(/(?:병력|병사|군사)\s*([^\s]+(?:\s[^\s]+)?)/);
  const n = ctx ? readNumber(ctx[1]) : /명/.test(text) ? readNumber(text) : null;
  return n ?? null;
}

function tacticsOf(text) {
  if (/공격적|공격 전법|세게|돌격/.test(text)) return "attack";
  if (/수비|방어 전법|조심|안전하게/.test(text)) return "defend";
  return "auto"; // 최적·제일 잘하는 걸로·말 안 함 → 참모가 고른다
}

/* ---------- 포로 처리 규칙 ---------- */

const ACT = [
  ["처형", /죽여|죽이|죽인|처형|베어|베고|베라|목을/],
  ["석방", /놓아|놔줘|놔 줘|풀어|석방|돌려보내|보내줘|보내 줘|살려/],
  ["등용", /등용|받아|데려|부하|쓰자|써라|거둬/]
];
const actionOf = clause => ACT.find(([, re]) => re.test(clause))?.[0] ?? null;

/** "무력 90 이상은 등용하고 나머지는 놓아줘" → 규칙 목록 */
export function prisonerRules(text) {
  // "…죽이고 나머지는…" 처럼 「고」 로 끝나는 말 뒤에서 나눈다 (동사는 앞 조각에 남는다)
  const pieces = text.split(/(?<=고)\s+|\s*그리고\s*|,|\.\s*/).map(s => s.trim()).filter(Boolean);
  const statRules = [], countRules = [], restRules = [];
  let only = false;
  for (const p of pieces.length ? pieces : [text]) {
    const act = actionOf(p);
    if (!act) continue;
    const m = p.match(/(무력|통솔|지능|지력|속도|방어)\s*(\d+)\s*(이상|넘는|넘으면|넘게|초과|이하|미만|아래|안 되는)?/);
    if (m) {
      const word = m[3] ?? "이상";
      const op = /넘|초과/.test(word) ? ">" : /이하/.test(word) ? "<=" : /미만|아래|안 되는/.test(word) ? "<" : ">=";
      statRules.push({ when: { stat: STAT[m[1]], op, value: Number(m[2]) }, then: act });
      if (/만\s|만$|놈만|사람만|장수만|애만/.test(p)) only = true;
    } else if (/한\s?명|하나|한 놈|한 사람/.test(p)) countRules.push({ when: { count: 1 }, then: act });
    else restRules.push({ when: { stat: "any" }, then: act });
  }
  const rules = [...statRules, ...countRules, ...restRules];
  if (statRules.length && !restRules.length) rules.push({ when: { stat: "any" }, then: "석방" }); // 조건에 안 맞으면 놓아준다
  return { rules, only };
}

/* ---------- 해석 ---------- */

const WAIT = /^(잠깐|잠시|그만|나중에|쉬어|멈춰|스톱|조용)|잠깐/;
const QUIT = /오늘은 여기까지|여기까지 하자|그만하자|게임 끝|^끝$|^끝내|^종료|^저장해/;
const REPEAT = /다시 말해|뭐라고|다시 한\s?번|한\s?번 더 말|못 들었|다시 얘기/;
const DELEGATE = /알아서|네가 정해|니가 정해|그냥 해|맡길게|맡긴다|맡겨/;
const ATTACK = /쳐|치자|친다|치러|공격|출진|진격|가자|보내|쳐들어|함락/;

export function parse(input, state) {
  const text = norm(input);
  if (!text) return { type: "empty" };
  const pending = state?.pending ?? null;
  const castles = findCastles(text);
  const names = findGenerals(text);
  const all = ALL_WORDS.test(text);

  if (has(text, WAIT)) return { type: "wait" };
  if (has(text, REPEAT)) return { type: "repeat" };
  if (has(text, QUIT)) return { type: "quit" };

  // 칙명 보기·지우기
  if (/칙명/.test(text) && /지워|취소|없애|삭제/.test(text)) return { type: "edict_clear" };
  if (/칙명/.test(text) && /뭐|알려|있|목록|무엇/.test(text)) return { type: "info", topic: "edicts" };

  // 칙명: "앞으로 포로는 무력 90 이상만 등용해"
  if (/앞으로|계속|매번|항상|늘/.test(text) && actionOf(text)) {
    const { rules } = prisonerRules(text);
    if (rules.length) return { type: "edict", rules };
  }

  // 정보
  if (/몇|얼마|어때|알려|누구|뭐 있|현황|상황|어떻게 돼|남았/.test(text) && !actionOf(text) && !/쳐|공격/.test(text)) {
    if (/포로/.test(text)) return { type: "info", topic: "prisoners" };
    if (/장수|부하|누가/.test(text)) return { type: "info", topic: "generals" };
    if (castles.length) return { type: "info", topic: "territory", target: castles[0] };
    if (/돈|금/.test(text)) return { type: "info", topic: "gold" };
    if (/군량|식량|쌀/.test(text)) return { type: "info", topic: "grain" };
    return { type: "info", topic: "status" };
  }

  // 위임
  if (has(text, DELEGATE)) return { type: "delegate" };

  // 포로 처리 (포로를 물어본 때만. 없는 포로는 처리하지 않는다)
  if (actionOf(text) && !has(text, /막아|막자/) && !castles.length) {
    if (pending?.type === "prisoners" || state?.prisoners?.length) return { type: "prisoner", ...prisonerRules(text) };
    if (!/등용|받아|데려/.test(text) || !has(text, ATTACK)) return { type: "unknown" };
  }

  // 수비
  if (/막아|막자|막아라|지켜|방어해|막으/.test(text)) return { type: "defend", generals: names, target: castles[0] ?? null };

  // 모병
  if (/뽑|모병|징병|모아|모집/.test(text) && !/장수/.test(text)) return { type: "recruit", count: readNumber(text) };

  // 내정
  if (/내정|군량 늘|식량 늘|돈 벌|금 벌|농사|개간|장사|살림/.test(text)) return { type: "develop", focus: /돈|금|장사/.test(text) ? "gold" : "grain" };

  // 출진 (물어본 것의 대답이면 공격 명령을 채운다)
  const attack = (extra = {}) => ({
    type: "attack",
    target: castles[0] ?? null,
    adjacent: /옆|가까운|바로 앞|앞에/.test(text),
    generals: all ? "all" : names.length ? names : null,
    troops: troopsOf(text),
    tactics: tacticsOf(text),
    ...extra
  });
  if (pending?.type === "ask_generals" && (names.length || all || /전법|병력|꽉|반/.test(text))) {
    return attack({ target: pending.target, troops: troopsOf(text) ?? pending.troops, tactics: tacticsOf(text) === "auto" ? pending.tactics : tacticsOf(text), generals: all ? "all" : names.length ? names : "auto" });
  }
  if (pending?.type === "ask_target" && (castles.length || /옆|가까운/.test(text))) {
    // 한 턴에 질문은 하나: 장수를 말하지 않았으면 참모가 고른다
    return attack({ generals: all ? "all" : names.length ? names : pending.generals ?? "auto", troops: troopsOf(text) ?? pending.troops, tactics: pending.tactics ?? tacticsOf(text) });
  }
  if (has(text, ATTACK) || (castles.length && /로|으로/.test(text))) return attack();
  if (names.length && /로 해|로 가|으로 해|으로 가/.test(text)) return attack();

  return { type: "unknown" };
}
