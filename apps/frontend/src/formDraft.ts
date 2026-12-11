export const formDraftKey=(title:string,scope:string)=>`mortgage-form-draft:v1:${title}:${scope}`;
export function readFormDraft(storage:Pick<Storage,'getItem'>,key:string,initial:Record<string,any>,currentValueKeys:string[]=[]){
  try{
    const value=JSON.parse(storage.getItem(key)||'null');
    if(!value||typeof value!=='object'||Array.isArray(value))return initial;
    const restored={...initial,...value};
    // Status controls can opt into the latest saved value instead of an abandoned draft.
    for(const field of currentValueKeys)restored[field]=initial[field];
    return restored;
  }catch{return initial;}
}
export function writeFormDraft(storage:Pick<Storage,'setItem'>,key:string,values:Record<string,any>){try{storage.setItem(key,JSON.stringify(values));}catch{/* Keep the mounted form usable when storage is unavailable. */}}
