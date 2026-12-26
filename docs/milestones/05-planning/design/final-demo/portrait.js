// 用户选择的图片只在当前页面解码。确认前不修改账号资料。
function portraitImage(initial,src){
 return src?`<img src="${esc(src)}" alt="">`:esc(initial)
}
async function choosePortrait(file){
 const origin=$('#pf-avatar')
 if(!file||!origin)return
 if(!['image/jpeg','image/png','image/webp'].includes(file.type))return say('请选择 PNG、JPEG 或 WebP 图片',{tone:'danger'})
 let image
 try{image=await createImageBitmap(file)}catch{return say('浏览器无法解码这张图片，请更换图片后重试',{tone:'danger'})}
 if(!origin.isConnected||modal.open){image.close();return}
 trigger=origin
 pop('裁剪头像',`<div class="cropPane"><canvas id="cropBoard" width="512" height="512" tabindex="0" aria-label="拖动画面或用方向键移动图片"></canvas>
 <div class="line"><canvas id="cropPreview" width="96" height="96" aria-label="圆形预览"></canvas><div class="grow">拖动定位，调整缩放<small>原图 ${image.width} × ${image.height} · ${file.size.toLocaleString('zh-CN')} 字节</small></div></div>
 <label class="slider">缩放<input id="cropZoom" type="range" min="1" max="4" value="1" step=".01"><output>1.00×</output></label>
 <small>裁剪为 512 × 512，自动压缩到 1 MB 以内。只在本机处理。</small></div>`,b('cropSave','确认裁剪','','primary'),true)
 const canvas=$('#cropBoard'),preview=$('#cropPreview'),slider=$('#cropZoom'),save=$('[data-do=cropSave]')
 let zoom=1,x=image.width/2,y=image.height/2,drag=null,alive=true
 const size=()=>Math.min(image.width,image.height)/zoom
 function draw(){
   const w=size()
   x=Math.min(image.width-w/2,Math.max(w/2,x));y=Math.min(image.height-w/2,Math.max(w/2,y))
   const ctx=canvas.getContext('2d')
   ctx.clearRect(0,0,512,512)
   ctx.imageSmoothingQuality='high'
   ctx.drawImage(image,x-w/2,y-w/2,w,w,0,0,512,512)
   const small=preview.getContext('2d')
   small.clearRect(0,0,96,96);small.drawImage(canvas,0,0,96,96)
   slider.nextElementSibling.textContent=zoom.toFixed(2)+'×'
 }
 slider.oninput=()=>{zoom=Number(slider.value);draw()}
 canvas.onpointerdown=e=>{
   if(!e.isPrimary)return
   canvas.setPointerCapture(e.pointerId);drag={x,y,left:e.clientX,top:e.clientY}
 }
 canvas.onpointermove=e=>{
   if(!drag||!canvas.hasPointerCapture(e.pointerId))return
   const scale=size()/canvas.getBoundingClientRect().width
   x=drag.x-(e.clientX-drag.left)*scale;y=drag.y-(e.clientY-drag.top)*scale;draw()
 }
 canvas.onlostpointercapture=()=>drag=null
 canvas.onkeydown=e=>{
   if(!e.key.startsWith('Arrow'))return
   e.preventDefault()
   x+=((e.key==='ArrowLeft')-(e.key==='ArrowRight'))*size()/50
   y+=((e.key==='ArrowUp')-(e.key==='ArrowDown'))*size()/50
   draw()
 }
 modal.addEventListener('close',()=>{alive=false;image.close()},{once:true})
 save.onclick=async e=>{
   e.stopPropagation();save.disabled=true;slider.disabled=true;canvas.inert=true
   try{
     for(const quality of [.92,.8,.65,.45]){
       const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/webp',quality))
       if(!alive||!modal.open||!canvas.isConnected)return
       if(!blob?.size||blob.size>1000000)continue
       const src=URL.createObjectURL(blob)
       platform.state.profile.avatar=src;platform.state.profile.bytes=blob.size
       platform.save();modal.close();render()
       say('头像已更新 · '+blob.size.toLocaleString('zh-CN')+' 字节',{tone:'ok'})
       return
     }
     fail('压缩后仍超过 1 MB 或无法编码，未保存。请调整裁剪或更换图片。')
   }catch{if(alive)fail('无法生成头像，请更换图片后重试')}
   finally{save.disabled=false;slider.disabled=false;canvas.inert=false}
 }
 draw()
}
document.getElementById('portraitFile').onchange=e=>{const f=e.target.files[0];e.target.value='';choosePortrait(f)}
