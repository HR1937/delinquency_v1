/** Only an explicit, backend-approved closing arms this timer. Words such as “thanks” do not. */
export class ClosingWindow {
  private armed=false;private timer:ReturnType<typeof setTimeout>|undefined;
  private close:()=>void;private delay:number;
  constructor(close:()=>void,delay=5000){this.close=close;this.delay=delay;}
  arm(){this.cancel();this.armed=true;}
  assistantStarts(){this.clear();}
  assistantEnds(){if(this.armed){this.clear();this.timer=setTimeout(()=>{this.armed=false;this.close();},this.delay);}}
  userActivity(){this.cancel();}
  cancel(){this.armed=false;this.clear();}
  private clear(){if(this.timer!==undefined)clearTimeout(this.timer);this.timer=undefined;}
}
