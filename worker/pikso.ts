const PIKSO_BASE = 'https://service.pikso.art/v1';
type Path='/images/edits'|'/responses';

export function piksoRequest(key:string,path:Path,body:FormData|string,signal:AbortSignal) {
  const headers:Record<string,string>={Authorization:'Bearer '+key};
  if(typeof body==='string')headers['Content-Type']='application/json';
  return fetch(PIKSO_BASE+path,{method:'POST',headers,body,signal});
}
