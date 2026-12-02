import './style.css';
import baseUrl from '../assets/guitar-base-knobs-clean.png';
import sheetUrl from '../assets/strings-sheet.png';
import sheetItemsJson from '../assets/strings-sheet.json';
import pathsJson from '../assets/string-paths.json';
import knobSpinSheetUrl from '../assets/knob-spin-v2.png';
import { AudioEngine } from './audio';
import { checkForUpdates } from './update';

type StringName = 'E2' | 'A2' | 'D3' | 'G3' | 'B3' | 'E4';

interface SheetItem {
  name: string;
  imgX: number; imgY: number; sw: number; sh: number;
  sheetX: number; sheetY: number;
  topY: number; bottomY: number; nutY: number;
}
interface PathItem {
  name: string;
  width: number;
  topY: number;
  bottomY: number;
  points: Array<[number, number]>;
}
const SPIN = { cols: 6, rows: 4, cellW: 110, cellH: 120, frames: 24 };
interface BreakFlight {
  at: number;
  targetX: number;
  targetY: number;
  sag1: number;
  sag2: number;
}
interface StringState {
  name: StringName;
  standardHz: number;
  cents: number;
  broken: boolean;
  pluckedAt: number | null;
  pluckAmp: number;
  phase: number;
  tuned: boolean;
  centerHold: number;
  lastPluckAt: number | null;
  knobAngle: number;
  knobTargetAngle: number;
  glowAlpha: number;
  breakFlight: BreakFlight | null;
  soundedAt: number | null;
}

const W = 480;
const H = 800;
const CONTENT = { sx: 359, sy: 149, sw: 512, sh: 1129 };
const TARGET_H = 640;
const SCALE = TARGET_H / CONTENT.sh;
const TARGET_W = CONTENT.sw * SCALE;
const TARGET = { x: (W - TARGET_W) / 2, y: 50, w: TARGET_W, h: TARGET_H };

const ORDER: StringName[] = ['E2', 'A2', 'D3', 'G3', 'B3', 'E4'];
const STANDARD_HZ: Record<StringName, number> = {
  E2: 82.41, A2: 110.0, D3: 146.83, G3: 196.0, B3: 246.94, E4: 329.63,
};
const PEG_POS: Record<StringName, { x: number; y: number }> = {
  E2: { x: 120.7, y: 343.3 },
  A2: { x: 120.4, y: 241.0 },
  D3: { x: 117.3, y: 140.4 },
  G3: { x: 362.7, y: 140.4 },
  B3: { x: 359.6, y: 241.0 },
  E4: { x: 359.3, y: 343.3 },
};
const BUTTON_R = 22;
const SETTINGS_KEY = 'tune-it-up.settings.v1';

const sheetItems = sheetItemsJson as unknown as SheetItem[];
const paths = pathsJson as unknown as PathItem[];
const sheetByName = new Map<string, SheetItem>(sheetItems.map(i => [i.name, i]));
const pathByName = new Map<string, PathItem>(paths.map(p => [p.name, p]));

const audio = new AudioEngine();

const canvas = document.getElementById('scene') as HTMLCanvasElement;
const ctx = canvas.getContext('2d')!;
const stage = document.getElementById('stage') as HTMLElement;
const settingsPanel = document.getElementById('settings') as HTMLElement;
const settingsClose = document.getElementById('settingsClose') as HTMLButtonElement;
const volumeInput = document.getElementById('volume') as HTMLInputElement;
const volumeValue = document.getElementById('volumeValue') as HTMLSpanElement;
const muteCheckbox = document.getElementById('mute') as HTMLInputElement;
const breakageCheckbox = document.getElementById('breakage') as HTMLInputElement;
const checkUpdateButton = document.getElementById('checkUpdate') as HTMLButtonElement;
const updateStatus = document.getElementById('updateStatus') as HTMLElement;
const hint = document.getElementById('hint') as HTMLElement;
const toast = document.getElementById('toast') as HTMLElement;
const tunerAttachedEl = document.getElementById('tunerAttached') as unknown as SVGGElement;
const tunerDetachedEl = document.getElementById('tunerDetached') as unknown as SVGGElement;
const tunerNote = document.getElementById('tunerNote') as unknown as SVGTextElement;
const tunerFreq = document.getElementById('tunerFreq') as unknown as SVGTextElement;
const tunerScreen = document.getElementById('tunerScreen') as unknown as SVGRectElement;
const arrowUp = document.getElementById('arrowUp') as unknown as SVGPathElement;
const arrowDown = document.getElementById('arrowDown') as unknown as SVGPathElement;
const needle = document.getElementById('needle') as unknown as SVGLineElement;
const tunerLed = document.getElementById('tunerLed') as unknown as SVGCircleElement;
const tunerLedCore = document.getElementById('tunerLedCore') as unknown as SVGCircleElement;

