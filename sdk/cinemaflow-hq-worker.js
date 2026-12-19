/* CinemaFlow P9.48 portable HQ worker, adapted from P929. Explicit same-origin media manifest. */
'use strict';
let generation=0,meta=null,bytes=null,received=0,controller=null,decoder=null,config=null,desired=[],decoded=new Set(),busy=false,rangeJob=null,ranges=new Set(),targetGroup=0,mode='bitmap',stats={decoded:0,groups:0,rangeHits:0,decodeMs:0,hardwareHint:'',errors:0};
let outputTasks=[],fatal=false,rangeDisabled=false,rangeRetry=0;
const partialDecoded=new Set();
let partialCount=0,progressive=true,ladder=false,balanced=false,availabilityKey='',leadGroup=0,motionDirection=0,progressiveRange=false;
const fetchedPackets=new Set(),prefixDecoded=new Map(),delivered=new Set();
let dedupeOutput=true,suspendRequested=false,mediaHeld=false,releaseMedia=null;
let pipeline='control',sessionGroup=-1,sessionEnd=0,netFailures=0,netRetryTimer=0;
const retries=new Map();
const send=(type,extra={},transfers=[])=>postMessage({type,generation,...extra},transfers);
const closeFrame=f=>{try{f.close()}catch{}};
const packetEnd=i=>meta.packets[i][0]+meta.packets[i][1];
const bounds=g=>[g*meta.gop,Math.min(meta.frames.length,(g+1)*meta.gop)];
const packetReady=i=>!!meta&&(packetEnd(i)<=received||fetchedPackets.has(i));
const prefixEnd=g=>{const [a,b]=bounds(g);let j=a;while(j<b&&packetReady(j))j++;return j};
const ready=g=>{if(!meta||!bytes)return false;const [a,b]=bounds(g);return a<b&&((ladder||progressiveRange)?prefixEnd(g)===b:packetEnd(b-1)<=received||ranges.has(g))};
function reportAvailability(){
 if(!ladder||!meta)return;
 const groups=[];for(let g=0;g<Math.ceil(meta.frames.length/meta.gop);g++)if(packetReady(g*meta.gop))groups.push(g);
 const k=groups.join(',');if(k!==availabilityKey){availabilityKey=k;send('availability',{groups,received})}
}
const absolute=path=>{if(typeof path!=='string'||!path||path.length>2048)throw Error('track URL required');const u=new URL(path,self.location.href);if(u.origin!==self.location.origin||!/^https?:$/.test(u.protocol)||u.username||u.password||u.hash)throw Error('same-origin track URL required');return u.href};
function abort(){
  clearTimeout(netRetryTimer);netRetryTimer=0;suspendRequested=false;mediaHeld=false;releaseMedia?.();releaseMedia=null;sessionGroup=-1;sessionEnd=0;netFailures=0;retries.clear();partialDecoded.clear();delivered.clear();partialCount=0;fetchedPackets.clear();prefixDecoded.clear();availabilityKey='';leadGroup=0;motionDirection=0;
  controller?.abort();controller=null;rangeJob?.abort();rangeJob=null;
  if(decoder?.state!=='closed')try{decoder?.close()}catch{}
  decoder=null;config=null;meta=null;bytes=null;received=0;ranges.clear();decoded.clear();desired=[];busy=false;outputTasks=[];fatal=false;rangeDisabled=false;rangeRetry=0
}
function fail(e){
  if(fatal)return;fatal=true;controller?.abort();rangeJob?.abort();releaseMedia?.();stats.errors++;send('error',{message:String(e?.message||e).slice(0,240),stats});
  if(decoder?.state!=='closed')try{decoder?.close()}catch{}
}
async function init(m){
  abort();generation=m.generation;const gen=generation;
  pipeline=['incremental','range'].includes(m.pipeline)?m.pipeline:'control';mediaHeld=!!m.hold;mode=m.output==='frame'?'frame':'bitmap';progressive=m.progressive!==false;dedupeOutput=m.mainMode!=='control';
  stats={decoded:0,groups:0,rangeHits:0,decodeMs:0,hardwareHint:'',errors:0,duplicateOutputs:0,pipeline,packetSubmits:0,flushes:0,rangeRequests:0,rangeBytes:0,fullFallbacks:0};
  const ac=new AbortController();controller=ac;
  let idleTimer=0;const maxTimer=setTimeout(()=>ac.abort(),120000);
  const touchNetwork=(ms=15000)=>{clearTimeout(idleTimer);idleTimer=setTimeout(()=>ac.abort(),ms)};touchNetwork(12000);
  try{
    if(!self.VideoDecoder||!self.EncodedVideoChunk)throw Error('WebCodecs unavailable');
    // Portable contract: explicit, same-origin metadata and media URLs.
    // Reuse the original progressive/range and short-GOP scheduling below.
    const metaURL=absolute(m.metaURL),mediaURL=absolute(m.mediaURL);
    balanced=false;ladder=false;progressiveRange=true;
    const mr=await fetch(metaURL,{signal:ac.signal,mode:'same-origin',cache:'force-cache',priority:mediaHeld?'low':'high'});
    if(gen!==generation)return;touchNetwork();if(!mr.ok)throw Error('metadata HTTP '+mr.status);
    // Bound the manifest before JSON parsing, including servers without Content-Length.
    const maxMeta=128*1024;let text='';
    if(mr.body){const r=mr.body.getReader(),d=new TextDecoder();let size=0;try{while(true){const q=await r.read();if(gen!==generation||ac.signal.aborted)return;if(q.done)break;size+=q.value.byteLength;if(size>maxMeta){await r.cancel();throw Error('metadata too large')}text+=d.decode(q.value,{stream:true});touchNetwork()}text+=d.decode()}finally{r.releaseLock()}}
    else {text=await mr.text();if(text.length>maxMeta)throw Error('metadata too large')}
    if(gen!==generation||ac.signal.aborted)return;
    const a=JSON.parse(text),integer=(n,min,max)=>Number.isSafeInteger(n)&&n>=min&&n<=max;
    if(!a||a.version!==1||!Array.isArray(a.frames)||a.frames.length<2||a.frames.length>600||!a.frames.every((n,i)=>integer(n,1,Number.MAX_SAFE_INTEGER)&&(!i||n>a.frames[i-1]))||!Array.isArray(a.packets)||a.packets.length!==a.frames.length||!integer(a.gop,1,16)||!integer(a.fps,1,120)||!integer(a.width,1,4096)||!integer(a.height,1,4096)||a.width*a.height>8294400||!integer(a.bytes,1,28*1048576)||typeof a.codec!=='string'||!(/^(avc1\.[0-9a-f]{6}|av01\.[0-2]\.\d{2}[MH]\.\d{2}|hvc1\.[0-9A-F]+\.[0-9A-F]+\.[LH]\d+(?:\.[0-9A-F]{1,2}){0,6})$/i.test(a.codec))||typeof a.description!=='string'||a.description.length>5500)throw Error('invalid track metadata');
    let previousEnd=0;
    for(let i=0;i<a.packets.length;i++){const packet=a.packets[i];if(!Array.isArray(packet)||packet.length!==3)throw Error('bad packet index');const [o,n,k]=packet;if(!integer(o,0,a.bytes-1)||!integer(n,1,a.bytes)||o+n>a.bytes||o<previousEnd||k!==(i%a.gop===0?1:0))throw Error('bad packet index');previousEnd=o+n}
    const selected=a.codec.startsWith('av01.')?'av1':a.codec.toLowerCase().startsWith('hvc1.')?'hevc':'avc';
    stats.codec=selected;stats.tier='native';stats.codecRequested=selected;stats.layout='stream';stats.netMode='progressive';stats.partialRangePackets=0;stats.rangeAborts=0;
    send('selection',{stats});
    meta=a;bytes=new Uint8Array(a.bytes);meta.mediaURL=mediaURL;
    const openMedia=()=>fetch(mediaURL,{signal:ac.signal,mode:'same-origin',cache:'force-cache',priority:'high'});
    let mediaRequest=null;
    const description=Uint8Array.from(atob(a.description),x=>x.charCodeAt(0));
    if(description.length<7||description.length>4096)throw Error('codec description');
    const basic={codec:a.codec,codedWidth:a.width,codedHeight:a.height,...(selected==='av1'?{}:{description}),optimizeForLatency:true};
    const hints=m.hardware==='software'?['prefer-software','no-preference']:['prefer-hardware','no-preference','prefer-software'];
    for(const hint of hints){
      try{const q=await VideoDecoder.isConfigSupported({...basic,hardwareAcceleration:hint});if(gen!==generation||fatal||ac.signal.aborted)return;if(q.supported){config=q.config;stats.hardwareHint=hint;break}}catch{}
    }
    if(gen!==generation)return;
    if(!config||!stats.hardwareHint)throw Error('video decoder unavailable');
    decoder=new VideoDecoder({output(frame){
      if(gen!==generation||fatal){closeFrame(frame);return}
      const i=Math.round(frame.timestamp*a.fps/1e6),g=Math.floor(i/a.gop);
      if(i<0||i>=a.frames.length||!desired.includes(g)){closeFrame(frame);return}
      if(dedupeOutput&&delivered.has(i)){stats.duplicateOutputs++;closeFrame(frame);return}
      if(dedupeOutput)delivered.add(i);
      if(mode==='bitmap'&&self.createImageBitmap){
        const task=createImageBitmap(frame).then(bitmap=>{
          closeFrame(frame);
          if(gen!==generation||fatal||!desired.includes(g)){if(gen===generation)delivered.delete(i);closeFrame(bitmap);return}
          stats.decoded++;send('frame',{index:i,frame:bitmap,kind:'bitmap'},[bitmap])
        }).catch(()=>{if(gen===generation)delivered.delete(i);closeFrame(frame)});
        outputTasks.push(task)
      }else{try{send('frame',{index:i,frame,kind:'video'},[frame]);stats.decoded++}catch(e){
        if(!self.createImageBitmap){closeFrame(frame);fail(Error('VideoFrame transfer unavailable'));return}
        mode='bitmap';const task=createImageBitmap(frame).then(bitmap=>{closeFrame(frame);if(gen!==generation||fatal||!desired.includes(g)){if(gen===generation)delivered.delete(i);closeFrame(bitmap);return}stats.decoded++;send('frame',{index:i,frame:bitmap,kind:'bitmap'},[bitmap])}).catch(()=>{closeFrame(frame);if(gen===generation)fail(Error('frame conversion failed'))});outputTasks.push(task)
      }}
    },error(e){if(gen===generation)fail(e)}});
    decoder.configure(config);
    send('meta',{meta:{frames:a.frames,gop:a.gop,width:a.width,height:a.height,fps:a.fps,bytes:a.bytes,tier:stats.tier,layout:stats.layout},stats});
    if(mediaHeld){
      clearTimeout(idleTimer);
      await new Promise(resolve=>{releaseMedia=resolve;if(!mediaHeld)resolve()});
      releaseMedia=null;if(gen!==generation||fatal||ac.signal.aborted)return;
      touchNetwork()
    }
    if(pipeline==='range'){pump();return}
    if(!mediaRequest)mediaRequest=openMedia();
    const res=await mediaRequest;if(gen!==generation)return;touchNetwork();
    if(!res.ok)throw Error('media HTTP '+res.status);
    const reader=res.body?.getReader();
    if(reader){
      try{while(true){
        const q=await reader.read();if(q.done)break;
        if(gen!==generation)return;if(ac.signal.aborted)throw Error('network transfer interrupted');touchNetwork();
        if(received+q.value.length>bytes.length)throw Error('media overflow');
        bytes.set(q.value,received);received+=q.value.length;reportAvailability();pump()
      }}finally{reader.releaseLock()}
    }else{const b=new Uint8Array(await res.arrayBuffer());if(gen!==generation)return;if(b.length!==bytes.length)throw Error('media size');bytes.set(b);received=b.length}
    if(gen!==generation)return;if(received!==bytes.length)throw Error('media truncated');
    reportAvailability();send('download',{bytes:received,stats});pump()
  }catch(e){if(gen===generation&&!fatal)fail(e)}finally{clearTimeout(idleTimer);clearTimeout(maxTimer)}
}
async function range(g){
  if(pipeline==='range'){networkPump();return}
  if(!meta||!bytes||navigator.onLine===false||rangeJob||rangeDisabled||performance.now()<rangeRetry||received===bytes.length||ready(g)||!controller||fatal)return;
  const gen=generation,[a,b]=bounds(g);let first=a,last=b;
  if(ladder){first=prefixEnd(g);if(first===b)return;last=first===a?a+1:b}
  const index=balanced?meta.sourcePackets:meta.packets;
  if(!balanced&&progressiveRange){first=prefixEnd(g);last=b;if(first===b)return}
  if(balanced){
    if(meta.packets[first][0]<received+12000)return;
    first=progressiveRange?prefixEnd(g):a;last=b;if(first===b)return
  }
  const start=index[first][0],end=index[last-1][0]+index[last-1][1]-1;
  if(!balanced&&start<received+(progressive?24576:65536))return; // let the progressive stream reach the next nearby GOP
  const ac=new AbortController();ac.group=g;rangeJob=ac;
  let timedOut=false;const timeout=setTimeout(()=>{timedOut=true;ac.abort()},7000),started=performance.now();
  try{
    const r=await fetch(balanced?meta.sourceURL:meta.mediaURL,{mode:'same-origin',headers:{Range:'bytes='+start+'-'+end},signal:ac.signal,priority:'high',cache:'no-store'});
    if(r.status!==206){rangeDisabled=true;await r.body?.cancel();return}
    if(r.headers.get('content-range')!=='bytes '+start+'-'+end+'/'+(balanced?meta.sourceBytes:meta.bytes)){await r.body?.cancel();return}
    if(progressiveRange&&r.body){
      const reader=r.body.getReader(),tmp=new Uint8Array(end-start+1);let filled=0,j=first;
      try{while(true){
        const q=await reader.read();if(gen!==generation||ac.signal.aborted||fatal)return;if(q.done)break;
        if(filled+q.value.length>tmp.length)throw Error('range overflow');
        tmp.set(q.value,filled);filled+=q.value.length;let changed=false;
        while(j<last&&index[j][0]+index[j][1]-start<=filled){
          const [o,n]=index[j];bytes.set(tmp.subarray(o-start,o-start+n),meta.packets[j][0]);fetchedPackets.add(j);stats.partialRangePackets++;j++;changed=true
        }if(changed){reportAvailability();pump()}
      }}finally{reader.releaseLock()}
      if(filled!==tmp.length||j!==last||gen!==generation||fatal)return
    }else{
      const data=new Uint8Array(await r.arrayBuffer());
      if(gen!==generation||ac.signal.aborted||data.length!==end-start+1||fatal)return;
      if(balanced){for(let i=first;i<last;i++){const [o,n]=index[i];bytes.set(data.subarray(o-start,o-start+n),meta.packets[i][0]);fetchedPackets.add(i)}reportAvailability()}
      else {bytes.set(data,start);if(ladder||progressiveRange){for(let i=first;i<last;i++)fetchedPackets.add(i);reportAvailability()}else ranges.add(g)}
    }
    stats.rangeHits++;stats.rangeMs=stats.rangeMs?stats.rangeMs*.7+(performance.now()-started)*.3:performance.now()-started;pump()
  }catch{if(timedOut||!ac.signal.aborted)rangeRetry=performance.now()+600}finally{clearTimeout(timeout);if(rangeJob===ac)rangeJob=null;pump()}
}
function rangeWanted(){if(balanced&&leadGroup!==targetGroup&&!ready(leadGroup)&&packetReady(targetGroup*meta.gop))return leadGroup;return targetGroup}
function pump(){
  if(mediaHeld)return;
  if(pipeline==='range')networkPump();
  if(pipeline!=='control'){incrementalPump();return}
  if(busy||!meta||!decoder||decoder.state!=='configured'||fatal)return;
  const gen=generation;let group=desired.find(g=>!decoded.has(g)&&ready(g)),partial=false,end=0;
  if(ladder||progressiveRange){
    // Decode the exact target prefix first, even before its delta packets arrive.
    const choose=g=>{const [a,b]=bounds(g),j=prefixEnd(g);return j>a&&j<b&&j>(prefixDecoded.get(g)||a)?j:0};
    const targetEnd=choose(targetGroup);
    if(!ready(targetGroup)&&targetEnd){group=targetGroup;partial=true;end=targetEnd}
    else if(group===undefined){for(const g of desired){const j=choose(g);if(j){group=g;partial=true;end=j;break}}}
    if(partial)prefixDecoded.set(group,end);
    if(!ready(targetGroup))range(rangeWanted());
  }
  if(!ladder&&!progressiveRange&&group===undefined&&progressive&&desired.length&&!decoded.has(targetGroup)&&!partialDecoded.has(targetGroup)){
    const [a,b]=bounds(targetGroup);let j=a;while(j<b&&packetEnd(j)<=received)j++;
    if(j>a&&j<b){group=targetGroup;partial=true;end=j;partialDecoded.add(group)}
  }
  if(group===undefined){if(!ready(targetGroup))range(rangeWanted());return}
  busy=true;
  (async()=>{
    const t=performance.now(),[a,last]=bounds(group),b=partial?end:last;
    try{
      outputTasks=[];
      for(let i=a;i<b;i++){
        const [offset,length,key]=meta.packets[i];
        decoder.decode(new EncodedVideoChunk({type:key?'key':'delta',timestamp:Math.round(i*1e6/meta.fps),duration:Math.round(1e6/meta.fps),data:bytes.subarray(offset,offset+length)}));stats.packetSubmits++
      }
      stats.flushes++;let alarm;try{await Promise.race([decoder.flush().then(()=>Promise.all(outputTasks)),new Promise((_,reject)=>{alarm=setTimeout(()=>reject(Error('decode group timeout')),1800)})])}finally{clearTimeout(alarm)}
      if(gen!==generation||fatal)return;
      if(!partial&&desired.includes(group))decoded.add(group);if(partial){partialCount++;stats.partialGroups=partialCount}
      stats.groups++;stats.decodeMs=stats.decodeMs?stats.decodeMs*.8+(performance.now()-t)*.2:performance.now()-t;
      send('group',{group,stats})
    }catch(e){if(gen===generation)fail(e)}
    finally{if(gen===generation){busy=false;outputTasks=[];pump()}}
  })()
}

