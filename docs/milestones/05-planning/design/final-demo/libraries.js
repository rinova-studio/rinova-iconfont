// 外部图库、平台管理共享同一份内存数据。每个库有独立的在线样张与服务器副本。
let libraryUI,sourceMode,sourceSample
function syncLibraries(rows){
 rows.forEach((r,i)=>{
   if(r.samples)return
   const count=r.id.startsWith('custom')?18:Math.min(keys.length,48+i*4)
   r.samples=Array.from({length:count},(_,j)=>{
     const key=keys[(i*9+j)%keys.length]
     return {...make(key,j,r.name),slug:r.id+'-'+key,weight:[1.6,2,1.4,1.8][i%4]}
   })
   r.total=count
   if(r.synced){r.cache=clone(r.samples);r.revision=1;r.syncedAt=Date.now()}
 })
}
function openSourceBrowser(initial){
 const rows=platform.state.sources
 const first=initial||rows.find(r=>!r.blocked)
 if(!first)return say('请先在平台管理恢复图库')
 libraryUI={row:first,filter:'',query:'',many:false,selected:new Set(),group:'未分组',creating:false,expanded:false,failNext:false}
 modal.close()
 pop('外部图库','<div id="libraryBody"></div>','<div id="libraryActions"></div>',true)
 paintLibrary()
}
function sourceName(r){return esc(r.name)}
function libraryIcons(){
 const s=libraryUI
 return (s.row.cache||s.row.samples).filter(o=>match(o,s.query.trim()))
}
function libraryList(){
 const s=libraryUI
 return platform.state.sources.map((r,i)=>{
   if(r.blocked||!(r.name+' '+r.id).toLowerCase().includes(s.filter.trim().toLowerCase()))return ''
   const busy=platform.busy(r.id)
   const status=busy?'同步中…':r.error?(r.cache?'更新失败 · 保留副本':'同步失败'):r.cache?'已同步 · 第 '+r.revision+' 版':'未同步'
   return `<div class="sourceRow" data-key="${i}"><button ${data('srcChoose',i)} aria-pressed="${r===s.row}"><strong>${sourceName(r)}</strong><small>${r.total} 枚 · ${status}</small></button>
     ${b('srcSync',busy?'同步中':r.cache?'同步':'同步到服务器','','',i,busy?'disabled':'')}</div>`
 }).join('')||'<p>没有匹配的图标库</p>'
}
function paintLibrary(){
 const s=libraryUI,r=s.row,rows=libraryIcons(),available=rows.filter(o=>!exists(o)),allOn=available.length&&available.every(o=>s.selected.has(o.id))
 const source=r.cache?'服务器副本 · 第 '+r.revision+' 版':'在线样张'
 const root=$('#libraryBody'),next=root.cloneNode(false)
 next.innerHTML=`<aside class="sourceRail ${s.expanded?'expanded':''}">
 ${b('srcExpand',s.expanded?'收起列表':'切换图库 · '+sourceName(r),'layers','mobile')}
 <div class="sourceList"><input id="libraryFilter" type="search" aria-label="搜索图标库" placeholder="搜索图标库" value="${esc(s.filter)}">
 ${libraryList()}
 <label class="line"><input type="checkbox" id="simulateLimit" ${s.failNext?'checked':''}>模拟下次同步限流</label></div></aside>
 <div class="sourceGrid">
 <div class="sourceTitle"><strong>${sourceName(r)}</strong><small>${rows.length} 枚 · ${source}（模拟）</small></div>
 ${r.error?`<div class="warn">${esc(r.error)} · ${r.cache?'继续使用上次同步的服务器副本':'可稍后重试同步'}</div>`:''}
 <div class="line sourceTools"><input id="libraryQuery" type="search" placeholder="搜索图标" aria-label="搜索图标" value="${esc(s.query)}">
 ${b('srcMulti',s.many?'退出多选':'多选','layers',s.many?'on':'')}${s.many?b('srcAll',allOn?'取消全选':'全选'):''}</div>
 <div class="grid">${rows.map(o=>{
 const picked=s.selected.has(o.id),added=exists(o)
 return `<button class="tile" ${data('srcPick',o.id)} aria-pressed="${picked}" ${added?'disabled':''}>${s.many&&!added?`<i class="check">${picked?glyph('check',12):''}</i>`:''}${added?'<small class="badge">已加入</small>':''}${glyph(o,28)}<span>${esc(o.name)}</span></button>`
 }).join('')||'<p>没有匹配的图标</p>'}</div></div>`
 patchNode(root,next)
 const foot=$('#libraryActions'),after=foot.cloneNode(false)
 after.innerHTML=`<small class="grow">已选 ${s.selected.size} 枚</small>${s.creating?`<input id="libraryGroupName" placeholder="新分组名称" maxlength="32" aria-label="新分组名称">${b('srcCancel','取消')+b('srcCreate','创建并选中','','primary')}`:`${ib('srcNew','新建分组','plus')}${opts('libraryGroup',[...new Set(['未分组',...p.groups])],s.group,'目标分组')}${b('srcJoin','加入当前项目','','primary','',s.selected.size?'':'disabled')}`}`
 patchNode(foot,after)
}
function libraryAction(a,i){
 const s=libraryUI
 if(a==='srcMode'){sourceSample=false;sourceMode=['url','json','zip'][i];return paintCustom()}
 if(a==='srcImport'||a==='srcSample')return customAction(a)
 switch(a){
 case 'srcExpand':s.expanded=!s.expanded;break
 case 'srcChoose':
   if(s.row!==platform.state.sources[i]){s.row=platform.state.sources[i];s.selected.clear();s.query='';s.many=false}
   s.expanded=false;break
 case 'srcSync':{
   const fail=s.failNext;s.failNext=false
   platform.syncSource(platform.state.sources[i].id,fail);return}
 case 'srcMulti':s.many=!s.many;s.selected.clear();break
 case 'srcPick':{
   const was=s.selected.has(i)
   if(!s.many)s.selected.clear()
   if(was)s.selected.delete(i);else s.selected.add(i)
   break}
 case 'srcAll':{
   if(!s.many)return
   const rows=libraryIcons().filter(o=>!exists(o)),clear=rows.every(o=>s.selected.has(o.id))
   rows.forEach(o=>clear?s.selected.delete(o.id):s.selected.add(o.id));break}
 case 'srcNew':s.creating=true;paintLibrary();return $('#libraryGroupName').focus()
 case 'srcCancel':s.creating=false;break
 case 'srcCreate':{
   const input=$('#libraryGroupName'),name=input.value.trim()
   if(!name||name==='未分组'||p.groups.includes(name)){input.setCustomValidity('请填写不重复的分组名称');return input.reportValidity()}
   p.groups.push(name);s.group=name;s.creating=false;render();break}
 case 'srcJoin':{
   const selected=(s.row.cache||s.row.samples).filter(o=>s.selected.has(o.id)&&!exists(o))
   if(!selected.length)return
   if(!p.groups.includes(s.group))p.groups.push(s.group)
   for(const o of selected)p.icons.push({...clone(o),group:s.group,id:++uid,code:++p.seq})
   modal.close();render();say('已加入 '+selected.length+' 枚 · '+s.group,{tone:'ok'});return}
 }
 paintLibrary()
 if(a==='srcChoose')modal.querySelector('section').scrollTop=0
}
document.addEventListener('input',e=>{
 const el=e.target
 if(el.id==='libraryFilter'){libraryUI.filter=el.value;paintLibrary()}
 if(el.id==='libraryQuery'){libraryUI.query=el.value;paintLibrary()}
 if(el.id==='libraryGroupName')el.setCustomValidity('')
 if(el.id==='sourceFile'){sourceSample=false;$('#sourceSample').textContent=''}
 if(el.closest('.sourceField'))$('#sourceError').textContent=''
})
document.addEventListener('change',e=>{
 if(e.target.id==='libraryGroup')libraryUI.group=e.target.value
 if(e.target.id==='simulateLimit')libraryUI.failNext=e.target.checked
})
function customLibrary(){
 sourceMode='url';sourceSample=false;modal.close()
 pop('自定义图库','<div id="customBody"></div>',b('srcImport','导入图库','','primary'),true)
 paintCustom()
}
function paintCustom(){
 const root=$('#customBody'),next=root.cloneNode(false)
 const modes=['url','json','zip'],url=sourceMode==='url',json=sourceMode==='json'
 next.innerHTML=`<div class="sourceTabs">${['在线 JSON 地址','本地 JSON','本地 SVG ZIP'].map((label,i)=>b('srcMode',label,'',sourceMode===modes[i]?'on':'',i)).join('')}</div>
 <div class="sourceField" data-key="${sourceMode}"><label>${url?'在线图标源根地址':json?'选择 JSON 文件':'选择 SVG ZIP 文件'}
 ${url?'<input id="sourceUrl" type="url" placeholder="https://example.com/team-icons">':`<input type="file" id="sourceFile" accept="${json?'.json':'.zip'}">`}</label>
 <p>${url?'图标源须提供 manifest.json 与搜索接口。单个 Iconfont JSON 文件地址不能直接使用。':json?'支持 Rinova JSON 或含作者、许可等元数据的 Iconify 图标集。普通 Iconfont JSON 需先转换。':'压缩包根目录须包含 manifest.json 和清单声明的 SVG 文件。'}</p>
 <small>本地模拟，仅检查地址或文件名与非空大小，不请求网络、不解析文件内容。</small>
 <div class="line">${b('srcSample','填入示例')}<small id="sourceSample"></small></div><div role="alert" id="sourceError"></div></div>`
 patchNode(root,next)
}
function customAction(a){
 switch(a){
 case 'srcSample':
   $('#sourceError').textContent=''
   if(sourceMode==='url')$('#sourceUrl').value='https://example.com/team-icons'
   else{$('#sourceFile').value='';sourceSample=true;$('#sourceSample').textContent='已选示例 · '+(sourceMode==='zip'?'界面样张.zip':'导航样张.json')}
   return
 case 'srcImport':{
   const error=msg=>$('#sourceError').textContent=msg
   let name
   if(sourceMode==='url'){
     try{
       const u=new URL(val('sourceUrl'))
       if(!['http:','https:'].includes(u.protocol)||u.username||u.password)throw Error()
       if(/\.json$/i.test(u.pathname))return error('请填写图标源根地址，不要填写单个 JSON 文件地址')
       name=u.pathname.split('/').filter(Boolean).pop()||u.hostname
     }catch{return error('请输入完整的 HTTP 或 HTTPS 图库地址')}
   }else{
     const f=$('#sourceFile').files[0],ext=sourceMode==='zip'?'.zip':'.json'
     if(!sourceSample&&(!f||!f.size||!f.name.toLowerCase().endsWith(ext)))return error('请选择非空的 '+ext+' 文件')
     name=sourceSample?(sourceMode==='zip'?'界面样张.zip':'导航样张.json'):f.name
   }
   name=name.replace(/\.(json|zip)$/i,'').trim().slice(0,48)
   if(!name)return error('请使用带名称的文件或地址')
   if(platform.state.sources.some(r=>r.name===name))return error('已有同名图标库，请在外部图库中查看')
   const entry={id:'custom'+(++uid),name,kind:{url:'JSON 地址',json:'本地 JSON',zip:'本地 ZIP'}[sourceMode],total:18,enabled:true,synced:true,syncedAt:Date.now(),schedule:'off',license:'自定义'}
   platform.state.sources.push(entry);syncLibraries(platform.state.sources)
   modal.close();say('已导入「'+name+'」',{tone:'ok',action:{label:'查看图库',run:()=>{if(!modal.open&&view==='draft'){trigger=$('[data-do=add]');openSourceBrowser(entry)}}}});return
 }
 }
}
// 跨项目导入独立维护弹框状态，不改动原工作区的选择或筛选。
let crossState
function openCrossImport(){
 const other=projects.find(r=>r!==p)
 if(!other)return say('没有其他项目')
 crossState={project:other,version:other.versions.length?0:-1,query:'',many:false,picks:new Set(),group:p.groups[0]}
 modal.close()
 pop('从其他项目导入','<div id="crossBody"></div>',b('crossCommit','确认导入','','primary'),true)
 paintCross()
 $('#crossProject').focus({preventScroll:true})
}
function crossItems(){
 const {project,version,query}=crossState
 return (version===-1?project.icons:project.versions[version].icons).filter(o=>match(o,query))
}
function crossPlan(){
 const used=new Set(p.icons.map(o=>o.slug))
 return [...crossState.picks].map(o=>{
   let slug=o.slug,n=2
   while(used.has(slug))slug=o.slug+'-'+n++
   used.add(slug)
   return {...o,slug,before:o.slug}
 })
}
function paintCross(){
 const {project,version,query,many,picks,group}=crossState
 const rows=crossItems(),plan=crossPlan(),changes=plan.filter(o=>o.slug!==o.before)
 const root=$('#crossBody'),next=root.cloneNode(false)
 next.innerHTML=`<div class="crossFields">
 <label>来源项目${opts('crossProject',projects.filter(r=>r!==p).map(r=>[r.id,r.name]),project.id,'来源项目')}</label>
 <label>版本${versionPicker('crossVersion',project,version,true)}</label>
 <label>目标分组${opts('crossGroup',p.groups,group,'目标分组')}</label></div>
 <div class="line crossTools"><input id="crossQuery" placeholder="搜索图标" aria-label="搜索图标" type="search" value="${esc(query)}">
 ${b('crossMulti',many?'退出多选':'多选','layers',many?'on':'')}
 ${many?b('crossAll',rows.length&&rows.every(o=>picks.has(o))?'取消全选':'全选'):''}</div>
 <div class="grid">${rows.map(o=>`<button class="tile" ${data('crossPick',o.id)} aria-pressed="${picks.has(o)}">
 ${many?`<i class="check">${picks.has(o)?glyph('check',12):''}</i>`:''}${glyph(o,28)}<span>${esc(o.name)}</span></button>`).join('')||'<p>没有匹配的图标</p>'}</div>
 ${changes.length?`<details><summary>自动避让 ${changes.length} 个重复标识</summary>${changes.map(o=>`<p>${esc(o.before)} → ${esc(o.slug)}</p>`).join('')}</details>`:''}`
 patchNode(root,next)
 const submit=$('[data-do=crossCommit]')
 submit.disabled=!plan.length
 submit.textContent='确认导入'+(plan.length?' · '+plan.length:'')
 if(!$('#crossCount'))modal.querySelector('footer').insertAdjacentHTML('afterbegin','<small id="crossCount" class="grow"></small>')
 $('#crossCount').textContent='已选 '+plan.length+' 枚'+(changes.length?' · 重名 '+changes.length+' 枚自动改名':'')
}
function crossAction(a,i){
 const s=crossState,rows=crossItems()
 if(a==='crossMulti'){s.many=!s.many;s.picks.clear()}
 if(a==='crossPick'){
   const o=rows.find(o=>o.id===i)
   if(!s.many)s.picks.clear()
   if(s.picks.has(o))s.picks.delete(o);else s.picks.add(o)
 }
 if(a==='crossAll'&&s.many){
   const clear=rows.every(o=>s.picks.has(o))
   rows.forEach(o=>clear?s.picks.delete(o):s.picks.add(o))
 }
 if(a==='crossCommit'&&s.picks.size){
   const plan=crossPlan()
   for(const {before,...o} of plan)p.icons.push({...clone(o),group:s.group,id:++uid,code:++p.seq})
   modal.close();render();say('已导入 '+plan.length+' 枚到「'+p.name+'」草稿',{tone:'ok'});return
 }
 paintCross()
}
document.addEventListener('input',e=>{
 if(e.target.id==='crossQuery'){crossState.query=e.target.value;paintCross()}
})
document.addEventListener('change',e=>{
 const {id,value}=e.target
 if(id==='crossGroup'){crossState.group=value;return}
 if(!['crossProject','crossVersion'].includes(id))return
 if(id==='crossProject'){
   crossState.project=projects.find(r=>r.id===+value)
   crossState.version=crossState.project.versions.length?0:-1
 }else crossState.version=+value
 crossState.picks.clear();crossState.query='';paintCross()
})