const IS_TAURI = '__TAURI_INTERNALS__' in window;
if (IS_TAURI) document.documentElement.classList.add('tauri');

interface TauriWindowLike {
  close: () => Promise<void>;
  isAlwaysOnTop: () => Promise<boolean>;
  setAlwaysOnTop: (value: boolean) => Promise<void>;
}
let tauriWindow: TauriWindowLike | null = null;
async function getTauriWindow(): Promise<TauriWindowLike | null> {
  if (!IS_TAURI) return null;
  if (!tauriWindow) {
    const mod = await import('@tauri-apps/api/window');
    tauriWindow = mod.getCurrentWindow() as unknown as TauriWindowLike;
  }
  return tauriWindow;
}

const DPR = 2;
canvas.width = W * DPR;
canvas.height = H * DPR;
ctx.setTransform(DPR, 0, 0, DPR, 0, 0);

let baseImg: HTMLImageElement;
let sheetImg: HTMLImageElement;
let knobSpinSheet: HTMLImageElement;

const strings = {} as Record<StringName, StringState>;
for (const name of ORDER) {
  strings[name] = {
    name,
    standardHz: STANDARD_HZ[name],
    cents: randomCents(),
    broken: false,
    pluckedAt: null,
    pluckAmp: 0,
    phase: Math.random() * Math.PI * 2,
    tuned: false,
    centerHold: 0,
    lastPluckAt: null,
    knobAngle: 0,
    knobTargetAngle: 0,
    glowAlpha: 0,
    breakFlight: null,
    soundedAt: null,
  };
}

let selectedPeg: StringName | null = null;
let tunerAttached = true;
let tunerString: StringName | null = null;
let tunerCents = 0;
const SOUNDING_MS = 3000;
let breakageEnabled = true;
let muted = false;
let pinned = true;
let volume = 0.7;
let allTunedShown = false;
let dragging = false;
let lastDragHit: StringName | null = null;
let breakFlash: { name: StringName; at: number } | null = null;
let wheelAccum = 0;
let toastTimer = 0;
let needleReading = 0;
let needleVelocity = 0;
let lastFrameTime = performance.now();

const cx = (sx: number) => TARGET.x + (sx - CONTENT.sx) * SCALE;
const cy = (sy: number) => TARGET.y + (sy - CONTENT.sy) * SCALE;
const toSrcX = (x: number) => CONTENT.sx + (x - TARGET.x) / SCALE;
const toSrcY = (y: number) => CONTENT.sy + (y - TARGET.y) / SCALE;
const currentHz = (s: StringState) => s.standardHz * Math.pow(2, s.cents / 1200);

// Each string sprite was cropped from a wide source bounding box, so the
// D3/G3 sprites also contain pixels of neighbouring strings. Clip every
// string draw to its own centerline (plus room for the vibration swing) so
// plucking one string can never drag the others along.
const STRING_CLIP_PAD = 6.5;
const stringClipByName = new Map<string, Path2D>();
function buildStringClips(): void {
  for (const path of paths) {
    if (!path.points.length) continue;
    const half = Math.max(3, (path.width * SCALE) / 2 + STRING_CLIP_PAD);
    const pts = path.points.map(([x, y]) => [cx(x), cy(y)] as [number, number]);
    const left: Array<[number, number]> = [];
    const right: Array<[number, number]> = [];
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      const prev = pts[Math.max(0, i - 1)];
      const next = pts[Math.min(pts.length - 1, i + 1)];
      let dx = next[0] - prev[0];
      let dy = next[1] - prev[1];
      const len = Math.hypot(dx, dy) || 1;
      dx /= len;
      dy /= len;
      const nx = -dy;
      const ny = dx;
      left.push([p[0] + nx * half, p[1] + ny * half]);
      right.push([p[0] - nx * half, p[1] - ny * half]);
    }
    const poly = new Path2D();
    poly.moveTo(left[0][0], left[0][1]);
    for (let i = 1; i < left.length; i++) poly.lineTo(left[i][0], left[i][1]);
    for (let i = right.length - 1; i >= 0; i--) poly.lineTo(right[i][0], right[i][1]);
    poly.closePath();
    stringClipByName.set(path.name, poly);
  }
}
buildStringClips();

function randomCents(): number {
  const magnitude = 20 + Math.random() * 80;
  return (Math.random() < 0.5 ? -1 : 1) * magnitude;
}

function formatCents(cents: number): string {
  const rounded = Math.round(cents);
  return `${rounded > 0 ? '+' : ''}${rounded}¢`;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`failed to load ${src}`));
    img.src = src;
  });
}

