// 复用图标篮的列表、复制预检与抽屉操作，在当前浏览器模拟账号暂存。
const basketKey='rinova-05-gallery:lin:basket'
let basketMulti=false,picked=new Set(),phase='list',destination=''
try{const saved=JSON.parse(localStorage.getItem(basketKey));if(Array.isArray(saved))basket=saved}catch{}
function persistBasket(){
 try{localStorage.setItem(basketKey,JSON.stringify(basket))}catch{say('暂存仅在当前页面有效')}
 const count=$('.mast .count');if(count)count.textContent=basket.length
}
function collect(rows){
 const n=basket.length
 for(const o of rows)if(!basket.some(t=>t.slug===o.slug&&t.from===p.name))basket.push({...clone(o),from:p.name})
 persistBasket()
 const added=basket.length-n
 say(added?'已加入图标篮 '+added+' 枚'+(added<rows.length?'，其余已在篮中':''):'所选图标已在图标篮中',{tone:'ok',action:{label:'打开图标篮',run:()=>$('[data-do=basket]').click()}})
}
function basketView(){
 basketMulti=false;picked.clear();phase='list';destination=''
 modal.classList.add('basketDrawer')
 modal.addEventListener('close',()=>{modal.classList.remove('basketDrawer');basketMulti=false;picked.clear()},{once:true})
 pop('图标篮','')
 modal.querySelector('header h2').insertAdjacentHTML('beforeend','<small>跨项目暂存与复用</small>')
 modal.insertAdjacentHTML('beforeend','<footer></footer>')
 paintBasket()
}
function planCopy(){
 const project=projects.find(r=>String(r.id)===destination&&!r.archived)
 const taken=new Set(project?.icons.map(o=>o.slug))
 const rows=basket.filter(o=>picked.has(o)).map(o=>{
   let slug=o.slug,n=2
   while(taken.has(slug))slug=o.slug+'-'+n++
   taken.add(slug);return {o,slug}
 })
 return {project,rows}
}
function paintBasket(){
 const n=picked.size,allPicked=n===basket.length,{project,rows}=planCopy(),conflicts=rows.filter(x=>x.slug!==x.o.slug)
 const body=modal.querySelector('section'),foot=modal.querySelector('footer')
 const button=(act,label,cls='',disabled=false)=>b('bk'+act,label,'',cls,'',disabled?'disabled':'')
 const next=body.cloneNode(false)
 next.innerHTML=!basket.length?`<div class="blank">${glyph('basket',32)}<h3>图标篮是空的</h3><p>在已发布库或草稿中选择图标，点「加入图标篮」即可跨项目暂存。</p>${b('home','去首页挑选')}</div>`:
 `<div class="line">${button('Multi',basketMulti?'退出多选':'多选')}${basketMulti?button('All',(allPicked?'☑':n?'⊟':'☐')+' 全选','plain'):''}<small class="grow">本机按账号保存，移除不影响来源</small>${button('Clear','清空','plain text-danger')}</div>
 ${phase==='clear'?'仅移出暂存，来源图标不受影响。'+button('Back','取消')+button('Empty','确认清空','danger'):''}
 <div class="grid">${basket.map((o,i)=>`<button class="tile" data-do="bkPick" data-id="${i}" aria-pressed="${picked.has(o)}">${basketMulti?`<i class="check">${glyph('check',12)}</i>`:''}${glyph(o,28)}<span>${esc(o.name)}</span><small>${esc(o.from)}</small></button>`).join('')}</div>
 ${phase==='copy'?`<label>复制到项目草稿${opts('bkTarget',[['','选择目标项目'],...projects.filter(r=>!r.archived).map(r=>[r.id,r.name])],destination,'目标项目')}<small>只写入目标项目草稿，不修改来源与已发布版本。</small></label>
 ${project?`<h3>预检结果</h3>可复制 ${n-conflicts.length}　标识冲突 ${conflicts.length}${conflicts.map(({o,slug})=>`<div class="row">${glyph(o,18)}${esc(o.slug)} 将改名为 ${esc(slug)}</div>`).join('')}`:''}`:''}`
 patchNode(body,next)
 foot.hidden=!basket.length||(!basketMulti&&!n)
 foot.innerHTML=phase==='copy'?button('Back','返回')+'<span class="grow"></span>'+button('Commit','确认复制 '+n+' 枚','primary',!project||!n):
 `<small class="grow">${n?(basketMulti?'已选 '+n+' 枚':esc([...picked][0].name)):'选择图标后可批量操作'}</small>`+button('Remove','移除','',!n)+button('Export','导出 SVG','',!n)+button('Copy','复制到项目','primary',!n)
}
function basketAction(a,i){
 if(a==='bkMulti'){basketMulti=!basketMulti;picked.clear();phase='list';destination=''}
 if(a==='bkPick'){const o=basket[i];if(!basketMulti)picked.clear();picked.has(o)?picked.delete(o):picked.add(o)}
 if(a==='bkAll'&&basketMulti)picked=new Set(picked.size===basket.length?[]:basket)
 if(a==='bkClear')phase='clear'
 if(a==='bkBack')phase='list'
 if(a==='bkCopy')phase='copy'
 if(a==='bkExport')return zip([...picked],'basket')
 if(a==='bkEmpty'||a==='bkRemove'){
   const removed=basket.filter(o=>a==='bkEmpty'||picked.has(o))
   basket=basket.filter(o=>!removed.includes(o));picked.clear();phase='list';persistBasket()
   say('已移出 '+removed.length+' 枚',{action:{label:'撤销',run:()=>{
     for(const o of removed)if(!basket.some(x=>x.slug===o.slug&&x.from===o.from))basket.push(o)
     persistBasket();if(modal.open&&modal.matches('.basketDrawer'))paintBasket()
   }}})
 }
 if(a==='bkCommit'){
   const {project,rows}=planCopy()
   if(!project||!rows.length)return
   for(const {o,slug} of rows)project.icons.push({...clone(o),slug,group:project.groups[0],id:++uid,code:++project.seq})
   modal.close();render()
   return say('已复制 '+rows.length+' 枚到「'+project.name+'」草稿',{tone:'ok',action:{label:'查看草稿',run:()=>guard(()=>go('draft',project))}})
 }
 paintBasket()
 if(a==='bkCopy')$('#bkTarget').focus()
}
document.addEventListener('change',e=>{if(e.target.id==='bkTarget'){destination=e.target.value;paintBasket();modal.querySelector('section').scrollTop=100000}})
persistBasket()
