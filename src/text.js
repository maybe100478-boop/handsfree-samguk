// 말 만들기 도구: 받침에 맞는 조사, 숫자를 말로 (참모는 아라비아 숫자를 쓰지 않는다)

/** 마지막 글자 받침: 없음 0, ㄹ 8, 그 밖 다른 값. 한글이 아니면 -1 */
function finalOf(word) {
  const c = word.trim().slice(-1).charCodeAt(0);
  if (c < 0xac00 || c > 0xd7a3) return -1;
  return (c - 0xac00) % 28;
}

const PAIRS = { 을: ["을", "를"], 를: ["을", "를"], 이: ["이", "가"], 가: ["이", "가"], 은: ["은", "는"], 는: ["은", "는"], 과: ["과", "와"], 와: ["과", "와"] };

/** 조사 붙이기: josa("관우", "이") → "관우가" */
export function josa(word, kind) {
  const f = finalOf(word);
  if (kind === "으로" || kind === "로") return word + (f > 0 && f !== 8 ? "으로" : "로");
  if (kind === "이야" || kind === "야") return word + (f > 0 ? "이야" : "야");
  if (kind === "이에요" || kind === "예요") return word + (f > 0 ? "이에요" : "예요");
  if (kind === "이요" || kind === "요") return word + (f > 0 ? "이요" : "요");
  const pair = PAIRS[kind];
  if (!pair) return word + kind;
  return word + (f > 0 ? pair[0] : pair[1]);
}

const DIGIT = ["", "일", "이", "삼", "사", "오", "육", "칠", "팔", "구"];

/** 0~9999 를 말로 (일천 → 천, 일백 → 백) */
function under10000(n) {
  let s = "";
  for (const [unit, name] of [[1000, "천"], [100, "백"], [10, "십"]]) {
    const d = Math.floor(n / unit) % 10;
    if (d) s += (d === 1 ? "" : DIGIT[d]) + name;
  }
  if (n % 10) s += DIGIT[n % 10];
  return s;
}

/** 병력·군량 같은 큰 수를 반올림해서 말로: 5000 → 오천, 12400 → 만 이천, 830 → 팔백 */
export function korNum(n) {
  n = Math.max(0, Math.round(n));
  if (n === 0) return "영";
  const r = n >= 1000 ? Math.round(n / 1000) * 1000 : n >= 100 ? Math.round(n / 100) * 100 : n;
  const man = Math.floor(r / 10000), rest = r % 10000;
  const parts = [];
  if (man) parts.push((man === 1 ? "" : under10000(man)) + "만");
  if (rest) parts.push(under10000(rest));
  return parts.join(" ");
}

const COUNT = ["영", "하나", "둘", "셋", "넷", "다섯", "여섯", "일곱", "여덟", "아홉", "열"];
/** 적은 개수: 3 → 셋 */
export const countWord = n => COUNT[n] ?? korNum(n);

/** 이름 여럿 잇기: [유비, 관우] → "유비와 관우", 셋 이상은 쉼표 */
export function joinNames(names) {
  if (names.length <= 1) return names[0] ?? "";
  if (names.length === 2) return `${josa(names[0], "와")} ${names[1]}`;
  return names.join(", ");
}

/** 대사 채우기: "{성:을} 얻었습니다" + {성:"하비"} → "하비를 얻었습니다" */
export function fill(template, vars) {
  return template.replace(/\{([^}:]+)(?::([^}]+))?\}/g, (_, key, kind) => {
    const v = vars[key];
    if (v === undefined) return "";
    return kind ? josa(String(v), kind) : String(v);
  });
}

/** 문장 나누기 (참모 대사 검사용) */
export const sentences = text => text.split(/(?<=[.?!])\s+/).map(s => s.trim()).filter(Boolean);
