// node test/run.js → 통과/실패 출력. 실패가 있으면 종료 코드 1.
import { readFileSync } from "node:fs";
import { allLines, checkSpeech } from "../src/advisor.js";
import { fill } from "../src/text.js";
import { opening, step } from "../src/game.js";
import { readNumber } from "../src/parse.js";
import { clone, newGame } from "../src/state.js";
import { josa, korNum } from "../src/text.js";
import { filterHeard } from "../src/hear.js";

const scenarios = JSON.parse(readFileSync(new URL("./scenarios.json", import.meta.url), "utf8"));
let pass = 0, fail = 0;
const ok = (name, cond, why = "") => {
  if (cond) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; console.log(`  ✗ ${name}${why ? ` — ${why}` : ""}`); }
};

function setupState(seed, setup = {}) {
  const s = newGame(seed);
  if (setup.raid === false) s.settings.raid = false;
  for (const c of setup.own ?? []) { s.territories[c].owner = "me"; s.territories[c].troops = 0; s.territories[c].generals = []; }
  for (const [c, n] of Object.entries(setup.enemyTroops ?? {})) s.territories[c].troops = n;
  if (setup.troops !== undefined) s.resources.troops = setup.troops;
  if (setup.prisoners) s.prisoners = setup.prisoners;
  if (setup.pending) s.pending = setup.pending;
  if (setup.edicts) s.edicts = setup.edicts;
  return s;
}

/* ---------- 시나리오 20개 ---------- */
console.log("시나리오");
for (const sc of scenarios) {
  // 난수가 들어가는 시나리오는 시드 몇 개로 돌려 한 번이라도 기대대로면 통과가 아니라, 모든 시드에서 규칙이 지켜져야 통과
  const seeds = [1, 2, 3, 4, 5];
  let problem = "";
  for (const seed of seeds) {
    let s = setupState(seed, sc.setup);
    const before = clone(s);
    let last = null, crashed = null;
    const allSpeech = [];
    try {
      for (const input of sc.inputs) { last = step(s, input); s = last.state; allSpeech.push(...last.speech); }
    } catch (e) { crashed = e; }
    const E = sc.expect;
    const types = last?.events.map(e => e.type) ?? [];
    const said = last?.speech.flat().join(" ") ?? "";
    const fails = [];
    if (crashed) fails.push(`오류: ${crashed.message}`);
    for (const t of E.events ?? []) if (!types.includes(t)) fails.push(`사건 ${t} 없음 (${types.join(",")})`);
    if (E.anyOf && !E.anyOf.some(t => types.includes(t))) fails.push(`${E.anyOf.join("/")} 없음`);
    if (E.noEvents && types.length) fails.push(`사건이 있음: ${types}`);
    if (E.silent && said) fails.push(`말을 함: ${said}`);
    if (E.unchanged && JSON.stringify({ ...s, lastSpeech: [] }) !== JSON.stringify({ ...before, lastSpeech: [] })) fails.push("상태가 바뀜");
    if (E.pending && s.pending?.type !== E.pending) fails.push(`pending ${s.pending?.type}`);
    if (E.notPending && s.pending?.type === E.notPending) fails.push(`pending ${E.notPending} 남음`);
    if (E.pendingTarget && s.pending?.target !== E.pendingTarget) fails.push(`목적지 ${s.pending?.target}`);
    if (E.delegated !== undefined && s.delegated !== E.delegated) fails.push("위임 안 됨");
    if (E.cmdTroops && last.cmd.troops !== E.cmdTroops) fails.push(`병력 ${last.cmd.troops}`);
    if (E.dispatchGenerals) { const d = last.events.find(e => e.type === "dispatch"); if (!d || [...d.generals].sort().join() !== [...E.dispatchGenerals].sort().join()) fails.push(`출진 장수 ${d?.generals}`); }
    for (const n of E.notGeneral ?? []) if (s.generals[n]) fails.push(`${n} 등용됨`);
    if (E.prisonersEmpty && s.prisoners.length) fails.push("포로가 남음");
    if (E.edicts !== undefined && s.edicts.length !== E.edicts) fails.push(`칙명 ${s.edicts.length}개`);
    if (E.over && s.over !== E.over) fails.push(`끝 ${s.over}`);
    if (E.speechIncludes && !said.includes(E.speechIncludes)) fails.push(`말에 「${E.speechIncludes}」 없음: ${said}`);
    if (E.troops !== undefined && s.resources.troops !== E.troops) fails.push(`병력 ${s.resources.troops}`);
    if (E.month !== undefined && s.month !== E.month) fails.push(`${s.month}월`);
    if (E.outcome) {
      const done = last.events.find(e => e.type === "prisoners_done");
      for (const [n, t] of Object.entries(E.outcome)) if (done?.outcomes.find(o => o.name === n)?.type !== t) fails.push(`${n} → ${done?.outcomes.find(o => o.name === n)?.type}`);
    }
    for (const chunk of allSpeech) { const bad = checkSpeech(chunk); if (bad.length) fails.push(`말 검사: ${bad.join(" / ")}`); }
    if (fails.length) { problem = `시드 ${seed}: ${fails.join("; ")}`; break; }
  }
  ok(sc.name, !problem, problem);
}

