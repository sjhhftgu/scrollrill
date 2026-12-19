/* Minimal reusable preview player for exact-original segments.
 * Independent from commercial-site DOM and scroll events. Experimental API. */
(function(root){
 'use strict';
 const clamp=p=>Math.max(0,Math.min(1,p));
 function nearest(poses,goal,ids){let best=null,dist=Infinity;for(const i of ids){const d=Math.abs(poses[i]-goal);if(d<dist||d===dist&&i<best){best=i;dist=d}}return best}
 function mount({canvas,track,baseURL,maxDecodedBytes=8*1048576,maxDecoded=3}){
  if(!canvas||typeof canvas.getContext!=='function'||!Number.isSafeInteger(maxDecodedBytes)||maxDecodedBytes<4||!Number.isInteger(maxDecoded)||maxDecoded<1||maxDecoded>16)throw Error('invalid player options');
  const ctx=canvas.getContext('2d',{alpha:false});if(!ctx)throw Error('2d canvas unavailable');
  const poses=track.poses.slice(),reader=root.CinemaFlowSegments.open(track,poses),state=reader.state;
  const base=new URL(baseURL,location.href);if(base.origin!==location.origin||!base.pathname.endsWith('/'))throw Error('same-origin segment directory required');
  const ac=new AbortController(),cache=new Map(),failedFrames=new Map();let resident=0,peak=0,goal=poses[0],shown=null,desired=null,job=null,closed=false,loadPromise=null,error='',frameError='',draws=0,stale=0;
  const release=img=>{try{if(typeof img.close==='function')img.close();else img.removeAttribute?.('src')}catch{}};
  async function decodeBlob(blob){
   if(typeof createImageBitmap==='function'){try{return await createImageBitmap(blob)}catch{}}
   const img=new Image(),url=URL.createObjectURL(blob);
   try{if(img.decode){img.src=url;await img.decode()}else await new Promise((ok,no)=>{img.onload=ok;img.onerror=no;img.src=url});return img}
   catch(e){release(img);throw e}
   finally{img.onload=img.onerror=null;URL.revokeObjectURL(url)}
  }
  function drop(i){const row=cache.get(i);if(!row)return;cache.delete(i);resident-=row.bytes;release(row.img)}
  function available(){return state.ordered.slice(0,state.coverage).map(e=>e.i)}
  function paint(i,row){if(closed||shown===i)return;if(canvas.width!==row.img.width||canvas.height!==row.img.height){canvas.width=row.img.width;canvas.height=row.img.height}
   ctx.drawImage(row.img,0,0);shown=i;canvas.dataset.pose=String(poses[i]);draws++;
  }
  let settleTransfer=null;
  function finishTransfer(){
   if(!settleTransfer||(!closed&&!error&&!frameError&&job))return;
   const resolve=settleTransfer;settleTransfer=null;
   resolve(!closed&&!error&&!frameError&&shown!==null&&shown===desired)
  }
  function plan(){
   if(closed||error)return;
   desired=nearest(poses,goal,available());
   frameError=desired===null?'':failedFrames.get(desired)||'';
   if(desired===null||frameError)return;
   if(cache.has(desired)){const row=cache.get(desired);cache.delete(desired);cache.set(desired,row);try{paint(desired,row)}catch(e){error=String(e?.message||e)}return}
   if(job)return;
   const index=desired,[o,n]=state.index[index];
   // Only CRC-verified complete original bytes may leave the reader.
   if(n<1||o+n>state.verified)return;
   const token={index};job=token;
   (async()=>{let img;
    try{
     const blob=new Blob([state.data.subarray(o,o+n)]);
     img=await decodeBlob(blob);
     if(closed||job!==token){stale++;release(img);return}
     const bytes=img.width*img.height*4;
     if(!Number.isSafeInteger(bytes)||bytes<4||bytes>maxDecodedBytes)throw Error('decoded image limit');
     while(cache.size>=maxDecoded||resident+bytes>maxDecodedBytes)drop(cache.keys().next().value);
     cache.set(index,{img,bytes});resident+=bytes;peak=Math.max(peak,resident);img=null;
     if(index===desired)paint(index,cache.get(index));
    }catch(e){
     if(img)release(img);
     if(!closed&&job===token){
      const message=String(e?.message||e);
      if(cache.has(index)){error=message;drop(index)}else{
       failedFrames.set(index,message);
       if(index===desired)frameError=message;else stale++;
      }
     }
    }
    finally{if(job===token){job=null;plan();finishTransfer()}}
   })()
  }
  function seek(progress){
   if(closed)return false;
   if(typeof progress!=='number'||!Number.isFinite(progress))throw Error('invalid progress');
   goal=poses[0]+clamp(progress)*(poses.at(-1)-poses[0]);plan();return true
  }
  async function receive(){
   try{
    for(const seg of state.segments){
     const res=await fetch(new URL(seg.file,base),{signal:ac.signal,cache:'force-cache',mode:'same-origin'});
     if(closed)return false;if(!res.ok)throw Error('segment HTTP '+res.status);
     if(res.body){
      const stream=res.body.getReader();
      try{while(true){const q=await stream.read();if(closed)return false;if(q.done)break;reader.append(q.value);plan()}}finally{stream.releaseLock()}
     }else{const b=new Uint8Array(await res.arrayBuffer());if(closed)return false;reader.append(b);plan()}
     reader.finish();plan()
    }
    // The last segment can arrive before its bitmap is decoded. Do not report
    // playable preview until the current target has actually been painted.
    return new Promise(resolve=>{settleTransfer=resolve;finishTransfer()})
   }catch(e){if(!closed){error=String(e?.message||e);ac.abort()}return false}
  }
  function load(){if(closed)return Promise.resolve(false);return loadPromise||(loadPromise=receive())}
  function destroy(){if(closed)return;closed=true;ac.abort();for(const i of cache.keys())drop(i);job=null;desired=null;frameError='';failedFrames.clear();state.data=new Uint8Array(0);delete canvas.dataset.pose;finishTransfer()}
  return Object.freeze({seek,load,destroy,stats:()=>({poses:poses.length,goal,desired:desired===null?null:poses[desired],displayed:shown===null?null:poses[shown],coverage:state.coverage,segments:state.committed,residentBytes:resident,compressedBytes:state.data.byteLength,peakDecodedBytes:peak,cache:cache.size,pending:!!job,closed,error:error||frameError,draws,stale})})
 }
 root.CinemaFlowPlayer=Object.freeze({mount})
})(globalThis);
