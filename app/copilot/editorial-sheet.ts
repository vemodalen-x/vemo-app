import {editorialSheetLimit,type CropHint} from '../../domain/cloud-composition';

export function editorialSheet(source:HTMLCanvasElement,hints:CropHint[]){
  if(!hints.length)return;
  const canvas=document.createElement('canvas');
  const width=265,height=180,columns=2,gap=14,header=32;
  canvas.width=columns*(width+gap)+gap;
  canvas.height=Math.ceil(hints.length/columns)*(height+header+gap)+gap;
  try{
    const ctx=canvas.getContext('2d');
    if(!ctx)return;
    ctx.fillStyle='#171a1d';
    ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.font='bold 24px system-ui';
    ctx.fillStyle='#fff';
    for(const [index,{box}] of hints.entries()){
      const x=gap+index%columns*(width+gap);
      const y=gap+Math.floor(index/columns)*(height+header+gap);
      ctx.fillText(String.fromCharCode(65+index),x,y+23);
      const sw=source.width*box.w,sh=source.height*box.h;
      const scale=Math.min(width/sw,height/sh);
      ctx.drawImage(source,source.width*box.x,source.height*box.y,sw,sh,x+(width-sw*scale)/2,y+header,sw*scale,sh*scale);
    }
    for(const quality of [.78,.58]){
      const data=canvas.toDataURL('image/jpeg',quality);
      if(data.length<=editorialSheetLimit)return data;
    }
  }finally{
    canvas.width=1;
    canvas.height=1;
  }
}
