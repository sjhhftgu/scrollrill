/* Pure timeline math for nonuniform real source poses. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.CinemaFlowTimeline=api})(globalThis,function(){
 'use strict';
 const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
 function nearest(f,n){let a=0,b=f.length-1;while(a<b){const m=(a+b)>>1;if(f[m]<n)a=m+1;else b=m}return a&&n-f[a-1]<=f[a]-n?a-1:a}
 function lead({poses,gop,progress,speed,horizon,maxGroups=4}){
  if(!Array.isArray(poses)||poses.length<2||!Number.isInteger(gop)||gop<1||!Number.isFinite(progress)||!Number.isFinite(speed)||!Number.isFinite(horizon)||horizon<0||!Number.isInteger(maxGroups)||maxGroups<0)throw Error('timeline input');
  const first=poses[0],span=poses.at(-1)-first,max=Math.ceil(poses.length/gop)-1;
  const current=Math.floor(nearest(poses,first+span*clamp(progress,0,1))/gop);
  const predicted=Math.floor(nearest(poses,first+span*clamp(progress+speed*horizon,0,1))/gop);
  return clamp(predicted,Math.max(0,current-maxGroups),Math.min(max,current+maxGroups))
 }
 return Object.freeze({nearest,lead})
});