async function boot(): Promise<void> {
  [baseImg, sheetImg, knobSpinSheet] = await Promise.all([
    loadImage(baseUrl), loadImage(sheetUrl), loadImage(knobSpinSheetUrl),
  ]);
  audio.preload();
  loadSettings();
  bindEvents();
  void syncPinButton();
  updateTunerUI();
  window.setTimeout(() => hint.classList.add('faded'), 9000);
  requestAnimationFrame(render);
}

function loadSettings(): void {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (raw) {
      const data = JSON.parse(raw) as { volume?: number; muted?: boolean; breakage?: boolean };
      if (typeof data.volume === 'number') volume = Math.max(0, Math.min(1, data.volume));
      if (typeof data.muted === 'boolean') muted = data.muted;
      if (typeof data.breakage === 'boolean') breakageEnabled = data.breakage;
    }
  } catch {
    /* ignore corrupt settings */
  }
  volumeInput.value = String(Math.round(volume * 100));
  volumeValue.textContent = `${Math.round(volume * 100)}%`;
  muteCheckbox.checked = muted;
  breakageCheckbox.checked = breakageEnabled;
  audio.setVolume(volume);
  audio.setMuted(muted);
  updateMuteButton();
}

function updateMuteButton(): void {
  const btn = document.querySelector<HTMLButtonElement>('.ctrl[data-action="mute"]');
  if (!btn) return;
  btn.querySelector<SVGElement>('.mute-on')?.toggleAttribute('hidden', muted);
  btn.querySelector<SVGElement>('.mute-off')?.toggleAttribute('hidden', !muted);
  const label = muted ? '取消静音' : '静音';
  btn.title = label;
  btn.setAttribute('aria-label', label);
}

function updatePinButton(isPinned: boolean): void {
  const btn = document.querySelector<HTMLButtonElement>('.ctrl[data-action="pin"]');
  if (!btn) return;
  btn.querySelector<SVGElement>('.pin-on')?.toggleAttribute('hidden', !isPinned);
  btn.querySelector<SVGElement>('.pin-off')?.toggleAttribute('hidden', isPinned);
  const label = isPinned ? '取消置顶' : '置顶';
  btn.title = label;
  btn.setAttribute('aria-label', label);
}

const FALLBACK_VERSION = '0.1.0';

async function getAppVersion(): Promise<string> {
  if ('__TAURI_INTERNALS__' in window) {
    try {
      const app = await import('@tauri-apps/api/app');
      return await app.getVersion();
    } catch {
      /* fall back to the bundled version */
    }
  }
  return FALLBACK_VERSION;
}

async function handleCheckUpdate(): Promise<void> {
  checkUpdateButton.disabled = true;
  checkUpdateButton.textContent = '检查中…';
  updateStatus.classList.remove('error', 'ok', 'update');
  updateStatus.textContent = '正在检查 GitHub 上的最新版本…';
  try {
    const current = await getAppVersion();
    const result = await checkForUpdates(current);
    if (result.kind === 'error') {
      updateStatus.classList.add('error');
      updateStatus.textContent = result.message;
    } else if (result.kind === 'available') {
      updateStatus.classList.add('update');
      const link = result.releaseUrl
        ? ` <a href="${result.releaseUrl}" target="_blank" rel="noreferrer">打开下载页</a>`
        : '';
      updateStatus.innerHTML = `发现新版本 v${result.version}。${link}`;
    } else {
      updateStatus.classList.add('ok');
      updateStatus.textContent = `已是最新版本 v${result.version || current}。`;
    }
  } catch {
    updateStatus.classList.add('error');
    updateStatus.textContent = '检查更新失败，请稍后再试。';
  } finally {
    checkUpdateButton.disabled = false;
    checkUpdateButton.textContent = '检查更新';
  }
}

async function syncPinButton(): Promise<void> {
  const w = await getTauriWindow();
  if (!w) {
    pinned = true;
    updatePinButton(pinned);
    return;
  }
  try {
    pinned = await w.isAlwaysOnTop();
  } catch {
    pinned = true;
  }
  updatePinButton(pinned);
}

function saveSettings(): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify({ volume, muted, breakage: breakageEnabled }));
  } catch {
    /* ignore */
  }
}

