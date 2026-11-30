import {analyzePixels, type FramePixels} from './features';

self.addEventListener('message',(event:MessageEvent<{id:number;frame:FramePixels}>)=>{
  const {id,frame}=event.data;
  try{self.postMessage({id,features:analyzePixels(frame)});}catch{self.postMessage({id,features:null});}
});
