'use strict';
const $=s=>document.querySelector(s), all=s=>[...document.querySelectorAll(s)], clone=structuredClone;
const esc=v=>String(v??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;').replaceAll('>','&gt;');
const data=(a,i)=>`data-do="${a}" data-id="${esc(i)}"`;
const b=(a,label,icon='',cls='',id='',extra='')=>`<button class="${cls}" ${data(a,id)} ${extra}>${icon?glyph(icon,17):''}${label}</button>`;
const ib=(a,label,icon,id='',cls='')=>b(a,'',icon,'icon '+cls,id,`title="${esc(label)}" aria-label="${esc(label)}"`);
const opts=(id,items,value,label,cls='')=>`<select id="${id}" class="${cls}" aria-label="${label}">${items.map(t=>{let [k,l]=Array.isArray(t)?t:[t,t];return `<option value="${esc(k)}" ${k==value?'selected':''}>${esc(l)}</option>`}).join('')}</select>`;
const field=(id,label,v='',type='text',extra='')=>`<label>${label}<input id="${id}" type="${type}" value="${esc(v)}" ${extra}></label>`;
const strip=(action,labels,current)=>`<div class="strip">${labels.map((l,i)=>b(action,l,'',current===i?'on':'',i,`aria-pressed="${current===i}"`)).join('')}</div>`;
const val=id=>$('#'+id)?.value.trim()||'', currentTime=()=>new Date().toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit',hour12:false});
const pad=i=>String(i).padStart(2,'0'), unicode=o=>o.svgOnly?'SVG':'E'+o.code.toString(16).toUpperCase().padStart(3,'0');
const match=(o,t)=>[o.slug,o.name,o.tags,unicode(o)].join(' ').toLowerCase().includes(t.toLowerCase().replace(/^u\+/i,''));
const keys=Object.keys(names), pick=s=>s.split(' '), defaults={family:'iconfont',base:'iconfont',prefix:'icon-',dir:'fonts',file:'iconfont',formats:['woff2','woff','ttf']};
let uid=0;
const make=(key,idx=0,src='团队绘制')=>({id:++uid,key,slug:key,name:names[key],code:idx+1,group:['常用','导航','操作','其他'][Math.floor(idx/10)%4],tags:'',src,zoom:100,x:0,y:0,rotation:0,weight:1.75});
const libraries=[
 ['基础界面','core','产品导航、常用操作与状态反馈','2.4.0','home search bell user settings heart star bookmark mail calendar clock chat link flag compass dashboard menu rows tiles check plus close edit copy trash download upload refresh sliders lock shield eye folder layers pin image camera moon sun palette code key archive box book','tiles'],
 ['地图与出行','atlas','城市出行、地理位置与路径规划','1.6.2','pin map navigation compass route car plane mountain globe home flag search clock heart camera image sun moon star','navigation'],
 ['媒体播放器','sonic','音视频播放、内容创作与媒体控制','3.1.0','play music mic wave video camera image heart star search folder sliders upload download link','wave'],
 ['云端开发','cloud','开发环境、云资源与服务运行状态','1.8.0','cloud server database terminal code branch bolt box shield lock key pulse chart pie link globe upload download archive folder','box'],
 ['商城与支付','market','商品浏览、订单结算与会员权益','2.0.1','bag cart gift card wallet tag shop basket user heart search pin home star box','bag'],
 ['数据可视化','metrics','指标分析、报表与实时监控','1.2.0','chart pie trend pulse donut dashboard wave database calendar clock layers grid eye','pie'],
 ['旧版工具集','classic','旧应用维护用，仍可下载历史交付包','1.0.0','folder book archive grid key box link','archive']
];
function project([name,slug,desc,v,seq,symbol='layers'],id){
 const icons=seq?pick(seq).map((k,i)=>make(k,i)):[];
 const config=clone(defaults), groups=['常用','导航','操作','其他'];
 const versions=v?[{v,icons:clone(icons),config:clone(config),note:'统一笔画与视觉中心，补充常用操作。',date:'12 月 22 日',changes:icons.slice(-3).map(o=>'新增 · '+o.name)},{v:'0.9.0',icons:clone(icons.slice(0,-3)),config:clone(config),note:'首批图标交付',date:'11 月 18 日',changes:['首次发布']}]:[];
 return {id,name,slug,desc,symbol,icons,config,groups,versions,archived:id===6,seq:icons.length,threads:[]};
}
let projects=libraries.map(project), p=projects[0],basket=[],chosen=[],multi=false,focus=null,edit=null,dirty=false;
p.icons.push(make('rocket',p.seq++)); p.icons.at(-1).group='其他';
let view='home',q='',filter=0,list=false,group='',ver=0,sub=0,dim=false,size=32,theme=0,dark=false,offline=false,person='林乔',avatar='林',activeModels=['Rinova Studio'],tested={},model='Rinova Studio',effort='默认',pending=null;
let importing=[],target,saveAction,backup,ai=null;
const releaseAt=()=>p.versions[ver],published=()=>projects.filter(r=>r.versions.length),read=()=>view==='use'||view==='versions'||p.archived;
const snapshot=r=>JSON.stringify([r.icons,r.config]);
const changed=r=>r.versions.length?snapshot(r)!==snapshot(r.versions[0]):r.icons.length>0;
const notice=r=>r.archived?'已归档':!r.versions.length?'尚未发布':changed(r)?'有未发布修改':'已同步';

function say(t,options){platform.toast(t,options)}
function fail(t){const el=$('#error');if(!el)return say(t);el.textContent=t;el.focus()}
const modal=$('#modal');
let trigger;
function alignPanel(){
 if(!modal.open||modal.matches(':modal,.accountForm,.basketDrawer'))return
 const r=trigger?.getBoundingClientRect();
 if(!r||!trigger.isConnected||r.bottom<0||r.top>innerHeight){modal.close();return}
 if(modal.querySelector('.appearance'))modal.style.width=Math.min(248,r.right-8)+'px'
 const below=innerHeight-r.bottom-14,above=r.top-14;
 const up=!modal.querySelector('.appearance')&&below<modal.scrollHeight&&above>below;
 modal.style.maxHeight=Math.max(100,up?above:below)+'px';
 modal.style.left=Math.max(8,Math.min(r.right-modal.offsetWidth,innerWidth-modal.offsetWidth-8))+'px';
 modal.style.top=(up?r.top-modal.offsetHeight-6:r.bottom+6)+'px'
}
window.addEventListener('resize',alignPanel)
document.addEventListener('scroll',e=>{
 if(modal.open&&!modal.contains(e.target))alignPanel()
},true)
modal.addEventListener('close',()=>{
 if(modal.open)return
 trigger?.removeAttribute('aria-expanded')
 if(document.activeElement===document.body||modal.contains(document.activeElement))trigger?.focus({preventScroll:true})
 if(modal.querySelector('.toasts'))document.body.append(modal.querySelector('.toasts'))
 modal.replaceChildren()
})
function pop(title,body,foot='',blocking=false){
 if(!modal.open){
   modal.classList.remove('adminForm','accountForm')
   trigger=trigger?.isConnected?trigger:document.activeElement
   trigger?.setAttribute('aria-expanded','true')
 }
 const action=modal.contains(document.activeElement)?document.activeElement.dataset.do:null
 modal.classList.toggle('compact',['外观','批量操作','站点导航','添加图标'].includes(title))
 modal.removeAttribute('style')
 modal.setAttribute('aria-labelledby','dialogTitle')
 modal.innerHTML=`<header><h2 id="dialogTitle">${title}</h2>${ib('dismiss','关闭','close')}</header><section>${body}<div id="error" tabindex="-1" role="alert"></div></section>${foot?`<footer>${b('dismiss','取消')}${foot}</footer>`:''}`;
 if(!modal.open)blocking||title==='导入 SVG'?modal.showModal():modal.show()
 alignPanel()
 const target=action==='dark'?modal.querySelector('[data-do="dark"]'):action&&modal.querySelector('[data-do="'+action+'"][data-id="'+(theme)+'"]')
 ;(target||modal.querySelector('input:not([disabled]),textarea,section button')||modal.querySelector('button')).focus({preventScroll:true})
}
function confirmBox(title,msg,fn,label='确认',cls='danger'){
 saveAction=fn;pop(title,`<p>${msg}</p>`,b('confirm',label,'',cls))
}
function guard(fn){
 if(!dirty)return fn();
 pending=fn;
 pop('保留本次修改？','<p>离开后会丢失还没保存的改动。</p>'+b('discard','放弃修改并继续','','text-danger'),b('save','保存并继续','','primary'),true)
}
let draftContext
function go(next,r=p,i=0,o=null){
 if(next==='ai'&&view==='draft'){
   draftContext={p,q,filter,group,list,dim,size,focus,multi,chosen,scroll:$('.content').scrollTop,listOffset}
 }
 if(view==='ai'&&next!=='ai'){
   const saved=draftContext
   draftContext=null
   if(next==='draft'&&saved?.p===r){
     modal.close()
     view='draft'
     ;({q,filter,group,list,dim,size,focus,multi,chosen,listOffset}=saved)
     edit=focus?clone(focus):null
     render()
     $('.content').scrollTop=saved.scroll
     $('.actions [data-do="ai"]')?.focus({preventScroll:true})
     return
   }
 }

 if(next==='ai'&&ai){ai.multi=false;ai.selected=ai.choices.length?[ai.idx]:[]}
 modal.close();view=next;p=r;ver=i;sub=filter=0;q=group='';focus=edit=null;multi=dirty=false;chosen=[];dim=false;
 if(o)inspect(o,false);render();$('.content').scrollTop=0
}
// 内联选定的 assets/rinova-b-matrix.svg，继承当前工作区配色。
const brand=`<button class="brand" aria-label="Rinova Iconfont" data-do="home"><svg xmlns="http://www.w3.org/2000/svg" class="plate-b" width="128" height="48" viewBox="0 0 128 48" role="img" aria-label="Rinova Iconfont">
<title>Rinova Iconfont</title>
<style>
.plate-b{color:var(--ink,#171c26)}
.plate-b .mark{fill:var(--accent,#33599a)}
.plate-b .caption{stroke:var(--muted,#394960)}
@media(prefers-color-scheme:dark){
.plate-b{color:var(--ink,#eef2f8)}
.plate-b .mark{fill:var(--accent,#91b6f4)}
.plate-b .caption{stroke:var(--muted,#c0ccdc)}}
</style>
<path class="mark" d="M2.75 0.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM5.75 0.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM8.75 0.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM11.75 0.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM14.75 0.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM17.75 0.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM20.75 0.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM2.75 3.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM5.75 3.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM8.75 3.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM11.75 3.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM14.75 3.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM17.75 3.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM20.75 3.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM23.75 3.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM2.75 6.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM5.75 6.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM20.75 6.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM23.75 6.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM2.75 9.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM5.75 9.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM20.75 9.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM23.75 9.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM2.75 12.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM5.75 12.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM20.75 12.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM23.75 12.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM2.75 15.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM5.75 15.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM8.75 15.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM11.75 15.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM14.75 15.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM17.75 15.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM20.75 15.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM23.75 15.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM2.75 18.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM5.75 18.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM8.75 18.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM11.75 18.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM14.75 18.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM17.75 18.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM20.75 18.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM2.75 21.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM5.75 21.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM14.75 21.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM17.75 21.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM2.75 24.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM5.75 24.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM17.75 24.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM20.75 24.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM2.75 27.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM5.75 27.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM17.75 27.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM20.75 27.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM23.75 27.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM2.75 30.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM5.75 30.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM20.75 30.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM23.75 30.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63Z"/>
<path fill="currentColor" d="M30.75 9.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM33.75 9.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM30.75 12.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM33.75 12.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM30.75 15.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM33.75 15.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM30.75 18.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM33.75 18.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM30.75 21.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM33.75 21.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM30.75 24.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM33.75 24.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM30.75 27.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM33.75 27.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM30.75 30.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM33.75 30.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM41.75 9.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM47.75 9.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM50.75 9.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM53.75 9.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM41.75 12.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM44.75 12.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM47.75 12.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM50.75 12.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM53.75 12.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM56.75 12.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM41.75 15.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM44.75 15.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM53.75 15.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM56.75 15.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM41.75 18.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM44.75 18.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM53.75 18.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM56.75 18.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM41.75 21.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM44.75 21.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM53.75 21.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM56.75 21.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM41.75 24.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM44.75 24.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM53.75 24.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM56.75 24.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM41.75 27.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM44.75 27.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM53.75 27.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM56.75 27.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM41.75 30.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM44.75 30.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM53.75 30.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM56.75 30.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM67.75 9.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM70.75 9.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM73.75 9.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM76.75 9.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM64.75 12.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM67.75 12.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM70.75 12.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM73.75 12.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM76.75 12.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM79.75 12.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM64.75 15.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM67.75 15.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM76.75 15.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM79.75 15.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM64.75 18.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM67.75 18.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM76.75 18.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM79.75 18.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM64.75 21.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM67.75 21.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM76.75 21.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM79.75 21.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM64.75 24.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM67.75 24.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM76.75 24.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM79.75 24.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM64.75 27.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM67.75 27.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM70.75 27.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM73.75 27.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM76.75 27.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM79.75 27.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM67.75 30.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM70.75 30.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM73.75 30.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM76.75 30.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM86.75 9.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM89.75 9.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM100.75 9.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM103.75 9.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM87.75 12.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM90.75 12.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM99.75 12.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM102.75 12.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM88.75 15.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM91.75 15.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM98.75 15.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM101.75 15.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM89.75 18.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM92.75 18.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM97.75 18.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM100.75 18.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM90.75 21.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM93.75 21.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM96.75 21.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM99.75 21.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM92.25 24.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM95.25 24.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM98.25 24.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM93.75 27.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM96.75 27.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM93.75 30.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM96.75 30.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM113.75 9.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM116.75 9.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM119.75 9.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM122.75 9.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM113.75 12.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM116.75 12.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM119.75 12.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM122.75 12.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM125.75 12.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM122.75 15.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM125.75 15.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM113.75 18.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM116.75 18.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM119.75 18.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM122.75 18.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM125.75 18.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM110.75 21.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM113.75 21.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM116.75 21.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM119.75 21.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM122.75 21.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM125.75 21.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM110.75 24.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM113.75 24.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM122.75 24.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM125.75 24.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM110.75 27.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM113.75 27.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM116.75 27.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM119.75 27.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM122.75 27.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM125.75 27.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM113.75 30.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM116.75 30.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM119.75 30.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM122.75 30.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM125.75 30.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM30.75 0.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM30.75 3.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM33.75 0.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63ZM33.75 3.12h1.5q.63 0 .63 .63v1.5q0 .63-.63 .63h-1.5q-.63 0-.63-.63v-1.5q0-.63 .63-.63Z"/>
<path class="mark" d="M2 41h4v4H2zM9.5 41h4v4h-4zM17 41h4v4h-4z"/>
<path class="mark" opacity=".38" d="M24.5 41h4v4h-4zM32 41h4v4h-4z"/>
<path class="caption" fill="none" stroke-width="1.85" d="M44 38v10
M55 39h-4q-2 0-2 2v4q0 2 2 2h4
M61 39h3q2 0 2 2v4q0 2-2 2h-3q-2 0-2-2v-4q0-2 2-2Z
M71 48V39h1l6 8h.5v-9
M83 48V39h7M83 43h6
M96 39h3q2 0 2 2v4q0 2-2 2h-3q-2 0-2-2v-4q0-2 2-2Z
M106 48V39h1l6 8h.5v-9
M118 39h9M122.5 39v9"/>
</svg></button>`;
function mast(){
 const nav=`<nav>${[['home','图标广场'],['projects','项目管理'],['admin','平台管理']].map(([a,l])=>b(a,l,'',a===(['home','use'].includes(view)?'home':view==='admin'?'admin':view==='profile'?'':'projects')?'active':'')).join('')}</nav>`;
 return `<header class="mast">${brand}${nav}<div class="grow"></div>${b('basket',`<span class="desktop">图标篮</span><b class="count">${basket.length}</b>`,'basket','plain','','aria-label="图标篮"')}${ib('look','外观','half')}${b('profile',`<span class="avatar ${document.body.classList.contains('hasPortrait')?'pf-img':''}">${portraitImage(avatar,document.body.classList.contains('hasPortrait')&&platform.state.profile.avatar)}</span><span class="desktop">${esc(person)}</span>`,'','plain account','','aria-label="个人中心"')}${ib('menu','站点导航','menu','','mobile')}</header>${offline?'<div class="warn">离线模式 · 可使用本地与已同步图库 '+b('online','重新连接')+'</div>':''}`;
}
function search(hint='搜索名称、标识、Unicode'){
 return `<div class="search">${glyph('search',19)}<input id="query" type="search" autocomplete="off" aria-label="搜索" placeholder="${hint}" value="${esc(q)}"><kbd>/</kbd></div>`
}
function home(){
 const rows=published(),total=rows.reduce((n,r)=>n+r.versions[0].icons.length,0);
 return `<div class="hero"><div class="wrap heroInner"><section><div class="eyebrow">RINOVA &nbsp; / &nbsp; ICON LIBRARY</div><h1>图标广场<span>.</span></h1>
 ${search('搜索项目、图标、英文标识或 Unicode')}
 <div class="facts"><span><b>${rows.length}</b> 个已发布项目</span><span><b>${total}</b> 枚图标</span><span>SVG · WOFF2 · WOFF · TTF</span></div></section>
 <button class="art" aria-label="磁印，移入减速并拨动字面，点按重新拼装"></button></div></div>
 <div class="wrap" id="results">${projectRows(false)}</div>`
}
const blank=(title,cta='清除筛选',a='clear')=>`<div class="blank">${glyph('search',32)}<h3>${title}</h3>${b(a,cta)}</div>`;
function projectRows(manage){
 const rows=(manage?projects:published()).filter(r=>filter===0||r.archived===(filter===2)).map(r=>{
  const items=manage?r.icons:r.versions[0].icons,hits=q?items.filter(o=>match(o,q)):[];
  if(q&&!hits.length&&![r.name,r.slug,r.desc].join(' ').toLowerCase().includes(q.toLowerCase()))return '';
  const v=r.versions[0]?.v;
  return `<article class="project ${manage?'manage':''}" style="--tone:var(--c${r.id%6})">
  <div class="line"><span class="symbol">${glyph(r.symbol,23)}</span><div class="grow"><h3><button class="cover" ${data(manage?'draft':'use',r.id)}>${esc(r.name)}</button></h3><small class="mono">${esc(r.slug)}</small></div>${manage?`<span class="tag">${notice(r)}</span>`:`<small class="mono">${r.archived?'归档 · ':''}v${v}</small>`}</div>
  <p>${hits.length?'匹配 '+hits.length+' 枚图标':esc(r.desc||'暂无说明')}</p>
  <div class="proof">${(hits.length?hits:items).slice(0,manage?5:6).map(o=>`<button ${data(manage?'inspectDraft':'inspectUse',r.id+'-'+o.id)} aria-label="检视${esc(o.name)}" title="${esc(o.name)} · ${esc(o.slug)}">${glyph(o,27)}</button>`).join('')||'等待添加图标'}</div>
  <footer>${items.length} 枚图标 ${manage&&v?' · v'+v:''}<span class="grow"></span>${manage?ib('settings','设置','settings',r.id)+ib('projectMenu','更多','more',r.id):b('zip','ZIP','download','plain',r.id)}</footer></article>`
 }).filter(Boolean);
 return `<div class="filterbar">${manage?search('搜索项目或图标'):`<h2>${q?'搜索结果':'已发布图标库'} <small>${pad(rows.length)}</small></h2>`}<div class="grow"></div>${strip('filter',['全部','使用中','已归档'],filter)}${manage?'':`<div class="layoutSwitch">${ib('tiles','平铺','tiles','',!list?'on':'')}${ib('rows','列表','rows','',list?'on':'')}</div>`}</div>
 ${rows.length?`<div class="wall ${list||manage?'listed':''}">${rows.join('')}</div>`:blank('没有匹配的项目或图标')}`
}
function heading(title,buttons=''){return `<div class="heading"><h1>${title}</h1><div class="line">${buttons}</div></div>`}
function workhead(){
 const use=view==='use',locked=p.archived;
 return `<div class="workhead"><div class="line">
 ${view==='ai'?'':ib(use?'home':'projects','返回','back')}${b('switch',esc(p.name)+glyph('chevron-down',15),'','switch')}
 ${use?versionPicker('version',p,ver):`<span class="tag">${notice(p)}</span>`}</div>
 ${use?'':`<nav>${[['draft','图标草稿'],['versions','版本管理'],['settings','项目设置']].map(([k,l])=>b(k,l,'',view===k?'active':'',p.id)).join('')}</nav>`}
 <div class="line actions">${use?b('draft','管理项目','edit','plain',p.id)+b('guide','接入指南','book')+b('zip','下载 ZIP','download','primary',p.id):locked?b('archive','解除归档'):view==='ai'?'<strong>AI 创作</strong>'+b('draft','返回草稿','back','',p.id):b('ai','AI 创作','sparkle','aiAccent')+b('add','添加图标','plus')+b('publish','发布版本','upload','primary')}</div></div>`
}
function versionPicker(id,r,v,draft=false){return opts(id,[...(draft?[[ -1,'当前草稿']]:[]),...r.versions.map(({v},i)=>[i,'v'+v+(i?'':' · 最新')])],v,'版本')}
function items(){

 return view==='use'?releaseAt().icons:p.icons
}
const exists=o=>p.icons.some(i=>i.slug===o.slug);
const visible=()=>items().filter(o=>(!group||o.group===group)&&match(o,q));

function rail(){
 const rows=items(), groups=view==='use'?[...new Set(rows.map(o=>o.group))]:p.groups;
 const item=(g,l,n)=>b('group',esc(l)+`<small>${n}</small>`,g?'folder':'tiles',group===g?'on':'',g);
 return `<aside class="rail"><h4>图标分组 ${!read()?ib('newgroup','新建分组','plus'):''}</h4>${item('','全部图标',rows.length)}${groups.map(g=>item(g,g,rows.filter(o=>o.group===g).length)).join('')}</aside>`
}
function grid(){
 const a=visible();
 return `<div class="grid ${dim?'ink':''}" style="--cell:${size+79}px">${a.map(o=>{
 const selected=chosen.includes(o),already=false;
 return `<div class="cell ${selected?'picked':''} ${o===focus?'current':''} ${multi?'selecting':''}" data-key="${o.id}">
 <button class="tile" ${already?'disabled':''} ${data('tile',o.id)} aria-pressed="${selected||o===focus}" title="${esc(o.name)} · ${esc(o.slug)}">${already?'<small class="badge">已加入</small>':o.svgOnly?'<small class="badge">SVG</small>':''}${glyph(o,size)}<span>${esc(o.name)}</span>${view==='library'?`<small>${esc(o.src)}</small>`:''}</button>
 ${multi&&!already?`<button class="check" ${data('pick',o.id)} role="checkbox" aria-checked="${selected}" aria-label="选择 ${esc(o.name)}">${glyph('check',12)}</button>`:''}
 ${multi?'':`<div class="quick">${ib('quickCopy',view==='use'?'复制类名':'复制 SVG','copy',o.id)+ib('quickBasket','加入图标篮','basket',o.id)}</div>`}</div>`
 }).join('')||(!a.length&&!items().length&&view==='draft'&&!read()?blank('从第一枚图标开始','添加图标','add'):blank('没有符合条件的图标'))}</div>`
}
function work(){

 return `<div class="workspace">${rail()}<section class="collection">
 <div class="tools">${search()}<span class="grow"></span>${opts('size',[24,32,40,48].map(i=>[i,i+' px']),size,'预览尺寸')}${ib('dim','切换预览底色',dim?'sun':'moon','',dim?'on':'')}${b('multi',multi?'退出多选':'多选','layers',multi?'on':'')}${multi?b('all',visible().length&&visible().every(o=>chosen.includes(o))?'取消全选':'全选'):''}</div>
 <div id="results">${grid()}</div></section>${focus&&!multi?inspector():''}</div>`
}
function dock(){
 const action=(key,label,icon,cls='')=>b(key,`<span>${label}</span>`,icon,'dockAction '+cls,'',`aria-label="${label}" title="${label}"`)
 const actions=
   (read()?'':action('move','移入分组','folder'))+action('toBasket','加入图标篮','basket','primary')+
   action('batch','更多操作','more')+(read()?'':ib('delete','批量删除','trash','','text-danger'))
 return `<div class="dock" role="group" aria-label="批量操作">${b('chosen','已选 '+chosen.length,'layers','plain')}${actions}${ib('unpick','退出多选','close')}</div>`

}

let listOffset=0
function inspect(o,draw=true){if(!focus&&$('.content'))listOffset=$('.content').scrollTop;focus=o;edit=clone(o);dirty=false;if(draw){render();if(innerWidth<=960){$('.content').scrollTop=0;$('.inspector [data-do="exit"]')?.focus({preventScroll:true})}}}
const scales=[['zoom','缩放',55,135,1,100],['x','水平',-5,5,.25,0],['y','垂直',-5,5,.25,0],['rotation','旋转',0,270,90,0],['weight','笔画',.75,3.5,.25,1.75]];
function sliders(o){
 return scales.map(([key,l,min,max,step,d])=>`<label class="slider">${l}<input type="range" data-axis="${key}" min="${min}" max="${max}" step="${step}" value="${o[key]??d}"><output>${o[key]??d}</output></label>`).join('')
}
const proofs=o=>`<div class="sizes">${[16,20,24,32,48].map(i=>`<span>${glyph(o,i)}<small>${i}</small></span>`).join('')}</div>`;
const snippet=(o,c)=>`<i class="${c.base} ${c.prefix}${o.slug}" aria-hidden="true"></i>`;
function inspector(){
 const o=edit,rows=visible(),idx=rows.indexOf(focus);
 const step=(key,title,off)=>b(key,'','chevron-right','inspectStep','',`title="${title}" aria-label="${title}" ${off?'disabled':''}`);
 const html=!o.svgOnly&&view==='use';
 return `<aside class="inspector" aria-labelledby="inspectorName"><header><strong id="inspectorName" aria-live="polite" aria-atomic="true">${esc(o.name)}</strong>${step('prev','上一个图标',idx<=0)+step('next','下一个图标',idx<0||idx===rows.length-1)+ib('exit','关闭检视','close')}</header>
 <div class="inset"><div class="stage ${dim?'ink':''}" id="preview">${glyph(o,116)}</div><div id="sizes">${proofs(o)}</div>
 <div class="between"><code>${unicode(o)}</code></div><p class="mono">${esc(o.slug)} · ${esc(o.src)}</p>
 ${read()?`<p>${esc(o.tags)}</p>${html?`<pre>${esc(snippet(o,releaseAt().config))}</pre>`:''}<div class="inspectActions">${html?b('html','复制 HTML','copy','primary'):''}
 ${b('svg','复制 SVG','copy')+b('download','下载 SVG','download')+b('toBasket','加入图标篮','basket')}</div><h4>组件预览</h4><div class="sample">${glyph(o,18)} ${esc(o.name)} <span class="grow"></span>${glyph('chevron-right',16)}</div>`:
 `${b('adjust','AI 调整','sparkle','aiAccent full')}
 <div class="between"><h4>光学调整</h4>${b('reset','重置','undo','plain')}</div>${sliders(o)}
 <div id="editForm">${field('name','图标名称',o.name)+field('slug','英文标识',o.slug)+field('tags','关键词',o.tags)}<label>分组${opts('eg',p.groups,o.group,'分组')}</label><label class="line"><input type="checkbox" id="svgOnly" ${o.svgOnly?'checked':''}>仅导出 SVG</label></div>
 <div class="inspectActions">${b('delete','删除图标','trash','text-danger')+b('replace','替换 SVG','upload')}</div>`}</div>
 ${read()?'':`<footer class="inspectActions">${b('cancelEdit','还原')+b('save',dirty?'保存修改':'已保存','check','primary','',dirty?'':'disabled')}</footer>`}</aside>`
}
const unique=(s,r=p)=>{let i=1,v=s;while(r.icons.some(o=>o.slug===v))v=s+'-'+(++i);return v};
const valid=s=>/^[a-z][a-z0-9-]*$/.test(s);
function save(){
 if(edit){
 if(!edit.name||!valid(edit.slug)||p.icons.some(o=>o!==focus&&o.slug===edit.slug))return say('请填名称并使用不重复的英文标识，以小写字母开头');
 Object.assign(focus,edit);
 }else if(sub===0){
 if(!val('name'))return say('项目名称不能为空');
 p.name=val('name');p.desc=val('desc')
 }else{
 const config=readConfig();if(!config.formats.length||Object.values(config).slice(0,5).some(v=>!/^[\w-]+$/.test(v)))return say('检查字体字段并至少保留一种格式');
 p.config=config;
 }
 dirty=false;say('已保存到草稿');render();return true
}
function fresh(o=null){
 const s={title:o?o.name:'新创作',existing:o,choices:[],idx:0,count:1,selected:[],multi:false,manual:false,text:'',region:'',job:null,problem:'',compare:null};
 if(o){s.choices.push(candidate(o,'当前草稿','原始图标'));s.selected=[0]}
 p.threads.unshift(s);ai=s;return s
}
const candidate=(o,prompt,note)=>({history:[{o:clone(o),prompt,note,parent:null}],pos:0,redo:[],draft:'',proposal:null});
const active=()=>ai.choices[ai.idx],rev=()=>active()?.history[active().pos],letter=i=>String.fromCharCode(65+i);
function derive(text,base,i,session=ai){
 let key=Object.keys(names).find(k=>text.toLowerCase().includes(k)||text.includes(names[k]));
 if(/飞机|飞行/.test(text))key='plane';
 if(/火箭/.test(text))key='rocket';
 if(/心形|爱心/.test(text))key='heart';
 if(/收藏|星星/.test(text))key='star';
 if(/云朵|云端/.test(text))key='cloud';
 if(/铃铛/.test(text))key='bell';
 if(/房子|房屋/.test(text))key='home';
 const o=base?clone(base):make(key||'rocket',0,'AI 创作');
 let note=[];
 if(!base){o.weight=[1.75,2.25,1.35,1.85][i];o.edge=i%2?'miter':'round';o.zoom=[95,88,98,82][i];o.slug=unique(o.slug+'-ai'+(i?'-'+(i+1):''));note.push(key?['圆角轮廓，按 24 px 对齐','加重结构，留出更多边距','细线风格，放大图形占比','收紧外框，保留方形端点'][i]:'用火箭样张模拟未收录的主题')}
 if(!base&&o.key==='rocket'&&i){
  o.custom=['','<path d="M12 2Q5 7 8 17h8Q19 7 12 2ZM7 12l-4 4v4l5-3m9-5 4 4v4l-5-3M10 21h4M14 10a2 2 0 1 1-4 0 2 2 0 1 1 4 0"/>','<path d="M7 14Q11 4 21 3q0 10-11 14zM8 12l-6 1 4-5h5m1 9-1 5 5-4v-5M6 16l-4 4m6-2-3 3M12 6l6 6"/>','<path d="M12 2 6 11v8h12v-8zM9 15v7m6-7v7M12 9v2M2 15h2m16 0h2"/>'][i]
 }
 if(/粗|厚|重一/.test(text)){o.weight=Math.min(3.5,o.weight+.5);note.push('加粗笔画')}
 if(/细|轻一/.test(text)){o.weight=Math.max(.75,o.weight-.5);note.push('减细笔画')}
 if(/圆/.test(text)){o.edge='round';note.push('圆角端点')}
 if(/方|直角|硬朗/.test(text)){o.edge='miter';note.push('方形端点')}
 if(/缩小|小一|留白/.test(text)){o.zoom=Math.max(55,o.zoom-10);note.push('增加留白')}
 if(/放大|大一/.test(text)){o.zoom=Math.min(130,o.zoom+8);note.push('放大轮廓')}
 if(/旋转/.test(text)){o.rotation=(o.rotation+90)%360;note.push('旋转 90`')}
 if(/翻转|镜像/.test(text)){o.mirror=!o.mirror;note.push('水平翻转')}
 for(const [word,k,n] of [['上移','y',-1],['下移','y',1],['左移','x',-1],['右移','x',1]])if(text.includes(word)){o[k]=Math.max(-5,Math.min(5,o[k]+n));note.push(word)}
 if(/去掉|移除|简化/.test(text)){o.detail='';o.weight=1.5;note.push('清除附加笔画，统一为 1.5')}
 else if(session.region||/加.*(星|点|线)/.test(text)){
 const [x,y]=(session.region||'18,6').split(',').map(Number);
 o.detail=`<path d="M${x-2} ${y}h4m-2-2v4"/>`;note.push('在选区中心增加标记')
 }
 if(!note.length||base&&JSON.stringify(o)===JSON.stringify(base)){o.zoom=o.zoom>85?o.zoom-7:o.zoom+7;note.push('演示模式下调整留白供对照')}
 return {o,note:note.join('，')+'。',prompt:text}
}
function askAboutIcon(text,c){
 const v=rev(),o=v.o;
 const label=letter(ai.idx)+' · V'+(c.pos+1);
 const weight=(o.weight*o.zoom/150).toFixed(2);
 let answer=label+' 的笔画为 '+o.weight+'，缩放 '+o.zoom+'%。在 16 px 下约为 '+weight+' px。';
 if(/哪个|候选|比较|区别/.test(text)&&ai.choices.length>1){
  answer=ai.choices.map((a,i)=>letter(i)+' 的笔画 '+a.history[a.pos].o.weight).join('，')+'。小尺寸优先试较粗的一枚，再检查内部留白。'
 }else if(/刚才|上.*版|改了/.test(text)){
  answer=label+' '+v.note+(v.parent!==null?' 可在 V'+(v.parent+1)+' 旁点「对比」查看差异。':' 这是初稿。')
 }else answer+=Number(weight)<1.2?' 试试加粗一点，避免细线在小尺寸下消失。':' 建议保持笔画，缩小一点为边缘留白。';
 (c.questions??=[]).push({after:c.history.length-1,text,answer});
 c.draft='';ai.chat=true;render();scrollTalk()
}
function send(text){
 if(ai.job||active()?.proposal)return;if(!text){$('#prompt').focus();return say('先描述你想画的图标或修改细节')}
 if(ai.manual)return say('先保留手调副本，或取消本次手调');
 if(!offline&&active()&&/为什么|哪个|建议|比较|适合|区别|多粗|改了|怎么|多少/.test(text))return askAboutIcon(text,active());
 if(!platform.state.ai.enabled||!activeModels.includes(model))return say('请先在平台管理启用模型');
 ai.chat=false;ai.manual=false;ai.compare=null;const s=ai,c=active(),job=s.job={text,step:0},base=rev()?.o;
 s.problem='';s.text='';if(c)c.draft='';else s.title=text.slice(0,18);
 render();scrollTalk();
 const update=()=>{if(ai===s&&view==='ai'){render();scrollTalk()}};
 function tick(){
 if(s.job!==job)return;
 if(offline||text==='模拟失败'){s.job=null;s.problem=text;update();return}
 job.step++;
 if(job.step>1){
 if(c){c.proposal=derive(text,base,0,s);s.job=null}
 else{const v=derive(text,null,s.choices.length,s);s.choices.push(candidate(v.o,text,v.note));s.selected=[0];if(s.choices.length>=s.count)s.job=null}
 }
 update();if(s.job)setTimeout(tick,620)
 }
 setTimeout(tick,500)
}
function commitRev(v){
 const c=active();c.history.push({...v,parent:c.pos});c.pos=c.history.length-1;c.redo=[];c.proposal=ai.compare=null;ai.manual=false;ai.region='';render();scrollTalk()
}
function showCreation(){
 go('ai')
 scrollTalk()
 $('#main').focus({preventScroll:true})
}
function scrollTalk(){
 const log=$('.studio .messages')
 if(view==='ai'&&log)log.scrollTop=log.scrollHeight
}
function studio(){
 const s=ai,c=active(),v=rev(),proposal=c?.proposal,alt=proposal||c?.history[s.compare],busy=!!s.job;
 const o=s.manual?s.temp:v?.o;
 const suggestions=c?['线条细一点','加粗并缩小','适合 16 px 吗？']:['画一枚线性火箭','圆角指南针','云端加星标'];
 return `<div class="studio ${s.chat?'chatting':''}"><div class="mobile chatNav">${b('canvasTab','画布','grid',s.chat?'':'on')+b('talkTab','对话记录','chat',s.chat?'on':'')+ib('history','会话历史','history')+ib('fresh','新创作','plus')}</div><section class="talk"><header>${glyph('sparkle',20)}<h2>${s.existing?'AI 调整':'创作对话'}</h2><span class="grow"></span>${ib('history','会话历史','history')+ib('fresh','新创作','plus')}</header>
 <div class="messages ${c||busy?'has-content':''}" tabindex="0" aria-label="对话历史">
 ${!c&&!busy?`<h2>想画一枚什么图标？</h2><p>描述主体和风格，可以同时生成不同方案。选中一枚，接着聊细节。</p><small>本地模拟 · 支持火箭、房屋、通知等样张。刷新会清空会话。</small>`:''}
 ${c?c.history.map((r,i)=>`<div class="mine">${esc(r.prompt)}</div><p>${esc(r.note)}</p><div class="revision ${i===c.pos?'on':''}">${glyph(r.o,26)}<div>${letter(s.idx)} · V${i+1}<small>${i?'基于 V'+(r.parent+1):'初稿'}</small></div><span class="grow"></span>${i===c.pos?'当前':!busy&&!proposal?b('compare','对比','','plain',i)+b('restore','续改','','plain',i):''}</div>${(c.questions||[]).filter(q=>q.after===i).map(q=>`<div class="mine">${esc(q.text)}</div><p>${esc(q.answer)}</p>`).join('')}`).join(''):''}
 ${busy?`<div class="mine">${esc(s.job.text)}</div><div role="status" class="thinking">${s.job.step?'检查笔画与边界…':'分析轮廓…'} ${!c||s.count>1?s.choices.length+' / '+s.count:''}</div>`:''}
 ${proposal?`<div class="mine">${esc(proposal.prompt)}</div><p>${esc(proposal.note)} 请对照画布确认。</p>`:''}
 ${s.problem?`<p role="alert">生成中断。已保留输入和合格结果。</p>${b('retry','重新尝试','refresh')}`:''}</div>
 <div class="compose">${c&&!s.chat&&!busy?`<div class="mobile summary">${esc(proposal?.note||v.note)}</div>`:''}${s.problem?b('retry','连接失败 · 重新尝试','refresh','mobile'):''}${!busy&&!proposal?`<div class="hints">${suggestions.map(m=>b('hint',m,'','',m)).join('')}</div>`:''}
 ${s.region?b('regionOff','选区中心 '+s.region,'close','plain'):''}
 <div class="writer">${busy?'<small class="mobile" role="status">正在生成…</small>':''}<textarea id="prompt" aria-label="创作指令" placeholder="${c?'继续描述如何修改方案 '+letter(s.idx):'描述你想要的图标…'}" ${busy||proposal?'disabled':''}>${esc(c?c.draft:s.text)}</textarea>
 <div class="between">${c?`<small>${letter(s.idx)} · V${c.pos+1}　${proposal?'等待确认':'继续调整'}</small>`:opts('count',[1,2,3,4].map(n=>[n,n+' 枚']),s.count,'生成数量')}${busy?b('stop','停止生成','','danger'):proposal?b('canvasTab','查看对比','eye'):ib('send','发送','send','','primary')}</div></div>
 <div class="model">${opts('model',activeModels,model,'模型')}${opts('effort',['默认','关闭','低','中','高'],effort,'推理强度').replace('<select',platform.state.ai.providers.some(p=>p.models.some(m=>m.enabled&&m.name===model&&m.effort))?'<select':'<select disabled')}${ib('aiConfig','模型配置','settings')}</div></div></section>
 <section class="drawing"><header><strong>${o?esc(o.name)+' / '+letter(s.idx)+' · V'+(c.pos+1):'图标画布'}</strong><span class="grow"></span>${ib('dim','深浅底',(view==='ai'?ai.darkCanvas:dim)?'sun':'moon')+ib('grid','辅助网格','grid','',!s.hideGrid?'on':'')}${c&&!busy&&!alt?ib('undo','撤销','undo')+ib('redo','重做','redo'):''}</header>
 <div class="canvas ${(view==='ai'?ai.darkCanvas:dim)?'ink':''} ${s.hideGrid?'flat':''} ${alt?'pair':''}">
 ${!o?`<div class="emptyArt">${plate()}<p>${busy?'正在绘制…':'输入描述，或从示例开始'}</p></div>`:
 `<div class="board" tabindex="0" aria-label="图标画布" id="board">${glyph(o,'100%')}${s.region?`<i class="region" style="left:${Number(s.region.split(',')[0])/24*100}%;top:${Number(s.region.split(',')[1])/24*100}%"></i>`:''}<small>${alt?'当前 V'+(c.pos+1):'24 × 24'}</small></div>${alt?`<div class="board">${glyph(alt.o,'100%')}<small>${proposal?'修改建议':'历史 V'+(s.compare+1)}</small></div>`:''}`}</div>
 ${o&&!busy?`<div class="tools center">${proposal?b('reject','放弃建议')+b('accept','接受修改','check','primary'):alt?b('uncompare','结束对比')+b('restore','从这里续改','history','primary',s.compare):s.manual?b('cancelManual','取消')+b('commitManual','保留手调副本','check','primary'):b('region','局部精修','crop',s.region?'on':'')+b('manual','手动微调','sliders')}</div>${s.manual?`<div class="manual">${sliders(o)}</div>`:`<div id="sizes">${proofs(alt?.o||o)}</div>`}`:''}
 ${c&&!s.existing?`<div class="choices">${s.choices.map((a,i)=>`<button class="${i===s.idx?'current':''}" ${data('candidate',i)}>${glyph(a.history[a.pos].o,32)}${letter(i)} ${s.multi&&s.selected.includes(i)?glyph('check',16):''}</button>`).join('')}</div>`:''}
 ${c&&!busy?`<footer>${s.existing?'':b('aiMulti',s.multi?'退出多选':'多选','layers')}<span class="grow"></span>${b('aiSave',s.existing?'保存到原图标':'加入草稿 · '+s.selected.length,'check','primary','',alt||s.manual||!s.selected.length?'disabled':'')}</footer>`:''}</section></div>`
}

const configFields=[['family','字体名称'],['base','基础类名'],['prefix','类名前缀'],['dir','字体目录'],['file','文件名']];
function readConfig(){return {...Object.fromEntries(configFields.map(([k])=>[k,val(k)])),formats:all('[name=format]:checked').map(el=>el.value)}}
const css=c=>`.${c.base} { font-family: "${c.family}"; }\n.${c.prefix}home::before { content: "\\e001"; }`;
const settingNav=labels=>`<aside class="side">${labels.map((l,i)=>b('sub',l,'',i===sub?'on':'',i)).join('')}</aside>`;
function settings(){
 const labels=['基础信息','字体与样式','备份与归档','危险操作'];
 return `<div class="split">${settingNav(labels)}<section class="pane"><h2>${labels[sub]}</h2>
 ${sub<2?`<fieldset id="config" ${p.archived?'disabled':''}>${sub===0?field('name','项目名称',p.name)+field('slug','英文标识',p.slug,'text','disabled')+field('desc','项目说明',p.desc):`<div class="fields">${configFields.map(([k,l])=>field(k,l,p.config[k])).join('')}</div><h4>字体格式</h4><div class="line">${defaults.formats.map(k=>`<label class="line"><input name="format" type="checkbox" value="${k}" ${p.config.formats.includes(k)?'checked':''}>${k}</label>`).join('')}</div><pre id="css">${esc(css(p.config))}</pre>`}${b('save','保存设置','check','primary')}</fieldset>`:sub===2?`<p>项目备份包含草稿、设置及已发布快照。本地演示仅在本页内保存副本。</p>${b('backup','备份项目','archive')+b('recover','恢复项目','history')}<hr><p>归档保留已发布版本并将工作台设为只读。</p>${b('archive',p.archived?'解除归档':'归档项目')}`:`<p>仅管理员可永久删除已归档项目，所有版本将一并移除。</p>${b('destroy','永久删除','trash','danger','',p.archived?'':'disabled')}`}</section></div>`
}
function versions(){
 const v=releaseAt();
 if(!v)return blank('项目尚未发布','返回图标草稿','draft');
 return `<div class="split"><aside class="side">${p.versions.map((r,i)=>b('ver','v'+r.v+`<small>${r.date}</small>`,'box',i===ver?'on':'',i)).join('')}</aside><section class="pane wide">${heading('v'+v.v,b('useVer','查看图标库','eye')+b('guide','接入指南','book')+b('zip','下载 ZIP','download','primary',p.id))}
 <p>${esc(v.note)}</p><h4>变更明细 · ${esc(v.author||'林乔')}</h4>${v.changes.map(l=>`<p>${esc(l)}</p>`).join('')}
 <h4>冻结快照 · ${v.icons.length} 枚</h4><div class="grid">${v.icons.map(o=>b('frozen',esc(o.name),'','tile',o.id).replace('>', '>'+glyph(o,30))).join('')}</div></section></div>`
}
function admin(){return platform.page()}
function profile(){return platform.profilePage()}
function auth(){
 return `<div class="login"><div><h1 class="brand" aria-label="Rinova Iconfont">${logo}INOVA<span>ICONFONT</span></h1>${plate()}</div><section><h2>${view==='setup'?'初始化管理员':'登录'}</h2><p>本地示例 · 请勿填写真实账号信息</p>${field('account','账号','lin')+field('pass','密码','example1','password')+b('login',view==='setup'?'创建并进入':'登录','','primary full')+b('swap',view==='setup'?'返回登录':'体验首次初始化','','plain')}</section></div>`
}

// 同页复用原节点，让浏览器保留滚动、焦点和正在进行的过渡。
function patchNode(old,next){
 if(old.nodeType!==next.nodeType||old.nodeName!==next.nodeName||
   (old.nodeType===1&&['key','do','id'].some(k=>old.dataset[k]!==next.dataset[k]))){
   old.replaceWith(next);return
 }
 if(old.nodeType===1&&old.matches('.hero .art')&&next.matches('.hero .art'))return
 if(old.isEqualNode(next))return
 if(old.nodeType!==1){old.nodeValue=next.nodeValue;return}
 for(const attr of [...old.attributes])if(!next.hasAttribute(attr.name)&&!(attr.name==='style'&&old.matches('.cell')))old.removeAttribute(attr.name)
 for(const {name,value} of next.attributes)if(old.getAttribute(name)!==value)old.setAttribute(name,value)
 const value=next.value,checked=next.checked;
 const children=[...next.childNodes];
 children.forEach((child,i)=>old.childNodes[i]?patchNode(old.childNodes[i],child):old.append(child))
 while(old.childNodes.length>children.length)old.lastChild.remove()
 if(old.matches('input,textarea,select')&&old.value!==value)old.value=value
 if(old.matches('input'))old.checked=checked
}
document.addEventListener('pointerover',e=>{
 const cell=e.target.closest('.cell');
 if(!cell||cell.contains(e.relatedTarget))return
 const r=cell.getBoundingClientRect();
 cell.style.setProperty('--hit',(e.clientX-r.left)+'px '+(e.clientY-r.top)+'px')
})
let lastView;
function render(){
 const prev=document.activeElement, sel=prev?.dataset.do, id=prev?.dataset.id;
 const scroll=lastView===view?$('.content').scrollTop:0;
 const routes={home,projects:()=>`<div class="wrap">${heading('项目管理',b('restoreNew','导入项目备份','archive')+b('create','新建项目','plus','primary'))}<div id="results">${projectRows(true)}</div></div>`,admin,profile,login:auth,setup:auth};
 const next=$('#app').cloneNode(false);next.innerHTML=(['login','setup'].includes(view)?'':mast())+'<main id="main" tabindex="-1">'+(routes[view]?'':workhead())+'<div class="content">'+(routes[view]?routes[view]():({settings,versions,ai:studio}[view]||work)())+'</div>'+(chosen.length?dock():'')+'</main>';
 if(lastView===view)patchNode($('#app'),next)
 else $('#app').replaceChildren(...next.childNodes)
 window.mountMagneticMark?.()
 lastView=view;
 $('.content').scrollTop=scroll;
 if(sel&&!prev.isConnected&&!modal.open)all('#app [data-do]').find(el=>el.dataset.do===sel&&el.dataset.id===id)?.focus({preventScroll:true});
 document.title=($('h1')?.innerText||p.name)+' · Rinova Iconfont'
}
function look(){
 const colors=['#33599a','#b5533c','#2e6b5b']
 const tones=['雾蓝石青','陶土柔砂','鼠尾草玉'].map((name,i)=>b('tone',
   `<i style="background:${colors[i]}"></i>${name}<span class="grow"></span>${theme===i?glyph('check',16):''}<kbd>${i+1}</kbd>`,
   '','full',i,`aria-pressed="${theme===i}"`)).join('')
 pop('外观',`<div class="appearance">${tones}<hr>${b('dark','夜间模式<span class="grow"></span><i></i>','moon','full','','role="switch" aria-checked="'+dark+'"')}</div>`)
}
function copy(text){
 if(!navigator.clipboard)return manualCopy(text);navigator.clipboard.writeText(text).then(()=>say('已复制')).catch(()=>manualCopy(text))
}
function manualCopy(t){pop('请手动复制',`<textarea id="clip" readonly>${esc(t)}</textarea>`);$('#clip').select()}
function download(blob,name){
 const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),4000);say('已请求下载 '+name)
}
// 仅封装 SVG 和说明，采用 ZIP 的存储模式。
function zip(rows,name){
 const encode=t=>new TextEncoder().encode(t),word=n=>[n&255,n>>>8&255],long=n=>[...word(n),...word(n>>>16)];
 let local=[],dir=[];
 const files=rows.map((o,i)=>['svg/'+o.slug+'-'+(i+1)+'.svg',glyph(o)]);files.push(['README.txt','Rinova Iconfont · 本地演示包，仅含 SVG 样张，不含编译字体。']);
 for(const [path,text] of files){
 const bytes=encode(text),filename=encode(path);let crc=-1;
 for(const n of bytes){crc^=n;for(let j=0;j<8;j++)crc=(crc>>>1)^((crc&1)?0xedb88320:0)}
 const h=[20,0,0,8,0,0,0,0,33,0,...long(~crc),...long(bytes.length),...long(bytes.length),...word(filename.length),0,0];
 dir.push(80,75,1,2,20,0,...h,...Array(10).fill(0),...long(local.length),...filename);
 local.push(80,75,3,4,...h,...filename,...bytes)
 }
 download(new Blob([new Uint8Array([...local,...dir,80,75,5,6,0,0,0,0,...word(files.length),...word(files.length),...long(dir.length),...long(local.length),0,0])],{type:'application/zip'}),name+'.zip')
}
function guide(){
 const c=releaseAt().config,o=releaseAt().icons.find(i=>!i.svgOnly);
 const t=`<link rel="stylesheet" href="/icons/${c.file}.css">\n${o?snippet(o,c):'本版本仅包含 SVG'}`;
 pop('接入指南 · v'+releaseAt().v,`<h3>1　部署版本包</h3><p>将 CSS 与 ${esc(c.dir)}/ 保持相对路径，放入网站的 icons 目录。</p><h3>2　引用样式与图标</h3><pre>${esc(t)}</pre>${b('code','复制代码','copy','primary')}<p>原型 ZIP 仅含 SVG 样张，字体接入需正式编译包。</p>`)
}
function changes(){
 const old=p.versions[0]?.icons||[],rows=[];
 for(const o of p.icons){const before=old.find(t=>t.id===o.id);if(!before||JSON.stringify(before)!==JSON.stringify(o))rows.push((before?'修改':'新增')+' · '+o.name)}
 for(const o of old)if(!p.icons.some(t=>t.id===o.id))rows.push('移除 · '+o.name);
 if(JSON.stringify(p.config)!==JSON.stringify(p.versions[0]?.config))rows.push('更新字体设置');
 return rows
}
function publish(){
 if(!p.icons.length||!changed(p))return say(p.icons.length?'草稿与最新版本相同':'请先添加图标');
 const base=p.versions[0]?.v.split('.')||['1','0','-1'];base[2]++;
 pop('发布版本',`<p>${esc(p.name)} · ${p.icons.length} 枚图标，${p.icons.filter(o=>o.svgOnly).length} 枚仅 SVG</p><details open><summary>查看变更</summary>${changes().map(l=>`<p>${esc(l)}</p>`).join('')}</details>${field('versionNum','版本号',base.join('.'))+field('note','更新说明')}<small>发布后快照冻结。演示包仅包含 SVG。</small>`,b('release','确认发布','upload','primary'))
}
function review(rows,r=p){
 if(!rows.length)return say('请选择图标');
 target=r;importing=clone(rows);const seen=new Set(r.icons.map(o=>o.slug));
 for(const o of importing){const old=o.slug;let n=1;while(seen.has(o.slug))o.slug=old+'-'+(++n);seen.add(o.slug);o.conflict=old!==o.slug}
 pop('核对图标 · '+esc(r.name),importing.map((o,i)=>`<div class="row">${glyph(o,30)}<div class="grow">${field('imp'+i,o.name?esc(o.name):'英文标识',o.slug)}${o.svgOnly?'<small>多色或仅 SVG · 此处只预览轮廓</small>':''}${o.conflict?'<small>标识已存在，已建议新名称</small>':''}</div>${ib('removeImport','移除','close',i)}</div>`).join('')+`<label>目标分组${opts('dest',r.groups,r.groups[0],'目标分组')}</label>`,b('import','确认加入草稿','plus','primary'))
}
function addItems(rows,r,g){
 for(const row of rows){const o=clone(row);delete o.conflict;o.group=g;o.id=++uid;o.code=++r.seq;r.icons.push(o)}
 say('已加入 '+rows.length+' 枚图标');if(view!=='ai'&&modal.matches(':modal')&&r===p){modal.close();render()}else go('draft',r)
}
function svgInput(replace=false){
 pop(replace?'替换 SVG':'导入 SVG',`<p>24 × 24 单色路径样张。拖入、粘贴或选择 SVG，演示仅提取 path 坐标。</p><input type="file" id="files" accept=".svg" multiple aria-label="选择 SVG"><label>SVG 源码<textarea id="raw" placeholder="&lt;svg …&gt;"></textarea></label>${b('example','填入样例')}`,b(replace?'doReplace':'parse','检查 SVG','check','primary'))
}
async function parse(replace){
 const files=[...$('#files').files],rows=[];
 if(files.some(f=>f.size>50000))return fail('样张过大，请使用小于 50 KB 的文件');
 const texts=files.length?await Promise.all(files.map(f=>f.text())):[val('raw')];
 for(const [i,t] of texts.entries()){
 const coords=[...t.matchAll(/<path\b[^>]*?\sd=["']([MmLlZzCcSsHhVvQqTtAaEe0-9.,+\s-]+)["']/gi)].map(m=>m[1]);
 if(!coords.length||!/<svg\b/.test(t)||/<script|onload|href/i.test(t))return fail('第 '+(i+1)+' 项无法预览，请使用仅含路径的 SVG');
 const o=make('star',0,'本地 SVG');o.custom=coords.map(d=>`<path d="${d}"/>`).join('');o.slug=files[i]?.name.replace(/\.svg$/i,'')||'custom';o.name=o.slug;o.svgOnly=new Set([...t.matchAll(/(?:fill|stroke)=["'](#[0-9a-f]+)["']/gi)].map(m=>m[1])).size>1;rows.push(o)
 }
 if(!replace)return review(rows);
 edit.custom=rows[0].custom;edit.src='本地 SVG';dirty=true;modal.close();render()
}

let copying=[];
function copyTo(rows){
 copying=rows;pop('复制到项目',opts('target',projects.filter(r=>!r.archived).map(r=>[r.id,r.name]),p.id,'目标项目'),b('copyReview','检查冲突','check','primary'))
}
function showHistory(){
 pop('会话历史',p.threads.map((t,i)=>b('thread',esc(t.title)+' · '+t.choices.length+' 枚','history','full',i)).join('')+'<p>切换会话保留候选与各自的版本。刷新页面后清空。</p>')
}
function run(a,id='',e={}){
 const i=Number(id),r=projects.find(t=>t.id===i)||p,rows=chosen.length?chosen:[focus].filter(Boolean);
 if(a!=='cross'&&a.startsWith('cross'))return crossAction(a,i)
 if(a.startsWith('src'))return libraryAction(a,i)
 if(a.startsWith('bk'))return basketAction(a,i)
 const c=ai&&active();
 switch(a){
 case 'home':case 'projects':case 'profile':case 'admin':return go(a);
 case 'settings':case 'draft':case 'use':case 'versions':return go(a,id===''?p:r);
 case 'menu':return pop('站点导航',b('home','图标广场','tiles','full')+b('projects','项目管理','folder','full')+b('admin','平台管理','settings','full')+b('profile','个人中心','user','full'));
 case 'look':return look();
 case 'tone':theme=i;document.body.dataset.theme=i;return look();
 case 'dark':dark=!dark;document.body.classList.toggle('dark',dark);return look();
 case 'dismiss':modal.close();return trigger?.focus({preventScroll:true});
 case 'confirm':modal.close();return saveAction();
 case 'discard':dirty=false;modal.close();if(focus)edit=clone(focus);render();return pending();
 case 'save':{let fn=modal.open?pending:null;modal.close();if(save()&&fn)fn();return}

 case 'filter':filter=i;break;
 case 'rows':case 'tiles':list=a==='rows';break;
 case 'clear':group=q='';filter=0;break;
 case 'inspectDraft':case 'inspectUse':{
 const [pid,oid]=id.split('-').map(Number),t=projects.find(r=>r.id===pid),use=a==='inspectUse';
 return go(use?'use':'draft',t,0,(use?t.versions[0].icons:t.icons).find(o=>o.id===oid))}
 case 'projectMenu':return pop(esc(r.name),b('draft','打开工作台','edit','full',r.id)+b('versions','版本管理','history','full',r.id)+b('settings','项目设置','settings','full',r.id));
 case 'create':return pop('新建项目',field('title','项目名称')+field('key','英文标识')+field('info','说明'),b('createNow','创建项目','plus','primary'));
 case 'createNow':{
 if(!val('title')||!valid(val('key'))||projects.some(r=>r.slug===val('key')))return fail('请填写项目名和唯一标识，标识以小写字母开头，仅含小写字母、数字和短横线');
 const t=project([val('title'),val('key'),val('info')],++uid);projects.unshift(t);return go('draft',t)}
 case 'switch':return pop('切换项目',(view==='use'?published():projects).map(t=>b(view==='use'?'use':'draft',esc(t.name),p===t?'check':'folder','full',t.id)).join(''));
 case 'group':group=id;break;
 case 'newgroup':return pop('新建分组',field('groupName','分组名称'),b('groupNow','创建','plus','primary'));
 case 'groupNow':if(!val('groupName')||p.groups.includes(val('groupName')))return fail('请填写不重复的分组名称');p.groups.push(val('groupName'));modal.close();say('分组已创建');break;
 case 'dim':if(view==='ai'){ai.darkCanvas=!ai.darkCanvas;break}dim=!dim;break;
 case 'multi':focus=edit=null;multi=!multi;chosen=[];break;
 case 'quickCopy':{
 const o=items().find(t=>t.id===i),cfg=releaseAt()?.config;
 return copy(view==='use'?cfg.base+' '+cfg.prefix+o.slug:glyph(o))}
 case 'quickBasket':return collect([items().find(t=>t.id===i)])
 case 'pick':case 'tile':{
 const o=items().find(o=>o.id===i);
 if(!multi)return inspect(o);
 chosen=chosen.includes(o)?chosen.filter(t=>t!==o):[...chosen,o];break}
 case 'exit':{
 const oid=focus?.id;focus=edit=null;render();if(innerWidth<=960)$('.content').scrollTop=listOffset;$('[data-do="tile"][data-id="'+oid+'"]')?.focus({preventScroll:true});return
 }
 case 'prev':case 'next':{const t=visible();const target=t[t.indexOf(focus)+(a==='prev'?-1:1)];if(target){inspect(target);($('.inspectStep[data-do="'+a+'"]:enabled')||$('.inspectStep:enabled'))?.focus({preventScroll:true})}return}
 case 'cancelEdit':return inspect(focus);
 case 'reset':for(const [k,,,,,v] of scales)edit[k]=v;dirty=true;break;
 case 'svg':return copy(glyph(edit));
 case 'html':return copy(snippet(edit,releaseAt().config));
 case 'download':return download(new Blob([glyph(edit)],{type:'image/svg+xml'}),edit.slug+'.svg');
 case 'zip':{const v=r.versions[['use','versions'].includes(view)?ver:0];return zip(v.icons,r.slug+'-'+v.v)}
 case 'guide':return guide();
 case 'code':return copy(modal.querySelector('pre').textContent);
 case 'all':{if(!multi)return;const vs=visible();chosen=vs.every(o=>chosen.includes(o))?chosen.filter(o=>!vs.includes(o)):[...new Set([...chosen,...vs])];break}
 case 'chosen':return pop('已选图标',chosen.map(o=>`<div class="row">${glyph(o)}${esc(o.name)}<span class="grow"></span>${ib('unpickOne','移出','close',o.id)}</div>`).join(''));
 case 'unpickOne':chosen=chosen.filter(o=>o.id!==i);render();return chosen.length?run('chosen'):modal.close();
 case 'unpick':chosen=[];multi=false;render();return $('[data-do=multi]')?.focus({preventScroll:true});
 case 'toBasket':collect(rows);chosen=[];break;
 case 'basket':return basketView();
 case 'copyReview':return review(copying,projects.find(t=>t.id===+val('target')));
 case 'batch':return pop('批量操作',b('export','导出 SVG','download','full')+b('copyTo','复制到项目','copy','full')+(read()?'':b('keywords','追加关键词','tag','full')+b('mono','转换为单色','half','full')));
 case 'export':modal.close();return zip(rows,'selection');
 case 'copyTo':return copyTo(rows);
 case 'move':return pop('移入分组',opts('moveTo',p.groups,group,'目标分组'),b('moved','确认移动','','primary'));
 case 'moved':rows.forEach(o=>o.group=val('moveTo'));chosen=[];modal.close();say('已移动分组');break;
 case 'mono':return confirmBox('转为单色字体图标',rows.map(o=>glyph(o,32)).join(''),()=>{rows.forEach(o=>o.svgOnly=false);chosen=[];render();say('已应用单色模式')},'确认转换','primary');
 case 'keywords':return pop('批量追加关键词',field('keywords','关键词'),b('tagged','追加','','primary'));
 case 'tagged':if(!val('keywords'))return fail('请输入关键词');rows.forEach(o=>o.tags+=' '+val('keywords'));modal.close();chosen=[];break;
 case 'delete':return confirmBox('删除 '+rows.length+' 枚草稿图标？','已发布版本保持不变。'+rows.map(o=>esc(o.name)).join('、'),()=>{p.icons=p.icons.filter(o=>!rows.includes(o));focus=edit=null;chosen=[];render();say('已从草稿中删除')},'删除');
 case 'add':return pop('添加图标',b('upload','导入 SVG','upload','full')+b('library','外部图库','tiles','full')+b('cross','从其他项目导入','folder','full')+b('custom','自定义图库','archive','full'));
 case 'upload':modal.close();return svgInput();
 case 'replace':return svgInput(true);
 case 'example':$('#raw').value='<svg viewBox="0 0 24 24">'+paths.rocket+'</svg>';return;
 case 'parse':case 'doReplace':return parse(a==='doReplace');
 case 'library':return openSourceBrowser();
 case 'cross':return openCrossImport()
 case 'custom':return customLibrary()
 case 'removeImport':importing.splice(i,1);return importing.length?review(importing,target):modal.close();
 case 'import':{
 const slugs=new Set(target.icons.map(o=>o.slug));
 for(const [j,o] of importing.entries()){o.slug=val('imp'+j);if(!valid(o.slug)||slugs.has(o.slug))return fail('请修正第 '+(j+1)+' 项的英文标识，避免重复');slugs.add(o.slug)}
 return addItems(importing,target,val('dest'))}
 case 'ver':ver=i;break;
 case 'useVer':return go('use',p,ver);
 case 'frozen':return go('use',p,ver,releaseAt().icons.find(o=>o.id===i));
 case 'publish':return publish();
 case 'release':{
 const v=val('versionNum');if(!/^\d+\.\d+\.\d+$/.test(v)||p.versions.some(t=>t.v===v))return fail('版本应为三段数字且不可重复');
 const note=val('note'),delta=changes();p.versions.unshift({v,icons:clone(p.icons),config:clone(p.config),date:'今天 '+currentTime(),author:person,note:note||'更新图标库',changes:delta});go('versions');say('已发布 v'+v+' · 快照已冻结');return}
 case 'sub':sub=i;$('.content').scrollTop=0;break;
 case 'archive':return confirmBox(p.archived?'解除归档？':'归档项目？','已发布图标仍可下载。',()=>{p.archived=!p.archived;go('settings')},'确认','primary');
 case 'destroy':return confirmBox('永久删除项目？',esc(p.name)+' 的草稿和版本都会删除。',()=>{projects=projects.filter(t=>t!==p);go('projects',projects[0]||p)},'永久删除');
 case 'backup':backup=clone({...p,threads:[]});say('已创建本页项目备份');return;
 case 'recover':case 'restoreNew':{
 if(!backup)return say('请先到项目设置创建演示备份');
 const r=projects.find(t=>t.slug===backup.slug);
 return confirmBox('恢复 '+esc(backup.name)+'？',backup.icons.length+' 枚图标，'+backup.versions.length+' 个版本。'+(r?'将覆盖同名项目。':'将恢复为新项目。'),()=>{let t=clone(backup);if(r)projects[projects.indexOf(r)]=t;else projects.push(t);go('draft',t)},'确认恢复')}
 case 'online':offline=!offline;say(offline?'已切换本地快照':'连接已恢复');break;
 case 'logout':return go('login');
 case 'login':if(!val('account')||!val('pass'))return say('请填写演示账号和密码');return go('home');
 case 'swap':return go(view==='login'?'setup':'login');
 default:return aiAction(a,id,i,c)
 }
 render()
}

function aiAction(a,id,i,c){
 switch(a){
 case 'talkTab':ai.chat=true;break;
 case 'canvasTab':ai.chat=false;render();return $('.canvas').scrollIntoView({block:'nearest'});
 case 'ai':if(!activeModels.length)return say('管理员尚未配置可用模型');ai=p.threads.find(t=>!t.existing)||fresh();return showCreation();
 case 'adjust':if(!activeModels.length)return say('管理员尚未配置可用模型');ai=p.threads.find(t=>t.existing===focus)||fresh(focus);return showCreation();
 case 'resume':if(p.threads.includes(ai)&&!p.archived)return showCreation();return say('请从原项目重新打开');
 case 'aiConfig':go('admin');sub=3;break;
 case 'history':return showHistory();
 case 'fresh':fresh();break;
 case 'thread':ai=p.threads[i];ai.multi=false;ai.selected=ai.choices.length?[ai.idx]:[];ai.chat=false;modal.close();break;
 case 'hint':$('#prompt').value=id;c?c.draft=id:ai.text=id;$('#prompt').focus();return;
 case 'send':return send(val('prompt'));
 case 'retry':offline=false;return send(ai.problem==='模拟失败'?'画一枚火箭':ai.problem);
 case 'stop':if(ai.job){const t=ai.job.text;ai.job=null;if(c)c.draft=t;else ai.text=t;say('已停止，保留已完成的结果')}break;
 case 'grid':ai.hideGrid=!ai.hideGrid;break;
 case 'candidate':
 if(ai.job||ai.manual)return say('请先结束当前操作');
 ai.idx=i;ai.compare=null;ai.region='';
 ai.selected=ai.multi?(ai.selected.includes(i)?ai.selected.filter(n=>n!==i):[...ai.selected,i]):[i];break;
 case 'aiMulti':ai.multi=!ai.multi;ai.selected=[ai.idx];break;
 case 'accept':return commitRev(c.proposal);
 case 'reject':c.proposal=null;break;
 case 'compare':ai.chat=false;ai.compare=i;ai.manual=false;break;
 case 'uncompare':ai.compare=null;break;
 case 'restore':ai.chat=false;c.pos=i;ai.compare=null;c.redo=[];ai.manual=false;ai.region='';break;
 case 'undo':if(rev().parent===null)return say('已是分支起点');c.redo.push(c.pos);c.pos=rev().parent;break;
 case 'redo':if(!c.redo.length)return say('没有可重做的修改');c.pos=c.redo.pop();break;
 case 'manual':ai.manual=true;ai.temp=clone(rev().o);break;
 case 'cancelManual':ai.manual=false;break;
 case 'commitManual':return commitRev({o:clone(ai.temp),prompt:'手动微调',note:'已保存为独立版本。'});
 case 'region':ai.region='12,12';say('点画布或按方向键移动选区，输入局部修改说明');render();$('#board').focus();return;
 case 'regionOff':ai.region='';break;
 case 'aiSave':{
 if(ai.selected.some(i=>ai.choices[i].proposal))return say('请先处理所选方案的修改建议');
 if(ai.existing){
 const o=ai.existing;if(!p.icons.includes(o))return say('原图标已移除，请重新选择');
 return confirmBox('保存到原图标？','只修改当前草稿，不改变已发布版本。',()=>{
 const {key,weight,zoom,x,y,rotation,detail,mirror,edge,custom}=rev().o;
 Object.assign(o,{key,weight,zoom,x,y,rotation,detail,mirror,edge,custom});go('draft',p,0,o);say('已保存调整')},'保存','primary')}
 return review(ai.selected.map(n=>{const t=ai.choices[n];return t.history[t.pos].o}))}
 }
 render();scrollTalk()
}
modal.addEventListener('dragover',e=>{if($('#files')){e.preventDefault();modal.classList.add('drop')}});
modal.addEventListener('dragleave',()=>modal.classList.remove('drop'));
modal.addEventListener('drop',e=>{
 modal.classList.remove('drop');if(!$('#files'))return;e.preventDefault();
 $('#files').files=e.dataTransfer.files
});
document.addEventListener('click',e=>{
 const el=e.target.closest('[data-do]');
 if(!modal.contains(e.target)){
   if(modal.open){
     if(modal.matches(':modal'))return
     const toggle=el===trigger
     trigger?.removeAttribute('aria-expanded')
     modal.close()
     if(toggle){trigger.focus({preventScroll:true});return}
   }
   if(el)trigger=el
 }
 if(!el){
 if(e.target===modal){const rect=modal.getBoundingClientRect();if(e.clientX<rect.left||e.clientX>rect.right||e.clientY<rect.top||e.clientY>rect.bottom)modal.close()}
 const board=e.target.closest('#board');
 if(board&&ai.region&&!ai.manual){
 const rect=board.getBoundingClientRect(),loc=n=>Math.min(21,Math.max(3,Math.round(n/rect.width*24)));
 ai.region=loc(e.clientX-rect.left)+','+loc(e.clientY-rect.top);render()
 }return
 }
 const {do:a,id}=el.dataset;
 if(dirty&&!modal.open&&!['save','reset','cancelEdit','look','basket','replace'].includes(a))guard(()=>run(a,id,e));
 else run(a,id,e)
});
document.addEventListener('input',e=>{
 const el=e.target,k=el.dataset.axis;

 if(el.id==='query'){
 q=el.value.trim();$('#results').innerHTML=['projects','home'].includes(view)?projectRows(view==='projects'):grid();
 if($('.collection')){$('.content').scrollTop=0;const btn=$('[data-do="all"]');if(btn)btn.textContent=visible().length&&visible().every(o=>chosen.includes(o))?'取消全选':'全选'}
 return
 }
 if(el.id==='prompt'){active()?active().draft=el.value:ai.text=el.value;return}
 if(k){
 const o=view==='ai'?ai.temp:edit;o[k]=+el.value;el.nextElementSibling.textContent=el.value;
 if(view==='ai'){$('#board svg').outerHTML=glyph(o,'100%');return}
 $('#preview').innerHTML=glyph(o,116);$('#sizes').innerHTML=proofs(o)
 }
 if(el.closest('#editForm')){Object.assign(edit,{name:val('name'),slug:val('slug'),tags:val('tags'),group:val('eg'),svgOnly:$('#svgOnly').checked});$('#inspectorName').textContent=edit.name||focus.name}
 if(k||el.closest('#editForm,#config')){
 dirty=true;const btn=$('[data-do="save"]');btn.disabled=false;btn.innerHTML=glyph('check',16)+'保存修改';
 if($('#css'))$('#css').textContent=css(readConfig())
 }
});
document.addEventListener('change',e=>{
 const v=+e.target.value;
 switch(e.target.id){
 case 'version':return go('use',p,v);
 case 'size':size=v;break;


 case 'count':ai.count=v;return;
 case 'model':model=e.target.value;effort='默认';break;
 case 'effort':effort=e.target.value;return;
 default:return
 }render()
});
document.addEventListener('keydown',e=>{
 if(e.isComposing||e.keyCode===229)return;
 if(modal.open){
   if(modal.querySelector('.appearance')&&!e.metaKey&&!e.ctrlKey&&!e.altKey){
     if(/^[123]$/.test(e.key))return run('tone',String(+e.key-1))
     if(e.shiftKey&&e.key.toLowerCase()==='d'&&!e.repeat)return run('dark')
   }
   if(e.key==='Escape'){e.preventDefault();modal.close();trigger?.focus({preventScroll:true})}
   return
 }
 if(e.key==='Escape'){

 if(focus)guard(()=>run('exit'));
 else if(multi)run('multi');
 else if(view==='ai'&&ai.multi)run('aiMulti');
 else if(q)run('clear');
 else if(view==='ai'&&ai.job)run('stop');
 else if(view==='ai'&&ai.manual)run('cancelManual');
 else if(view==='ai')go('draft');
 return
 }
 if(e.target.id==='prompt'&&e.key==='Enter'&&!e.shiftKey){e.preventDefault();run('send');return}
 if(e.target.matches('input,select,textarea'))return;
 if(e.key==='/'&&$('#query')){e.preventDefault();$('#query').focus()}
 if(e.target.id==='board'&&ai.region&&e.key.startsWith('Arrow')){
 e.preventDefault();const [x,y]=ai.region.split(',').map(Number),clamp=t=>Math.max(3,Math.min(21,t));ai.region=clamp(x+(e.key==='ArrowRight')-(e.key==='ArrowLeft'))+','+clamp(y+(e.key==='ArrowDown')-(e.key==='ArrowUp'));render();$('#board').focus();return
 }
 if(e.target.dataset.do==='tile'&&!focus&&e.key.startsWith('Arrow')){
 const cells=all('.tile'),cols=getComputedStyle($('.grid')).gridTemplateColumns.split(' ').length;
 const next=cells.indexOf(e.target)+({ArrowRight:1,ArrowLeft:-1,ArrowDown:cols,ArrowUp:-cols}[e.key]||0);
 e.preventDefault();if(cells[next]){cells[next].focus();cells[next].scrollIntoView({block:'nearest'})}return
 }
 if(focus&&['ArrowRight','ArrowLeft'].includes(e.key))guard(()=>run(e.key==='ArrowRight'?'next':'prev'))
});
render();
