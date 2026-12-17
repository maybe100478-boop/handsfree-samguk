// 음성 껍데기 (기획서 §6). 게임은 모른다: 들은 글자를 넘기고, 받은 문장을 읽을 뿐이다.
// - 듣기: 버튼 한 번 → 짧은 「띵」 → 말하고 조용해지면 끝 (상시 대기 없음)
// - 말하기: 문장 하나씩 끊어 읽는다 → 버튼을 다시 누르거나 「잠깐」 이면 바로 멈춘다
// - 브라우저가 못 하면 조용히 글자 모드로 (오류 음성 없음)

const Recognition = () => globalThis.SpeechRecognition ?? globalThis.webkitSpeechRecognition ?? null;

export const canListen = () => !!Recognition();
export const canSpeak = () => typeof globalThis.speechSynthesis !== "undefined" && typeof globalThis.SpeechSynthesisUtterance !== "undefined";

/** 짧은 시작음 (소리를 못 내도 괜찮다) */
function beep() {
  try {
    const Ctx = globalThis.AudioContext ?? globalThis.webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.value = 880;
    g.gain.setValueAtTime(0.15, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.15);
    o.connect(g).connect(ctx.destination);
    o.start();
    o.stop(ctx.currentTime + 0.16);
    o.onended = () => ctx.close();
  } catch { /* 무시 */ }
}

/** 한국어 목소리 고르기: 저장한 이름 → 한국어 목소리 중 첫 번째 */
export function koreanVoices() {
  if (!canSpeak()) return [];
  return speechSynthesis.getVoices().filter(v => /^ko(-|_|$)/i.test(v.lang));
}

let speaking = false;

/** 문장들을 하나씩 읽는다. 끝나면 resolve (멈추면 바로) */
export function speak(sentences, { rate = 1.1, voiceName = "" } = {}) {
  if (!canSpeak() || !sentences.length) return Promise.resolve();
  stopSpeaking();
  speaking = true;
  const voices = koreanVoices();
  const voice = voices.find(v => v.name === voiceName) ?? voices[0] ?? null;
  return new Promise(resolve => {
    let left = sentences.length;
    for (const s of sentences) {
      const u = new SpeechSynthesisUtterance(s);
      u.lang = "ko-KR";
      u.rate = rate;
      if (voice) u.voice = voice;
      u.onend = u.onerror = () => { if (--left <= 0) { speaking = false; resolve(); } };
      speechSynthesis.speak(u); // 문장마다 따로 넣어야 중간에 끊을 수 있다
    }
  });
}

export function stopSpeaking() {
  if (canSpeak()) speechSynthesis.cancel();
  speaking = false;
}
export const isSpeaking = () => speaking || (canSpeak() && speechSynthesis.speaking);

let current = null;

/**
 * 한 번 듣기. 결과 글자로 resolve. 아무 말도 없으면 "" (오류 음성 없이 조용히).
 * 실패하면 { error } — "not-allowed"(마이크 막힘), "unsupported" 등
 */
export function listenOnce({ beep: withBeep = true } = {}) {
  const R = Recognition();
  if (!R) return Promise.resolve({ error: "unsupported" });
  stopListening();
  stopSpeaking(); // 끼어들기: 참모가 말하는 중이면 바로 멈춘다
  return new Promise(resolve => {
    const rec = new R();
    current = rec;
    rec.lang = "ko-KR";
    rec.interimResults = false;
    rec.continuous = false; // 말이 끝나고 조용해지면 알아서 끝난다
    rec.maxAlternatives = 1;
    let text = "", err = null;
    rec.onresult = e => { text = Array.from(e.results).map(r => r[0]?.transcript ?? "").join(" ").trim(); };
    rec.onerror = e => { err = e.error; };
    rec.onend = () => { if (current === rec) current = null; resolve(err && err !== "no-speech" && err !== "aborted" ? { error: err } : { text }); };
    try { if (withBeep) beep(); rec.start(); } catch (e) { current = null; resolve({ error: String(e?.name ?? e) }); }
  });
}

export function stopListening() {
  try { current?.abort(); } catch { /* 무시 */ }
  current = null;
}
export const isListening = () => !!current;
