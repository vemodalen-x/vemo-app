import {analyzePixels} from '../copilot/features';
import {readImage} from '../photo-file';
import {canvasOf} from '../pixels';
import {studyPalette} from './study-palette';

export async function localStudy(src: string) {
  const image = await readImage(src);
  const canvas = canvasOf(image,image.naturalWidth,image.naturalHeight,176);
  try {
    const context = canvas.getContext('2d');
    if (!context) throw new Error('无法读取照片像素。');
    const pixels = context.getImageData(0,0,canvas.width,canvas.height);
    return {palette:studyPalette(pixels.data),features:analyzePixels(pixels)};
  } finally {canvas.width=1;canvas.height=1;}
}

export async function studyUpload(src: string) {
  const image = await readImage(src);
  const canvas = canvasOf(image,image.naturalWidth,image.naturalHeight,512);
  try {return canvas.toDataURL('image/jpeg',.79);}
  finally {canvas.width=1;canvas.height=1;}
}