// P9.20: only one media request at a time; original encoded packets, no transcoding.
function networkPump(){
  if(pipeline!=='range'||!meta||!decoder||fatal||!desired.length||rangeJob||navigator.onLine===false||performance.now()<rangeRetry||received===bytes.length)return;
  if(rangeDisabled){fullFill();return}
  const index=balanced?meta.sourcePackets:meta.packets, n=index.length, max=Math.ceil(n/meta.gop);
  let group=desired.find(g=>!ready(g));
  const idle=group===undefined;
  if(idle){for(let g=0;g<max;g++){if(!ready(g)){group=g;break}}}
  if(group===undefined){received=bytes.length;send('download',{bytes:received,stats});return}
  let first=prefixEnd(group),last=Math.min(n,(group+(idle?3:1))*meta.gop);
  // Only request contiguous missing packets; leave previously delivered bytes alone.
  while(first<last&&packetReady(first))first++;
  let end=first;while(end<last&&!packetReady(end)&&(end===first||index[end][0]+index[end][1]-index[first][0]<384*1024))end++;
  if(first===end)return;
  const start=index[first][0],finish=index[end-1][0]+index[end-1][1]-1,expected=finish-start+1;
  const gen=generation,ac=new AbortController();ac.group=group;ac.idle=idle;rangeJob=ac;
  const timer=setTimeout(()=>ac.abort('timeout'),9000),t=performance.now();
  stats.rangeRequests++;
  (async()=>{
    try{
      const r=await fetch(balanced?meta.sourceURL:meta.mediaURL,{mode:'same-origin',headers:{Range:'bytes='+start+'-'+finish},signal:ac.signal,priority:idle?'low':'high',cache:'default'});
      if(gen!==generation||ac.signal.aborted){await r.body?.cancel();return}
      if(r.status!==206||r.headers.get('content-range')!=='bytes '+start+'-'+finish+'/'+(balanced?meta.sourceBytes:meta.bytes)){
        rangeDisabled=true;await r.body?.cancel();return
      }
      const data=new Uint8Array(expected);let filled=0,j=first;
      const accept=chunk=>{
        if(filled+chunk.length>expected)throw Error('range overflow');
        data.set(chunk,filled);filled+=chunk.length;stats.rangeBytes+=chunk.length;
        while(j<end&&index[j][0]+index[j][1]-start<=filled){
          const [o,n]=index[j];bytes.set(data.subarray(o-start,o-start+n),meta.packets[j][0]);
          if(!fetchedPackets.has(j)){fetchedPackets.add(j);stats.partialRangePackets++}
          j++
        }
        reportAvailability();incrementalPump()
      };
      if(r.body){const reader=r.body.getReader();try{while(true){const q=await reader.read();if(gen!==generation||ac.signal.aborted||fatal)return;if(q.done)break;accept(q.value)}}finally{reader.releaseLock()}}
      else {const b=new Uint8Array(await r.arrayBuffer());if(gen!==generation||ac.signal.aborted)return;accept(b)}
      if(filled!==expected||j!==end)throw Error('truncated range');
      netFailures=0;stats.rangeHits++;stats.rangeMs=stats.rangeMs?stats.rangeMs*.7+(performance.now()-t)*.3:performance.now()-t;
      if(fetchedPackets.size===meta.frames.length){received=bytes.length;send('download',{bytes:received,stats})}
    }catch(e){
      if(gen!==generation||fatal)return;
      if(!ac.signal.aborted||ac.signal.reason==='timeout'){
        if(++netFailures>=2)rangeDisabled=true;
        else {rangeRetry=performance.now()+200;clearTimeout(netRetryTimer);netRetryTimer=setTimeout(()=>{if(gen===generation)pump()},210)}
      }
    }finally{clearTimeout(timer);if(gen===generation&&rangeJob===ac){rangeJob=null;pump()}}
  })()
}
function fullFill(){
  const gen=generation,ac=new AbortController();ac.full=true;rangeJob=ac;stats.fullFallbacks++;
  let idle=0;const max=setTimeout(()=>ac.abort(),120000),touch=()=>{clearTimeout(idle);idle=setTimeout(()=>ac.abort(),15000)};
  (async()=>{try{
    touch();const r=await fetch(meta.mediaURL,{mode:'same-origin',signal:ac.signal,cache:'force-cache',priority:'high'});
    if(!r.ok)throw Error('full fallback HTTP '+r.status);touch();
    received=0;const accept=b=>{if(received+b.length>bytes.length)throw Error('full fallback overflow');bytes.set(b,received);received+=b.length;touch();reportAvailability();incrementalPump()};
    if(r.body){const reader=r.body.getReader();try{while(true){const q=await reader.read();if(gen!==generation||fatal)return;if(q.done)break;accept(q.value)}}finally{reader.releaseLock()}}
    else {const b=new Uint8Array(await r.arrayBuffer());if(gen!==generation||fatal)return;accept(b)}
    if(received!==bytes.length)throw Error('full fallback truncated');send('download',{bytes:received,stats})
  }catch(e){if(gen===generation&&!fatal)fail(e)}
  finally{clearTimeout(max);clearTimeout(idle);if(gen===generation&&rangeJob===ac){rangeJob=null;pump()}}})()
}
async function flushSession(){
  if(sessionGroup<0)return;
  const gen=generation,g=sessionGroup,[a,b]=bounds(g);let alarm;
  stats.flushes++;
  try{await Promise.race([decoder.flush().then(()=>Promise.all(outputTasks)),new Promise((_,reject)=>{alarm=setTimeout(()=>reject(Error('decode group timeout')),2200)})])}finally{clearTimeout(alarm)}
  if(gen!==generation||fatal)return;
  if(sessionEnd===b&&desired.includes(g)){
    let complete=true;for(let i=a;i<b;i++){if(!delivered.has(i)){complete=false;break}}
    if(complete){decoded.add(g);retries.delete(g)}
    else {prefixDecoded.delete(g);const n=(retries.get(g)||0)+1;retries.set(g,n);if(n>1)throw Error('incomplete decoded group')}
  }
  if(!desired.includes(g))prefixDecoded.delete(g);sessionGroup=-1;sessionEnd=0;outputTasks=[]
}
function incrementalPump(){
  if(busy||!meta||!decoder||decoder.state!=='configured'||fatal)return;
  if(suspendRequested){
    suspendRequested=false;busy=true;const gen=generation;
    (async()=>{try{decoder.reset();await Promise.allSettled(outputTasks);if(gen!==generation||fatal)return;decoder.configure(config);sessionGroup=-1;sessionEnd=0;outputTasks=[];prefixDecoded.clear();decoded.clear();delivered.clear();stats.suspensions=(stats.suspensions||0)+1;send('group',{group:-1,stats})}
      catch(e){if(gen===generation)fail(e)}finally{if(gen===generation){busy=false;pump()}}})();return
  }
  if(!desired.length)return;
  if(pipeline!=='range'&&!ready(targetGroup))range(rangeWanted());
  const can=g=>!decoded.has(g)&&prefixEnd(g)>Math.max(sessionGroup===g?sessionEnd:bounds(g)[0],prefixDecoded.get(g)||0);
  let group=can(targetGroup)?targetGroup:undefined;
  // Do not repeatedly flush the current incomplete target just to speculate on neighbors.
  if(group===undefined&&sessionGroup===targetGroup&&!ready(targetGroup))return;
  if(group===undefined)group=desired.find(g=>can(g)&&ready(g));
  if(group===undefined&&sessionGroup>=0&&desired.includes(sessionGroup)&&can(sessionGroup))group=sessionGroup;
  if(group===undefined)group=desired.find(can);
  if(group===undefined)return;
  busy=true;const gen=generation,t=performance.now();
  (async()=>{try{
    if(sessionGroup!==group){
      await flushSession();if(gen!==generation||fatal||!desired.includes(group))return;
      sessionGroup=group;sessionEnd=bounds(group)[0]
    }
    const last=bounds(group)[1],end=prefixEnd(group);
    for(let i=sessionEnd;i<end;i++){
      const [offset,length,key]=meta.packets[i];
      decoder.decode(new EncodedVideoChunk({type:key?'key':'delta',timestamp:Math.round(i*1e6/meta.fps),duration:Math.round(1e6/meta.fps),data:bytes.subarray(offset,offset+length)}));stats.packetSubmits++
    }
    sessionEnd=end;prefixDecoded.set(group,end);
    if(end===last)await flushSession();
    else {stats.partialGroups=++partialCount}
    if(gen!==generation||fatal)return;
    stats.groups++;stats.decodeMs=stats.decodeMs?stats.decodeMs*.8+(performance.now()-t)*.2:performance.now()-t;send('group',{group,stats})
  }catch(e){if(gen===generation)fail(e)}
  finally{if(gen===generation){busy=false;pump()}}})()
}

