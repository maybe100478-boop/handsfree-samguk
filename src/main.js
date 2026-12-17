// 화면 4개 (# 주소로 바꾼다): #start 시작 · #game 게임 · #board 상황판 · #settings 설정
// 게임은 game.step 하나로 돌아간다. 이 파일은 껍데기일 뿐이다.
import { opening, step } from "./game.js";
import { BAL, GEN, MAP, activeGenerals, load, newGame, save, summary } from "./state.js";
import { STAT_NAME } from "./parse.js";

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

function startNew() {
  const name = S?.settings?.lordName ?? "";
  const keep = S?.settings ?? {};
  S = newGame(Date.now() >>> 0, { ...keep, lordName: name });
  log = [];
  for (const chunk of opening(S)) log.push({ who: "참모", text: chunk.join(" ") });
  S.lastSpeech = opening(S)[0];
  persist();
  go("#game");
}

function say(text) {
  if (!S) return;
  const t = text.trim();
  if (!t) return;
  log.push({ who: "나", text: t });
  const r = step(S, t);
  S = r.state;
  for (const chunk of r.speech) if (chunk.length) log.push({ who: "참모", text: chunk.join(" ") });
  persist();
  render();
}

/* ---------- 화면 ---------- */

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
      h("button", { class: "mic", disabled: true, title: "다음 단계에서 붙입니다" }, "🎙 말하기", h("small", {}, "음성은 다음 단계 · 지금은 글자로")),
      form));
  queueMicrotask(() => { list.scrollTop = list.scrollHeight; });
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
  const name = h("input", { type: "text", value: st.lordName ?? "", placeholder: "비우면 「주공」", maxlength: "8" });
  const raid = h("input", { type: "checkbox", checked: st.raid !== false });
  const voice = h("input", { type: "checkbox", checked: st.voice !== false });
  const apply = () => {
    if (!S) return;
    S.settings = { ...S.settings, lordName: name.value.trim(), raid: raid.checked, voice: voice.checked };
    persist();
  };
  for (const el of [name, raid, voice]) el.addEventListener("change", apply);
  return h("main", { class: "page" },
    h("header", { class: "top" }, h("a", { href: S ? "#game" : "#start" }, "← 돌아가기"), h("span", { class: "sum" }, "설정")),
    h("label", { class: "row" }, h("span", {}, "참모가 부르는 이름"), name),
    h("p", { class: "muted small" }, "이 폰에만 저장됩니다. 예: 「유진」 → 「유진 님」"),
    h("label", { class: "row" }, h("span", {}, "적의 반격(변보)"), raid),
    h("label", { class: "row" }, h("span", {}, "참모 목소리 (다음 단계)"), voice),
    h("button", { class: "big danger", onclick: () => { if (confirm("지금 판을 지우고 처음부터 할까요?")) startNew(); } }, "처음부터"));
}

function render() {
  const hash = location.hash || (S ? "#game" : "#start");
  if (!S && hash !== "#start" && hash !== "#settings") { app.replaceChildren(startScreen()); return; }
  const screens = { "#start": startScreen, "#game": gameScreen, "#board": boardScreen, "#settings": settingsScreen };
  app.replaceChildren((screens[hash] ?? gameScreen)());
  if (hash === "#game") app.querySelector(".say input")?.focus({ preventScroll: true });
}

window.addEventListener("hashchange", render);
render();
