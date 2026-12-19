// 들은 말 거르기 (대화 모드). 옆 사람·라디오 소리에 참모가 대답하지 않게.
// 1) 호출어 모드(설정): 「참모야 …」 로 시작하는 말만 받는다. 호출어는 떼고 넘긴다.
// 2) 늘 켜짐: 게임과 상관없는 긴 말(못 알아듣고 짐작도 안 되는 5어절 이상)은 소리 없이 넘긴다.
//    짧은 말은 그대로 넘겨서 참모가 되묻게 한다 (내가 잘못 말했을 수 있으니까).
// (3) 참모가 말하는 동안에는 듣지 않는다 — main.js 대화 고리가 이미 그렇게 한다.
import { parse } from "./parse.js";

const WAKE = /^\s*(참모|책사|군사)(야|님|아|여)?(?=[\s,.!?]|$)[\s,.!?]*/;

/** @returns {{ text: string } | { ignore: "no-wake" | "called" | "noise" }} */
export function filterHeard(raw, state, { wake = false } = {}) {
  let text = String(raw ?? "").trim();
  if (wake) {
    const m = WAKE.exec(text);
    if (!m) return { ignore: "no-wake" };
    text = text.slice(m[0].length).trim();
    if (!text) return { ignore: "called" }; // 「참모야」만 부르면 다시 듣기
  }
  const words = text.split(/\s+/).filter(Boolean).length;
  if (words >= 5) {
    let p = null;
    try { p = parse(text, state); } catch { p = null; }
    if (p && p.type === "unknown" && !p.guess && !p.noPrisoner) return { ignore: "noise" };
  }
  return { text };
}