function bindEvents(): void {
  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('pointercancel', onPointerUp);
  stage.addEventListener('wheel', onWheel, { passive: false });

  tunerAttachedEl.addEventListener('click', toggleTuner);
  tunerDetachedEl.addEventListener('click', toggleTuner);

  document.querySelectorAll('.ctrl').forEach((el) => {
    el.addEventListener('click', async (event) => {
      event.stopPropagation();
      const action = el.getAttribute('data-action');
      if (action === 'mute') {
        muted = !muted;
        audio.setMuted(muted);
        muteCheckbox.checked = muted;
        updateMuteButton();
        saveSettings();
        showToast(muted ? '已静音' : '已取消静音');
      } else if (action === 'settings') {
        settingsPanel.classList.toggle('hidden');
      } else if (action === 'reset') {
        resetAllStrings();
      } else if (action === 'pin') {
        const w = await getTauriWindow();
        if (w) {
          const current = await w.isAlwaysOnTop();
          const next = !current;
          await w.setAlwaysOnTop(next);
          pinned = next;
          updatePinButton(pinned);
          showToast(next ? '已置顶' : '已取消置顶');
        } else {
          pinned = !pinned;
          updatePinButton(pinned);
          showToast('浏览器预览只切换图标；桌面版会真正置顶 / 取消置顶');
        }
      } else if (action === 'close') {
        const w = await getTauriWindow();
        if (w) {
          await w.close();
        } else {
          showToast('浏览器预览不会关闭窗口；桌面版会退出');
        }
      }
    });
  });

  settingsClose.addEventListener('click', () => settingsPanel.classList.add('hidden'));
  volumeInput.addEventListener('input', () => {
    volume = Number(volumeInput.value) / 100;
    volumeValue.textContent = `${volumeInput.value}%`;
    audio.setVolume(volume);
    saveSettings();
  });
  muteCheckbox.addEventListener('change', () => {
    muted = muteCheckbox.checked;
    audio.setMuted(muted);
    updateMuteButton();
    saveSettings();
  });
  breakageCheckbox.addEventListener('change', () => {
    breakageEnabled = breakageCheckbox.checked;
    saveSettings();
  });
  checkUpdateButton.addEventListener('click', () => void handleCheckUpdate());
}

function canvasPoint(event: PointerEvent): { x: number; y: number } {
  const rect = canvas.getBoundingClientRect();
  return {
    x: (event.clientX - rect.left) * (W / rect.width),
    y: (event.clientY - rect.top) * (H / rect.height),
  };
}

function hitPeg(x: number, y: number): StringName | null {
  for (const name of ORDER) {
    const p = PEG_POS[name];
    if (Math.hypot(x - p.x, y - p.y) <= BUTTON_R) return name;
  }
  return null;
}

function pathXAtY(path: PathItem, sy: number): number | null {
  const pts = path.points;
  if (!pts.length) return null;
  if (sy < pts[0][1] || sy > pts[pts.length - 1][1]) return null;
  let lo = 0;
  let hi = pts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (pts[mid][1] < sy) lo = mid + 1;
    else hi = mid;
  }
  const p2 = pts[lo];
  const p1 = pts[Math.max(0, lo - 1)];
  const span = p2[1] - p1[1];
  const t = span === 0 ? 0 : (sy - p1[1]) / span;
  return p1[0] + (p2[0] - p1[0]) * t;
}

function hitString(x: number, y: number): StringName | null {
  // A string that has flown off is clicked where the loose piece lies.
  for (const name of ORDER) {
    const s = strings[name];
    if (!s.broken || !s.breakFlight) continue;
    const curve = brokenStringCurve(s, performance.now());
    if (curve && distanceToPolyline(x, y, sampleBrokenCurve(curve)) <= 14) return name;
  }
  const sx = toSrcX(x);
  const sy = toSrcY(y);
  let best: StringName | null = null;
  let bestDist = Infinity;
  for (const name of ORDER) {
    const path = pathByName.get(name);
    if (!path) continue;
    const px = pathXAtY(path, sy);
    if (px == null) continue;
    const dist = Math.abs(px - sx);
    if (dist < bestDist) {
      bestDist = dist;
      best = name;
    }
  }
  return best && bestDist <= 18 ? best : null;
}

function onPointerDown(event: PointerEvent): void {
  event.preventDefault();
  void audio.unlock();
  const { x, y } = canvasPoint(event);
  const peg = hitPeg(x, y);
  if (peg) {
    selectedPeg = peg;
    void audio.tick();
    updateTunerUI();
    return;
  }
  const name = hitString(x, y);
  if (name) {
    dragging = true;
    lastDragHit = name;
    pluckString(name);
    try { canvas.setPointerCapture(event.pointerId); } catch { /* noop */ }
  } else {
    selectedPeg = null;
    updateTunerUI();
  }
}

function onPointerMove(event: PointerEvent): void {
  if (!dragging) return;
  const { x, y } = canvasPoint(event);
  const name = hitString(x, y);
  if (name && name !== lastDragHit) {
    lastDragHit = name;
    pluckString(name);
  }
}

function onPointerUp(): void {
  dragging = false;
  lastDragHit = null;
}

