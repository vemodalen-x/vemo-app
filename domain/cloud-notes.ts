export const analysisSchema = 1;
export const cloudModel = 'gpt-5.6-sol';
export const cloudLimit = 300_000;

export type CloudNotes = {
  scene: string;
  subject: string;
  lighting: string;
  style: string;
  composition: string;
  tags: string[];
  preferred: string[];
};
export function parseCloudNotes(value: unknown): CloudNotes | null {
  if(!value||typeof value!=='object')return null;
  const raw=value as Record<string,unknown>;
  const fields=['scene','subject','lighting','style','composition'] as const;
  if(!fields.every(name=>typeof raw[name]==='string'&&raw[name].trim().length>0))return null;
  const words=(rows:unknown,limit:number)=>Array.isArray(rows)?[...new Set(rows.filter((x):x is string=>typeof x==='string').map(x=>x.trim().slice(0,36)).filter(Boolean))].slice(0,limit):[];
  return {...Object.fromEntries(fields.map(name=>[name,(raw[name] as string).trim().slice(0,155)])),
    tags:words(raw.tags,8),preferred:words(raw.preferred,3)} as CloudNotes;
}
