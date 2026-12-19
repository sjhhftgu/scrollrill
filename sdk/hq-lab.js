'use strict';
const canvas=document.querySelector('#hq'),range=document.querySelector('#progress'),status=document.querySelector('#status'),stats=document.querySelector('#stats');
let player=null,raf=0;
function refresh(){const s=player.stats();status.textContent=s.error?'Error: '+s.error:'Mode: '+s.quality+' | displayed: '+(s.displayed??'-')+' | target: '+(s.target??'-');stats.textContent=JSON.stringify(s,null,2);raf=setTimeout(refresh,200)}
function start(){clearTimeout(raf);player?.destroy();player=CinemaFlowHQ.mount({canvas,metaURL:'neutral-hq/neutral.json',mediaURL:'neutral-hq/neutral.mp4',workerURL:'cinemaflow-hq-worker.js',fallback:{track:CinemaFlowSegmentManifest.tracks.neutral,baseURL:'neutral-segments/'}});player.seek(Number(range.value));player.load();refresh()}
range.addEventListener('input',()=>player.seek(Number(range.value)));document.querySelector('#restart').addEventListener('click',start);
addEventListener('pagehide',()=>{clearTimeout(raf);player?.destroy()});addEventListener('pageshow',e=>{if(e.persisted)start()});start();