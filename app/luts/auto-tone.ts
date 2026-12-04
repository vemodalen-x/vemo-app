import type {Adjust} from '../film';
import type {LookProfile} from './recommend';

const clip=(n:number,min:number,max:number)=>Math.max(min,Math.min(max,n));
const step=(n:number,increment:number)=>Math.round(n/increment)*increment;
export type ToneBalance = Pick<Adjust,'exposure'|'temp'>;
export const unchangedTone:ToneBalance={exposure:0,temp:0};

export function autoTone(profile:LookProfile,pixels:Uint8ClampedArray):ToneBalance {
  const [low,mid,high]=profile.quantiles;
  const darkScene=mid<.30&&profile.support[0]>.47&&(high>.47||profile.lamps<.13);
  const brightScene=mid>.64&&profile.pale>.25;
  const contrast=high-low;
  // Preserve dark scenes and intentional high-key images. A backlit frame
  // with a bright shoulder must not be brightened just because its median is low.
  let exposure=darkScene||brightScene?0:clip((.44-mid)*1.15,-.18,.28);
  if(exposure>0){
    const headroom=Math.max(0,Math.log2(.965/Math.max(.2,profile.shoulder)));
    exposure=Math.min(exposure,Math.floor(headroom*10)/10);
  }
  if(contrast>.68&&exposure<0)exposure*=.45;

  let sum=0, positive=0, negative=0, count=0;
  for(let i=0;i<pixels.length;i+=4){
    const r=pixels[i],g=pixels[i+1],b=pixels[i+2];
    const y=.2126*r+.7152*g+.0722*b;
    // A conservative neutral anchor. Ignore saturated colors, deep shadows,
    // and white clipping. Require consistent direction across the frame.
    if(y<67||y>208||Math.max(r,g,b)-Math.min(r,g,b)>22||Math.abs(g-(r+b)/2)>9)continue;
    const cast=r-b;
    sum+=cast;count++;
    if(cast>3)positive++;
    if(cast<-3)negative++;
  }
  const consistency=Math.max(positive,negative)/Math.max(1,count);
  const evidenced=count>=pixels.length/4*.16&&consistency>=.72&&profile.warm<.22;
  const temp=evidenced&&!darkScene?Math.round(clip(-sum/count*.78,-12,12)):0;
  return {exposure:step(exposure,.1),temp};
}

export function describeBalance(balance:ToneBalance) {
  return [balance.exposure>0?'轻提中间调':balance.exposure<0?'收住亮部':'',
    balance.temp>0?'中性色略回暖':balance.temp<0?'轻减中性色暖偏':''].filter(Boolean).join('、');
}
