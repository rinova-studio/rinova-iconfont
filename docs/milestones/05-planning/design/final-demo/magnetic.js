// 首页磁印 · 离线独立运行。
;(() => {
 let feedback
 const reduced=matchMedia('(prefers-reduced-motion: reduce)')
 const clamp=n=>Math.min(1,Math.max(0,n))

 const range=(n,fn)=>Array.from({length:n},(_,i)=>fn(i)).join('')
 let art,frame,draw,start,previous,x,y,h,hover,tx,ty
 function glyphDots(){
   const dots=[]
   for(let j=0;j<24;j++) for(let i=0;i<24;i++){
     const u=i-11.5,v=j-11.5
     const solid=i<6 || (i>=8&&i<17&&(j<6||j>=11&&j<17)) ||
       (i>=19&&j<17) || (j>=19&&i>=8+1.2*(j-19)&&i<17+1.4*(j-19))
     if(solid) dots.push([u*8,v*8,Math.hypot(u,v)*8,i>=19&&j<17])
   }
   return dots
 }
 function assembly(svg){
   svg.innerHTML=plate().split('role="img">')[1].split('</svg>')[0]
   const [guides,caption,base,die,pins]=svg.querySelectorAll(':scope > g')
   svg.querySelector("#sheet").setAttribute("d","M144 -17H348V187H144Z")
   caption.children[1].textContent='R / 04'
   guides.lastElementChild.remove()
   pins.remove()
   const floor=base.firstElementChild
   floor.removeAttribute('y')
   base.before(floor)
   floor.setAttribute('stroke','currentColor')
   base.firstElementChild.removeAttribute('y')
   base.lastElementChild.setAttribute('transform','translate(0 -40)')
   die.removeAttribute('class')
   const [edge,lid,face]=die.children
   face.setAttribute('transform','translate(246 85) scale(.8)')
   face.innerHTML=range(5,()=>'<g/>')
   const parts=Array.from(face.children)
   const dots=glyphDots().map(([a,b,,light])=>{
     const k=a<-48?0:light?2:b<-40?1:b>48?4:3
     const node=document.createElementNS(svg.namespaceURI,'circle')
     node.setAttribute('r','3.42')
     node.setAttribute('cx',a);node.setAttribute('cy',b)
     if(light)node.setAttribute('opacity','.66')
     parts[k].append(node)
     return {node,a,b}
   })
   const corners=[[-102,-102],[102,-102],[102,102],[-102,102]]
   let angle=-Math.PI/4,speed=0,stage=0,from=0,last=0,rewind=0,active=false
   const ease=n=>{const v=clamp(n);return v*v*v*(10+v*(-15+6*v))}
   return (t,dt=0)=>{
     if(t<last){from=stage;rewind=.95*stage/4}
     last=t
     stage=t<rewind?from*(1-ease(t/rewind)):Math.min(4,t-rewind)
     // 平面绕竖轴旋转后作正交投影，俯视角固定，整圈字面始终朝上。
     const target=ease((stage-3.2)/.8)*(1-hover)
     speed+=(target-speed)*(1-Math.exp(-dt/(hover?240:580)))
     angle+=dt*speed*Math.PI/16000
     const yaw=angle+x*.085,c=Math.cos(yaw),s=Math.sin(yaw),pitch=.47+y*.035
     const place=(node,cx,cy,p)=>{
       node.setAttribute('opacity',p)
       node.setAttribute('transform',`matrix(${c} ${s*pitch} ${-s} ${c*pitch} ${cx-246*c+85*s} ${cy-pitch*(246*s+85*c)})`)
     }
     const bottom=ease(stage/1.25),mid=ease((stage-.38)/1.35),top=ease((stage-.82)/1.48)
     place(floor,246-54*(1-bottom),165+20*(1-bottom),bottom)
     place(base,246+72*(1-mid),125-15*(1-mid),mid)
     place(die,246-35*(1-top)+x*9,85-24*(1-top)+y*5,top)
     // 侧壁沿投影的垂直方向挤出，顶面遮住内侧。
     const dx=9*s/pitch,dy=9*c/pitch
     edge.setAttribute('d',corners.map(([u,v],i)=>{
       const [a,b]=corners[(i+1)%4]
       return `M${246+u} ${85+v}l${a-u} ${b-v}l${dx} ${dy}l${u-a} ${v-b}Z`
     }).join(''))
     edge.setAttribute('fill-rule','nonzero')
     parts.forEach((part,i)=>{
       const p=ease((stage-1.4-i*.32)/1.22)
       part.setAttribute('opacity',p)
       part.setAttribute('transform',`translate(${(1-p)*((i%2?48:-48)-32*s)} ${(p-1)*50*c})`)
     })
     if(h>.0005||active){
       active=h>.0005
       const px=(250*x+4-x*9),py=(130*y+45-y*5)/pitch
       const u=(px*c+py*s)/.8,v=(py*c-px*s)/.8
       for(const {node,a,b} of dots){
         const du=a-u,dv=b-v
         const push=h*ease((stage-2.9)/.86)*1.4*Math.exp(-(du*du+dv*dv)/1080)
         if(push>.0001)node.setAttribute('transform',`translate(${du*push} ${dv*push})`)
         else if(node.hasAttribute('transform'))node.removeAttribute('transform')
       }
     }
     return stage<4||speed>.0001||!hover
   }
 }
 function tick(now){
   const dt=Math.min(64,Math.max(0,now-previous))
   previous=now
   const f=1-Math.exp(-dt/105)
   x+=(tx-x)*f;y+=(ty-y)*f;h+=(hover-h)*f
   const t=(now-start)/1000
   const spinning=draw(t,dt)
   frame=spinning||t<1.7||Math.abs(x-tx)+Math.abs(y-ty)+Math.abs(h-hover)>.0005?requestAnimationFrame(tick):0
 }
 function wake(){
   if(!frame&&!reduced.matches){previous=performance.now();frame=requestAnimationFrame(tick)}
 }
 function replay(){
   if(reduced.matches){
     clearTimeout(feedback)
     art.style.outline='2px solid var(--accent)'
     feedback=setTimeout(()=>art.style.outline='',320)
     return
   }
   start=performance.now();wake()
 }
 function render(){
   if(!art)return
   cancelAnimationFrame(frame)
   frame=x=y=h=tx=ty=hover=0
   art.innerHTML='<svg viewBox="0 0 500 260" aria-hidden="true"></svg>'
   draw=assembly(art.firstElementChild)
   draw(reduced.matches?5:0)
   if(!reduced.matches)replay()
 }
 window.mountMagneticMark=()=>{
   const next=document.querySelector('.hero .art')
   if(next===art)return
   clearTimeout(feedback)
   cancelAnimationFrame(frame)
   if(art)art.onpointermove=art.onpointerenter=art.onpointerup=art.onpointerleave=art.onpointercancel=art.onclick=null
   draw=null;frame=0;art=next
   if(!art)return
   render()
   art.onpointermove=e=>{
     if(reduced.matches)return
     const m=art.firstElementChild.getScreenCTM().inverse()
     const pt=new DOMPoint(e.clientX,e.clientY).matrixTransform(m)
     tx=clamp(pt.x/500)*2-1;ty=clamp(pt.y/260)*2-1;hover=1;wake()
   }
   art.onpointerenter=e=>{if(e.pointerType!=='touch')art.onpointermove(e)}
   art.onpointerup=e=>{if(e.pointerType==='touch')art.onpointerleave()}
   art.onpointerleave=art.onpointercancel=()=>{tx=ty=hover=0;wake()}
   art.onclick=replay
 }
 reduced.onchange=render
})()