/* ---------- 도구 ---------- */
console.log("말 도구");
ok("조사: 관우가 · 하비를 · 팽성으로 · 하비로 · 차주와", [josa("관우", "이"), josa("하비", "을"), josa("팽성", "으로"), josa("하비", "으로"), josa("차주", "와")].join() === "관우가,하비를,팽성으로,하비로,차주와");
ok("숫자를 말로: 5000 오천 · 12400 만 이천 · 830 팔백 · 20000 이만", [korNum(5000), korNum(12400), korNum(830), korNum(20000)].join() === "오천,만 이천,팔백,이만");
ok("말을 숫자로: 3천 · 삼천 · 천 명 · 만 이천 · 2000", [readNumber("3천"), readNumber("삼천"), readNumber("천 명"), readNumber("만 이천"), readNumber("2000")].join() === "3000,3000,1000,12000,2000");
ok("첫 인사도 검사 통과", opening(newGame(1)).every(c => !checkSpeech(c).length));

/* ---------- 대사 전부 · 두 모드 ---------- */
console.log("대사 · 모드");
{
  // 긴 값을 넣어도 모든 버전이 검사를 통과해야 한다
  const V = { 군주: "대장", 성: "팽성", 적성: "하비", 적장: "여포", 장수: "관우와 장비", 장수들: "관우, 장비, 유비", 수: "만 이천", 이름들: "유비, 관우, 장비", 내용: "무력 구십 이상 등용", 예시: "장수 능력치 어때", 추측: "병사", 옆: "팽성", 능력: "무력", 평: "괴물급이에요" };
  const bad = allLines().flatMap(l => checkSpeech([fill(l.text, V)]).map(b => `${l.key}: ${b}`));
  ok("모든 대사의 모든 버전: 3문장 · 숫자 없음 · 60자 이하", !bad.length, bad.join(" / "));
  const easy = newGame(3, { level: "easy" }), mania = newGame(3, { level: "mania" });
  ok("매니아는 적이 더 세고, 입문은 더 약하다", mania.territories["하비"].troops > easy.territories["하비"].troops && easy.territories["하비"].troops < 6000);
  const firstWords = s => opening(s).flat().join(" ");
  ok("첫 인사가 모드마다 다르다 (입문은 할 말을 알려 준다)", firstWords(easy).includes("옆 땅 쳐") && !firstWords(mania).includes("옆 땅 쳐"));
  let e = step(newGame(4, { level: "easy", raid: false }), "병사 뽑아");
  let m = step(newGame(4, { level: "mania", raid: false }), "병사 뽑아");
  ok("입문은 결과 끝에 다음 할 말 힌트, 매니아는 없음", e.speech.flat().some(x => x.includes("쳐' 어때요") || x.includes("병사 뽑아")) && !m.speech.flat().some(x => x.includes("어때요?")));
}

