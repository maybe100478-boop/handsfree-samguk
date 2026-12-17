// 화면·음성은 이것만 부른다: 말 한 마디 → (새 상태, 참모의 말)
import { apply } from "./actions.js";
import { line, narrate } from "./advisor.js";
import { parse } from "./parse.js";
import { lordTitle } from "./state.js";
import { sentences } from "./text.js";

/** 한 마디 처리. speech = 말 덩어리 목록 (덩어리마다 0~3문장) */
export function step(state, text) {
  const cmd = parse(text, state);
  const r = apply(state, cmd);
  const speech = narrate(r.events, r.state);
  const said = speech.flat();
  // 「다시 말해」 를 위해 마지막 말을 기억한다 (다시 말하기 자체는 덮어쓰지 않는다)
  if (cmd.type !== "repeat" && said.length) r.state.lastSpeech = speech[speech.length - 1];
  return { state: r.state, cmd, events: r.events, speech };
}

/** 첫 인사 (새 게임) */
export const opening = state => [sentences(line(state.settings.level === "mania" ? "start_mania" : "start_easy", { 군주: lordTitle(state) }))];
