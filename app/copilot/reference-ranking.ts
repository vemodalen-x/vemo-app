import {conflictingLight} from '../luts/light-fit';
import type {CloudNotes, CropBox, PhotoFeatures} from './features';
import type {Preference, ReferenceEntry, Strategy} from './recommend';

const clamp = (n: number) => Math.max(0, Math.min(1, n));
export const preferenceBonus = (preference: Preference, key: string) => {
  const count = preference[key];
  return Number.isFinite(count) && count > 0 ? Math.min(1, Math.log1p(count) / Math.log(25)) : 0;
};

type Chroma = [number, number];
const photoCache = new WeakMap<PhotoFeatures, ReturnType<typeof describe>>();
const cloudCache = new WeakMap<CloudNotes, Set<string>>();

function describe(photo: PhotoFeatures) {
  const {color, sceneSignature} = photo;
  const mean = sceneSignature.reduce((sum, value) => sum + value, 0) / (sceneSignature.length || 1);
  const deviation = Math.sqrt(sceneSignature.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (sceneSignature.length || 1));
  const layout = deviation > .045 ? sceneSignature.map(value => (value - mean) / deviation) : [];
  const palette: Chroma[] = [];
  for (const hex of color.palette) {
    if (!/^#[0-9a-f]{6}$/i.test(hex)) continue;
    const value = Number.parseInt(hex.slice(1), 16);
    const r = value >> 16, g = (value >> 8) & 255, b = value & 255;
    const peak = Math.max(r, g, b);
    if (peak < 45 || peak - Math.min(r, g, b) < 22) continue;
    palette.push([(r - g) / peak, (g - b) / peak]);
  }
  let total = 0;
  const luminanceCdf = color.histogram.map(value => (total += value));
  return {layout, palette, luminanceCdf, shadows: luminanceCdf[3] ?? 0};
}

function photoSignals(photo: PhotoFeatures) {
  const cached = photoCache.get(photo);
  if (cached) return cached;
  const signals = describe(photo);
  photoCache.set(photo, signals);
  return signals;
}

function topicTokens(notes: CloudNotes) {
  const cached = cloudCache.get(notes);
  if (cached) return cached;
  const result = new Set<string>();
  const text = [notes.scene, notes.subject, ...notes.tags].join(' ').normalize('NFKC').toLowerCase();
  for (const phrase of text.match(/[\p{Script=Han}]+|[a-z0-9]{2,}/gu) ?? []) {
    if (!/^[\p{Script=Han}]/u.test(phrase)) result.add(phrase);
    else for (let i = 0; i + 1 < phrase.length; i++) {
      const token = phrase.slice(i, i + 2);
      if (!['摄影', '照片', '画面', '场景', '构图', '主要', '前景', '背景'].includes(token)) result.add(token);
    }
  }
  cloudCache.set(notes, result);
  return result;
}

function topicAffinity(source?: CloudNotes, reference?: CloudNotes) {
  if (!source || !reference) return 0;
  const a = topicTokens(source), b = topicTokens(reference);
  let common = 0;
  for (const token of a) if (b.has(token)) common++;
  return common >= 2 ? 2 * common / (a.size + b.size) : 0;
}

function paletteDistance(a: Chroma[], b: Chroma[]) {
  if (!a.length || !b.length) return null;
  const oneWay = (from: Chroma[], to: Chroma[]) => from.reduce((sum, [red, blue]) => {
    let best = 1;
    for (const other of to) best = Math.min(best, (Math.abs(red - other[0]) + Math.abs(blue - other[1])) * .72);
    return sum + best;
  }, 0) / from.length;
  return (oneWay(a, b) + oneWay(b, a)) / 2;
}

function meanGap(a: number[], b: number[], fallback: number) {
  if (!a.length || a.length !== b.length) return fallback;
  return a.reduce((sum, n, i) => sum + Math.abs(n - b[i]), 0) / a.length;
}

function layoutDistance(source: PhotoFeatures, reference: PhotoFeatures) {
  const a = source.composition, b = reference.composition;
  const position = Math.abs(a.focus.x + a.focus.w / 2 - b.focus.x - b.focus.w / 2)
    + Math.abs(a.focus.y + a.focus.h / 2 - b.focus.y - b.focus.h / 2);
  const size = Math.abs(a.focus.w - b.focus.w) + Math.abs(a.focus.h - b.focus.h);
  const geometry = clamp(.70 * position + .22 * size + .22 * Math.abs(a.symmetry - b.symmetry));
  const reliability = .42 + .58 * Math.sqrt(clamp(a.confidence * b.confidence));
  return reliability * geometry + (1 - reliability) * .22;
}

export type RankedReference = {
  entry: ReferenceEntry;
  score: number;
  fit: number;
  incompatibleLight: boolean;
  reasons: string[];
};

export function rankReferences(source: PhotoFeatures, entries: ReferenceEntry[], strategy: Strategy, preference: Preference, notes?: CloudNotes): RankedReference[] {
  const a = photoSignals(source);
  const c = source.color;
  return entries.map(entry => {
    const reference = entry.features;
    const b = photoSignals(reference);
    const r = reference.color;
    const layout = layoutDistance(source, reference);
    const spatial = clamp(meanGap(a.layout, b.layout, .68) / 1.42);
    const palette = paletteDistance(a.palette, b.palette);
    const contrast = clamp(Math.abs(c.contrast - r.contrast) * 3.5);
    const exposure = clamp(meanGap(a.luminanceCdf, b.luminanceCdf, Math.abs(c.mean - r.mean)) * 1.7);
    const color = .43 * (palette ?? clamp(Math.abs(c.warmth - r.warmth) * 3))
      + .33 * clamp(Math.abs(c.warmth - r.warmth) * 2.5) + .24 * clamp(Math.abs(c.saturation - r.saturation) * 3);
    const topic = topicAffinity(notes, entry.cloud);
    const incompatibleLight = conflictingLight(c.mean, a.shadows, r.mean, b.shadows);
    const fit = clamp(1 - .34 * spatial - .22 * layout - .16 * contrast - .15 * exposure - .13 * color
      - (incompatibleLight ? .24 : 0));
    const styleBias = reference.style.reduce((sum, tag) => sum + preferenceBonus(preference, 'style:' + tag), 0)
      / Math.max(1, reference.style.length);
    const taste = .75 * preferenceBonus(preference, 'reference:' + entry.id) + .25 * styleBias;
    const strength = strategy === 'personal' ? .16 : strategy === 'balanced' ? .068 : 0;
    const explore = strategy === 'explore' ? .073 * Math.max(0, 1 - Math.abs(color - .33) / .34) : 0;
    const relevanceGate = incompatibleLight ? 0 : clamp((fit - .56) / .24);
    const score = fit + .09 * topic + relevanceGate * (strength * taste + explore);
    const reasons = [topic >= .25 ? '题材标签有重合' : '', spatial < .40 && (a.layout.length > 0 && b.layout.length > 0) ? '画面明暗布局相近' : '',
      layout < .20 && source.composition.confidence > .15 && reference.composition.confidence > .15 ? '视觉重心位置相近' : '',
      exposure < .22 && contrast < .23 ? '光线层次接近' : '', palette !== null && palette < .38 ? '主色呼应' : ''].filter(Boolean);
    return {entry, score, fit, incompatibleLight, reasons};
  }).sort((a, b) => b.score - a.score || a.entry.id.localeCompare(b.entry.id));
}

export function suitableReferences(ranked: RankedReference[], locked: boolean) {
  if (locked) return ranked;
  const suitable = ranked.filter(item => !item.incompatibleLight && item.fit >= .62);
  const personal = suitable.filter(item => !item.entry.boardId.startsWith('default-'));
  const defaults = suitable.filter(item => item.entry.boardId.startsWith('default-'));
  // A weak personal match can coexist with a clearly better default reference.
  const defaultFit = defaults.reduce((best,item) => Math.max(best,item.fit),0);
  const reasonablePersonal = personal.filter(item => item.fit >= Math.max(.70, defaultFit - .11));
  return reasonablePersonal.length ? reasonablePersonal : defaults.length ? defaults : personal;
}

export function referenceForCrop(ranked: RankedReference[], source: PhotoFeatures, box: CropBox, aspect: number, chosen: RankedReference[]) {
  const focus = source.composition.focus;
  const x = clamp((focus.x + focus.w / 2 - box.x) / box.w);
  const y = clamp((focus.y + focus.h / 2 - box.y) / box.h);
  const maxFit = ranked.reduce((best,item) => Math.max(best,item.fit),0);
  let best: RankedReference | undefined;
  let bestScore = -Infinity;
  for (const item of ranked.slice(0, 12)) {
    if (item.fit < maxFit - .14) continue;
    const f = item.entry.features;
    const centerGap = Math.abs(x - f.composition.focus.x - f.composition.focus.w / 2)
      + Math.abs(y - f.composition.focus.y - f.composition.focus.h / 2);
    const shapeGap = clamp(Math.abs(Math.log(aspect / f.aspect)));
    const repeatedPhoto = chosen.some(previous => previous.entry.hash === item.entry.hash);
    const repeatedBoard = chosen.some(previous => previous.entry.boardId === item.entry.boardId);
    const score = item.score - .14 * centerGap - .065 * shapeGap - (repeatedPhoto ? .086 : repeatedBoard ? .034 : 0);
    if (score > bestScore) {best = item; bestScore = score;}
  }
  return best;
}
