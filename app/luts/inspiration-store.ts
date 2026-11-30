import type {InspirationBoard, InspirationPhoto} from './inspiration';
import {canvasOf} from '../pixels';
import {checkPhotoFile,readImage} from '../photo-file';
import {profilePixels, readRecommendationPixels} from './recommend';

const storeName = 'boards';
const copilotStore = 'copilot';

function openLibrary() {
  return new Promise<IDBDatabase>((resolve,reject) => {
    const request = indexedDB.open('luma-inspiration',2);
    request.onupgradeneeded = () => {
      if(!request.result.objectStoreNames.contains(storeName))request.result.createObjectStore(storeName,{keyPath:'id'});
      if(!request.result.objectStoreNames.contains(copilotStore))request.result.createObjectStore(copilotStore);
    };
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('请关闭旧版工作台页面后重试。'));
    request.onsuccess = () => {
      request.result.onversionchange = () => request.result.close();
      resolve(request.result);
    };
  });
}

async function transact<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>, name=storeName) {
  const database = await openLibrary();
  try {
    return await new Promise<T>((resolve,reject) => {
      const transaction = database.transaction(name,mode);
      const request = action(transaction.objectStore(name));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onabort = () => reject(transaction.error);
    });
  } finally { database.close(); }
}

export const listBoards = () => transact<InspirationBoard[]>('readonly',store=>store.getAll());
export const saveBoard = (board: InspirationBoard) => transact('readwrite',store=>store.put(board));
export const deleteBoard = (id: string) => transact('readwrite',store=>store.delete(id));

export const readCopilot = <T>(key:string) => transact<T|undefined>('readonly',store=>store.get(key),copilotStore);
export const saveCopilot = <T>(key:string,value:T) => transact('readwrite',store=>store.put(value,key),copilotStore);

export async function updateCopilot<T>(key:string,update:(current:T|undefined)=>T) {
  const database=await openLibrary();
  try {
    return await new Promise<T>((resolve,reject)=>{
      const transaction=database.transaction(copilotStore,'readwrite');
      const store=transaction.objectStore(copilotStore);
      const read=store.get(key);
      let result:T;
      read.onsuccess=()=>{result=update(read.result as T|undefined);store.put(result,key);};
      transaction.oncomplete=()=>resolve(result);
      transaction.onabort=()=>reject(transaction.error);
    });
  }finally{database.close();}
}

export async function sha256(buffer: BufferSource) {
  const digest=await crypto.subtle.digest('SHA-256',buffer);
  return Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('');
}

function previewJpeg(canvas:HTMLCanvasElement) {
  return new Promise<string|undefined>(resolve=>canvas.toBlob(blob=>{
    if(!blob){resolve(undefined);return;}
    const reader=new FileReader();
    reader.onload=()=>resolve(typeof reader.result==='string'?reader.result:undefined);
    reader.onerror=()=>resolve(undefined);
    reader.readAsDataURL(blob);
  },'image/jpeg',.82));
}

export async function prepareInspiration(file: File): Promise<InspirationPhoto> {
  checkPhotoFile(file);
  const url = URL.createObjectURL(file);
  try {
    const image = await readImage(url);
    const thumbnail = canvasOf(image,image.naturalWidth,image.naturalHeight,300);
    const [contentHash,preview]=await Promise.all([file.arrayBuffer().then(sha256).catch(()=>undefined),
      previewJpeg(canvasOf(image,image.naturalWidth,image.naturalHeight,1024))]);
    return { id:crypto.randomUUID(), name:file.name, thumbnail:thumbnail.toDataURL('image/jpeg',.79),contentHash,preview,
      profile:profilePixels(readRecommendationPixels(thumbnail)) };
  } finally { URL.revokeObjectURL(url); }
}