function onWheel(event: WheelEvent): void {
  if (!settingsPanel.classList.contains('hidden')) return;
  if (!selectedPeg) return;
  event.preventDefault();
  const raw = event.deltaMode === 1 ? event.deltaY * 16 : event.deltaMode === 2 ? event.deltaY * 400 : event.deltaY;
  if (Math.sign(raw) !== Math.sign(wheelAccum)) wheelAccum = 0;
  wheelAccum += raw;
  const step = 80;
  const selected = selectedPeg;
  while (Math.abs(wheelAccum) >= step) {
    const direction = wheelAccum < 0 ? 1 : -1;
    wheelAccum -= Math.sign(wheelAccum) * step;
    adjustString(selected, direction * (event.shiftKey ? 1 : 5));
  }
}

function isSounding(s: StringState, now = performance.now()): boolean {
  return s.soundedAt != null && now - s.soundedAt < SOUNDING_MS;
}

function activateTuner(name: StringName): void {
  const s = strings[name];
  if (tunerString !== name) {
    tunerString = name;
    needleReading = s.cents;
    needleVelocity = 0;
  }
  tunerCents = s.cents;
  updateTunerUI();
}

function pluckVisual(s: StringState): void {
  const now = performance.now();
  s.pluckedAt = now;
  s.lastPluckAt = now;
  s.pluckAmp = 5.5;
  s.phase = Math.random() * Math.PI * 2;
}

function pluckString(name: StringName): void {
  const s = strings[name];
  if (s.broken) {
    restringString(name);
    return;
  }
  pluckVisual(s);
  s.soundedAt = performance.now();
  void audio.pluck(name, currentHz(s), 0.9);
  activateTuner(name);
}

function adjustString(name: StringName, delta: number): void {
  const s = strings[name];
  if (s.broken) return;
  const now = performance.now();
  const sounding = isSounding(s, now);
  const previous = s.cents;
  const next = previous + delta;
  if (breakageEnabled && next >= 300) {
    breakString(name);
    return;
  }
  s.cents = Math.max(-1200, Math.min(299.9, next));
  const knobDelta = (delta > 0 ? -1 : 1) * (Math.abs(delta) / 5) * (12 * Math.PI / 180);
  s.knobTargetAngle += knobDelta;
  s.tuned = false;
  s.centerHold = 0;
  allTunedShown = false;
  if (breakageEnabled && previous < 200 && s.cents >= 200) void audio.creak();
  const hz = currentHz(s);
  let attacked = false;
  if (!audio.slideString(name, hz)) {
    void audio.pluck(name, hz, 0.86);
    attacked = true;
    s.soundedAt = now;
  }
  if (sounding || attacked) {
    pluckVisual(s);
    activateTuner(name);
  }
  updateTunerUI();
}

function breakString(name: StringName): void {
  const s = strings[name];
  s.broken = true;
  s.pluckedAt = null;
  s.lastPluckAt = null;
  s.soundedAt = null;
  s.tuned = false;
  s.centerHold = 0;
  allTunedShown = false;
  s.breakFlight = {
    at: performance.now(),
    targetX: 50 + Math.random() * (W - 100),
    targetY: 80 + Math.random() * 560,
    sag1: (Math.random() * 2 - 1) * 260,
    sag2: (Math.random() * 2 - 1) * 260,
  };
  breakFlash = { name, at: performance.now() };
  void audio.snap();
  showToast('琴弦断了 · 点击断弦换新弦');
  updateTunerUI();
}

function restringString(name: StringName): void {
  const s = strings[name];
  s.broken = false;
  s.breakFlight = null;
  s.cents = randomCents();
  s.tuned = false;
  s.centerHold = 0;
  allTunedShown = false;
  pluckVisual(s);
  s.soundedAt = performance.now();
  void audio.tick();
  void audio.pluck(name, currentHz(s), 0.65);
  activateTuner(name);
  showToast(`已换上新弦 · ${name} ${formatCents(s.cents)}`);
}

function resetAllStrings(): void {
  const now = performance.now();
  for (const name of ORDER) {
    const s = strings[name];
    s.cents = randomCents();
    s.broken = false;
    s.breakFlight = null;
    s.pluckedAt = now;
    s.lastPluckAt = now;
    s.pluckAmp = 4;
    s.phase = Math.random() * Math.PI * 2;
    s.tuned = false;
    s.centerHold = 0;
    s.knobAngle = 0;
    s.knobTargetAngle = 0;
    s.glowAlpha = 0;
    s.soundedAt = now;
  }
  selectedPeg = null;
  allTunedShown = false;
  breakFlash = null;
  tunerString = 'E2';
  tunerCents = strings.E2.cents;
  needleReading = strings.E2.cents;
  needleVelocity = 0;
  void audio.chord(ORDER.map(name => ({ name, hz: currentHz(strings[name]) })));
  updateTunerUI();
  showToast('已重新随机一套弦');
}

function toggleTuner(): void {
  tunerAttached = !tunerAttached;
  if (tunerAttached) {
    needleReading = tunerString ? tunerCents : 0;
    needleVelocity = 0;
  }
  void audio.tick();
  updateTunerUI();
  if (tunerAttached) checkAllTuned();
}