// Invalidate outstanding async work on stop without consuming the caller's next id.
let lastInit=0;
self.onmessage=e=>{
  const m=e.data;if(!m||typeof m!=='object')return;
  if(m.type==='init'){
    if(Number.isSafeInteger(m.generation)&&m.generation>lastInit){
      lastInit=m.generation;
      init(m)
    }
    return
  }
  if(!generation||m.generation!==generation)return;
  if(m.type==='stop'){generation=0;abort();return}
  if(m.type==='release'){mediaHeld=false;releaseMedia?.();pump();return}
  if(m.type==='want'){
    if(!meta||!Array.isArray(m.groups))return;
    const max=Math.ceil(meta.frames.length/meta.gop);
    desired=[...new Set(m.groups)].filter(x=>Number.isInteger(x)&&x>=0&&x<max).slice(0,5);targetGroup=desired[0]??0;leadGroup=Number.isInteger(m.lead)?Math.max(0,Math.min(max-1,m.lead)):targetGroup;motionDirection=Math.sign(m.direction||0);
    if(pipeline==='range'){
      if(rangeJob&&!rangeJob.full&&!rangeJob.signal.aborted&&!ready(targetGroup)&&Math.abs(rangeJob.group-targetGroup)>(rangeJob.idle?1:2)){
        stats.rangeAborts++;rangeJob.abort()
      }
    }else if(rangeJob&&(balanced?(Math.abs(rangeJob.group-targetGroup)>5||motionDirection&&(rangeJob.group-targetGroup)*motionDirection<-2):Math.abs(rangeJob.group-targetGroup)>2)){stats.rangeAborts++;rangeJob.abort();rangeJob=null}
    for(const i of delivered)if(!desired.includes(Math.floor(i/meta.gop)))delivered.delete(i);
    for(const g of decoded)if(!desired.includes(g))decoded.delete(g);
    for(const g of partialDecoded)if(!desired.includes(g))partialDecoded.delete(g);
    for(const g of prefixDecoded.keys())if(!desired.includes(g))prefixDecoded.delete(g);
    for(const g of retries.keys())if(!desired.includes(g))retries.delete(g);
    if(!desired.length&&pipeline!=='control')suspendRequested=true;
    pump()
  }
};
