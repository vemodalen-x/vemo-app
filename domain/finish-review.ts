import type {FinishRevision} from './ai-finish';

export type EditFrame={width:number;height:number;pixels:Uint8ClampedArray};
export type FinishReview={
  originalDifference:number;
  lutDifference:number;
  edgeAgreement:number|null;
  newClipping:number;
  kind:'inspect'|'subtle'|'visible';
  revision?:FinishRevision;
};

const linear=Float64Array.from({length:256},(_,n)=>{
  const part=n/255;
  return part<=.04045?part/12.92:((part+.055)/1.055)**2.4;
});
const labPart=(v:number)=>v>.008856?Math.cbrt(v):7.787*v+16/116;

function profile(frame:EditFrame){
  const samples=frame.width*frame.height;
  const lab=new Float32Array(samples*3);
  let clipped=0;
  for(let i=0;i<samples;i++){
    const p=i*4,j=i*3;
    const r=linear[frame.pixels[p]],g=linear[frame.pixels[p+1]],b=linear[frame.pixels[p+2]];
    const y=.21267*r+.71515*g+.07218*b;
    const fy=labPart(y);
    lab[j]=116*fy-16;
    lab[j+1]=500*(labPart((.41246*r+.35758*g+.18044*b)/.95047)-fy);
    lab[j+2]=200*(fy-labPart((.01933*r+.11919*g+.95030*b)/1.08883));
    if(lab[j]<=1.3||lab[j]>=98.5)clipped++;
  }
  return {lab,clipping:clipped/samples};
}

function averageDifference(a:Float32Array,b:Float32Array){
  let total=0;
  for(let i=0;i<a.length;i+=3)total+=Math.hypot(a[i]-b[i],a[i+1]-b[i+1],a[i+2]-b[i+2]);
  return total*3/a.length;
}

// A coarse edge correlation is a prompt for visual inspection, never a face or identity check.
function edgeAgreement(a:Float32Array,b:Float32Array,width:number,height:number){
  const row=width*3;
  let dot=0,strengthA=0,strengthB=0;
  for(let y=1;y<height-1;y++)for(let x=1;x<width-1;x++){
    const i=(y*width+x)*3;
    const dx=a[i+3]-a[i-3],dy=a[i+row]-a[i-row];
    const bx=b[i+3]-b[i-3],by=b[i+row]-b[i-row];
    dot+=dx*bx+dy*by;
    strengthA+=dx*dx+dy*dy;
    strengthB+=bx*bx+by*by;
  }
  return strengthA>120&&strengthB>120?dot/Math.sqrt(strengthA*strengthB):null;
}

export function reviewFinish(original:EditFrame,lut:EditFrame,result:EditFrame,aspectChanged=false):FinishReview {
  const {width,height}=original;
  if(width<2||height<2||[original,lut,result].some(frame=>frame.width!==width||frame.height!==height||frame.pixels.length!==width*height*4)){
    throw new Error('Finish review requires matching RGBA frames.');
  }
  const source=profile(original), baseline=profile(lut), finish=profile(result);
  const originalDifference=averageDifference(source.lab,finish.lab);
  const lutDifference=averageDifference(baseline.lab,finish.lab);
  const agreement=edgeAgreement(source.lab,finish.lab,width,height);
  const newClipping=Math.max(0,finish.clipping-Math.max(source.clipping,baseline.clipping));
  const signals={originalDifference,lutDifference,edgeAgreement:agreement,newClipping};
  if(aspectChanged||newClipping>.045||(agreement!==null&&agreement<.48)){
    return {...signals,kind:'inspect',revision:'fidelity'};
  }
  if(originalDifference<4.8||lutDifference<3.3)return {...signals,kind:'subtle',revision:'separation'};
  return {...signals,kind:'visible'};
}
