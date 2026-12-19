// 화면 4개 (# 주소로 바꾼다): #start 시작 · #game 게임 · #board 상황판 · #settings 설정
// 게임은 game.step 하나로 돌아간다. 이 파일은 껍데기일 뿐이다.
import { opening, step } from "./game.js";
import { line } from "./advisor.js";
import { BAL, GEN, MAP, activeGenerals, load, newGame, save, summary } from "./state.js";
import { STAT_NAME } from "./parse.js";
import { filterHeard } from "./hear.js";
import { canListen, canSpeak, isListening, isSpeaking, koreanVoices, listenOnce, speak, stopListening, stopSpeaking } from "./speech.js";

const app = document.getElementById("app");
const store = (() => { try { return window.localStorage; } catch { return null; } })();
const LOG_KEY = "hfs_log";

let S = load(store);
let log = readLog();

function readLog() { try { const v = JSON.parse(store?.getItem(LOG_KEY) ?? "[]"); return Array.isArray(v) ? v : []; } catch { return []; } }
function writeLog() { try { store?.setItem(LOG_KEY, JSON.stringify(log.slice(-60))); } catch { /* 괜찮다 */ } }
function persist() { if (S) save(S, store); writeLog(); }

function h(tag, attrs = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) n.setAttribute(k, v === true ? "" : v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) n.append(c);
  return n;
}
const go = hash => { if (location.hash !== hash) location.hash = hash; else render(); };

/* ---------- 게임 진행 ---------- */

/* ---------- 목소리 · 대화 모드 ---------- */

const voiceOn = () => !!S && S.settings.voice !== false && canSpeak();
/** 참모의 말 덩어리들을 문장 하나씩 읽는다. 다 읽으면 끝나는 약속을 돌려준다 */
function speakOut(chunks) {
  const sentences = chunks.flat();
  if (!voiceOn() || !sentences.length) return Promise.resolve();
  const done = speak(sentences, { rate: S.settings.speed ?? 1.1, voiceName: S.settings.voiceName ?? "" }).then(updateMic);
  updateMic();
  return done;
}

/**
 * 대화 모드: 버튼을 한 번 누르면 켜지고, 참모가 말을 마칠 때마다 알아서 다시 듣는다.
 * 끄기: 버튼(대화 끝) · 「그만 들어」「마이크 꺼」 · 화면이 꺼지거나 다른 앱으로 갈 때.
 * 참모가 말하는 동안에는 듣지 않는다 (참모 목소리를 내 말로 잘못 듣지 않게). 끼어들려면 버튼.
 */
let conv = false;
let micNote = "";
let wakeLock = null;
const STOP_WORDS = /^(그만 들어|그만 듣기|그만 들어도 돼|마이크 꺼|마이크 끄기|듣지 마|대화 끝|대화 종료|이제 그만)/;

async function keepScreenOn(on) {
  try {
    if (on && "wakeLock" in navigator) wakeLock = await navigator.wakeLock.request("screen");
    else { await wakeLock?.release(); wakeLock = null; }
  } catch { wakeLock = null; } // 안 되면 그냥 넘어간다
}

function errorNote(e) {
  return e === "unsupported" ? "이 브라우저는 음성 인식이 안 돼요. 안드로이드 크롬에서 열어 주세요. 글자로는 계속할 수 있어요."
    : e === "not-allowed" || e === "service-not-allowed" ? "마이크가 막혀 있어요. 주소창 왼쪽 자물쇠에서 마이크를 허용해 주세요."
      : e === "network" ? "인터넷이 끊겨 음성 인식을 못 했어요. 다시 눌러 주세요."
        : "잘 못 들었어요. 다시 눌러 주세요.";
}

function stopConversation(note = "") {
  conv = false;
  micNote = note;
  stopListening();
  void keepScreenOn(false);
  updateMic();
}

