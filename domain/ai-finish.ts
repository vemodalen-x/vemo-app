import type {Adjust,Recipe} from './film';

export const finishOptions = {
  natural: {label:'自然精修', description:'修匀局部明暗，保留现场氛围'},
  expressive: {label:'表现力强化', description:'明显拉开主体、背景和材质的层次'},
} as const;
export type Finish = keyof typeof finishOptions;
export type FinishRevision = 'separation'|'fidelity';

export const isFinish = (value:unknown):value is Finish => value==='natural'||value==='expressive';
export const isFinishRevision = (value:unknown):value is FinishRevision => value==='separation'||value==='fidelity';

const direction = {
  night:'Keep the sky and untreated background recognizably nocturnal. Use selective cool separation in existing shadows and reflections; shape warm practicals so lamp texture and nearby faces, hands or surfaces remain readable.',
  baroque:'Shape a localized pool on existing lit surfaces with a steep but gradual falloff into rich umber shadows. Preserve edge texture and a few secondary details in deep shadow.',
  renaissance:'Shape round midtones with a gentle warm-light and cooler-shadow relationship. Preserve lifelike skin and linen or hair detail, with soft luminous highlights.',
  impression:'Use warm sunlit and cooler shaded surfaces where the original lighting supports it. Keep leaf, cloud, and water detail, with soft highlight roll-off.',
  american:'Use a clean neutral base, clear graphic shadow shapes, and one or two already present colors as accents. Keep whites neutral and tactile surface detail.',
  taiwan:'Build a quiet, restrained gray or cool base. Accent the existing warm window, red signal, or other practical only if present. Preserve fine wet or weathered texture and restrained shadow depth.',
  adaptive:'Use the graded preview as the proposed white balance and palette. Improve local luminance hierarchy and texture while respecting the adaptive palette.',
  default:'Use the existing direction of light to distinguish the primary subject from supporting regions. Use selective tone and texture on material that is visibly present.',
} as const;

const revisionBrief:Record<FinishRevision,string> = {
  separation:'Revision brief: increase the visible difference from the LUT with more deliberate local light falloff, selective color isolation, and texture in at least two distinct existing regions. Keep the primary subject legible and avoid a global saturation, dehaze, or contrast increase.',
  fidelity:'Revision brief: prioritize exact framing, edges, face and hand geometry, and protection of shadow and highlight detail. Keep a selective local tonal improvement while reducing any risky stylization, shape changes, clipping, or halos.',
};

export function editingPrompt(recipe:Recipe,a:Adjust,finish:Finish='expressive',revision?:FinishRevision) {
  const family=recipe.family??(recipe.id==='baroque'?'baroque':'default');
  const regional=direction[family as keyof typeof direction]??direction.default;
  const treatment=finish==='expressive'
    ?'Aim for an immediately visible before/after at thumbnail size through selective local work. Make the main lit region and the supporting shadows visibly different in tonal depth; add material-aware microcontrast only where detail already exists.'
    :'Aim for a clearly perceptible but natural improvement. Correct competing patches of light locally and restore readable texture without changing the character of the scene.';
  return [
    'PHOTO FINISHING BRIEF. Return one full-bleed photograph at the first image’s aspect ratio.',
    'Input 1 is the original and the only edit target. Input 2 is a LUT rendition of that same photo; use it to establish the palette and exposure direction. Local illumination and material texture may depart from the LUT.',
    'Style direction: '+recipe.en+'. '+recipe.light+'. '+regional,
    'Finish: '+treatment+(a.strength<30?' The user chose a low grade strength; keep the color shift restrained.':''),
    'User controls: LUT palette strength '+a.strength+'%; requested exposure '+a.exposure+' EV and warmth '+a.temp+' on a -100 to 100 scale. These are already represented in Input 2; do not apply them twice.',
    revision?revisionBrief[revision]:'',
    'Lock identity, expression, gaze, pose, fingers, objects, text, scene, geometry, edges, framing, and existing light direction. Treat faces, dark textures, and luminous surfaces selectively. Keep material detail and smooth highlight roll-off; avoid waxy skin, clipped highlights, crushed blacks, fake halos, invented lights or objects, and global color casts.',
    'Final self-check: the scene and subject still match Input 1, the chosen color direction is coherent with Input 2, and local light or texture improvement is visible on the same composition.',
  ].filter(Boolean).join('\n\n');
}
