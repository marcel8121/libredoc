// LibreDoc (AGPL-3.0). Derived from LT4-Docs (https://github.com/Lolotron4/LT4-Docs_a_Docmost-Fork, AGPL-3.0).
import { useSyncExternalStore } from "react";

export type SpeakChunk = {
  text: string;
  lang?: string;
  from?: number;
  to?: number;
  map?: (offset: number) => number;
};

export type ReadAloudState = {
  status: "idle" | "playing" | "paused";
  index: number;
  total: number;
  range: { from: number; to: number } | null;
  word: { from: number; to: number } | null;
  rate: number;
  voiceURI: string | null;
  source: string | null;
  error: string | null;
};

const RATE_KEY = "libredoc-tts-rate";
const VOICE_KEY = "libredoc-tts-voice";

export function ttsSupported(): boolean {
  return (
    typeof window !== "undefined" &&
    "speechSynthesis" in window &&
    typeof (window as any).SpeechSynthesisUtterance === "function"
  );
}

function readNumber(key: string, def: number) {
  try {
    const v = Number(localStorage.getItem(key));
    return Number.isFinite(v) && v > 0 ? v : def;
  } catch {
    return def;
  }
}
function readString(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function write(key: string, v: string | null) {
  try {
    if (v === null) localStorage.removeItem(key);
    else localStorage.setItem(key, v);
  } catch {
  }
}

let voicesCache: SpeechSynthesisVoice[] = [];
const voiceListeners = new Set<() => void>();
let voicesHooked = false;

export function isLocalVoice(v: Pick<SpeechSynthesisVoice, "localService">): boolean {
  return v.localService === true;
}

function loadVoices() {
  if (!ttsSupported()) return;
  const list = window.speechSynthesis.getVoices().filter(isLocalVoice);
  if (list.length) {
    voicesCache = list.slice().sort((a, b) => a.lang.localeCompare(b.lang) || a.name.localeCompare(b.name));
    voiceListeners.forEach((l) => l());
  }
}

function hookVoices() {
  if (voicesHooked || !ttsSupported()) return;
  voicesHooked = true;
  loadVoices();
  window.speechSynthesis.addEventListener?.("voiceschanged", loadVoices);
  let tries = 0;
  const timer = setInterval(() => {
    tries += 1;
    loadVoices();
    if (voicesCache.length || tries > 20) clearInterval(timer);
  }, 250);
}

export function getVoices(): SpeechSynthesisVoice[] {
  hookVoices();
  return voicesCache;
}

export function useVoices(): SpeechSynthesisVoice[] {
  hookVoices();
  return useSyncExternalStore(
    (cb) => {
      voiceListeners.add(cb);
      return () => voiceListeners.delete(cb);
    },
    () => voicesCache,
    () => voicesCache,
  );
}

const langBase = (l: string) => l.toLowerCase().split(/[-_]/)[0];

export function pickVoice(
  lang: string | null | undefined,
  preferredURI?: string | null,
  voices: SpeechSynthesisVoice[] = getVoices(),
): SpeechSynthesisVoice | null {
  const local = voices.filter(isLocalVoice);
  if (!local.length) return null;
  const preferred = preferredURI ? local.find((v) => v.voiceURI === preferredURI) : null;
  if (!lang) return preferred ?? local.find((v) => v.default) ?? local[0];
  if (preferred && langBase(preferred.lang) === langBase(lang)) return preferred;
  const score = (v: SpeechSynthesisVoice) => (/natural|neural|premium|enhanced/i.test(v.name) ? 1 : 0);
  const exact = local.filter((v) => v.lang.toLowerCase().replace("_", "-") === lang.toLowerCase());
  const base = local.filter((v) => langBase(v.lang) === langBase(lang));
  const list = exact.length ? exact : base;
  if (!list.length) return null;
  return list.slice().sort((a, b) => score(b) - score(a))[0];
}

const MAX_CHUNK = 220;

export function splitSentences(text: string): { start: number; end: number }[] {
  const out: { start: number; end: number }[] = [];
  const re = /[^.!?…。！？\n]+(?:[.!?…。！？]+["'”»)\]]*|\n|$)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    if (!m[0]) {
      re.lastIndex += 1;
      continue;
    }
    let start = m.index;
    const end = m.index + m[0].length;
    while (end - start > MAX_CHUNK) {
      const slice = text.slice(start, start + MAX_CHUNK);
      let cut = Math.max(slice.lastIndexOf(", "), slice.lastIndexOf("; "), slice.lastIndexOf(": "));
      if (cut < 60) cut = slice.lastIndexOf(" ");
      if (cut < 30) cut = MAX_CHUNK - 1;
      out.push({ start, end: start + cut + 1 });
      start += cut + 1;
    }
    out.push({ start, end });
  }
  return out.filter((s) => /[\p{L}\p{N}]/u.test(text.slice(s.start, s.end)));
}

export function chunksFromText(text: string, lang?: string): SpeakChunk[] {
  return splitSentences(text).map((s) => ({ text: text.slice(s.start, s.end).trim(), lang }));
}

type Segment = { textStart: number; pos: number; length: number };

const SKIP_BLOCKS = new Set(["codeBlock", "mathBlock", "drawio", "excalidraw"]);

export function chunksFromDoc(doc: any, opts: { from?: number; to?: number; lang?: string } = {}): SpeakChunk[] {
  const from = opts.from ?? 0;
  const to = opts.to ?? doc.content.size;
  const chunks: SpeakChunk[] = [];
  doc.nodesBetween(from, to, (node: any, pos: number) => {
    if (SKIP_BLOCKS.has(node.type.name)) return false;
    if (!node.isTextblock) return true;
    let text = "";
    const segments: Segment[] = [];
    node.forEach((child: any, offset: number) => {
      const childPos = pos + 1 + offset;
      let t = "";
      if (child.isText) t = child.text || "";
      else if (child.type.name === "hardBreak") t = "\n";
      else if (child.attrs?.label) t = String(child.attrs.label);
      else if (child.type.name === "mathInline") t = "";
      else t = " ";
      let cutStart = 0;
      let cutEnd = t.length;
      if (child.isText) {
        cutStart = Math.max(0, from - childPos);
        cutEnd = Math.min(t.length, to - childPos);
        if (cutEnd <= cutStart) return;
      } else if (childPos + child.nodeSize <= from || childPos >= to) {
        return;
      }
      const piece = child.isText ? t.slice(cutStart, cutEnd) : t;
      segments.push({ textStart: text.length, pos: childPos + (child.isText ? cutStart : 0), length: piece.length });
      text += piece;
    });
    if (!text.trim()) return false;
    const map = (offset: number) => {
      let seg = segments[0];
      for (const s of segments) {
        if (s.textStart <= offset) seg = s;
        else break;
      }
      if (!seg) return pos + 1;
      return seg.pos + Math.min(Math.max(offset - seg.textStart, 0), seg.length);
    };
    for (const s of splitSentences(text)) {
      const raw = text.slice(s.start, s.end);
      const lead = raw.length - raw.trimStart().length;
      const trail = raw.length - raw.trimEnd().length;
      const start = s.start + lead;
      const end = s.end - trail;
      chunks.push({
        text: text.slice(start, end).replace(/\n/g, " "),
        lang: opts.lang,
        from: map(start),
        to: map(end),
        map: (o: number) => map(start + o),
      });
    }
    return false;
  });
  return chunks;
}

type Listener = () => void;

class ReadAloudController {
  private state: ReadAloudState = {
    status: "idle",
    index: 0,
    total: 0,
    range: null,
    word: null,
    rate: readNumber(RATE_KEY, 1),
    voiceURI: readString(VOICE_KEY),
    source: null,
    error: null,
  };
  private chunks: SpeakChunk[] = [];
  private token = 0;
  private listeners = new Set<Listener>();
  private defaultLang = "de-DE";
  private keepAlive: ReturnType<typeof setInterval> | null = null;
  private rateOverride: number | null = null;

  subscribe = (l: Listener) => {
    this.listeners.add(l);
    return () => {
      this.listeners.delete(l);
    };
  };

  getState = () => this.state;

  private set(patch: Partial<ReadAloudState>) {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((l) => l());
  }

  start(chunks: SpeakChunk[], opts: { source?: string; lang?: string; startIndex?: number; rate?: number } = {}) {
    if (!ttsSupported()) {
      this.set({ error: "unsupported" });
      return;
    }
    hookVoices();
    this.cancelSpeech();
    if (!pickVoice(opts.lang || this.defaultLang, this.state.voiceURI)) {
      this.set({ status: "idle", total: 0, index: 0, range: null, word: null, source: null, error: "no-local-voice" });
      return;
    }
    this.chunks = chunks.filter((c) => c.text && c.text.trim());
    if (opts.lang) this.defaultLang = opts.lang;
    this.rateOverride = opts.rate ?? null;
    if (!this.chunks.length) {
      this.set({ status: "idle", total: 0, index: 0, range: null, word: null, source: null, error: "empty" });
      return;
    }
    const index = Math.min(Math.max(opts.startIndex ?? 0, 0), this.chunks.length - 1);
    this.set({ status: "playing", total: this.chunks.length, index, source: opts.source ?? null, error: null });
    this.speakCurrent();
  }

  private cancelSpeech() {
    this.token += 1;
    if (this.keepAlive) {
      clearInterval(this.keepAlive);
      this.keepAlive = null;
    }
    if (ttsSupported()) window.speechSynthesis.cancel();
  }

  private speakCurrent() {
    const chunk = this.chunks[this.state.index];
    if (!chunk) {
      this.stop();
      return;
    }
    const token = ++this.token;
    const u = new SpeechSynthesisUtterance(chunk.text);
    const lang = chunk.lang || this.defaultLang;
    const voice = pickVoice(lang, this.state.voiceURI);
    if (!voice) {
      this.set({ error: "no-local-voice" });
      this.stop();
      return;
    }
    u.voice = voice;
    u.lang = voice.lang;
    u.rate = this.rateOverride ?? this.state.rate;
    u.onboundary = (ev: SpeechSynthesisEvent) => {
      if (token !== this.token || !chunk.map || ev.name === "sentence") return;
      const start = ev.charIndex;
      let len = (ev as any).charLength as number | undefined;
      if (!len) {
        const m = /^[\p{L}\p{N}'’-]+/u.exec(chunk.text.slice(start));
        len = m ? m[0].length : 1;
      }
      this.set({ word: { from: chunk.map(start), to: chunk.map(start + len) } });
    };
    u.onend = () => {
      if (token !== this.token) return;
      if (this.state.index + 1 < this.chunks.length) {
        this.set({ index: this.state.index + 1, word: null });
        this.speakCurrent();
      } else {
        this.stop();
      }
    };
    u.onerror = (ev: SpeechSynthesisErrorEvent) => {
      if (token !== this.token) return;
      if (ev.error === "interrupted" || ev.error === "canceled") return;
      this.set({ error: ev.error || "error" });
      this.stop();
    };
    this.set({
      range: chunk.from !== undefined && chunk.to !== undefined ? { from: chunk.from, to: chunk.to } : null,
      word: null,
    });
    window.speechSynthesis.speak(u);
    if (!this.keepAlive) {
      this.keepAlive = setInterval(() => {
        if (this.state.status === "playing" && window.speechSynthesis.paused) window.speechSynthesis.resume();
      }, 5000);
    }
  }

  pause() {
    if (this.state.status !== "playing") return;
    this.cancelSpeech();
    this.set({ status: "paused", word: null });
  }

  resume() {
    if (this.state.status !== "paused") return;
    this.set({ status: "playing" });
    this.speakCurrent();
  }

  toggle() {
    if (this.state.status === "playing") this.pause();
    else if (this.state.status === "paused") this.resume();
  }

  stop() {
    this.cancelSpeech();
    this.chunks = [];
    this.rateOverride = null;
    this.set({ status: "idle", index: 0, total: 0, range: null, word: null, source: null });
  }

  jump(delta: number) {
    if (this.state.status === "idle") return;
    const index = Math.min(Math.max(this.state.index + delta, 0), this.chunks.length - 1);
    this.cancelSpeech();
    this.set({ index, word: null, status: "playing" });
    this.speakCurrent();
  }

  setRate(rate: number) {
    write(RATE_KEY, String(rate));
    this.rateOverride = null;
    this.set({ rate });
    if (this.state.status === "playing") {
      this.cancelSpeech();
      this.speakCurrent();
    }
  }

  setVoice(voiceURI: string | null) {
    write(VOICE_KEY, voiceURI);
    const v = voiceURI ? getVoices().find((x) => x.voiceURI === voiceURI) : null;
    if (v) this.defaultLang = v.lang;
    this.set({ voiceURI });
    if (this.state.status === "playing") {
      this.cancelSpeech();
      this.speakCurrent();
    }
  }

  clearError() {
    if (this.state.error) this.set({ error: null });
  }
}

export const readAloud = new ReadAloudController();

export function useReadAloud(): ReadAloudState {
  return useSyncExternalStore(readAloud.subscribe, readAloud.getState, readAloud.getState);
}
