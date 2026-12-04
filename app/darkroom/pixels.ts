import {hasLocal, hasRetouch, type Darkroom} from '../../domain/darkroom';

const clip=(n:number)=>Math.max(0,Math.min(255,n));
const luma=(r:number,g:number,b:number)=>.2126*r+.7152*g+.0722*b;
const smoothstep=(x:number)=>{const v=Math.max(0,Math.min(1,x));return v*v*(3-2*v);};
export type ColorStep=(rgb:Float64Array)=>void;

export function sceneColors(s:Darkroom):ColorStep|undefined {
  if(!(s.exposure||s.shadows||s.highlights||s.contrast||s.temperature||s.tint))return;
  const exposure=2**s.exposure;
  return rgb=>{
    const y=luma(rgb[0],rgb[1],rgb[2])/255;
    const stops=s.shadows/100*(1-y)**2+s.highlights/100*y*y;
    const gain=exposure*2**stops;
    const tone=(y-.5)*s.contrast*.88;
    for(let c=0;c<3;c++)rgb[c]=rgb[c]*gain+tone;
    rgb[0]=clip(rgb[0]+s.temperature*.24+s.tint*.10);
    rgb[1]=clip(rgb[1]-s.tint*.15);
    rgb[2]=clip(rgb[2]-s.temperature*.28+s.tint*.12);
  };
}

export function filmColors(s:Darkroom):ColorStep|undefined {
  if(s.stock==='none'&&s.paper==='none'&&!s.saturation)return;
  const density=s.density/100;
  return rgb=>{
    let y=luma(rgb[0],rgb[1],rgb[2]);
    const x=y/255;
    let shift=0, warm=0, chroma=1+s.saturation/100;
    switch(s.stock){
      case 'color':
        shift=(8*(1-x)**2-30*Math.max(0,x-.58)**1.5+11*x*(1-x))*density;
        warm=(8+11*x)*density;
        chroma*=1-.13*density;
        break;
      case 'cinema':
        shift=(12*(1-x)**2-28*Math.max(0,x-.64)**1.4)*density;
        warm=(-21*(1-x)**2+15*x*x)*density;
        chroma*=1-.18*density;
        break;
      case 'slide':
        shift=((x-.5)*51*(.6+x*(1-x)))*density;
        warm=(x-.5)*7*density;
        chroma*=1+.24*density;
        break;
      case 'silver':
        y=.32*rgb[0]+.56*rgb[1]+.12*rgb[2];
        shift=(Math.tanh((x-.5)*2.8)*132+127-y)*density;
        chroma*=1-density;
        break;
    }
    const paperShift=s.paper==='matte' ? 13*(1-x)**2-12*x*x
      :s.paper==='pearl' ? 4*(1-x)**2-4*x*x :s.paper==='gloss' ? 27*(x-.5) :0;
    rgb[0]=clip(y+(rgb[0]-y)*chroma+shift+warm+paperShift);
    rgb[1]=clip(y+(rgb[1]-y)*chroma+shift+paperShift);
    rgb[2]=clip(y+(rgb[2]-y)*chroma+shift-warm*(s.stock==='cinema'?1.15:.66)+paperShift);
  };
}

export function runColor(data:Uint8ClampedArray,step:ColorStep|undefined){
  if(!step)return;
  const rgb=new Float64Array(3);
  for(let i=0;i<data.length;i+=4){
    rgb[0]=data[i];rgb[1]=data[i+1];rgb[2]=data[i+2];step(rgb);
    data[i]=rgb[0];data[i+1]=rgb[1];data[i+2]=rgb[2];
  }
}

function coordinates(width:number,height:number,s:Darkroom) {
  return {cx:s.x*(width-1),cy:s.y*(height-1),radius:Math.max(2,Math.min(width,height)*s.radius/200)};
}