function checkAllTuned(): void {
  const all = ORDER.every(name => strings[name].tuned);
  if (all && !allTunedShown) {
    allTunedShown = true;
    showToast('六根弦都调好了 · 可以收工了');
  } else if (!all) {
    allTunedShown = false;
  }
}

function noteNameFromHz(hz: number): string {
  const names = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  const midi = Math.round(69 + 12 * Math.log2(hz / 440));
  return names[((midi % 12) + 12) % 12] + (Math.floor(midi / 12) - 1);
}

function updateTunerDisplay(s: StringState | null): void {
  if (!tunerAttached) return;
  if (!s || s.broken) {
    tunerNote.textContent = '—';
    tunerFreq.textContent = '--Hz';
    arrowUp.setAttribute('fill', '#2e4a3c');
    arrowDown.setAttribute('fill', '#2e4a3c');
    tunerScreen.setAttribute('fill', 'url(#aLcd)');
    needle.setAttribute('x2', '48');
    needle.setAttribute('y2', '40');
    needle.setAttribute('stroke', '#d7f7e5');
    tunerLedCore.setAttribute('fill', '#2b3a31');
    tunerLed.setAttribute('opacity', '0.05');
    return;
  }
  const hz = s.standardHz * Math.pow(2, tunerCents / 1200);
  const inTuned = s.tuned;
  tunerNote.textContent = noteNameFromHz(hz);
  tunerFreq.textContent = `${hz.toFixed(1)}Hz`;
  tunerNote.setAttribute('fill', inTuned ? '#c9ffdd' : '#aef0c8');
  tunerFreq.setAttribute('fill', inTuned ? '#8ff5b5' : '#7fbf9a');
  const up = tunerCents > 0.5;
  const down = tunerCents < -0.5;
  const activeArrow = inTuned ? '#3f6b4f' : '#e8c78a';
  const dimArrow = '#2e4a3c';
  arrowUp.setAttribute('fill', up && !inTuned ? activeArrow : dimArrow);
  arrowDown.setAttribute('fill', down && !inTuned ? activeArrow : dimArrow);
  const clamped = Math.max(-50, Math.min(50, needleReading));
  needle.setAttribute('x2', String(48 + clamped * 0.62));
  needle.setAttribute('y2', '33');
  needle.setAttribute('stroke', inTuned ? '#7fe3a3' : '#d7f7e5');
  tunerScreen.setAttribute('fill', inTuned ? '#14512e' : 'url(#aLcd)');
  tunerLedCore.setAttribute('fill', inTuned ? '#7fe3a3' : '#3b5a49');
  tunerLed.setAttribute('opacity', inTuned ? '0.2' : '0.06');
}

function updateTunerUI(): void {
  tunerAttachedEl.classList.toggle('hidden', !tunerAttached);
  tunerDetachedEl.classList.toggle('hidden', tunerAttached);
  if (!tunerAttached) return;
  updateTunerDisplay(tunerString ? strings[tunerString] : null);
}

function updateNeedle(now: number, dt: number): void {
  if (!tunerAttached) return;
  if (!tunerString) {
    needleReading += (0 - needleReading) * Math.min(1, dt * 10);
    needleVelocity = 0;
    updateTunerDisplay(null);
    return;
  }
  const s = strings[tunerString];
  if (s.broken) {
    needleReading += (0 - needleReading) * Math.min(1, dt * 10);
    needleVelocity = 0;
    updateTunerDisplay(s);
    return;
  }
  const signal = s.lastPluckAt == null ? 0 : Math.exp(-(now - s.lastPluckAt) / 1700);
  const wobbleAmp = 1.2 + (1 - signal) * 11;
  const wobble = Math.sin(now * 0.006 + s.phase * 2) * wobbleAmp
    + Math.sin(now * 0.0145 + s.phase) * wobbleAmp * 0.45;
  const drift = Math.sin(now * 0.0011 + s.phase * 3) * (1 - signal) * 10;
  const desired = tunerCents + wobble + drift;
  needleVelocity += (desired - needleReading) * 170 * dt;
  needleVelocity *= Math.exp(-10 * dt);
  needleReading += needleVelocity * dt;
  if (!s.tuned) {
    if (Math.abs(needleReading) <= 5.0) {
      s.centerHold += dt;
      if (s.centerHold >= 0.8) {
        s.tuned = true;
        void audio.tick();
        checkAllTuned();
      }
    } else {
      s.centerHold = 0;
    }
  }
  updateTunerDisplay(s);
}

function showToast(message: string): void {
  toast.textContent = message;
  toast.classList.add('show');
  if (toastTimer) window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toast.classList.remove('show'), 1900);
}

