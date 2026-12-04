import {adaptiveRecipe, type Recipe} from '../film';
import {conflictingLight} from './light-fit';
import {profilePixels, rankAgainstTargets, referenceDistance, type LookProfile, type RecommendationPixels, type RankedLooks, type ReferenceTarget} from './recommend';

export type InspirationPhoto = {
  id: string;
  name: string;
  thumbnail: string;
  profile: LookProfile;
  contentHash?: string;
  preview?: string;
  family?: string;
};

export type InspirationBoard = {
  id: string;
  name: string;
  photos: InspirationPhoto[];
  sourceUrl?: string;
  scene?: LookProfile;
};

export type InspirationMatch = {
  board: InspirationBoard;
  photos: InspirationPhoto[];
  relevance: number;
  kind: 'same-scene' | 'light' | 'manual';
  reason: string;
};

type Candidate = InspirationMatch & {target: ReferenceTarget};

const limit = (value: number, max: number) => Math.min(1, Math.abs(value) / max);

function sceneDistance(source: LookProfile, example: LookProfile) {
  const [s10,s50,s90] = source.quantiles;
  const [r10,r50,r90] = example.quantiles;
  const night = (p: LookProfile) => Math.max(0, .47 - p.quantiles[1]) * (p.support[0] + .36 * p.sky);
  return .19 * limit(s50-r50,.57) + .14 * limit(night(source)-night(example),.31)
    + .09 * limit((s90-s10)-(r90-r10),.56) + .15 * limit(source.foliage-example.foliage,.41)
    + .11 * limit(source.sky-example.sky,.62) + .1 * limit(source.warm-example.warm,.25)
    + .07 * limit(source.blue-example.blue,.43) + .05 * limit(source.pale-example.pale,.42)
    + .10 * limit(source.lamps-example.lamps,.42);
}

function matchesLight(source: LookProfile, reference: LookProfile) {
  return !conflictingLight(source.quantiles[1], source.support[0], reference.quantiles[1], reference.support[0]);
}

function describeMatch(source: LookProfile, anchor: LookProfile, kind: InspirationMatch['kind']) {
  if (kind === 'manual') return '按指定灵感组匹配，优先保留原图高光与暗部细节';
  const cues = [
    Math.abs(source.quantiles[1] - anchor.quantiles[1]) < .15 && '亮度接近',
    Math.abs((source.quantiles[2]-source.quantiles[0])-(anchor.quantiles[2]-anchor.quantiles[0])) < .17 && '明暗跨度接近',
    Math.abs(source.warm - anchor.warm) < .045 && Math.abs(source.blue-anchor.blue) < .10 && '冷暖分布接近',
  ].filter(Boolean).slice(0, 2);
  return cues.length ? cues.join('、') + '，已按参考光色试算滤镜。' : '优先借鉴冷暖和亮暗层次，已试算滤镜。';
}

function canInferDefault(source:LookProfile,reference:LookProfile){
  const maxChroma=Math.max(...source.chroma);
  const coloredFraction=source.hueSupport.reduce((sum,weight)=>sum+weight,0);
  // Tone alone cannot reliably assign a monochrome print or an isolated vivid
  // subject on black to any of the bundled scene boards.
  const monochrome=maxChroma<.017&&coloredFraction<.06;
  const isolatedAccent=source.quantiles[1]<.20&&source.support[0]>.62&&maxChroma>.105&&source.sky<.09;
  return (!monochrome&&!isolatedAccent)||referenceDistance(source,reference,source)<=.038;
}

function candidates(source: LookProfile, boards: InspirationBoard[], pinned: string | null, sceneId?: string) {
  const available = boards.filter(board=>board.photos.length&&(!pinned||pinned===board.id)).flatMap(board => {
    const seen = new Set<string>();
    const sameScene = !!sceneId && board.id === 'default-' + sceneId;
    if(board.scene&&!pinned&&!sameScene&&!canInferDefault(source,board.scene))return [];
    const kind: InspirationMatch['kind'] = pinned ? 'manual' : sameScene ? 'same-scene' : 'light';
    const examples = board.photos.flatMap(photo => {
      const key = photo.contentHash ?? photo.id;
      if (seen.has(key)) return [];
      seen.add(key);
      const anchor = board.scene ?? photo.profile;
      if(!pinned&&!matchesLight(source,anchor))return [];
      if(board.scene&&!pinned&&!sameScene&&source.quantiles[1]<.28&&source.sky>.14
        &&anchor.warm>source.warm+.12&&anchor.sky<.24)return [];
      return [{photo, anchor, distance: sceneDistance(source,anchor),kind}];
    }).sort((a,b) => a.distance - b.distance);
    return examples.length ? [{board,examples,distance:Math.max(0,examples[0].distance-(sameScene ? .11 : 0))}] : [];
  }).sort((a,b) => a.distance - b.distance);

  // Keep candidates from both catalogues in the same render pass. One weak
  // personal board can no longer prevent the matching default scene being scored.
  const defaultBoards = available.filter(item => item.board.scene);
  const preferred = pinned ? available : [...available.filter(item => !item.board.scene).slice(0,3), ...defaultBoards.slice(0,2)];
  return preferred.flatMap(({board,examples}) => {
    if (board.scene) {
      const pool = examples.length <= 4 || board === defaultBoards[0]?.board
        ? examples : examples.map(example => ({...example, proximity:referenceDistance(source,example.photo.profile,source)}))
            .sort((a,b) => a.proximity-b.proximity).slice(0,3);
      // Default variants share one scene but represent separate looks.
      return pool.map(({photo,anchor,distance,kind}) => ({
        board,photos:[photo],relevance:1-distance,kind,reason:describeMatch(source,anchor,kind),
        target:[{profile:photo.profile,weight:1,family:photo.family}],
      }));
    }
    return examples.slice(0,3).map(anchor => {
      const cluster = [anchor, ...examples.filter(other => other !== anchor && other.distance < anchor.distance + .08
        && referenceDistance(other.photo.profile,anchor.photo.profile,source) < .078).slice(0,2)];
      return {
        board,photos:cluster.map(item => item.photo),kind:anchor.kind,reason:describeMatch(source,anchor.anchor,anchor.kind),
        relevance:1-cluster.reduce((sum,item) => sum+item.distance,0)/cluster.length,
        target:cluster.map((item,index) => ({profile:item.photo.profile,weight:index === 0 ? 1 : .65})),
      };
    });
  });
}