/* ---------- 100턴 자동 진행 ---------- */
console.log("자동 진행");
const SAY = ["옆 땅 쳐", "셋 다", "알아서 해", "병사 뽑아", "내정해", "돈 벌어", "막아", "등용해", "무력 90 이상은 등용해", "한 명은 죽이고 나머지는 등용해",
  "내 상황 어때", "장수 누구 있어", "하비 쳐", "광릉 쳐", "여남 쳐", "관우만 보내", "병력 반만", "잠깐", "다시 말해", "블라블라", "앞으로 포로는 무력 85 이상만 등용해", "칙명 뭐 있어", "하비 수비 몇이야"];
let worst = [], wins = 0, loses = 0, longest = 0;
for (let seed = 1; seed <= 200; seed++) {
  let s = newGame(seed);
  let pick = seed;
  try {
    for (let i = 0; i < 100 && !s.over; i++) {
      pick = (pick * 1103515245 + 12345) >>> 0;
      const r = step(s, SAY[pick % SAY.length]);
      s = r.state;
      for (const c of r.speech) { const bad = checkSpeech(c); if (bad.length && worst.length < 5) worst.push(`시드 ${seed}: ${bad.join(" / ")}`); }
      if (s.resources.troops < 0 || s.resources.grain < 0 || s.resources.gold < 0) throw new Error(`음수 자원 ${JSON.stringify(s.resources)}`);
    }
  } catch (e) { worst.push(`시드 ${seed} 오류: ${e.stack}`); break; }
  if (s.over === "win") wins++; else if (s.over === "lose") loses++;
  longest = Math.max(longest, s.turn);
}
ok("200판 × 100마디: 오류 없음 · 참모 말은 3문장/숫자 없음/60자 이하", !worst.length, worst.join("\n    "));
console.log(`    (참고: 아무 말이나 했을 때 통일 ${wins} · 패배 ${loses} · 가장 긴 판 ${longest}턴)`);

/* ---------- 「알아서 해」 로 끝까지 ---------- */
let turns = [];
for (let seed = 1; seed <= 50; seed++) {
  let s = newGame(seed);
  s = step(s, "알아서 해").state;
  for (let i = 0; i < 80 && !s.over; i++) {
    const p = s.pending?.type;
    const say = p === "raid" ? "막아" : s.resources.troops < 6000 ? "병사 뽑아" : "옆 땅 쳐";
    s = step(s, say).state;
  }
  if (s.over === "win") turns.push(s.turn);
}
ok("「알아서 해」 + 뽑고 치기만 해도 대부분 통일까지 간다", turns.length >= 35, `${turns.length}/50`);
console.log(`    (통일까지 평균 ${turns.length ? Math.round(turns.reduce((a, b) => a + b, 0) / turns.length) : "-"}턴)`);

/* ---------- 들은 말 거르기 (라디오·옆 사람) ---------- */
console.log("들은 말 거르기");
{
  const s = newGame(1);
  ok("짧은 명령은 그대로", filterHeard("병사 뽑아", s).text === "병사 뽑아");
  ok("라디오 같은 긴 말은 넘김", filterHeard("오늘 서울 날씨는 맑고 오후부터 구름이 많아지겠습니다", s).ignore === "noise");
  ok("긴 말이어도 명령이면 받음", !filterHeard("지금 바로 하비 쪽으로 병사 데리고 쳐들어가", s).ignore);
  ok("짧은 엉뚱한 말은 받아서 되묻기", !filterHeard("뭐라고", s).ignore);
  ok("호출어 모드: 호출어 없으면 넘김", filterHeard("병사 뽑아", s, { wake: true }).ignore === "no-wake");
  ok("호출어 모드: 떼고 넘김", filterHeard("참모야, 병사 뽑아", s, { wake: true }).text === "병사 뽑아");
  ok("호출어 모드: 부르기만 하면 다시 듣기", filterHeard("참모님", s, { wake: true }).ignore === "called");
  ok("호출어 모드: 참모진 같은 낱말은 호출어 아님", filterHeard("참모진 회의", s, { wake: true }).ignore === "no-wake");
}

console.log(`\n통과 ${pass} · 실패 ${fail}`);
if (fail) process.exit(1);
