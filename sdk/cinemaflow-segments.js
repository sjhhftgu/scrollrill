/* CinemaFlow generic exact-original segment reader, v1. No DOM or site dependencies. */
(function(root,factory){
 const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.CinemaFlowSegments=api
})(globalThis,function(){
 'use strict';
 const table=new Uint32Array(256);
 for(let n=0;n<256;n++){let x=n;for(let j=0;j<8;j++)x=(x>>>1)^((x&1)?0xedb88320:0);table[n]=x>>>0}
 function crc32(bytes){let c=0xffffffff;for(let i=0;i<bytes.length;i++)c=table[(c^bytes[i])&255]^(c>>>8);return(c^0xffffffff)>>>0}
 const integer=(x,min,max)=>Number.isSafeInteger(x)&&x>=min&&x<=max;
 function open(track,poses,{maxBytes=3*1024*1024,maxFrame=512*1024}={}){
  if(!track||!Array.isArray(poses)||poses.length<2||poses.length>600||!poses.every((n,i)=>integer(n,1,Number.MAX_SAFE_INTEGER)&&(i===0||n>poses[i-1]))||!Array.isArray(track.poses)||track.poses.length!==poses.length||!track.poses.every((n,i)=>n===poses[i])||!Array.isArray(track.segments)||track.segments.length<1||track.segments.length>12)throw Error('segment manifest timeline');
  const segments=[],index=Array.from({length:poses.length},()=>[0,0]),ordered=[],seen=new Set();let total=0;
  for(const s of track.segments){
   if(!s||typeof s.file!=='string'||!/^[a-z0-9-]+-[a-f0-9]{24}\.bin$/.test(s.file)||typeof s.sha256!=='string'||!/^([a-f0-9]{64})$/.test(s.sha256)||!s.file.endsWith('-'+s.sha256.slice(0,24)+'.bin')||!integer(s.bytes,32,maxBytes)||!Array.isArray(s.entries)||!s.entries.length)throw Error('segment descriptor');
   const start=total;let length=0;
   for(const e of s.entries){
    if(!Array.isArray(e)||e.length!==3||!integer(e[0],0,poses.length-1)||seen.has(e[0])||!integer(e[1],32,maxFrame)||!integer(e[2],0,0xffffffff))throw Error('segment entry');
    seen.add(e[0]);index[e[0]]=[total,e[1]];ordered.push({i:e[0],offset:total,length:e[1],crc:e[2]});total+=e[1];length+=e[1];if(total>maxBytes)throw Error('segment memory limit')
   }
   if(length!==s.bytes)throw Error('segment descriptor length');
   segments.push({file:s.file,start,end:total,bytes:s.bytes,count:s.entries.length})
  }
  if(seen.size!==poses.length||!segments.length||!ordered.slice(0,segments[0].count).some(e=>e.i===0)||!ordered.slice(0,segments[0].count).some(e=>e.i===poses.length-1))throw Error('segment coverage');
  const state={data:new Uint8Array(total),index,ordered,segments,total,written:0,verified:0,coverage:0,committed:0,failed:false};
  function append(chunk){
   if(state.failed)throw Error('segment reader failed');
   const seg=segments[state.committed];
   if(!seg||!(chunk instanceof Uint8Array)||state.written+chunk.length>seg.end){state.failed=true;throw Error('segment overflow')}
   state.data.set(chunk,state.written);state.written+=chunk.length;
   while(state.coverage<ordered.length){
    const e=ordered[state.coverage],end=e.offset+e.length;
    if(end>state.written)break;
    if(crc32(state.data.subarray(e.offset,end))!==e.crc){state.failed=true;throw Error('segment checksum')}
    state.verified=end;state.coverage++
   }
  }
  function finish(){
   const s=segments[state.committed];if(state.failed||!s||state.written!==s.end||state.verified!==s.end){state.failed=true;throw Error('segment truncated')}
   state.committed++;return state.committed===segments.length
  }
  return {state,append,finish}
 }
 return Object.freeze({open,crc32})
});
