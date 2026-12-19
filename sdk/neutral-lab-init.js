const canvas=document.querySelector('#preview');
window.previewPlayer=CinemaFlowPlayer.mount({canvas,track:CinemaFlowSegmentManifest.tracks.neutral,baseURL:'neutral-segments/',maxDecodedBytes:320*180*4*3,maxDecoded:3});
document.querySelector('#scrub').oninput=e=>previewPlayer.seek(+e.target.value/1000);
window.previewLoad=previewPlayer.load();
