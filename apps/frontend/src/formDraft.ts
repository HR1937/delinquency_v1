export const formDraftKey=(title:string,scope:string)=>`mortgage-form-draft:v1:${title}:${scope}`;
export function readFormDraft(storage:Pick<Storage,'getItem'>,key:string,initial:Record<string,any>){
  try{const value=JSON.parse(storage.getItem(key)||'null');return value&&typeof value==='object'&&!Array.isArray(value)?{...initial,...value}:initial;}catch{return initial;}
}
export function writeFormDraft(storage:Pick<Storage,'setItem'>,key:string,values:Record<string,any>){try{storage.setItem(key,JSON.stringify(values));}catch{/* Keep the mounted form usable when storage is unavailable. */}}