async function conversation() {
  let failures = 0, first = true;
  while (conv) {
    // 참모가 말하는 중이면 끝날 때까지 기다린다
    while (conv && isSpeaking()) await new Promise(r => setTimeout(r, 200));
    if (!conv) break;
    const wait = listenOnce({ beep: first });
    first = false;
    updateMic();
    const r = await wait;
    if (!conv) break;
    if (r.error) {
      if (r.error === "network" && ++failures < 3) { await new Promise(res => setTimeout(res, 1500)); continue; }
      stopConversation(errorNote(r.error));
      break;
    }
    failures = 0;
    if (!r.text) { await new Promise(res => setTimeout(res, 300)); continue; } // 조용하면 소리 없이 다시 듣는다
    // 옆 사람·라디오 거르기: 호출어가 없거나 게임과 상관없는 긴 말이면 소리 없이 다시 듣는다
    const heard = filterHeard(r.text, S, { wake: !!S?.settings?.wake });
    if (heard.ignore) {
      micNote = heard.ignore === "called" ? "" : `「${r.text.slice(0, 30)}」 — 게임 말이 아니라 넘겼어요`;
      first = heard.ignore === "called";
      updateMic();
      continue;
    }
    micNote = "";
    r.text = heard.text;
    if (STOP_WORDS.test(r.text.replace(/[.,!?]/g, "").trim())) {
      stopConversation();
      if (voiceOn()) void speak([line("stop_listen")], { rate: S.settings.speed ?? 1.1, voiceName: S.settings.voiceName ?? "" });
      break;
    }
    await say(r.text);
    first = true; // 참모가 말한 뒤에는 「띵」으로 다시 듣는다고 알린다
  }
  updateMic();
}

/** 큰 버튼: 꺼져 있으면 대화 시작. 켜져 있을 때 참모가 말하는 중이면 끊고 바로 듣기(끼어들기) */
function onMic() {
  if (!canListen()) { micNote = errorNote("unsupported"); updateMic(); return; }
  if (!conv) {
    conv = true;
    micNote = "";
    void keepScreenOn(true);
    void conversation();
    return;
  }
  if (isSpeaking()) { stopSpeaking(); updateMic(); return; } // 대화 모드 고리가 바로 듣기 시작한다
}

function updateMic() {
  const btn = document.querySelector(".mic");
  if (!btn) return;
  const [main, sub] = !conv ? ["🎙 대화 시작", canListen() ? "한 번 누르면 계속 들어요 · 「그만 들어」로 끄기" : "이 브라우저는 듣기가 안 돼요 · 글자로"]
    : isSpeaking() ? ["🗣 참모가 말하는 중", "누르면 끊고 바로 들어요"]
      : isListening() ? ["👂 듣고 있어", "그냥 말하면 돼요 · 「그만 들어」로 끄기"]
        : ["⏳ 잠깐만", "곧 다시 들어요"];
  btn.classList.toggle("on", conv);
  btn.firstChild.textContent = main;
  btn.querySelector("small").textContent = sub;
  const end = document.querySelector(".mic-end");
  if (end) end.hidden = !conv;
  const note = document.querySelector(".mic-note");
  if (note) { note.textContent = micNote; note.hidden = !micNote; }
}

document.addEventListener("visibilitychange", () => {
  // 백그라운드로 가면 저장하고 조용히 멈춘다 (알림 없음)
  if (document.hidden) { stopSpeaking(); if (conv) stopConversation(); persist(); }
});

/** 새로 시작: 먼저 「삼국지 좀 알아요?」 를 고른다 (입문 / 매니아) */
function startNew(level) {
  if (!level) { go("#level"); return; }
  const name = S?.settings?.lordName ?? "";
  const keep = S?.settings ?? {};
  S = newGame(Date.now() >>> 0, { ...keep, lordName: name, level });
  log = [];
  for (const chunk of opening(S)) log.push({ who: "참모", text: chunk.join(" ") });
  S.lastSpeech = opening(S)[0];
  persist();
  go("#game");
  void speakOut(opening(S));
}