export function soften(data:Uint8ClampedArray,width:number,height:number,s:Darkroom,mode:'noise'|'skin'|'sharp'){
  const strength=(mode==='noise'?s.denoise:mode==='skin'?s.smooth:s.sharpen)/100;
  if(!strength||width<3||height<3)return;
  const src=new Uint8ClampedArray(data);
  const {cx,cy,radius}=coordinates(width,height,s);
  const hop=mode==='skin'?Math.max(1,Math.round(Math.max(width,height)/700)):1;
  const left=mode==='skin'?Math.max(hop,Math.floor(cx-radius)):hop;
  const top=mode==='skin'?Math.max(hop,Math.floor(cy-radius)):hop;
  const right=mode==='skin'?Math.min(width-hop,Math.ceil(cx+radius)):width-hop;
  const bottom=mode==='skin'?Math.min(height-hop,Math.ceil(cy+radius)):height-hop;
  for(let y=top;y<bottom;y++)for(let x=left;x<right;x++){
    const mask=mode==='skin'?smoothstep((1-Math.hypot(x-cx,y-cy)/radius)/.45):1;
    if(!mask)continue;
    const i=(y*width+x)*4;
    for(let c=0;c<3;c++){
      const p=i+c, original=src[p];
      const avg=(src[p-hop*4]+src[p+hop*4]+src[p-width*hop*4]+src[p+width*hop*4]+2*original)/6;
      const detail=original-avg;
      const gain=mode==='sharp'?Math.min(1,Math.max(0,(Math.abs(detail)-2)/16))*.92
        :-(1-smoothstep(Math.abs(detail)/(mode==='noise'?34:29)))*(mode==='skin'?1:.86);
      data[p]=original+detail*strength*mask*gain;
    }
  }
}

function interpolate(src:Uint8ClampedArray,w:number,h:number,x:number,y:number,c:number) {
  x=Math.max(0,Math.min(w-1,x));y=Math.max(0,Math.min(h-1,y));
  const lx=Math.floor(x),ly=Math.floor(y),u=x-lx,v=y-ly;
  const i=(ly*w+lx)*4+c,nx=lx<w-1?4:0,ny=ly<h-1?w*4:0;
  return (1-v)*(src[i]*(1-u)+src[i+nx]*u)+v*(src[i+ny]*(1-u)+src[i+ny+nx]*u);
}

function region(data:Uint8ClampedArray,w:number,h:number,s:Darkroom,visit:(i:number,x:number,y:number,weight:number)=>void){
  const {cx,cy,radius}=coordinates(w,h,s);
  for(let y=Math.max(0,Math.floor(cy-radius));y<Math.min(h,Math.ceil(cy+radius));y++)
    for(let x=Math.max(0,Math.floor(cx-radius));x<Math.min(w,Math.ceil(cx+radius));x++){
      const weight=smoothstep(1-Math.hypot(x-cx,y-cy)/radius);
      if(weight)visit((y*w+x)*4,x,y,weight);
    }
}

export function retouch(data:Uint8ClampedArray,w:number,h:number,s:Darkroom){
  if(!hasRetouch(s))return;
  const {cx,cy}=coordinates(w,h,s);
  if(s.warp){
    const original=new Uint8ClampedArray(data);
    region(data,w,h,s,(i,x,y,mask)=>{
      const amount=1-s.warp*.013*mask;
      for(let c=0;c<3;c++)data[i+c]=interpolate(original,w,h,cx+(x-cx)*amount,cy+(y-cy)*amount,c);
    });
  }
  if(s.clone){
    const source=new Uint8ClampedArray(data), dx=s.sampleX*(w-1)-cx,dy=s.sampleY*(h-1)-cy;
    region(data,w,h,s,(i,x,y,mask)=>{
      const weight=smoothstep(mask*1.65)*s.clone/100;
      if(x+dx<0||x+dx>w-1||y+dy<0||y+dy>h-1)return;
      for(let c=0;c<3;c++)data[i+c]+=weight*(interpolate(source,w,h,x+dx,y+dy,c)-data[i+c]);
    });
  }
  soften(data,w,h,s,'skin');
}

