/* CinemaFlow viewport scroll adapter. No dependencies and no scroll interception. */
(function(root){
 'use strict';
 const clamp=p=>Math.max(0,Math.min(1,p));
 function mount({section,sticky,player,stickyTop=0}={}){
  if(typeof section?.getBoundingClientRect!=='function'||typeof sticky?.getBoundingClientRect!=='function'||
     typeof player?.seek!=='function'||!Number.isFinite(stickyTop))throw new TypeError('invalid CinemaFlow scroll options');
  let raf=null, closed=false, last=null, travel=null;
  const motion=root.matchMedia('(prefers-reduced-motion: reduce)');
  function update(){
   raf=null;
   if(closed)return;
   const box=section.getBoundingClientRect();
   // Refresh travel on resize or explicit refresh, not on every scroll.
   if(travel===null)travel=box.height-sticky.getBoundingClientRect().height;
   const p=motion.matches||!(travel>0)||!Number.isFinite(box.top)?0:clamp((stickyTop-box.top)/travel);
   if(p===last)return;
   last=p;player.seek(p);
  }
  function schedule(){if(!closed&&raf===null)raf=root.requestAnimationFrame(update);}
  function refresh(){if(closed)return;travel=null;schedule();}
  root.addEventListener('scroll',schedule,{passive:true});
  root.addEventListener('resize',refresh,{passive:true});
  if(motion.addEventListener)motion.addEventListener('change',refresh);else motion.addListener?.(refresh);
  const size=typeof root.ResizeObserver==='function'?new root.ResizeObserver(refresh):null;
  size?.observe(section);size?.observe(sticky);
  schedule();
  return Object.freeze({refresh,progress:()=>last,destroy(){
   if(closed)return;closed=true;
   if(raf!==null){root.cancelAnimationFrame(raf);raf=null;}
   size?.disconnect();
   root.removeEventListener('scroll',schedule);
   root.removeEventListener('resize',refresh);
   if(motion.removeEventListener)motion.removeEventListener('change',refresh);else motion.removeListener?.(refresh);
  }});
 }
 root.CinemaFlowScroll=Object.freeze({mount});
})(globalThis);
