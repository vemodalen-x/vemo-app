import {type Recipe,type Adjust} from './film';
import {lookup} from './luts/bank';
import type {Darkroom} from '../domain/darkroom';
import {filmColors,sceneColors} from './darkroom/pixels';
export function canvasOf(image:CanvasImageSource,w:number,h:number,max:number) {
  const scale=Math.min(1,max/Math.max(w,h)), c=document.createElement('canvas');
  c.width=Math.max(1,Math.round(w*scale)); c.height=Math.max(1,Math.round(h*scale));
  const ctx=c.getContext('2d',{willReadFrequently:true})!;
  ctx.fillStyle='#151615';ctx.fillRect(0,0,c.width,c.height);ctx.drawImage(image,0,0,c.width,c.height);
  return c;
}
const clamp=(v:number)=>Math.min(255,Math.max(0,v));
function toneOffsets(curve: Recipe['toneCurve']) {
  if (!curve) return null;
  let segment = 1;
  return Float64Array.from({length: 256}, (_, level) => {
    const y = level / 255;
    while (y > curve[segment][0] && segment < curve.length - 1) segment++;
    const [x0, y0] = curve[segment - 1];
    const [x1, y1] = curve[segment];
    return 255 * (y0 + (y1 - y0) * (y - x0) / (x1 - x0) - y);
  });
}

function lookTransform(r: Recipe) {
  const offsets = toneOffsets(r.toneCurve);
  const offset = (red: number, green: number, blue: number) => {
    if (!offsets) return 0;
    const level = clamp(.2126 * red + .7152 * green + .0722 * blue);
    const low = Math.floor(level);
    return offsets[low] + (offsets[Math.min(low + 1, 255)] - offsets[low]) * (level - low);
  };
  return (R: number,G: number,B: number,mapped: Float64Array) => {
    if (r.lutIndex !== undefined && lookup(r.lutIndex,R,G,B,mapped)) {
      const tone = offset(mapped[0], mapped[1], mapped[2]);
      const y = .2126 * mapped[0] + .7152 * mapped[1] + .0722 * mapped[2];
      const warmth = r.warmth * (.35 * 255 + .65 * y) + r.split * (y - .43 * 255);
      const red = mapped[0] + (mapped[0] - y) * r.saturation + warmth;
      const green = mapped[1] + (mapped[1] - y) * r.saturation + warmth * .075;
      const blue = mapped[2] + (mapped[2] - y) * r.saturation - warmth;
      mapped[0]=red+tone;
      mapped[1]=green+tone;
      mapped[2]=blue+tone;
      return;
    }
    const lum=.2126*R+.7152*G+.0722*B,y=lum/255;
    const lift=r.lift*255*(1-y)*(1-y);
    const rolloff=(r.highlightRolloff??0)*255*Math.max(0,(y-.63)/.37)**2;
    const shift=(lum-117)*r.contrast+lift-rolloff;
    const warmth=255*(r.warmth*(.35+.65*y)+r.split*(y-.43));
    // Protect existing amber and red practical lights while tinting the
    // gray-blue shadows and midtones. The same transform also exports .cube.
    const shadow=Math.max(0,Math.min(1,(.76-y)/.61));
    const warmLight=Math.max(0,Math.min(1,(R-Math.max(G,B)*.85)/75));
    const teal=255*(r.shadowTeal??0)*shadow*shadow*(1-.86*warmLight);
    const red = (R-lum)*r.saturation+shift+warmth-teal*.28;
    const green = (G-lum)*r.saturation+shift+warmth*.075+teal*.22;
    const blue = (B-lum)*r.saturation+shift-warmth+teal*.48;
    const tone = offset(R+red,G+green,B+blue);
    mapped[0]=R+red+tone;
    mapped[1]=G+green+tone;
    mapped[2]=B+blue+tone;
  };
}

function gradeTransform(recipe: Recipe, adjustment: Adjust) {
  const transform = lookTransform(recipe);
  const strength = adjustment.strength / 100;
  const exposure = 2 ** adjustment.exposure;
  const warmth = adjustment.temp * .18;
  return (red: number, green: number, blue: number, mapped: Float64Array) => {
    transform(red, green, blue, mapped);
    mapped[0] = clamp((red + strength * (mapped[0] - red) + warmth) * exposure);
    mapped[1] = clamp((green + strength * (mapped[1] - green)) * exposure);
    mapped[2] = clamp((blue + strength * (mapped[2] - blue) - warmth) * exposure);
  };
}

export const previewGridSize = 33;
export function lookTexture(recipe: Recipe) {
  const values = new Float32Array(previewGridSize ** 3 * 3);
  const transform = lookTransform(recipe);
  const mapped = new Float64Array(3);
  const step = 255 / (previewGridSize - 1);
  let cursor = 0;
  for (let blue = 0; blue < previewGridSize; blue++) {
    for (let green = 0; green < previewGridSize; green++) {
      for (let red = 0; red < previewGridSize; red++) {
        transform(red * step, green * step, blue * step, mapped);
        values[cursor++] = mapped[0] / 255;
        values[cursor++] = mapped[1] / 255;
        values[cursor++] = mapped[2] / 255;
      }
    }
  }
  return values;
}

