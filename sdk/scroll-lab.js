'use strict';
let binding, player;
const canvas=document.querySelector('#animation'), mode=document.querySelector('#mode');
function stop(){binding?.destroy();player?.destroy();binding=player=null;}
function start(){
 stop(); mode.textContent='Загрузка…';
 try{
  const p=CinemaFlowHQ.mount({canvas,metaURL:'neutral-hq/neutral.json',mediaURL:'neutral-hq/neutral.mp4',
   workerURL:'cinemaflow-hq-worker.js',fallback:{track:CinemaFlowSegmentManifest.tracks.neutral,baseURL:'neutral-segments/'}});
  player=p;binding=CinemaFlowScroll.mount({section:document.querySelector('#timeline'),sticky:document.querySelector('#sticky'),player:p});
  p.load().then(ok=>{
   if(player!==p)return;
   const quality=p.stats().quality;
   mode.textContent=ok?quality==='hq'?'HQ':'Режим совместимости':'Не удалось загрузить анимацию';
   mode.dataset.quality=ok?quality:'error';
  });
 }catch{
  stop();mode.textContent='Не удалось загрузить анимацию'; mode.dataset.quality='error';
 }
}
addEventListener('pagehide',stop);
addEventListener('pageshow',e=>{if(e.persisted)start();});
start();