/** 한 마디 처리. 참모가 말을 다 마치면 끝나는 약속을 돌려준다 */
function say(text) {
  if (!S) return Promise.resolve();
  const t = text.trim();
  if (!t) return Promise.resolve();
  if (isListening()) stopListening(); // 글자로 보냈으면 듣던 건 멈춘다 (참모 목소리를 잘못 듣지 않게)
  log.push({ who: "나", text: t });
  const r = step(S, t);
  S = r.state;
  for (const chunk of r.speech) if (chunk.length) log.push({ who: "참모", text: chunk.join(" ") });
  persist();
  render();
  // 「잠깐」: 바로 멈추고 아무 말도 하지 않는다
  if (r.cmd.type === "wait") { stopSpeaking(); return Promise.resolve(); }
  return speakOut(r.speech);
}

/* ---------- 화면 ---------- */

function levelScreen() {
  const pick = (level, title, sub) => h("button", { class: "big level", onclick: () => startNew(level) }, title, h("small", {}, sub));
  return h("main", { class: "start" },
    h("div", { class: "title" },
      h("p", { class: "kicker" }, "시작하기 전에"),
      h("h1", {}, "삼국지 좀 알아요?"),
      h("p", { class: "muted" }, "참모가 얼마나 챙겨 줄지, 적이 얼마나 셀지가 달라져요.")),
    h("div", { class: "big-buttons" },
      pick("easy", "유비·조조 들어본 정도", "참모가 다음 할 말을 알려 줘요 · 적이 조금 약해요"),
      pick("mania", "삼국지 매니아", "힌트 없음 · 적이 세고 자주 쳐들어와요"),
      h("a", { href: S ? "#game" : "#start", class: "muted center" }, "← 돌아가기")));
}

function startScreen() {
  return h("main", { class: "start" },
    h("div", { class: "title" },
      h("p", { class: "kicker" }, "핸즈프리 음성 삼국지"),
      h("h1", {}, "참모에게 말하는 군주"),
      h("p", { class: "muted" }, "명령은 말로, 잔일은 참모가. 서주 다섯 성을 얻으면 천하통일.")),
    h("div", { class: "big-buttons" },
      S && !S.over ? h("button", { class: "big primary", onclick: () => go("#game") }, "이어하기") : null,
      h("button", { class: S && !S.over ? "big" : "big primary", onclick: () => { if (!S || S.over || confirm("지금 판을 지우고 새로 시작할까요?")) startNew(); } }, "새로 시작")));
}

function gameScreen() {
  const list = h("ol", { class: "log", "aria-live": "polite" });
  for (const m of log.slice(-40)) list.append(h("li", { class: m.who === "나" ? "me" : "adv" }, h("b", {}, m.who), h("span", {}, m.text)));
  const input = h("input", { type: "text", placeholder: "예: 팽성 쳐 · 셋 다 · 무력 90 이상은 등용해", enterkeyhint: "send", autocomplete: "off", "aria-label": "명령" });
  const form = h("form", { class: "say", onsubmit: e => { e.preventDefault(); const v = input.value; input.value = ""; say(v); } },
    input, h("button", { type: "submit", class: "send" }, "보내기"));
  const hint = S.pending?.type === "prisoners" ? ["등용해", "무력 90 이상은 등용해", "놓아줘"]
    : S.pending?.type === "ask_generals" ? ["셋 다", "알아서 해", "관우만"]
      : S.pending?.type === "ask_target" ? ["옆 땅 쳐"]
        : S.pending?.type === "raid" ? ["막아"]
          : S.over ? [] : ["옆 땅 쳐", "병사 뽑아", "내정해", "내 상황 어때"];
  const chips = h("div", { class: "chips" }, hint.map(t => h("button", { type: "button", class: "chip", onclick: () => say(t) }, t)));
  const view = h("main", { class: "game" },
    h("header", { class: "top" },
      h("span", { class: "sum" }, summary(S)),
      h("nav", {}, h("a", { href: "#board" }, "상황판"), h("a", { href: "#settings" }, "설정"))),
    list,
    h("footer", { class: "bottom" },
      S.over ? h("button", { class: "big primary", onclick: () => startNew() }, S.over === "win" ? "천하통일! 새로 시작" : "다시 시작") : null,
      chips,
      h("div", { class: "mic-row" },
        h("button", { type: "button", class: "mic", onclick: () => onMic() }, "🎙 대화 시작", h("small", {}, "")),
        h("button", { type: "button", class: "mic-end", hidden: true, onclick: () => stopConversation() }, "대화 끝")),
      h("p", { class: "mic-note", role: "status", hidden: true }),
      form));
  queueMicrotask(() => { list.scrollTop = list.scrollHeight; updateMic(); });
  return view;
}