function customizedLook(profile: LookProfile): Recipe {
  const [low,mid,high] = profile.quantiles;
  const span = high - low;
  const dark = mid < .34 && profile.support[0] > .4;
  const earthy = profile.foliage > .18;
  const warm = profile.warm > .10;
  const monochrome=Math.max(...profile.chroma)<.017&&profile.hueSupport.reduce((sum,weight)=>sum+weight,0)<.06;
  if(monochrome)return {...adaptiveRecipe,name:'银灰层次',en:'Silver Tonality',contrast:.022,saturation:0,warmth:0,split:0,lift:.010};
  if(dark&&Math.max(...profile.chroma)>.105&&profile.sky<.09)return {
    ...adaptiveRecipe,name:'暗底保色',en:'Low-key Color',contrast:.01,saturation:-.065,warmth:0,split:0,lift:.035,
  };
  const name = dark ? '暗处微光' : earthy ? '林间薄光' : warm ? '暖光留白' : '清光缓调';
  return {
    ...adaptiveRecipe, name,
    en: dark ? 'Light in the Shadows' : earthy ? 'Woodland Light' : warm ? 'Quiet Warmth' : 'Clear Light',
    contrast: dark ? .032 : Math.max(-.045, Math.min(.12, (.59-span)*.28)),
    saturation: dark ? -.047 : Math.max(-.11, Math.min(.10, (.28-profile.vivid)*.35)),
    warmth: dark ? .012 : warm ? .024 : .015,
    split: dark ? .07 : earthy ? .045 : .022,
    lift: dark ? .075 : low < .16 ? .045 : .02
  };
}

function chooseCandidate(available: Candidate[], ranks: RankedLooks[], intentional: boolean) {
  const valid = available.flatMap((candidate,index) => {
    const result = ranks[index];
    if (!intentional && (candidate.relevance < .70 || result.distance > .122 || result.penalty > .07)) return [];
    const ungraded = result.distance + result.improvement;
    if (!intentional && ungraded > .064 && result.improvement < .006) return [];
    return [{candidate,result,
      score: .58*candidate.relevance - 2.35*result.distance - result.penalty + .43*result.improvement
        + .008*(candidate.photos.length-1) + (candidate.kind === 'same-scene' ? .16 : 0)}];
  });
  const ranked = valid.sort((a,b) => b.score-a.score);
  if (intentional) return ranked[0];
  const personal = ranked.find(item => !item.candidate.board.scene);
  const defaultMatch = ranked.find(item => item.candidate.board.scene);
  if (personal && (!defaultMatch || personal.score >= defaultMatch.score - .045)) return personal;
  return defaultMatch ?? personal;
}

export function rankFromInspiration(input: RecommendationPixels, boards: InspirationBoard[], pinned: string | null, sceneId?: string) {
  const source = profilePixels(input);
  const available = candidates(source,boards,pinned,sceneId);
  const ranked = rankAgainstTargets(input,[...available.map(entry => entry.target), []]);
  const selected = chooseCandidate(available, ranked, !!pinned);
  if (selected) {
    const {board,photos,relevance,kind,reason}=selected.candidate;
    return {...selected.result,match:{board,photos,relevance,kind,reason},adaptive:false};
  }
  const fresh = rankAgainstTargets(input,[[]],[customizedLook(source)])[0].options[0];
  return {...ranked[ranked.length-1], match:null, adaptive:true, close:false,
    options:[{...fresh,detail:'按原图生成 · '+fresh.detail},...ranked[ranked.length-1].options.slice(0,3)]};
}