function render(now: number): void {
  const dt = Math.min(0.05, (now - lastFrameTime) / 1000);
  lastFrameTime = now;

  ctx.clearRect(0, 0, W, H);
  ctx.drawImage(baseImg, CONTENT.sx, CONTENT.sy, CONTENT.sw, CONTENT.sh, TARGET.x, TARGET.y, TARGET.w, TARGET.h);

  for (const name of ORDER) {
    const s = strings[name];
    if (s.broken) {
      drawBrokenString(s, now);
      continue;
    }
    const elapsed = s.pluckedAt == null ? 99 : (now - s.pluckedAt) / 1000;
    const amplitude = s.pluckAmp * Math.exp(-elapsed * 3.0);
    if (elapsed >= 0 && elapsed < 2.6 && amplitude > 0.18) {
      drawVibratingString(s, sheetImg, amplitude, elapsed);
    } else {
      if (s.pluckedAt != null) s.pluckedAt = null;
      drawStaticString(s, sheetImg);
    }
  }

  const knobEase = 1 - Math.exp(-dt * 20);
  const glowEase = 1 - Math.exp(-dt * 12);
  for (const name of ORDER) {
    const s = strings[name];
    s.knobAngle += (s.knobTargetAngle - s.knobAngle) * knobEase;
    const targetGlow = selectedPeg === name ? 1 : 0;
    s.glowAlpha += (targetGlow - s.glowAlpha) * glowEase;
  }
  drawKnobs();
  drawBreakFlash(now);
  updateNeedle(now, dt);
  requestAnimationFrame(render);
}

function drawStaticString(s: StringState, image: CanvasImageSource): void {
  const item = sheetByName.get(s.name);
  if (!item) return;
  const clip = stringClipByName.get(s.name);
  ctx.save();
  if (clip) ctx.clip(clip);
  const dx = cx(item.imgX);
  const dy = cy(item.imgY);
  const dw = item.sw * SCALE;
  const dh = item.sh * SCALE;
  ctx.drawImage(image, item.sheetX, item.sheetY, item.sw, item.sh, dx, dy, dw, dh);
  ctx.restore();
}

function drawVibratingString(s: StringState, image: CanvasImageSource, amplitude: number, elapsed: number): void {
  const item = sheetByName.get(s.name);
  if (!item) return;
  const clip = stringClipByName.get(s.name);
  ctx.save();
  if (clip) ctx.clip(clip);
  const visHz = 8 + (s.standardHz / 329.63) * 5.5;
  const phase = elapsed * Math.PI * 2 * visHz + s.phase;
  const slice = 9;
  const baseX = cx(item.imgX);
  const baseW = item.sw * SCALE;
  const nutY = item.nutY;
  const topY = item.topY;
  const bottomY = item.bottomY;
  for (let sy = 0; sy < item.sh; sy += slice) {
    const gy = item.imgY + sy;
    let factor: number;
    if (gy <= nutY) {
      const denom = Math.max(1, nutY - topY);
      factor = Math.sin(Math.PI * Math.min(1, Math.max(0, (gy - topY) / denom))) * 0.35;
    } else {
      const denom = Math.max(1, bottomY - nutY);
      factor = Math.sin(Math.PI * Math.min(1, Math.max(0, (gy - nutY) / denom)));
    }
    const offset = amplitude * factor * Math.sin(phase);
    const sliceH = Math.min(slice, item.sh - sy);
    ctx.drawImage(
      image,
      item.sheetX, item.sheetY + sy, item.sw, sliceH,
      baseX + offset, cy(gy), baseW, sliceH * SCALE + 0.7,
    );
  }
  ctx.restore();
}

interface BrokenCurve {
  x0: number; y0: number;
  x1: number; y1: number;
  x2: number; y2: number;
  x3: number; y3: number;
}

/**
 * The tuning-peg end stays fixed; the far (bridge) end flies free.
 * The whole string is drawn as one slack curve from the fixed peg to the
 * moving free end, so it looks tied at the peg instead of coming apart.
 */
