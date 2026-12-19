'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const script=fs.readFileSync(require.resolve('../cinemaflow-scroll.js'),'utf8');
function env(){
 const events=new EventTarget(), mq=new EventTarget();mq.matches=false;
 mq.set=v=>{mq.matches=v;mq.dispatchEvent(new Event('change'))};
 let id=0,top=100,sectionHeight=2000,stickyHeight=600,observing=false,notify=()=>{},lastScrollOpts;
 const frames=new Map(), calls=[];
 const ctx={
  matchMedia:()=>mq, addEventListener:(n,f,o)=>{if(n==='scroll')lastScrollOpts=o;events.addEventListener(n,f,o)},removeEventListener:events.removeEventListener.bind(events),
  requestAnimationFrame:f=>{frames.set(++id,f);return id},cancelAnimationFrame:n=>frames.delete(n),
  ResizeObserver:class {constructor(f){notify=f}observe(){observing=true}disconnect(){observing=false}}
 };
 vm.runInNewContext(script,ctx);
 const section={getBoundingClientRect:()=>({top,height:sectionHeight})}, sticky={getBoundingClientRect:()=>({height:stickyHeight})},player={seek:p=>calls.push(p)};
 const hook=(opts)=>ctx.CinemaFlowScroll.mount({section,sticky,player,...opts});
 const tick=()=>{const f=[...frames.values()]; frames.clear();f.forEach(x=>x());};
 return {calls,frames,tick,mq,hook,offset:n=>{top=n;events.dispatchEvent(new Event('scroll'))},height:(a,b)=>{sectionHeight=a;stickyHeight=b;notify()},observing:()=>observing,passive:()=>lastScrollOpts?.passive};
}
test('ordinary scroll, clamp and reversal',()=>{const e=env(), c=e.hook(); e.tick(); e.offset(-700);e.tick();e.offset(-1400);e.tick();e.offset(-700);e.tick();e.offset(100);e.tick();assert.deepEqual(e.calls,[0,.5,1,.5,0]); assert.equal(c.progress(),0);});
test('passive and only one seek per frame at the latest scroll',()=>{const e=env();e.hook();e.tick();e.offset(-200);e.offset(-700);e.offset(-1050);assert.equal(e.frames.size,1);e.tick();e.offset(-1050);e.tick();assert.deepEqual(e.calls,[0,.75]);assert.equal(e.passive(),true);});
test('sticky top, resize and zero travel',()=>{const e=env();e.hook({stickyTop:40});e.tick();e.offset(-660);e.tick();e.height(3400,600);e.tick();e.height(600,600);e.tick();assert.deepEqual(e.calls,[0,.5,.25,0]);});
test('reduced motion freezes at first pose then restores current scroll',()=>{const e=env();e.mq.set(true);const c=e.hook();e.tick();e.offset(-700);e.tick();e.mq.set(false);e.tick();e.mq.set(true);e.tick();assert.deepEqual(e.calls,[0,.5,0]);assert.equal(c.progress(),0);});
test('destroy cancels queued frames, disconnects, and does not own the player',()=>{const e=env();let destroyed=false;const c=e.hook({player:{seek:p=>e.calls.push(p),destroy:()=>{destroyed=true}}});e.tick();assert(e.observing());e.offset(-700);c.destroy();c.destroy();e.mq.set(true);e.offset(-1400);c.refresh();assert.equal(e.frames.size,0);assert(!e.observing()); assert(!destroyed);assert.deepEqual(e.calls,[0]);});
test('invalid input fails before listeners attach',()=>{const e=env();assert.throws(()=>e.hook({stickyTop:NaN}),/options/);assert.throws(()=>e.hook({player:null}),/options/);assert.equal(e.frames.size,0);});
