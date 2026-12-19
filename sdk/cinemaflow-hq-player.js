/* Portable CinemaFlow canvas client. One decoded GOP, independent instances.
   Preview fallback is explicit; it does not masquerade as native HQ. */
(function(root){
 'use strict';
 function mount({canvas,metaURL,mediaURL,workerURL,maxDecodedBytes=48*1048576,fallback=null}={}){
  if(!canvas||typeof canvas.getContext!=='function'||!Number.isSafeInteger(maxDecodedBytes)||maxDecodedBytes<4||maxDecodedBytes>128*1048576)throw Error('invalid HQ player options');
  const ctx=canvas.getContext('2d',{alpha:false});if(!ctx)throw Error('2d canvas unavailable');
  const local=value=>{if(typeof value!=='string'||!value)throw Error('HQ URL required');const u=new URL(value,location.href);if(u.origin!==location.origin||!/^https?:$/.test(u.protocol)||u.username||u.password||u.hash)throw Error('same-origin HQ URL required');return u.href};
  const urls={metaURL:local(metaURL),mediaURL:local(mediaURL),workerURL:local(workerURL)};
  const cache=new Map();let worker=null,meta=null,preview=null,goal=0,index=null,group=-1,shown=null,resident=0,peak=0,draws=0,mode='idle',closed=false,error='',fallbackReason='',loadPromise=null,resolveLoad=null,timer=0,workerStats=null;
  function settle(ok){if(resolveLoad){const r=resolveLoad;resolveLoad=null;r(ok)}}
  const closeFrame=f=>{try{f?.close()}catch{}};
  function clear(){for(const f of cache.values())closeFrame(f);cache.clear();resident=0}
  function stopWorker(){clearTimeout(timer);timer=0;if(worker){worker.onmessage=worker.onerror=worker.onmessageerror=null;worker.terminate();worker=null}clear();group=-1}
  function fail(e){if(closed)return;stopWorker();mode='error';error=String(e?.message||e).slice(0,240);settle(false)}
  async function recover(reason){
   if(closed||mode==='preview'||mode==='fallback'||mode==='error')return;
   fallbackReason=String(reason?.message||reason).slice(0,240);stopWorker();
   if(!fallback||!root.CinemaFlowPlayer){fail(fallbackReason);return}
   mode='fallback';
   try{
    preview=root.CinemaFlowPlayer.mount({canvas,track:fallback.track,baseURL:fallback.baseURL,maxDecodedBytes,maxDecoded:Math.min(3,Math.max(1,Math.floor(maxDecodedBytes/4)))});
    preview.seek(goal);
    const ok=await preview.load();
    if(closed)return;
    if(!ok||preview.stats().error){const e=preview.stats().error||'preview transfer failed';preview.destroy();preview=null;fail(e);return}
    mode='preview';settle(true)
   }catch(e){preview?.destroy();preview=null;fail(e)}
  }
  function arm(){clearTimeout(timer);timer=setTimeout(()=>recover('HQ frame timeout'),15000)}
  function paint(i){
   if(!cache.has(i)||mode!=='hq')return;
   const f=cache.get(i);if(shown===meta.frames[i]){clearTimeout(timer);return}
   try{if(canvas.width!==meta.width||canvas.height!==meta.height){canvas.width=meta.width;canvas.height=meta.height}
    ctx.drawImage(f,0,0);shown=meta.frames[i];canvas.dataset.pose=String(shown);draws++;clearTimeout(timer)
   }catch(e){recover(e)}
  }
  function plan(){
   if(closed||mode!=='hq'||!meta)return;
   const poses=meta.frames,aim=poses[0]+goal*(poses.at(-1)-poses[0]);
   const next=root.CinemaFlowTimeline.nearest(poses,aim),g=Math.floor(next/meta.gop);
   const changed=next!==index;index=next;
   if(g!==group){clear();group=g;worker.postMessage({type:'want',generation:1,groups:[g]})}
   if(cache.has(index))paint(index);else if(changed||!timer)arm()
  }
  function seek(progress){
   if(closed||mode==='error')return false;
   if(typeof progress!=='number'||!Number.isFinite(progress))throw Error('invalid progress');
   goal=Math.max(0,Math.min(1,progress));if(preview)preview.seek(goal);else plan();return true
  }
  function load(){
   if(closed)return Promise.resolve(false);
   if(loadPromise)return loadPromise;
   loadPromise=new Promise(r=>resolveLoad=r);mode='loading';
   try{
    if(typeof Worker!=='function'||!root.CinemaFlowTimeline){recover('HQ worker or timeline unavailable');return loadPromise}
    worker=new Worker(urls.workerURL);
    worker.onerror=e=>recover(e.message||'HQ worker error');worker.onmessageerror=()=>recover('HQ worker message error');
    worker.onmessage=e=>{
     const m=e.data;if(closed||m.generation!==1||!worker){closeFrame(m.frame);return}
     if(m.stats)workerStats=m.stats;
     if(m.type==='error'){recover(m.message);return}
     if(m.type==='meta'){
      if(mode!=='loading')return;
      meta=m.meta;
      // A GOP is an indivisible cache unit. Never downsample or advertise an
      // exact target which was not painted merely to fit a smaller budget.
      if(meta.width*meta.height*4*Math.min(meta.gop,meta.frames.length)>maxDecodedBytes){recover('HQ GOP exceeds decoded memory budget');return}
      mode='hq';clearTimeout(timer);plan();settle(true);return
     }
     if(m.type==='frame'){
      const f=m.frame,i=m.index;
      if(mode!=='hq'||!meta||!Number.isInteger(i)||i<0||i>=meta.frames.length||Math.floor(i/meta.gop)!==group){closeFrame(f);return}
      const w=f?.displayWidth||f?.width,h=f?.displayHeight||f?.height;
      if(w!==meta.width||h!==meta.height){closeFrame(f);recover('HQ frame dimension mismatch');return}
      if(cache.has(i)){closeFrame(f);return}
      const size=w*h*4;
      if(resident+size>maxDecodedBytes){closeFrame(f);recover('HQ cache exceeded budget');return}
      cache.set(i,f);resident+=size;peak=Math.max(peak,resident);if(i===index)paint(i)
     }
    };
    timer=setTimeout(()=>recover('HQ metadata timeout'),15000);
    worker.postMessage({type:'init',generation:1,metaURL:urls.metaURL,mediaURL:urls.mediaURL,pipeline:'range',output:'bitmap'})
   }catch(e){recover(e)}
   return loadPromise
  }
  function destroy(){if(closed)return;closed=true;stopWorker();preview?.destroy();preview=null;mode='closed';delete canvas.dataset.pose;settle(false)}
  function stats(){
   const p=preview?.stats();
   return {quality:mode==='hq'?'hq':mode==='preview'?'preview':'none',state:mode,closed,workerActive:!!worker,displayed:p?p.displayed:shown,target:p?p.desired:meta&&index!==null?meta.frames[index]:null,goal,residentBytes:p?p.residentBytes:resident,peakDecodedBytes:Math.max(peak,p?.peakDecodedBytes||0),cache:p?p.cache:cache.size,error:error||p?.error||'',fallbackReason,draws:p?p.draws:draws,worker:workerStats}
  }
  return Object.freeze({seek,load,destroy,stats})
 }
 root.CinemaFlowHQ=Object.freeze({mount})
})(globalThis);
