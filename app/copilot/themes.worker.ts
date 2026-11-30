import {buildThemes,type ReferenceEntry,type ThemeEdit} from './recommend';
self.addEventListener('message',(event:MessageEvent<{entries:ReferenceEntry[];edits:Record<string,ThemeEdit>}>)=>{
  try{self.postMessage(buildThemes(event.data.entries,event.data.edits));}catch{self.postMessage(null);}
});
