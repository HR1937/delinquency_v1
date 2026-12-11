import {expect,test} from 'bun:test';
import {formDraftKey,readFormDraft,writeFormDraft} from '../src/formDraft';
test('account drafts retain text, amounts and consent when reopened',()=>{
  const entries=new Map<string,string>();const storage={getItem:(k:string)=>entries.get(k)||null,setItem:(k:string,v:string)=>{entries.set(k,v);}};
  const key=formDraftKey('Create account','new');
  const values={firstName:'Retained name',totalToCure:'234.56',tcpaConsent:false,timezoneIana:'Asia/Kolkata'};
  writeFormDraft(storage,key,values);
  expect(readFormDraft(storage,key,{firstName:'',lineType:'mobile'})).toEqual({...values,lineType:'mobile'});
  expect(formDraftKey('Edit contact','one')).not.toBe(formDraftKey('Edit contact','two'));
});
test('invalid or unavailable draft storage does not erase the usable form',()=>{
  for(const raw of ['invalid','[]','null'])expect(readFormDraft({getItem:()=>raw},'key',{firstName:'Initial'})).toEqual({firstName:'Initial'});
  expect(()=>writeFormDraft({setItem:()=>{throw new Error('Unavailable');}},'key',{})).not.toThrow();
});

test('DNC checkbox opens with the saved status even when a retained draft has the opposite value',()=>{
  const key=formDraftKey('Record account DNC change','account-one');
  for(const accountDnc of [true,false]){
    const storage={getItem:()=>JSON.stringify({accountDnc:!accountDnc,reason:'Retained correction evidence'})};
    expect(readFormDraft(storage,key,{accountDnc,reason:''},['accountDnc'])).toEqual({accountDnc,reason:'Retained correction evidence'});
  }
});
