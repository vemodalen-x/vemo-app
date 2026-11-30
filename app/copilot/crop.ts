import {readImage} from '../photo-file';
import {encodeJpeg} from '../grade-export';
import type {CropBox} from './features';
import {validCrop} from './recommend';

export async function cropPhoto(original:File|string,box:CropBox,name:string) {
  if(!validCrop(box))throw Error('裁剪范围无效。');
  const local=original instanceof File;
  const url=local?URL.createObjectURL(original):original;
  const canvas=document.createElement('canvas');
  try{
    const image=await readImage(url);
    const w=image.naturalWidth,h=image.naturalHeight;
    const x=Math.floor(box.x*w),y=Math.floor(box.y*h);
    const width=Math.min(w,Math.ceil((box.x+box.w)*w))-x;
    const height=Math.min(h,Math.ceil((box.y+box.h)*h))-y;
    canvas.width=width;canvas.height=height;
    const ctx=canvas.getContext('2d');
    if(!ctx||width<1||height<1)throw Error('无法生成裁剪图。');
    ctx.fillStyle='#151615';ctx.fillRect(0,0,width,height);
    ctx.drawImage(image,x,y,width,height,0,0,width,height);
    const blob=await encodeJpeg(canvas,.97);
    return new File([blob],name.replace(/\.[^.]+$/,'')+'-构图.jpg',{type:'image/jpeg'});
  }finally{
    canvas.width=1;canvas.height=1;
    if(local)URL.revokeObjectURL(url);
  }
}
