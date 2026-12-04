import {readRectangle,type CropBox} from '../../domain/cloud-composition';
import type {ReferenceFraming} from '../../domain/inspiration-framing';

const clamp=(value:number,min:number,max:number)=>Math.min(max,Math.max(min,value));

export function halfBodyCrop(
  sourceAspect:number,
  referenceAspect:number,
  portrait:NonNullable<ReferenceFraming['portrait']>,
  protect:readonly {box:CropBox}[],
):CropBox|null {
  const {head,torso}=portrait;
  const shoulders=torso.y,waist=torso.y+torso.h;
  const headBottom=head.y+head.h,center=head.x+head.w/2,torsoCenter=torso.x+torso.w/2;
  // Reject implausible anatomy and a waist estimate at the source edge.
  if(head.w<.04||head.h<.06||torso.w<.13||torso.h<.12||head.y<.012||waist>.955
    ||shoulders<head.y+head.h*.60||Math.abs(shoulders-headBottom)>Math.max(.065,head.h*.65)
    ||Math.abs(center-torsoCenter)>torso.w*.44||torso.h/head.h<.78||torso.h/head.h>5.4)return null;
  const upper=Math.max(0,head.y-head.h*.20);
  const bottom=waist+Math.min(.035,head.h*.19);
  if(bottom>1||protect.some(({box})=>box.y<upper-.008||box.y+box.h>bottom+.008))return null;
  const height=bottom-upper;
  const left=Math.max(0,Math.min(head.x,torso.x,...protect.map(({box})=>box.x))-.012);
  const right=Math.min(1,Math.max(head.x+head.w,torso.x+torso.w,...protect.map(({box})=>box.x+box.w))+.012);
  const preferredWidth=height*clamp(referenceAspect,.54,1.8)/sourceAspect;
  const width=Math.max(preferredWidth,right-left);
  if(width>1||width>preferredWidth*1.13||width*height<.16||width*height>.965)return null;
  const x=clamp(center-width*(portrait.anchorX??.5),Math.max(0,right-width),Math.min(left,1-width));
  return readRectangle({x,y:upper,w:width,h:height});
}