function boardScreen() {
  const castles = h("table", { class: "table" }, h("tr", {}, h("th", {}, "성"), h("th", {}, "주인"), h("th", {}, "수비"), h("th", {}, "장수")));
  for (const name of Object.keys(MAP.castles)) {
    const t = S.territories[name];
    castles.append(h("tr", { class: t.owner === "me" ? "mine" : "" },
      h("td", {}, name + (name === MAP.final ? " ★" : "")), h("td", {}, t.owner === "me" ? "우리" : "적"),
      h("td", {}, t.owner === "me" ? "-" : t.troops.toLocaleString("ko-KR")), h("td", {}, t.generals.join(", ") || "-")));
  }
  const gens = h("table", { class: "table" }, h("tr", {}, h("th", {}, "장수"), ...Object.values(STAT_NAME).map(n => h("th", {}, n)), h("th", {}, "상태")));
  for (const name of Object.keys(S.generals)) {
    const st = GEN[name];
    gens.append(h("tr", {}, h("td", {}, name), ...["wu", "tong", "ji", "sok", "bang"].map(k => h("td", {}, String(st[k]))), h("td", {}, S.generals[name].status === "wounded" ? "부상" : "출진 가능")));
  }
  const r = S.resources;
  return h("main", { class: "page" },
    h("header", { class: "top" }, h("a", { href: "#game" }, "← 게임"), h("span", { class: "sum" }, "상황판")),
    h("section", {}, h("h2", {}, "자원"), h("p", {}, `병력 ${r.troops.toLocaleString("ko-KR")} · 군량 ${r.grain.toLocaleString("ko-KR")}석 · 금 ${r.gold.toLocaleString("ko-KR")}`),
      h("p", { class: "muted" }, `출진 가능한 장수 ${activeGenerals(S).length}명 · 한 번에 최대 ${BAL.maxGeneralsPerMarch}명`)),
    h("section", {}, h("h2", {}, "성"), castles),
    h("section", {}, h("h2", {}, "장수"), gens),
    h("section", {}, h("h2", {}, "포로 · 칙명"),
      h("p", {}, `포로: ${S.prisoners.join(", ") || "없음"}`),
      h("p", {}, `칙명: ${S.edicts.length ? S.edicts.map(e => e.when.stat === "any" ? `나머지 ${e.then}` : `${STAT_NAME[e.when.stat]} ${e.when.value} ${e.when.op === ">" ? "초과" : e.when.op === "<=" ? "이하" : e.when.op === "<" ? "미만" : "이상"} ${e.then}`).join(" → ") : "없음"}`)));
}

