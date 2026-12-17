// 상태: 새 게임 만들기, 저장·불러오기. 게임 숫자는 data/*.json 에서만 읽는다.
import BAL from "../data/balance.json" with { type: "json" };
import MAP from "../data/map.json" with { type: "json" };
import GEN from "../data/generals.json" with { type: "json" };

export { BAL, MAP, GEN };

export const SAVE_KEY = "hfs_save";
export const SAVE_VERSION = 1;

/** 장수 능력치 (없는 이름이면 null) */
export const statOf = name => (GEN[name] && typeof GEN[name] === "object" ? GEN[name] : null);

/** 새 게임. seed 는 난수 시작값 (같은 seed 면 같은 판) */
/** 고른 모드의 숫자 (없으면 입문) */
export const levelOf = s => BAL.levels[s?.settings?.level] ?? BAL.levels.easy;

export function newGame(seed = 1, settings = {}) {
  const S = BAL.start;
  const lv = BAL.levels[settings.level] ?? BAL.levels.easy;
  const territories = {};
  for (const [name, c] of Object.entries(MAP.castles)) {
    // 모드에 따라 적 병력을 늘리거나 줄인다 (백 단위)
    const troops = c.owner === "enemy" ? Math.round((c.troops * lv.enemyTroops) / 100) * 100 : c.troops;
    territories[name] = { owner: c.owner, troops, generals: [...c.generals] };
  }
  const generals = {};
  for (const name of S.generals) generals[name] = { status: "active", until: 0 };
  return {
    version: SAVE_VERSION,
    turn: 1,
    year: S.year,
    month: S.month,
    resources: { troops: S.troops, grain: S.grain, gold: S.gold },
    territories,
    /** 내 장수만 (능력치는 data/generals.json) */
    generals,
    prisoners: [],
    edicts: [],
    pending: null,
    delegated: false,
    over: null,
    seed: seed >>> 0 || 1,
    settings: { voice: true, raid: true, speed: 1.1, lordName: "", level: "easy", ...settings },
    lastSpeech: []
  };
}

export const roadsOf = name => MAP.castles[name]?.roads ?? [];
export const myCastles = s => Object.keys(s.territories).filter(c => s.territories[c].owner === "me");
export const enemyCastles = s => Object.keys(s.territories).filter(c => s.territories[c].owner === "enemy");
/** 내 성과 길로 이어진 적 성 */
export const frontier = s => enemyCastles(s).filter(c => roadsOf(c).some(r => s.territories[r].owner === "me"));
export const activeGenerals = s => Object.keys(s.generals).filter(n => s.generals[n].status === "active");
export const castleNames = () => Object.keys(MAP.castles);

/** 부를 이름 (반말 친구 말투: 설정의 이름 그대로, 없으면 「대장」) */
export const lordTitle = s => s.settings.lordName || "대장";

/** 화면 위 한 줄: 건안 원년 1월 · 성 1개 · 병력 5,000 */
export function summary(s) {
  const y = s.year - BAL.start.year + 1;
  return `건안 ${y === 1 ? "원" : y}년 ${s.month}월 · 성 ${myCastles(s).length}개 · 병력 ${s.resources.troops.toLocaleString("ko-KR")}`;
}

/** 저장·불러오기 (store 가 없거나 막혀도 멈추지 않는다) */
export function save(s, store) {
  try { store?.setItem(SAVE_KEY, JSON.stringify(s)); return true; } catch { return false; }
}

export function load(store) {
  try {
    const raw = store?.getItem(SAVE_KEY);
    if (!raw) return null;
    const s = JSON.parse(raw);
    return s && s.version === SAVE_VERSION && s.territories && s.resources ? s : null;
  } catch { return null; }
}

/** 깊은 복사 (상태는 JSON 으로만 이루어져 있다) */
export const clone = s => JSON.parse(JSON.stringify(s));