export function preparePhotoGrade(pixels: ImageData, output: ImageData, recipe: Recipe) {
  const source = pixels.data;
  const colored = output.data;
  const transform = lookTransform(recipe);
  const mapped = new Float64Array(3);
  const offsets = new Float32Array(pixels.width * pixels.height * 3);
  for (let pixel = 0, offset = 0; pixel < source.length; pixel += 4, offset += 3) {
    transform(source[pixel], source[pixel + 1], source[pixel + 2], mapped);
    offsets[offset] = mapped[0] - source[pixel];
    offsets[offset + 1] = mapped[1] - source[pixel + 1];
    offsets[offset + 2] = mapped[2] - source[pixel + 2];
    colored[pixel + 3] = source[pixel + 3];
  }
  return (adjustment: Adjust) => {
    const strength = adjustment.strength / 100;
    const exposure = 2 ** adjustment.exposure;
    const warmth = adjustment.temp * .18;
    for (let pixel = 0, offset = 0; pixel < source.length; pixel += 4, offset += 3) {
      colored[pixel] = (source[pixel] + strength * offsets[offset] + warmth) * exposure;
      colored[pixel + 1] = (source[pixel + 1] + strength * offsets[offset + 1]) * exposure;
      colored[pixel + 2] = (source[pixel + 2] + strength * offsets[offset + 2] - warmth) * exposure;
    }
    return output;
  };
}

export function gradePixels(d: Uint8ClampedArray, r: Recipe, adj: Adjust) {
  const render=gradeTransform(r,adj), mapped=new Float64Array(3);
  for(let i=0;i<d.length;i+=4) {
    render(d[i],d[i+1],d[i+2],mapped);
    d[i]=mapped[0];d[i+1]=mapped[1];d[i+2]=mapped[2];
  }
}
export function currentCube(recipe: Recipe, adjustment: Adjust, darkroom?:Darkroom) {
  const render=gradeTransform(recipe,adjustment), mapped=new Float64Array(3);
  const before=darkroom&&sceneColors(darkroom), after=darkroom&&filmColors(darkroom);
  const title=recipe.en.replace(/["\r\n]/g,'');
  const lines=['TITLE "'+title+' '+adjustment.strength+'%"',
    '# sRGB to sRGB. Active strength, exposure and temperature are baked in.',
    ...(darkroom?['# Global darkroom color included. Spatial effects and resizing are JPG-only.']:[]),
    'LUT_3D_SIZE 33','DOMAIN_MIN 0.0 0.0 0.0','DOMAIN_MAX 1.0 1.0 1.0'];
  for(let b=0;b<33;b++){
    for(let g=0;g<33;g++){
      for(let r=0;r<33;r++){
        mapped[0]=r*255/32;mapped[1]=g*255/32;mapped[2]=b*255/32;
        before?.(mapped);
        render(mapped[0],mapped[1],mapped[2],mapped);
        after?.(mapped);
        lines.push(Array.from(mapped,value=>(value/255).toFixed(7)).join(' '));
      }
    }
  }
  return lines.join('\n')+'\n';
}
export function grade(src:HTMLCanvasElement,dest:HTMLCanvasElement,r:Recipe,adj:Adjust) {
  if(dest.width!==src.width)dest.width=src.width;if(dest.height!==src.height)dest.height=src.height;
  const ctx=dest.getContext('2d',{willReadFrequently:true})!;
  const data=src.getContext('2d',{willReadFrequently:true})!.getImageData(0,0,src.width,src.height);
  gradePixels(data.data,r,adj);
  ctx.putImageData(data,0,0);
}
export function inspect(src:HTMLCanvasElement){
  const small=canvasOf(src,src.width,src.height,180),d=small.getContext('2d')!.getImageData(0,0,small.width,small.height).data;
  const hist=Array.from({length:3},()=>new Array(64).fill(0)), colors=new Map<number,number>();
  let sum=0,squared=0,temperature=0,saturation=0;const n=d.length/4;
  for(let i=0;i<d.length;i+=4){
    const r=d[i],g=d[i+1],b=d[i+2],y=(.2126*r+.7152*g+.0722*b)/255;
    sum+=y;squared+=y*y;temperature+=(r-b)/255;saturation+=(Math.max(r,g,b)-Math.min(r,g,b))/255;
    hist[0][r>>2]++;hist[1][g>>2]++;hist[2][b>>2]++;
    const k=((r>>5)<<6)|((g>>5)<<3)|(b>>5);colors.set(k,(colors.get(k)||0)+1);
  }
  const rgb=(k:number)=>[((k>>6)&7)*32+16,((k>>3)&7)*32+16,(k&7)*32+16];
  const ranked=[...colors.keys()].sort((a,b)=>colors.get(b)!-colors.get(a)!);
  const palette:number[][]=[];
  for(const k of ranked){const p=rgb(k);if(palette.every(q=>p.reduce((s,v,i)=>s+(v-q[i])**2,0)>2200))palette.push(p);if(palette.length===5)break;}
  const l=sum/n,contrast=Math.sqrt(Math.max(0,squared/n-l*l)),warmth=temperature/n;
  const max=Math.max(...hist.flat());
  return {l,contrast,warmth,s:saturation/n,palette:palette.sort((a,b)=>a.reduce((s,v)=>s+v,0)-b.reduce((s,v)=>s+v,0)).map(p=>'#'+p.map(x=>x.toString(16).padStart(2,'0')).join('')),
    curves:hist.map(h=>'M 0 64 '+h.map((v,i)=>'L '+(i*4)+' '+(63-60*Math.sqrt((v+.55*(h[i-1]??v)+.55*(h[i+1]??v))/(2.1*max)))).join(' ')+' L 252 64 Z'),
    tags:[l<.32?'低调光线':l>.62?'明亮画面':'均衡曝光',contrast>.23?'高对比':'柔和对比',warmth>.045?'暖色倾向':warmth<-.035?'冷色倾向':'中性色调']};
}
