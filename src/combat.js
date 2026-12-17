// 전투 판정 (기획서 4-4). 한 번에 끝나고, 장면은 없다. 참모의 말이 전투 장면이다.
import { BAL, statOf } from "./state.js";

const C = BAL.combat;

const avg = (names, key) => {
  const stats = names.map(n => statOf(n) ?? C.noGeneral);
  if (!stats.length) return C.noGeneral[key];
  return stats.reduce((t, s) => t + s[key], 0) / stats.length;
};

/** 기본 전투력 (난수·전법·선제 빼고) */
export const basePower = side =>
  side.troops * (C.base + avg(side.generals, "tong") / C.tongDiv) * (C.wuBase + avg(side.generals, "wu") / C.wuDiv);

/** 「최적」 전법: 넉넉히 세면 수비로 덜 잃고, 아니면 공격으로 이기러 간다 */
export function bestTactic(me, foe) {
  return basePower(me) >= basePower(foe) * C.autoDefendAt ? "defend" : "attack";
}

const tacticOf = t => C.tactics[t] ?? { power: 1, loss: 1 };

/**
 * 싸움 하나. side = { troops, generals: [이름], tactic: "attack"|"defend"|null }
 * 돌려주는 것: { winner: "a"|"b", lossA, lossB } (잃은 병력 수)
 */
export function fight(a, b, rand) {
  const r = () => C.randMin + rand() * (C.randMax - C.randMin);
  let pa = a.troops > 0 ? basePower(a) * tacticOf(a.tactic).power * r() : 0;
  let pb = b.troops > 0 ? basePower(b) * tacticOf(b.tactic).power * r() : 0;
  // 선제: 속도 평균이 높은 쪽 +7%
  const sa = avg(a.generals, "sok"), sb = avg(b.generals, "sok");
  if (sa > sb) pa *= 1 + C.firstStrike; else if (sb > sa) pb *= 1 + C.firstStrike;
  const winner = pa >= pb && pa > 0 ? "a" : "b";
  const [pw, pl] = winner === "a" ? [pa, pb] : [pb, pa];
  const winRate = C.winLossBase + C.winLossScale * (pw > 0 ? pl / pw : 1);
  const lossRate = (side, base) => Math.min(1, Math.max(0, base * tacticOf(side.tactic).loss * (1 - (avg(side.generals, "bang") - 50) / C.bangDiv)));
  const ra = lossRate(a, winner === "a" ? winRate : C.loseLoss);
  const rb = lossRate(b, winner === "b" ? winRate : C.loseLoss);
  return { winner, lossA: Math.round(a.troops * ra), lossB: Math.round(b.troops * rb) };
}

/** 장수 한 명이 전사할 확률 (지능 85 이상은 절반) */
export function deathChance(name, won) {
  const p = won ? C.deathWin : C.deathLose;
  return (statOf(name)?.ji ?? 0) >= C.smartJi ? p / 2 : p;
}

export const woundChance = won => (won ? C.woundWin : C.woundLose);

/** 포로 등용 성공률: 90% − (무력−80)×3%, 최소 30% */
export function recruitChance(name) {
  const R = BAL.recruitGeneral;
  const wu = statOf(name)?.wu ?? 50;
  return Math.max(R.min, Math.min(R.base, R.base - Math.max(0, wu - R.pivot) * R.per));
}

/** 장수 순서: 무력+통솔 높은 순 */
export const strength = name => (statOf(name)?.wu ?? 0) + (statOf(name)?.tong ?? 0);