function settingsScreen() {
  const st = S?.settings ?? { lordName: "", raid: true, voice: true };
  const name = h("input", { type: "text", value: st.lordName ?? "", placeholder: "비우면 「대장」", maxlength: "8" });
  const raid = h("input", { type: "checkbox", checked: st.raid !== false });
  const voice = h("input", { type: "checkbox", checked: st.voice !== false });
  const wake = h("input", { type: "checkbox", checked: !!st.wake });
  const speed = h("select", {}, ...[0.9, 1.0, 1.1, 1.2, 1.3].map(v => h("option", { value: String(v), selected: (st.speed ?? 1.1) === v }, v === 1.1 ? "1.1 (기본)" : String(v))));
  const voices = koreanVoices();
  const voicePick = h("select", {}, h("option", { value: "" }, voices.length ? "자동 (첫 번째 한국어 목소리)" : "한국어 목소리 없음"),
    ...voices.map(v => h("option", { value: v.name, selected: st.voiceName === v.name }, v.name)));
  const test = h("button", { type: "button", class: "big", onclick: () => { apply(); speak(["명 받들겠습니다.", "팽성 함락했습니다."], { rate: Number(speed.value), voiceName: voicePick.value }); } }, "목소리 들어 보기");
  const apply = () => {
    if (!S) return;
    S.settings = { ...S.settings, lordName: name.value.trim(), raid: raid.checked, voice: voice.checked, wake: wake.checked, speed: Number(speed.value), voiceName: voicePick.value };
    if (!voice.checked) stopSpeaking();
    persist();
  };
  for (const el of [name, raid, voice, wake, speed, voicePick]) el.addEventListener("change", apply);
  return h("main", { class: "page" },
    h("header", { class: "top" }, h("a", { href: S ? "#game" : "#start" }, "← 돌아가기"), h("span", { class: "sum" }, "설정")),
    h("label", { class: "row" }, h("span", {}, "참모가 부르는 이름"), name),
    h("p", { class: "muted small" }, "이 폰에만 저장됩니다. 참모가 이 이름을 그대로 부릅니다."),
    h("label", { class: "row" }, h("span", {}, "적의 반격(변보)"), raid),
    h("label", { class: "row" }, h("span", {}, "참모 목소리"), voice),
    h("label", { class: "row" }, h("span", {}, "「참모야」로 부를 때만 듣기"), wake),
    h("p", { class: "muted small" }, "라디오·옆 사람 말에 대답하지 않게: 켜면 「참모야, 병사 뽑아」처럼 불러야 알아들어요. 꺼 둬도 게임과 상관없는 긴 말은 넘겨요."),
    h("label", { class: "row" }, h("span", {}, "말하는 빠르기"), speed),
    h("label", { class: "row" }, h("span", {}, "목소리"), voicePick),
    canSpeak() ? test : h("p", { class: "muted small" }, "이 브라우저는 말하기를 지원하지 않습니다."),
    h("p", { class: "muted small" }, canListen() ? "마이크: 게임 화면의 큰 버튼을 한 번 누르고 말하세요. 처음 한 번 마이크 허용을 묻습니다." : "마이크: 이 브라우저는 음성 인식이 안 됩니다 (안드로이드 크롬 권장). 글자로는 그대로 할 수 있습니다."),
    h("button", { class: "big danger", onclick: () => { if (confirm("지금 판을 지우고 처음부터 할까요?")) startNew(); } }, "처음부터"));
}

function render() {
  const hash = location.hash || (S ? "#game" : "#start");
  if (!S && hash !== "#start" && hash !== "#settings" && hash !== "#level") { app.replaceChildren(startScreen()); return; }
  const screens = { "#start": startScreen, "#level": levelScreen, "#game": gameScreen, "#board": boardScreen, "#settings": settingsScreen };
  app.replaceChildren((screens[hash] ?? gameScreen)());
  if (hash === "#game") app.querySelector(".say input")?.focus({ preventScroll: true });
}

window.addEventListener("hashchange", render);
// 목소리 목록은 늦게 도착한다 → 설정 화면이면 다시 그린다
if (canSpeak()) speechSynthesis.addEventListener?.("voiceschanged", () => { if (location.hash === "#settings") render(); });
render();