export function localColor(data:Uint8ClampedArray,w:number,h:number,s:Darkroom){
  if(!hasLocal(s))return;
  region(data,w,h,s,(i,_x,_y,weight)=>{
    const r=data[i],g=data[i+1],b=data[i+2],y=luma(r,g,b);
    const gain=2**(s.brightness*weight), saturation=s.localSat*weight*.01, warmth=s.localTemp*weight*.38;
    data[i]=(r+(r-y)*saturation+warmth)*gain;
    data[i+1]=(g+(g-y)*saturation)*gain;
    data[i+2]=(b+(b-y)*saturation-warmth)*gain;
  });
}

function boxBlur(values:Float32Array,width:number,height:number,radius:number) {
  const rows=new Float32Array(values.length);
  for(let y=0;y<height;y++){
    let sum=0;const offset=y*width;
    for(let x=0;x<=Math.min(radius,width-1);x++)sum+=values[offset+x];
    for(let x=0;x<width;x++){
      rows[offset+x]=sum/(Math.min(width-1,x+radius)-Math.max(0,x-radius)+1);
      if(x>=radius)sum-=values[offset+x-radius];
      if(x+radius+1<width)sum+=values[offset+x+radius+1];
    }
  }
  for(let x=0;x<width;x++){
    let sum=0;
    for(let y=0;y<=Math.min(radius,height-1);y++)sum+=rows[y*width+x];
    for(let y=0;y<height;y++){
      values[y*width+x]=sum/(Math.min(height-1,y+radius)-Math.max(0,y-radius)+1);
      if(y>=radius)sum-=rows[(y-radius)*width+x];
      if(y+radius+1<height)sum+=rows[(y+radius+1)*width+x];
    }
  }
}

export function filmTexture(data:Uint8ClampedArray,width:number,height:number,s:Darkroom){
  if(!s.grain&&!s.halation)return;
  const step=Math.max(2,Math.round(Math.max(width,height)/270));
  const gw=Math.ceil(width/step),gh=Math.ceil(height/step);
  const glow=s.halation?new Float32Array(gw*gh):null;
  if(glow){
    for(let y=0;y<height;y++)for(let x=0;x<width;x++){
      const i=(y*width+x)*4,g=Math.floor(y/step)*gw+Math.floor(x/step);
      const y0=luma(data[i],data[i+1],data[i+2]);
      glow[g]+=smoothstep((y0-169)/72)/(Math.min(step,width-Math.floor(x/step)*step)*Math.min(step,height-Math.floor(y/step)*step));
    }
    boxBlur(glow,gw,gh,Math.max(1,Math.round(Math.max(gw,gh)*.013)));
    boxBlur(glow,gw,gh,Math.max(1,Math.round(Math.max(gw,gh)*.009)));
  }
  const frequency=1550/Math.max(width,height),amount=s.grain*.22;
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const i=(y*width+x)*4, luminance=luma(data[i],data[i+1],data[i+2]);
    const gx=Math.floor(x*frequency),gy=Math.floor(y*frequency);
    const seed=Math.imul(gx+1,0x1f123bb5)^Math.imul(gy+1,0x5f356495);
    const noise=((Math.imul(seed^(seed>>>14),0x85ebca6b)>>>9)&1023)/511.5-1;
    const grain=noise*amount*(.25+.75*(1-(luminance/127.5-1)**2));
    let halo=0;
    if(glow){
      const u=Math.max(0,Math.min(gw-1,(x+.5)/step-.5)),v=Math.max(0,Math.min(gh-1,(y+.5)/step-.5));
      const a=Math.floor(u),b=Math.floor(v),right=Math.min(gw-1,a+1),below=Math.min(gh-1,b+1);
      const top=glow[b*gw+a]+(u-a)*(glow[b*gw+right]-glow[b*gw+a]);
      const bottom=glow[below*gw+a]+(u-a)*(glow[below*gw+right]-glow[below*gw+a]);
      halo=(top+(v-b)*(bottom-top))*(1-smoothstep((luminance-126)/110))*s.halation*.52;
    }
    data[i]+=grain+halo;
    data[i+1]+=grain+halo*(s.stock==='silver'?1:.35);
    data[i+2]+=grain+halo*(s.stock==='silver'?1:.15);
  }
}