function brokenStringCurve(s: StringState, now: number): BrokenCurve | null {
  const path = pathByName.get(s.name);
  const flight = s.breakFlight;
  if (!path || !path.points.length || !flight) return null;
  const pts = path.points;
  const x0 = cx(pts[0][0]);
  const y0 = cy(pts[0][1]);
  const startX = cx(pts[pts.length - 1][0]);
  const startY = cy(pts[pts.length - 1][1]);
  const i1 = Math.max(1, Math.floor(pts.length / 3));
  const i2 = Math.max(2, Math.floor((pts.length * 2) / 3));
  const c1x0 = cx(pts[i1][0]);
  const c1y0 = cy(pts[i1][1]);
  const c2x0 = cx(pts[i2][0]);
  const c2y0 = cy(pts[i2][1]);

  const t = Math.min(1, Math.max(0, (now - flight.at) / 620));
  const ease = 1 - Math.pow(1 - t, 3);
  const x3 = startX + (flight.targetX - startX) * ease;
  const y3 = startY + (flight.targetY - startY) * ease;

  const dx = flight.targetX - x0;
  const dy = flight.targetY - y0;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  const f1x = x0 + dx * 0.33 + nx * flight.sag1;
  const f1y = y0 + dy * 0.33 + ny * flight.sag1;
  const f2x = x0 + dx * 0.66 + nx * flight.sag2;
  const f2y = y0 + dy * 0.66 + ny * flight.sag2;

  return {
    x0, y0,
    x1: c1x0 + (f1x - c1x0) * ease,
    y1: c1y0 + (f1y - c1y0) * ease,
    x2: c2x0 + (f2x - c2x0) * ease,
    y2: c2y0 + (f2y - c2y0) * ease,
    x3, y3,
  };
}

function sampleBrokenCurve(curve: BrokenCurve, steps = 32): Array<[number, number]> {
  const points: Array<[number, number]> = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const u = 1 - t;
    const x = u * u * u * curve.x0 + 3 * u * u * t * curve.x1
      + 3 * u * t * t * curve.x2 + t * t * t * curve.x3;
    const y = u * u * u * curve.y0 + 3 * u * u * t * curve.y1
      + 3 * u * t * t * curve.y2 + t * t * t * curve.y3;
    points.push([x, y]);
  }
  return points;
}

function distanceToPolyline(x: number, y: number, points: Array<[number, number]>): number {
  let best = Infinity;
  for (let i = 0; i < points.length - 1; i++) {
    const [x1, y1] = points[i];
    const [x2, y2] = points[i + 1];
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len2 = dx * dx + dy * dy;
    const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / len2));
    const d = Math.hypot(x - (x1 + t * dx), y - (y1 + t * dy));
    if (d < best) best = d;
  }
  return best;
}

function drawBrokenString(s: StringState, now: number): void {
  const path = pathByName.get(s.name);
  const curve = brokenStringCurve(s, now);
  if (!path || !curve) return;
  const width = Math.max(1, path.width * SCALE);
  ctx.save();
  ctx.strokeStyle = '#cf8f4e';
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(curve.x0, curve.y0);
  ctx.bezierCurveTo(curve.x1, curve.y1, curve.x2, curve.y2, curve.x3, curve.y3);
  ctx.stroke();
  ctx.restore();
}

function knobFrameIndex(angle: number): number {
  const raw = Math.round((angle / (Math.PI * 2)) * SPIN.frames);
  return ((raw % SPIN.frames) + SPIN.frames) % SPIN.frames;
}

function drawKnobs(): void {
  for (const name of ORDER) {
    const s = strings[name];
    const p = PEG_POS[name];
    const cellW = SPIN.cellW * SCALE;
    const cellH = SPIN.cellH * SCALE;
    const dx = p.x - cellW / 2;
    const dy = p.y - cellH / 2;
    const frame = knobFrameIndex(s.knobAngle);
    const col = frame % SPIN.cols;
    const row = Math.floor(frame / SPIN.cols);
    const sx = col * SPIN.cellW;
    const sy = row * SPIN.cellH;

    // Soft golden halo only; no hard outline or inner tint.
    if (s.glowAlpha > 0.01) {
      ctx.save();
      ctx.globalAlpha = s.glowAlpha;
      ctx.shadowColor = 'rgba(255, 214, 130, 0.6)';
      ctx.shadowBlur = 14;
      ctx.drawImage(knobSpinSheet, sx, sy, SPIN.cellW, SPIN.cellH, dx, dy, cellW, cellH);
      ctx.restore();
    }

    ctx.drawImage(knobSpinSheet, sx, sy, SPIN.cellW, SPIN.cellH, dx, dy, cellW, cellH);
  }
}

function drawBreakFlash(now: number): void {
  if (!breakFlash) return;
  const age = now - breakFlash.at;
  if (age > 380) {
    breakFlash = null;
    return;
  }
  const path = pathByName.get(breakFlash.name);
  if (!path || !path.points.length) return;
  const end = path.points[path.points.length - 1];
  const bx = end[0];
  const by = end[1];
  const x = cx(bx);
  const y = cy(by);
  const alpha = 1 - age / 380;
  const radius = 10 + (age / 380) * 26;
  const grad = ctx.createRadialGradient(x, y, 0, x, y, radius);
  grad.addColorStop(0, `rgba(255, 231, 175, ${0.55 * alpha})`);
  grad.addColorStop(0.4, `rgba(255, 191, 120, ${0.3 * alpha})`);
  grad.addColorStop(1, 'rgba(255, 180, 100, 0)');
  ctx.save();
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

void boot();
