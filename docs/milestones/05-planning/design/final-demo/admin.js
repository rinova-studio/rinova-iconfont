// 平台管理四个分区，状态仅用于离线演示。
const platform=(()=>{
  const UI = {
    search: 'M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zM15.5 15.5 20 20',
    basket: 'M4 9h16l-1.5 11h-13zM8.5 9 12 4l3.5 5M9 13v3M15 13v3',
    palette: 'M12 3a9 9 0 1 0 0 18V3z',
    user: 'M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM5 20c0-3.6 3.1-6 7-6s7 2.4 7 6',
    plus: 'M12 5v14M5 12h14',
    minus: 'M5 12h14',
    upload: 'M12 16V4M7 9l5-5 5 5M4 20h16',
    download: 'M12 4v12M7 11l5 5 5-5M4 20h16',
    chevron: 'M6 9l6 6 6-6',
    chevronR: 'M9 6l6 6-6 6',
    chevronL: 'M15 6l-6 6 6 6',
    back: 'M19 12H5M11 6l-6 6 6 6',
    close: 'M6 6l12 12M18 6 6 18',
    check: 'M5 12.5 10 17.5 19 7',
    more: 'M5 12h.01M12 12h.01M19 12h.01',
    sparkle: 'M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM19 16l.7 2.3L22 19l-2.3.7L19 22l-.7-2.3L16 19l2.3-.7z',
    copy: 'M8 8h12v12H8zM4 16V4h12',
    trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13',
    edit: 'M4 20h4L19 9l-4-4L4 16z',
    folderIn: 'M3 6h6l2 2h10v12H3zM12 11v6M9 14h6',
    grid: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
    list: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01',
    home: 'M4 11 12 4l8 7v9h-5v-6H9v6H4z',
    folder: 'M3 6h6l2 2h10v12H3z',
    admin: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6zM9 12l2 2 4-4',
    gear: 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1',
    history: 'M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5M12 7v5l3 2',
    pin: 'M9 4h6l-1 6 3 3H7l3-3zM12 13v8',
    send: 'M12 19V5M6 11l6-6 6 6',
    stop: 'M7 7h10v10H7z',
    undo: 'M9 14 4 9l5-5M4 9h11a5 5 0 0 1 0 10h-3',
    redo: 'M15 14l5-5-5-5M20 9H9a5 5 0 0 0 0 10h3',
    move: 'M12 3v18M3 12h18M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3',
    crop: 'M6 2v16h16M2 6h16v16',
    rotate: 'M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7',
    flip: 'M12 3v18M8 7 3 12l5 5zM16 7l5 5-5 5z',
    zoomIn: 'M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zM15.5 15.5 20 20M10.5 8v5M8 10.5h5',
    zoomOut: 'M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zM15.5 15.5 20 20M8 10.5h5',
    reset: 'M4 12a8 8 0 1 0 2.3-5.7L4 8.6M4 4v4.6h4.6',
    compare: 'M4 5h7v14H4zM13 5h7v14h-7z',
    contrast: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 3v18',
    focus: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5',
    sidebar: 'M3 4h18v16H3zM9 4v16',
    branch: 'M6 3v12M6 15a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM18 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM18 9c0 5-12 3-12 9',
    image: 'M3 4h18v16H3zM3 16l5-5 4 4 3-3 6 6',
    library: 'M4 4h4v16H4zM10 4h4v16h-4zM16 5l3.5-1 2.5 15.5-3.5 1z',
    projects: 'M3 7h18v13H3zM7 7V4h10v3',
    link: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1',
    external: 'M14 4h6v6M20 4l-9 9M18 14v6H4V6h6',
    book: 'M4 4h7a3 3 0 0 1 3 3v13a2 2 0 0 0-2-2H4zM20 4h-5a3 3 0 0 0-3 3v13a2 2 0 0 1 2-2h6z',
    archive: 'M3 4h18v4H3zM5 8v12h14V8M10 12h4',
    key: 'M8 15a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM11.5 11H21M18 11v3M15 11v2',
    lock: 'M5 11h14v10H5zM8 11V7a4 4 0 0 1 8 0v4',
    cloud: 'M7 18h10a4 4 0 0 0 .5-8A6 6 0 0 0 6 9.5 4.3 4.3 0 0 0 7 18z',
    offline: 'M3 3l18 18M8.5 16a5 5 0 0 1 7 0M5 12.5a10 10 0 0 1 4-2.3M2 9a15 15 0 0 1 4.4-2.7M14.5 10a10 10 0 0 1 4.5 2.5M17.5 6.3A15 15 0 0 1 22 9',
    logout: 'M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10',
    filter: 'M3 5h18l-7 8v6l-4 2v-8z',
    sun: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2v2M12 20v2M2 12h2M20 12h2',
    moon: 'M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z',
    eye: 'M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
    tag: 'M3 12V3h9l9 9-9 9z',
    warn: 'M12 3 2 20h20zM12 10v4M12 17h.01',
    info: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 11v6M12 7.5h.01',
    play: 'M8 5l11 7-11 7z',
    pause: 'M7 5h3v14H7zM14 5h3v14h-3z',
    hold: 'M7 4h10M7 20h10M8 4c0 5 8 5 8 8s-8 3-8 8M16 4c0 5-8 5-8 8s8 3 8 8',
    cmd: 'M9 6a3 3 0 1 0-3 3h3zM9 9V6M15 6a3 3 0 1 1 3 3h-3zM15 9V6M9 15a3 3 0 1 1-3-3h3zM9 15v3M15 15a3 3 0 1 0 3-3h-3zM15 15v3M9 9h6v6H9z',
  };
  function I(name, size, extra) {
    const d = UI[name] || UI.info;
    const s = size ? ` width="${size}" height="${size}"` : ' width="16" height="16"';
    return `<svg viewBox="0 0 24 24"${s} fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"${extra || ''}><path d="${d}"/></svg>`;
  }

 function html2node(s){const t=document.createElement('template');t.innerHTML=s;return t.content.firstElementChild}
  function toast(msg, o = {}) {
    let host = document.querySelector('.toasts');
    if (!host) { host = html2node('<div class="toasts" role="status" aria-live="polite"></div>'); document.body.appendChild(host); }
    const el = html2node(`<div class="toast ${o.tone || ''}"><span class="grow">${esc(msg)}</span>${o.action ? `<button type="button" data-ta>${esc(o.action.label)}</button>` : ''}<button type="button" class="x" aria-label="关闭提示">${I('close', 14)}</button></div>`);
    const parent=modal.matches(':modal')?modal:document.body
    if(host.parentElement!==parent)parent.append(host)
    host.appendChild(el);
    const kill = () => el.remove();
    el.querySelector('.x').addEventListener('click', kill);
    if (o.action) el.querySelector('[data-ta]').addEventListener('click', e => { e.stopPropagation();kill();o.action.run(); });
    setTimeout(kill, o.timeout || (o.action ? 6000 : 3600));
  }

 const now=Date.now(),D=86400000,H=3600000;
  const sources = [
    { id: 'tabler', name: 'Tabler', kind: 'Iconify', license: 'MIT', total: 5890, enabled: true, synced: true },
    { id: 'lucide', name: 'Lucide', kind: 'Iconify', license: 'ISC', total: 1540, enabled: true, synced: true },
    { id: 'phosphor', name: 'Phosphor', kind: 'Iconify', license: 'MIT', total: 9072, enabled: true, synced: false },
    { id: 'team', name: '设计组精选', kind: '本地 ZIP', license: '团队自有', total: 64, enabled: true, synced: true },
    { id: 'material', name: 'Material Symbols', kind: 'Iconify', license: 'Apache 2.0', total: 13200, enabled: false, synced: false },
  ];

  const members = [
    { id: 'u1', name: '林设计', login: 'lin', role: 'admin', status: 'active', created: now - 90 * D },
    { id: 'u2', name: '周开发', login: 'zhou', role: 'member', status: 'active', created: now - 80 * D },
    { id: 'u3', name: '陈运营', login: 'chen', role: 'member', status: 'active', created: now - 40 * D },
    { id: 'u4', name: '王实习', login: 'wang', role: 'member', status: 'disabled', created: now - 20 * D },
  ];

  const ai = {
    enabled: true,
    providers: [
      { id: 'p1', name: '云端服务 A', kind: 'OpenAI 兼容', base: 'https://api.example.com/v1', keySet: true, models: [
        { id: 'm1', name: 'Atlas Vector Pro', model: 'atlas-vector-pro', status: 'ok', enabled: true, isDefault: true, effort: true },
        { id: 'm2', name: 'Atlas Vector Mini', model: 'atlas-vector-mini', status: 'ok', enabled: true, isDefault: false, effort: true },
      ] },
      { id: 'p2', name: '内网推理服务', kind: '自定义兼容', base: 'http://10.0.8.12:8000/v1', keySet: true, models: [
        { id: 'm3', name: 'Local Glyph 7B', model: 'glyph-7b', status: 'fail', failReason: '连接超时：10.0.8.12:8000 无响应', enabled: false, isDefault: false, effort: false },
      ] },
    ],
  };

  const autoBackups = [
    { id: 'b1', project: '商城前台', at: now - 2 * D, reason: '覆盖导入前自动备份', size: '412 KB' },
    { id: 'b2', project: '管理后台', at: now - 8 * D, reason: '覆盖导入前自动备份', size: '298 KB' },
  ];
  const siteBackups = [
    { id: 's1', at: now - 6 * D, reason: '恢复整站前自动备份', size: '18.4 MB' },
  ];

 autoBackups.forEach((x,i)=>x.project=projects[i].name)
 sources.push({id:'remix',name:'Remix Icon',kind:'Iconify',license:'演示',total:200,enabled:false,synced:false})
 
  const tokens = [
    { id: 't1', name: 'Cursor 编程助手', prefix: 'rnv_8f2a', created: now - 12 * D, lastUsed: now - 2 * H, expires: now + 78 * D },
    { id: 't2', name: 'CI 构建机', prefix: 'rnv_c41d', created: now - 40 * D, lastUsed: now - 3 * D, expires: null },
  ];
 const state={tokens,role:'admin',members,ai,sources,autoBackups,siteBackups,offlineSync:true,profile:{login:'lin',name:person},get projects(){return projects},get offline(){return offline}}
 const S=()=>state,DAY=D;
 const actions={},on=(key,fn)=>actions[key]=fn;
 function save(){
   person=state.profile.name;avatar=person[0];document.body.classList.toggle('hasPortrait',!!state.profile.avatar)
   syncLibraries(sources)
   const list=ai.providers.flatMap(x=>x.models).filter(x=>x.enabled).sort((a,b)=>Number(b.isDefault)-Number(a.isDefault))
   activeModels=list.map(x=>x.name)
   if(!activeModels.includes(model)||view==='admin')model=activeModels[0]||''
   document.body.classList.toggle('aiOff',!ai.enabled)
   if(!ai.enabled)projects.forEach(r=>r.threads.forEach(t=>t.job=null))
 }
 function panel({title,sub='',body,foot='',w=560,onClose}){
   const account=['添加成员','添加服务商','令牌已创建'].includes(title)
   pop(title,'<div class="adm modal-body">'+body+'</div>','',account)
   modal.classList.add('adminForm')
   modal.style.setProperty('--width',w+'px')
   modal.querySelector('header h2').insertAdjacentHTML('beforeend','<small>'+esc(sub)+'</small>')
   modal.insertAdjacentHTML('beforeend','<footer class="modal-foot">'+foot+'</footer>')
   if(account)modal.classList.add('accountForm')
   else alignPanel()
   modal.addEventListener('close',()=>{onClose?.();modal.classList.remove('adminForm','accountForm')},{once:true})
   modal.querySelector('input:not([disabled])')?.focus({preventScroll:true})
   return {el:modal,close:()=>modal.close()}
 }
 const App={state,actions,toast,copy,save,modal:panel,render,update:()=>{if(['admin','profile'].includes(view))render()},
   uid:k=>k+(++uid),fmtDate:(t,full)=>new Date(t).toLocaleString('zh-CN',full?{dateStyle:'short',timeStyle:'short'}:{dateStyle:'short'}),
   ago:t=>Date.now()-t<D?'今天':Math.floor((Date.now()-t)/D)+' 天前',
   go:path=>go('draft',projects.find(x=>x.id===Number(path.split('/')[2]))||p),
   confirmNear:(el,o)=>{trigger=el;confirmBox(o.title,o.text,o.onOk,o.ok,o.danger===false?'primary':'danger')},
   select:({id,value,options,act,label,cls,disabled})=>opts(id,options.map(x=>[x.v,x.l+(x.meta?' · '+x.meta:'')]),value,label||'选择',cls).replace('<select','<select '+(disabled?'disabled ':'')+'data-select="'+act+'" data-value="'+esc(value)+'"')
 }
 document.addEventListener('click',e=>{
   if(e.target.closest('[data-close]')){modal.close();trigger?.focus({preventScroll:true});return}
   const el=e.target.closest('[data-act]')
   if(!el||el.getAttribute('aria-disabled')==='true')return
   if(el.dataset.act==='togglePw'){
     const input=el.parentElement.querySelector('input')
     input.type=input.type==='password'?'text':'password'
     el.textContent=input.type==='password'?'显示':'隐藏';return
   }
   if(!modal.contains(el))trigger=el
   actions[el.dataset.act]?.(el,e)
 })
 document.addEventListener('input',e=>actions[e.target.dataset.input]?.(e.target,e))
 document.addEventListener('change',e=>{
   const el=e.target
   actions[el.dataset.select]?.(el,el.value)
   actions[el.dataset.change]?.(el,e)
 })
 document.addEventListener('keydown',e=>{if(e.target.id==='adm-pv-base'&&e.key==='Enter')e.target.blur()})
  /* ---------- 页面级临时状态（不持久化） ---------- */
  const ui = {
    mq: '', mStatus: 'all', bkProj: 'all', exporting: null, restoring: null,
    syncing: {}, testing: {}, aiSel: null, baseDraft: {}, refreshing: false, pvModel: null, pvEffort: 'default',
    pf: { name: null, nameErr: '', avatarBusy: false, tkName: '', tkExp: '90', tkErr: '' },
  };

  /* ---------- 小工具 ---------- */
  const onAdmin = () => view==='admin';
  const refresh = () => { if(onAdmin())render();if(modal.open&&$('#libraryBody'))paintLibrary(); };
  const dis = (tip) => `aria-disabled="true" data-tip="${esc(tip)}"`;
  const sw = (o) => `<button type="button" class="switch" role="switch" ${o.id ? `id="${o.id}"` : ''} ${o.fk ? `data-focus-key="${o.fk}"` : ''} aria-checked="${!!o.on}" aria-label="${esc(o.label)}" ${o.off ? dis(o.off) : `data-act="${o.act}"`} ${o.data || ''}></button>`;
  const note = (tone, icon, html) => `<div class="adm-note ${tone}">${I(icon)}<div>${html}</div></div>`;
  const empty = (icon, title, text, action) => `<div class="empty"><div class="art">${I(icon, 28)}</div><h3>${title}</h3>${text ? `<p>${text}</p>` : ''}${action || ''}</div>`;
  function table(cols, rows) {
    const th = cols.map((c) => (typeof c === 'string' ? `<th scope="col">${c}</th>` : `<th scope="col" style="text-align:right">${c.l || '<span class="sr-only">操作</span>'}</th>`)).join('');
    return `<div class="table-wrap adm-table"><table class="t"><thead><tr>${th}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`;
  }
  const cards = (items) => `<div class="adm-cards" role="list">${items.join('')}</div>`;
  function fieldErr(input, msg) {
    const err = document.getElementById(input.id + '-err');
    if (msg) input.setAttribute('aria-invalid', 'true'); else input.removeAttribute('aria-invalid');
    if (err) { err.hidden = !msg; err.textContent = msg || ''; }
  }
  function genPw() {
    const c = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
    let s = '';
    for (let i = 0; i < 12; i++) s += c[Math.floor(Math.random() * c.length)];
    return `${s.slice(0, 4)}-${s.slice(4, 8)}-${s.slice(8)}`;
  }
  const rand = (k) => Array.from({ length: k }, () => 'abcdefghijklmnopqrstuvwxyz0123456789'[Math.floor(Math.random() * 36)]).join('');

  /* 输入法组字结束后补发一次 data-input（组字期间不重绘，避免打断中文输入） */
  document.addEventListener('compositionend', (e) => {
    const el = e.target.closest && e.target.closest('[data-input^="adm"],[data-input^="pf"]');
    if (el && App.actions[el.getAttribute('data-input')]) App.actions[el.getAttribute('data-input')](el, e);
  });
  const TABS = [
    { id: 'members', label: '成员账号', sub: '平台不开放注册，账号由管理员创建。停用后无法登录，其项目与历史记录保留。' },
    { id: 'backup', label: '备份与恢复', sub: '整站备份用于迁移与灾备；项目覆盖导入前自动留存，可单独还原。' },
    { id: 'sync', label: '离线同步', sub: '把外部图库同步到本地，内网断开时成员仍可检索与使用这些图标。' },
    { id: 'ai', label: 'AI 服务', sub: '配置模型服务商与可用模型。密钥仅保存在服务器，成员端不可见。', ai: true },
  ];
  /* ---------- 成员账号 ---------- */
  function memberRow(m, v) {
    const isMe = m.login === S().profile.login;
    const off = m.status === 'disabled';
    const who = `<div class="adm-who"><span class="avatar" aria-hidden="true" ${off ? 'style="opacity:.5"' : ''}>${portraitImage(m.name[0],isMe&&S().profile.avatar)}</span><div><b>${esc(m.name)}${isMe ? '<span class="tag accent">我</span>' : ''}</b><span class="mono">@${esc(m.login)}</span></div></div>`;
    const role = m.role === 'admin' ? '<span class="tag accent">管理员</span>' : '<span class="tag">成员</span>';
    const status = off ? '<span class="tag dot">停用</span>' : '<span class="tag ok dot">启用</span>';
    const created = `<span class="mono">${App.fmtDate(m.created)}</span>`;
    const reset = `<button class="btn sm" data-act="admResetPw" data-id="${m.id}" data-focus-key="${v}-mr-${m.id}">${I('key')}重置密码</button>`;
    const toggle = isMe ? `<button class="btn sm" ${dis('不能停用当前登录账号')}>停用</button>`
      : `<button class="btn sm ${off ? '' : 'danger'}" data-act="admToggleMember" data-id="${m.id}" data-focus-key="${v}-mt-${m.id}">${off ? '启用' : '停用'}</button>`;
    if (v === 't') return `<tr><td>${who}</td><td>${role}</td><td>${status}</td><td>${created}</td><td><div class="cell-actions">${reset}${toggle}</div></td></tr>`;
    return `<div class="adm-card" role="listitem"><div class="adm-card-head">${who}<span class="grow"></span>${status}</div><div class="adm-card-meta">${role}<span>创建于 ${created}</span></div><div class="adm-card-acts">${reset}${toggle}</div></div>`;
  }
  function membersTab() {
    const all = S().members, q = ui.mq.trim().toLowerCase();
    const n = { all: all.length, active: all.filter((m) => m.status === 'active').length, disabled: all.filter((m) => m.status === 'disabled').length };
    const list = all.filter((m) => (ui.mStatus === 'all' || m.status === ui.mStatus) && (!q || m.name.toLowerCase().includes(q) || m.login.toLowerCase().includes(q)));
    const seg = [['all', '全部'], ['active', '启用'], ['disabled', '停用']].map(([k, l]) => `<button type="button" role="radio" id="adm-ms-${k}" aria-checked="${ui.mStatus === k}" data-act="admMStatus" data-v="${k}">${l}<span class="adm-n mono">${n[k]}</span></button>`).join('');
    const bar = `<div class="toolbar"><div class="input-wrap search">${I('search')}<input class="input" id="adm-mq" type="search" placeholder="搜索昵称或登录名" aria-label="搜索成员" autocomplete="off" value="${esc(ui.mq)}" data-input="admMq"></div>
      <div class="seg" role="radiogroup" aria-label="按状态筛选">${seg}</div><span class="grow"></span><button class="btn primary" data-act="admAddMember">${I('plus')}添加成员</button></div>`;
    const count = `<p class="faint adm-count" aria-live="polite">共 <span class="mono">${list.length}</span> 位成员${list.length !== all.length ? `，全部 <span class="mono">${all.length}</span> 位` : ''}</p>`;
    const body = list.length ? table(['成员', '角色', '状态', '创建时间', { l: '操作' }], list.map((m) => memberRow(m, 't'))) + cards(list.map((m) => memberRow(m, 'c')))
      : empty('user', '没有匹配的成员', q ? `未找到昵称或登录名包含「${esc(ui.mq.trim())}」的成员。` : '当前筛选下没有成员。', '<button class="btn" data-act="admMClear">清除筛选</button>');
    return bar + count + body;
  }
  on('admMq', (el, ev) => { if (ev && ev.isComposing) return; ui.mq = el.value; App.update(); });
  on('admMStatus', (el) => { ui.mStatus = el.getAttribute('data-v'); App.update(); });
  on('admMClear', () => { ui.mq = ''; ui.mStatus = 'all'; App.update(); });

  on('admAddMember', () => {
    let role = 'member';
    const m = App.modal({
      title: '添加成员', sub: '账号创建后即可登录；登录名创建后不可修改', w: 560,
      body: `<form id="adm-am" class="form-grid" novalidate>
        <div class="field"><label for="adm-am-login">登录名 <span class="req">*</span></label><input class="input mono" id="adm-am-login" autocomplete="off" spellcheck="false" placeholder="例如 zhang" aria-describedby="adm-am-login-hint adm-am-login-err"><span class="hint" id="adm-am-login-hint">字母或数字开头，可含 - 和 _</span><span class="err" id="adm-am-login-err" role="alert" hidden></span></div>
        <div class="field"><label for="adm-am-name">显示昵称 <span class="req">*</span></label><input class="input" id="adm-am-name" maxlength="24" placeholder="例如 张前端" aria-describedby="adm-am-name-err"><span class="err" id="adm-am-name-err" role="alert" hidden></span></div>
        <div class="field full"><span class="field-label" id="adm-am-role-l">角色</span><div class="radio-row" role="radiogroup" aria-labelledby="adm-am-role-l">
          <button type="button" class="radio-card" role="radio" aria-checked="true" data-role="member"><b>成员</b><span>浏览与使用图标，管理项目草稿与发布</span></button>
          <button type="button" class="radio-card" role="radio" aria-checked="false" data-role="admin"><b>管理员</b><span>额外可管理成员、备份、离线同步与 AI 服务</span></button></div></div>
        <div class="field full"><label for="adm-am-pw">初始密码</label><div class="code-row"><input class="input mono" id="adm-am-pw" readonly value="${genPw()}"><button type="button" class="btn icon" data-pw-regen aria-label="重新生成初始密码">${I('reset')}</button><button type="button" class="btn" data-pw-copy>${I('copy')}复制</button></div><span class="hint">系统自动生成。请通过安全渠道告知对方，并提醒其登录后在个人资料中修改。</span></div>
      </form>`,
      foot: '<span class="grow"></span><button class="btn" data-close>取消</button><button class="btn primary" type="submit" form="adm-am">创建账号</button>',
    });
    const form = m.el.querySelector('#adm-am'), login = form.querySelector('#adm-am-login'), name = form.querySelector('#adm-am-name'), pw = form.querySelector('#adm-am-pw');
    const roles = [...m.el.querySelectorAll('[data-role]')];
    const pick = (b) => { role = b.getAttribute('data-role'); roles.forEach((x) => x.setAttribute('aria-checked', String(x === b))); };
    m.el.querySelector('section').addEventListener('click', (e) => {
      const r = e.target.closest('[data-role]');
      if (r) pick(r);
      if (e.target.closest('[data-pw-regen]')) pw.value = genPw();
      if (e.target.closest('[data-pw-copy]')) App.copy(pw.value, '初始密码');
    });
    m.el.querySelector('[role="radiogroup"]').addEventListener('keydown', (e) => {
      if (!/^Arrow/.test(e.key)) return;
      e.preventDefault();
      const nx = roles[(roles.indexOf(document.activeElement) + 1) % roles.length];
      nx.focus(); pick(nx);
    });
    [login, name].forEach((i) => i.addEventListener('input', () => fieldErr(i, '')));
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const l = login.value.trim(), nm = name.value.trim();
      const le = !l ? '请填写登录名' : !/^[a-z0-9][a-z0-9_-]{1,31}$/i.test(l) ? '登录名需 2–32 位，字母或数字开头，可含 - 和 _'
        : S().members.some((x) => x.login.toLowerCase() === l.toLowerCase()) ? `登录名「${l}」已被使用` : '';
      const ne = !nm ? '请填写显示昵称' : '';
      fieldErr(login, le); fieldErr(name, ne);
      if (le || ne) { (le ? login : name).focus(); return; }
      const mem = { id: App.uid('u'), name: nm, login: l, role, status: 'active', created: Date.now() };
      S().members.push(mem); App.save(); m.close(); refresh();
      App.toast(`已创建「${nm}」（@${l}），请将初始密码告知对方`, { tone: 'ok', action: { label: '撤销', run: () => { S().members = S().members.filter((x) => x.id !== mem.id); App.save(); refresh(); } } });
    });
  });

  on('admResetPw', (el) => {
    const mem = S().members.find((x) => x.id === el.getAttribute('data-id'));
    if (!mem) return;
    App.confirmNear(el, {
      title: `重置「${mem.name}」的密码？`, text: '原密码立即失效，该成员已登录的设备将全部退出。', ok: '重置密码', danger: false,
      // 等就近确认的 close 事件完成，再为临时密码面板注册关闭处理。
      onOk: () => modal.addEventListener('close', () => {
        const pw = genPw();
        const self = mem.login===S().profile.login;
        if(self)clearOtherSessions();
        const m = App.modal({
          onClose:()=>{if(self)go('login')},
          title: '临时密码已生成', sub: `${mem.name} · @${mem.login}`, w: 460,
          body: `<div class="adm-stack">${note('warn', 'warn', '临时密码<b>只显示这一次</b>，关闭后无法再次查看。请通过安全渠道告知对方，并提醒其登录后修改。')}<div class="code pf-secret" aria-label="临时密码">${pw}</div><div><button class="btn" data-copy autofocus>${I('copy')}复制密码</button></div></div>`,
          foot: '<span class="grow"></span><button class="btn primary" data-close>我已记下</button>',
        });
        m.el.querySelector('[data-copy]').addEventListener('click', () => App.copy(pw, '临时密码'));
      }, {once:true}),
    });
  });

  on('admToggleMember', (el) => {
    const mem = S().members.find((x) => x.id === el.getAttribute('data-id'));
    if (!mem || mem.login === S().profile.login) return;
    const set = (st) => { mem.status = st; App.save(); refresh(); };
    if (mem.status === 'disabled') {
      App.confirmNear(el, { title: `启用「${mem.name}」？`, text: '启用后该成员可立即使用原密码登录。', ok: '启用', danger: false,
        onOk: () => { set('active'); App.toast(`已启用「${mem.name}」`, { tone: 'ok', action: { label: '撤销', run: () => set('disabled') } }); } });
    } else {
      App.confirmNear(el, { title: `停用「${mem.name}」？`, text: '该成员会被立即退出且无法登录；其创建的项目、版本与历史记录保留，可随时重新启用。', ok: '停用',
        onOk: () => { set('disabled'); App.toast(`已停用「${mem.name}」`, { action: { label: '撤销', run: () => set('active') } }); } });
    }
  });

  /* ---------- 备份与恢复 ---------- */
  const STEPS = ['自动备份当前整站', '校验备份完整性', '切换数据目录', '完成'];
  const stepsHtml = (cur) => `<ol class="adm-steps" aria-label="恢复进度">${STEPS.map((s, i) => {
    const st = i < cur ? 'done' : i === cur ? 'cur' : '';
    return `<li class="adm-step ${st}" ${st === 'cur' ? 'aria-current="step"' : ''}><span class="n">${i < cur ? I('check', 12) : i === cur ? '<span class="spin"></span>' : i + 1}</span>${s}</li>`;
  }).join('')}</ol>`;
  function runSiteRestore(source, onTick) {
    ui.restoring = { step: 0, source };
    S().siteBackups.unshift({ id: App.uid('s'), at: Date.now(), reason: '恢复整站前自动备份', size: '18.6 MB' });
    S().siteBackups = S().siteBackups.slice(0, 5);
    App.save();
    const tick = (n) => { if (onTick) onTick(n); refresh(); };
    tick(0);
    const t = setInterval(() => {
      const n = ui.restoring.step + 1;
      if (n >= STEPS.length) {
        clearInterval(t); ui.restoring = null; tick(STEPS.length);
        App.toast(`整站已从${source}恢复，维护锁定已解除`, { tone: 'ok' });
        return;
      }
      ui.restoring.step = n; tick(n);
    }, 950);
  }
  function backupTab() {
    const s = S(), busy = !!ui.restoring, exp = ui.exporting;
    const siteRow = (b, v) => {
      const when = `<span class="mono">${App.fmtDate(b.at, true)}</span>`;
      const btn = `<button class="btn sm" ${busy ? dis('正在恢复整站，请稍候') : `data-act="admSiteRestore" data-id="${b.id}" data-focus-key="${v}-sr-${b.id}"`}>${I('history')}从此自动备份还原</button>`;
      if (v === 't') return `<tr><td>${when} <span class="faint">· ${App.ago(b.at)}</span></td><td>${esc(b.reason)}</td><td class="mono">${esc(b.size)}</td><td><div class="cell-actions">${btn}</div></td></tr>`;
      return `<div class="adm-card" role="listitem"><div class="adm-card-head"><b>${when}</b><span class="grow"></span><span class="mono faint">${esc(b.size)}</span></div><div class="adm-card-meta">${esc(b.reason)} · ${App.ago(b.at)}</div><div class="adm-card-acts">${btn}</div></div>`;
    };
    const projRow = (b, v) => {
      const when = `<span class="mono">${App.fmtDate(b.at, true)}</span>`;
      const btn = `<button class="btn sm" data-act="admProjRestore" data-id="${b.id}" data-focus-key="${v}-pr-${b.id}">${I('history')}还原此项目</button>`;
      if (v === 't') return `<tr><td><b>${esc(b.project)}</b></td><td>${when} <span class="faint">· ${App.ago(b.at)}</span></td><td>${esc(b.reason)}</td><td class="mono">${esc(b.size)}</td><td><div class="cell-actions">${btn}</div></td></tr>`;
      return `<div class="adm-card" role="listitem"><div class="adm-card-head"><b>${esc(b.project)}</b><span class="grow"></span><span class="mono faint">${esc(b.size)}</span></div><div class="adm-card-meta">${when}<span>${esc(b.reason)}</span></div><div class="adm-card-acts">${btn}</div></div>`;
    };
    const lock = busy ? `<div class="card card-pad adm-stack" role="status" aria-live="polite" style="margin-bottom:16px">${note('warn', 'lock', `<b>维护锁定中</b> · 正在从${esc(ui.restoring.source)}恢复整站，所有成员暂时无法操作，完成后自动解除。`)}${stepsHtml(ui.restoring.step)}</div>` : '';
    const exportCard = `<div class="card card-pad adm-stack"><div class="adm-row"><span class="adm-ico">${I('download', 18)}</span><h3 class="grow" style="font-size:16px">导出整站备份</h3></div>
      <p class="muted" style="font-size:13px">打包数据库与全部文件为 <span class="mono">.tar.gz</span>，用于迁移或灾备。导出期间平台照常可用。</p>
      ${exp != null ? `<div class="adm-bar" id="adm-export-pb" role="progressbar" aria-label="导出进度" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${exp}"><i id="adm-export-bar" style="width:${exp}%"></i></div>` : ''}
      <div><button class="btn primary" id="adm-export" data-act="admExport" ${exp != null || busy ? 'disabled' : ''}>${exp != null ? `<span class="spin"></span>正在打包 · <span class="mono">${exp}%</span>` : I('download') + '导出整站备份'}</button></div></div>`;
    const restoreCard = `<div class="card card-pad adm-stack adm-dz"><div class="adm-row"><span class="adm-ico danger">${I('upload', 18)}</span><h3 class="grow" style="font-size:16px">从备份恢复整站</h3><span class="tag danger">高风险</span></div>
      <p class="muted" style="font-size:13px">先上传并分析备份内容，确认无误后才会覆盖。覆盖前系统会自动备份当前整站，可随时从下方列表还原。</p>
      <div><button class="btn" id="adm-restore" ${busy ? dis('正在恢复整站，请稍候') : 'data-act="admRestore"'}>${I('upload')}上传备份并分析</button></div></div>`;
    const secA = `<section class="section" aria-labelledby="adm-bk-a">
      <div class="section-head"><h2 id="adm-bk-a">整站备份</h2><span class="tag accent">仅管理员</span><span class="faint" style="font-size:13px">包含全部项目、草稿、已发布版本、成员与平台配置</span></div>
      ${lock}<div class="adm-grid2">${exportCard}${restoreCard}</div>
      <h3 class="adm-sub">整站自动备份 <span class="mono faint">${s.siteBackups.length}</span></h3>
      <p class="faint adm-small">每次恢复整站前自动生成，保留最近 5 份；不会被覆盖恢复删除。</p>
      ${s.siteBackups.length ? table(['备份时间', '原因', '大小', { l: '操作' }], s.siteBackups.map((b) => siteRow(b, 't'))) + cards(s.siteBackups.map((b) => siteRow(b, 'c'))) : empty('archive', '暂无整站自动备份', '首次恢复整站前，系统会自动备份当前整站。')}
    </section>`;
    const names = [...new Set([...s.projects.map((p) => p.name), ...s.autoBackups.map((b) => b.project)])];
    const projOpts = [{ v: 'all', l: '全部项目', meta: String(s.autoBackups.length) }, ...names.map((nm) => ({ v: nm, l: nm, meta: String(s.autoBackups.filter((b) => b.project === nm).length) }))];
    const abs = s.autoBackups.filter((b) => ui.bkProj === 'all' || b.project === ui.bkProj).sort((a, b) => b.at - a.at);
    const secB = `<section class="section" aria-labelledby="adm-bk-b">
      <div class="section-head"><h2 id="adm-bk-b">单项目自动留存</h2><span class="grow"></span>${App.select({ id: 'adm-bk-proj', value: ui.bkProj, options: projOpts, act: 'admBkProj', label: '按项目筛选', cls: 'sm' })}</div>
      ${note('', 'info', '覆盖导入项目前，系统会自动留存该项目当前状态。<b>自动备份不会被覆盖导入删除</b>，每个项目保留最近 10 份，更早的自动清理。还原只影响对应项目，不影响其他项目与整站。')}
      <div style="margin-top:14px">${abs.length ? table(['项目', '留存时间', '原因', '大小', { l: '操作' }], abs.map((b) => projRow(b, 't'))) + cards(abs.map((b) => projRow(b, 'c')))
        : empty('archive', ui.bkProj === 'all' ? '暂无项目自动备份' : `「${esc(ui.bkProj)}」暂无自动备份`, '在项目中执行覆盖导入时会自动生成。', ui.bkProj !== 'all' ? '<button class="btn" data-act="admBkAll">查看全部项目</button>' : '')}</div>
    </section>`;
    return secA + secB;
  }
  on('admBkProj', (el, v) => { ui.bkProj = v; App.update(); });
  on('admBkAll', () => { ui.bkProj = 'all'; App.update(); });

  on('admExport', () => {
    if (ui.exporting != null) return;
    ui.exporting = 0; refresh();
    const t = setInterval(() => {
      ui.exporting = Math.min(100, ui.exporting + 8 + Math.round(Math.random() * 14));
      const b = document.getElementById('adm-export'), bar = document.getElementById('adm-export-bar'), pb = document.getElementById('adm-export-pb');
      if (b) b.innerHTML = `<span class="spin"></span>正在打包 · <span class="mono">${ui.exporting}%</span>`;
      if (bar) bar.style.width = ui.exporting + '%';
      if (pb) pb.setAttribute('aria-valuenow', ui.exporting);
      if (ui.exporting < 100) return;
      clearInterval(t); ui.exporting = null; refresh();
      App.toast(`整站备份已生成：rinova-site-${App.fmtDate(Date.now())}.tar.gz（18.6 MB）`, { tone: 'ok', action: { label: '下载', run: () => App.toast('已开始下载（演示）') } });
    }, 300);
  });

  on('admRestore', () => {
    if (ui.restoring) return;
    const FILE = 'rinova-site-2026-12-20.tar.gz';
    const st = { phase: 'pick', step: 0 };
    let timer = 0;
    const fileRow = () => `<div class="adm-file">${I('archive', 20)}<div class="grow"><b class="mono" style="font-size:13px">${FILE}</b><span class="faint mono" style="font-size:12px">18.2 MB</span></div>${st.phase === 'ready' ? '<button type="button" class="text-btn accent" data-rs="pick">更换文件</button>' : ''}</div>`;
    const body = () => {
      if (st.phase === 'pick') return `<button type="button" class="dropzone" data-rs="pick" style="width:100%" autofocus>${I('upload')}<b>选择整站备份文件</b><span class="faint" style="font-size:13px">支持 .tar.gz，由「导出整站备份」生成。仅分析，不会修改任何数据。</span></button>`;
      if (st.phase === 'analyzing') return `<div class="adm-stack">${fileRow()}<div class="adm-row" role="status"><span class="spin"></span><span>正在校验完整性并分析备份内容…</span></div></div>`;
      if (st.phase === 'ready') {
        return `<div class="adm-stack">${fileRow()}
          <div class="adm-stats">${[['5', '项目数'], ['81', '图标数'], ['7', '版本数'], ['4', '成员数']].map(([v, l]) => `<div class="stat"><b>${v}</b><span>${l}</span></div>`).join('')}</div>
          <dl class="kv"><dt>备份创建时间</dt><dd class="mono">2026-12-20 18:30</dd><dt>来源实例</dt><dd class="mono">icons.example.com</dd><dt>完整性校验</dt><dd><span class="tag ok">通过</span></dd></dl>
          ${note('danger', 'warn', '<b>影响说明</b>：覆盖恢复会用备份内容替换当前全部项目、草稿、已发布版本、成员与平台配置，备份时间之后的改动将丢失。恢复前系统会自动备份当前整站；恢复期间平台进入维护锁定，约 1 分钟。')}
          <div class="field"><label for="adm-rs-typed">请输入「恢复整站」以确认</label><input class="input" id="adm-rs-typed" autocomplete="off" placeholder="恢复整站"></div></div>`;
      }
      return `<div class="adm-stack" role="status" aria-live="polite">${st.phase === 'done' ? note('ok', 'check', '整站已恢复，维护锁定已解除。成员刷新页面即可继续使用。') : note('warn', 'lock', '<b>维护锁定中</b> · 所有成员暂时无法操作。可关闭此窗口，进度会保留在页面上。')}${stepsHtml(st.step)}</div>`;
    };
    const foot = () => ({
      pick: '<span class="grow"></span><button class="btn" data-close>取消</button>',
      analyzing: '<span class="grow"></span><button class="btn" data-close>取消</button>',
      ready: '<span class="grow"></span><button class="btn" data-close>取消</button><button class="btn danger solid" id="adm-rs-go" data-rs="go" disabled>覆盖恢复整站</button>',
      running: '<span class="grow"></span><button class="btn" disabled><span class="spin"></span>恢复中…</button>',
      done: '<span class="grow"></span><button class="btn primary" data-close>完成</button>',
    })[st.phase];
    const m = App.modal({ title: '上传备份并分析', sub: '分析阶段不会修改任何数据', w: 620, body: body(), foot: foot(), onClose: () => clearTimeout(timer) });
    const restoreBody=m.el.querySelector('.modal-body');
    const draw = (focusSel) => {
      if (!m.el.open||!restoreBody.isConnected) return;
      m.el.querySelector('.modal-body').innerHTML = body();
      m.el.querySelector('.modal-foot').innerHTML = foot();
      const f = focusSel && m.el.querySelector(focusSel);
      if (f) f.focus();
    };
    const lifetime=new AbortController();m.el.addEventListener('close',()=>lifetime.abort(),{once:true});
    m.el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-rs]');
      if (!b) return;
      if (b.getAttribute('data-rs') === 'pick') {
        st.phase = 'analyzing'; draw('.modal-foot .btn');
        timer = setTimeout(() => { st.phase = 'ready'; draw('#adm-rs-typed'); }, 1300);
      } else if (m.el.querySelector('#adm-rs-typed').value.trim() === '恢复整站') {
        st.phase = 'running'; draw();
        runSiteRestore('上传的备份', (n) => { st.step = n; if (n >= STEPS.length) st.phase = 'done'; draw(st.phase === 'done' ? '.modal-foot .primary' : null); });
      }
    },{signal:lifetime.signal});
    m.el.addEventListener('input', (e) => {
      if (e.target.id !== 'adm-rs-typed') return;
      m.el.querySelector('#adm-rs-go').disabled = e.target.value.trim() !== '恢复整站';
    },{signal:lifetime.signal});
  });

  on('admSiteRestore', (el) => {
    const b = S().siteBackups.find((x) => x.id === el.getAttribute('data-id'));
    if (!b || ui.restoring) return;
    const when = App.fmtDate(b.at, true);
    App.confirmNear(el, { title: '从此自动备份还原整站？', text: `整站将回到 <span class="mono">${when}</span> 的状态。还原前会先自动备份当前整站；期间平台维护锁定约 1 分钟。`, ok: '还原整站',
      onOk: () => runSiteRestore(`自动备份（${when}）`) });
  });
  on('admProjRestore', (el) => {
    const b = S().autoBackups.find((x) => x.id === el.getAttribute('data-id'));
    if (!b) return;
    const when = App.fmtDate(b.at, true);
    App.confirmNear(el, { title: `还原「${b.project}」？`, text: `项目草稿与配置将回到 <span class="mono">${when}</span> 的状态，已发布版本不受影响。还原前会再自动留存一份当前状态。`, ok: '还原此项目',
      onOk: () => {
        S().autoBackups.unshift({ id: App.uid('b'), project: b.project, at: Date.now(), reason: '还原前自动备份', size: b.size });
        App.save(); refresh();
        const p = S().projects.find((x) => x.name === b.project);
        App.toast(`「${b.project}」已还原到 ${when}`, { tone: 'ok', action: p ? { label: '查看项目', run: () => App.go(`#/wb/${p.id}/drafts`) } : null });
      } });
  });

  /* ---------- 离线同步 ---------- */
  const SCHED = [{ v: 'off', l: '关闭' }, { v: 'daily', l: '每天' }, { v: 'weekly', l: '每周' }];
  function ensureSources() {
    let changed = false;
    S().sources.forEach((src, i) => {
      if (src.schedule === undefined) { src.schedule = src.synced ? (i % 2 ? 'weekly' : 'daily') : 'off'; changed = true; }
      if (src.synced && !src.syncedAt) { src.syncedAt = Date.now() - (i + 1) * 7 * 3600e3; changed = true; }
      
    });
    if (changed) App.save();
  }
  function srcRow(src, v) {
    const busy = !!ui.syncing[src.id];
    let status;
    if (busy) status = '<span class="tag accent"><span class="spin"></span>同步中</span>';
    else if (src.error) status = `<span class="tag danger dot">失败</span> <button class="text-btn accent" data-act="admSync" data-id="${src.id}">重试</button><span class="adm-reason">${esc(src.error)}${src.cache?' · 保留服务器副本':''}</span>`;
    else if (src.synced) status = `<span class="tag ok dot">已同步 · ${App.ago(src.syncedAt)}</span>`;
    else status = '<span class="tag">未同步</span>';
    const syncBtn = `<button class="btn sm" data-focus-key="${v}-sy-${src.id}" ${busy ? 'disabled' : !src.enabled ? dis('启用该图库后才能同步') : `data-act="admSync" data-id="${src.id}"`}>${busy ? '<span class="spin"></span>同步中' : I('reset') + '立即同步'}</button>`;
    let sched = App.select({ id: `adm-sch-${v}-${src.id}`, value: src.schedule, options: SCHED, act: 'admSchedule', cls: 'sm', label: `${src.name} 定时同步` });
    const block = !src.synced ? '首次同步完成后才能设置定时' : !src.enabled ? '启用该图库后才能设置定时' : '';
    if (block) sched = sched.replace('<select ', `<select disabled title="${esc(block)}" `);
    if (!S().offlineSync && src.schedule !== 'off' && !block) sched += ' <span class="tag warn">已暂停</span>';
    const en = sw({ fk: `${v}-en-${src.id}`, on: src.enabled, act: 'admSrcEnable', label: `启用 ${src.name}`, data: `data-id="${src.id}"` });
    const name = `<div class="adm-who"><span class="adm-ico" aria-hidden="true">${I('library', 16)}</span><div><b>${esc(src.name)}</b><span class="faint" style="font-size:12px">${esc(src.kind)}</span></div></div>`;
    const total = `<span class="mono">${src.total.toLocaleString('zh-CN')}</span>`;
    if (v === 't') return `<tr ${src.enabled ? '' : 'style="color:var(--ink-3)"'}><td>${name}</td><td>${esc(src.license)}</td><td style="text-align:right">${total}</td><td>${status}</td><td>${sched}</td><td>${en}</td><td><div class="cell-actions">${syncBtn}</div></td></tr>`;
    return `<div class="adm-card" role="listitem"><div class="adm-card-head">${name}<span class="grow"></span><span class="adm-sw-l">启用</span>${en}</div><div class="adm-card-meta"><span>${esc(src.license)}</span><span>${total} 枚</span>${status}</div><div class="adm-card-acts">${syncBtn}<span class="grow"></span><span class="adm-sw-l">定时</span>${sched}</div></div>`;
  }
  function syncTab() {
    ensureSources();
    const s = S(), srcs = s.sources;
    const synced = srcs.filter((x) => x.synced);
    const local = synced.reduce((a, x) => a + x.total, 0);
    const master = `<div class="card card-pad adm-stack"><div class="adm-row" style="gap:14px"><span class="adm-ico">${I(s.offlineSync ? 'cloud' : 'offline', 18)}</span>
      <div class="grow"><b id="adm-os-l">离线同步</b><p class="muted" style="font-size:13px">开启后按各图库的定时计划把图标同步到本地；内网断开时，成员仍可在创作台检索与使用已同步的图库。</p></div>
      ${sw({ id: 'adm-offline-sync', on: s.offlineSync, act: 'admOfflineSync', label: '离线同步' })}</div>
      ${s.offlineSync ? '' : note('warn', 'pause', '离线同步已关闭：所有定时计划暂停执行，已同步的图标仍可使用；需要时仍可对单个图库「立即同步」。')}
      <div class="hint-row"><span>已同步 <b class="mono" style="color:var(--ink)">${synced.length}/${srcs.length}</b> 个图库</span><span>本地图标 <b class="mono" style="color:var(--ink)">${local.toLocaleString('zh-CN')}</b> 枚</span>${s.offline ? '<span class="tag warn">当前为内网离线模式，在线图库无法同步</span>' : ''}</div></div>`;
    const list = srcs.length ? table(['图库', '许可', { l: '图标数' }, '同步状态', '定时', '启用', { l: '操作' }], srcs.map((x) => srcRow(x, 't'))) + cards(srcs.map((x) => srcRow(x, 'c')))
      : empty('library', '还没有外部图库', '在创作台的外部图库中添加 Iconify 集合或上传本地 ZIP 后，会出现在这里。');
    return `<section class="section">${master}</section><section class="section" aria-labelledby="adm-src-l"><div class="section-head"><h2 id="adm-src-l">图库来源</h2><span class="faint" style="font-size:13px">停用的图库对成员隐藏，已同步数据保留</span></div>${list}</section>`;
  }
  function syncSource(id,simulateFailure=false) {
    const src = S().sources.find((x) => x.id === id);
    if (!src || ui.syncing[id]) return;
    src.enabled=true;
    ui.syncing[id] = true; src.error = null; App.save(); refresh();
    setTimeout(() => {
      delete ui.syncing[id];
      const cur = S().sources.find((x) => x.id === id);
      if (!cur) return refresh();
      if (simulateFailure||(S().offline && cur.kind === 'Iconify')) {
        cur.error=simulateFailure?'模拟限流 · 429':'内网离线：无法连接 api.iconify.design';
        App.toast(`「${cur.name}」同步失败`, { tone: 'danger', action: { label: '重试', run: () => syncSource(id) } });
      } else {
        cur.synced = true; cur.syncedAt = Date.now(); cur.error = null;cur.cache=clone(cur.samples);cur.revision=(cur.revision||0)+1;
        App.toast(`「${cur.name}」已同步 ${cur.total.toLocaleString('zh-CN')} 枚图标`, { tone: 'ok' });
      }
      App.save(); refresh();
    }, 1500);
  }
  on('admSync', (el) => syncSource(el.getAttribute('data-id')));
  on('admSchedule', (el, v) => {
    const src = S().sources.find((x) => x.id === el.id.split('-').pop());
    if (!src || src.schedule === v) return;
    src.schedule = v; App.save(); refresh();
    const l = { daily: '每天', weekly: '每周' }[v];
    App.toast(v === 'off' ? `已关闭「${src.name}」的定时同步` : `「${src.name}」将${l}自动同步${S().offlineSync ? '' : '（离线同步开启后生效）'}`);
  });
  on('admSrcEnable', (el) => {
    const src = S().sources.find((x) => x.id === el.getAttribute('data-id'));
    if (!src) return;
    const flip = () => { src.enabled = !src.enabled;src.blocked=!src.enabled; App.save(); refresh(); };
    flip();
    App.toast(src.enabled ? `已启用「${src.name}」` : `已停用「${src.name}」，成员端不再显示`, { action: { label: '撤销', run: flip } });
  });
  on('admOfflineSync', () => {
    const flip = () => { S().offlineSync = !S().offlineSync; App.save(); refresh(); };
    flip();
    App.toast(S().offlineSync ? '离线同步已开启，定时计划恢复执行' : '离线同步已关闭，定时计划暂停；仍可手动同步', { action: { label: '撤销', run: flip } });
  });

  /* ---------- AI 服务 ---------- */
  const KINDS = [{ v: 'OpenAI 兼容', l: 'OpenAI 兼容' }, { v: '自定义兼容', l: '自定义兼容' }];
  const EFFORTS = [{ v: 'default', l: '默认' }, { v: 'off', l: '关闭' }, { v: 'low', l: '低' }, { v: 'medium', l: '中' }, { v: 'high', l: '高' }];
  const curProv = () => S().ai.providers.find((p) => p.id === ui.aiSel);
  function findModel(el) {
    const p = S().ai.providers.find((x) => x.id === el.getAttribute('data-pid'));
    return { p, m: p && p.models.find((x) => x.id === el.getAttribute('data-id')) };
  }
  /* 连接配置变更：重置测试结果；未通过测试的模型不可启用，因此一并停用 */
  function resetModels(list) {
    let lostDefault = false;
    list.forEach((m) => { m.status = 'untested'; m.failReason = undefined; m.dirty = true; m.enabled = false; if (m.isDefault) { m.isDefault = false; lostDefault = true; } });
    return { n: list.length, lostDefault };
  }
  const resetMsg = (r) => (r.n ? `，${r.n} 个模型需重新测试${r.lostDefault ? '，请重新指定平台默认模型' : ''}` : '');
  function provStatus(p) {
    if (p.models.some((m) => ui.testing[m.id])) return { c: 'busy', l: '测试中' };
    const k = p.models.filter((m) => m.enabled).length;
    if (k) return { c: 'ok', l: `${k} 个可用` };
    if (p.models.some((m) => m.status === 'fail')) return { c: 'fail', l: '连接失败' };
    return { c: '', l: '未就绪' };
  }
  function modelRow(p, m, v) {
    const t = ui.testing[m.id];
    let st;
    if (t === 'queued') st = '<span class="tag"><span class="spin"></span>排队中</span>';
    else if (t === 'testing') st = '<span class="tag ai"><span class="spin"></span>测试中</span>';
    else if (m.status === 'ok') st = '<span class="tag ok dot">连通 · SVG 合规</span>';
    else if (m.status === 'fail') st = `<span class="tag danger dot">未通过</span><span class="adm-reason">${esc(m.failReason || '连接失败')}</span>`;
    else st = `<span class="tag">未测试</span>${m.dirty ? '<span class="adm-reason warn">配置已变更，需重新测试</span>' : ''}`;
    const data = `data-pid="${p.id}" data-id="${m.id}"`;
    const test = `<button class="btn xs ai-line" data-act="admTest" ${data} data-focus-key="${v}-ts-${m.id}" ${t ? 'disabled' : ''}>${t ? '<span class="spin"></span>' : ''}测试连接</button>`;
    const en = sw({ fk: `${v}-me-${m.id}`, on: m.enabled, act: 'admModelEnable', label: `启用 ${m.name}`, data, off: t ? '测试进行中' : (!m.enabled && m.status !== 'ok') ? '测试连接通过后才能启用' : '' });
    const def = m.isDefault ? '<span class="tag ai">默认</span>' : `<button class="btn xs ghost" ${m.enabled ? `data-act="admDefault" ${data} data-focus-key="${v}-df-${m.id}"` : dis('启用后才能设为平台默认')}>设为平台默认</button>`;
    const acts = `<button class="btn ghost icon xs" data-act="admEditModel" ${data} aria-label="编辑模型 ${esc(m.name)}" data-tip="编辑">${I('edit', 14)}</button><button class="btn ghost icon xs" data-act="admDelModel" ${data} aria-label="删除模型 ${esc(m.name)}" data-tip="删除">${I('trash', 14)}</button>`;
    const name = `<div class="adm-who"><div><b>${esc(m.name)}</b><span class="mono">${esc(m.model)}</span></div></div>`;
    if (v === 't') return `<tr><td>${name}</td><td><div class="adm-row" style="gap:8px">${test}${st}</div></td><td>${en}</td><td>${def}</td><td><div class="cell-actions">${acts}</div></td></tr>`;
    return `<div class="adm-card" role="listitem"><div class="adm-card-head">${name}<span class="grow"></span>${def}</div><div class="adm-card-meta">${st}</div><div class="adm-card-acts">${test}<span class="grow"></span><span class="adm-sw-l">启用</span>${en}${acts}</div></div>`;
  }
  function providerDetail(p) {
    const base = ui.baseDraft[p.id] != null ? ui.baseDraft[p.id] : p.base;
    const head = `<div class="adm-dhead"><div class="grow"><h2>${esc(p.name)}</h2><span class="faint" style="font-size:12px">${esc(p.kind)} · <span class="mono">${p.models.length}</span> 个模型</span></div><button class="btn sm danger" data-act="admDelProv" data-id="${p.id}">${I('trash')}删除服务商</button></div>`;
    const conn = `<div class="card-pad form-grid">
      <div class="field"><span class="field-label" id="adm-pv-kind-l">接口类型</span>${App.select({ id: 'adm-pv-kind', value: p.kind, options: KINDS, act: 'admProvKind', label: '接口类型' })}</div>
      <div class="field"><label for="adm-pv-base">Base URL</label><input class="input mono" id="adm-pv-base" value="${esc(base)}" spellcheck="false" autocomplete="off" data-input="admBaseDraft" data-change="admBaseCommit" aria-describedby="adm-pv-base-hint adm-pv-base-err"><span class="hint" id="adm-pv-base-hint">按 Enter 或移出输入框保存</span><span class="err" id="adm-pv-base-err" role="alert" hidden></span></div>
      <div class="field full"><span class="field-label">API Key</span><div class="adm-row" style="gap:8px">${p.keySet ? `<span class="tag ok">${I('lock', 12)}已设置 · 不回显</span>` : '<span class="tag warn">未设置</span>'}<button class="btn sm" data-act="admChangeKey">${p.keySet ? '更换密钥' : '设置密钥'}</button></div><span class="hint">密钥加密保存，保存后不回显。</span></div>
      <div class="full">${note('', 'info', '修改接口类型、Base URL 或密钥后，该服务商下的模型测试结果会重置，需重新测试通过才能启用。')}</div></div>`;
    const mhead = `<div class="adm-dhead adm-mhead"><div class="grow"><h3>模型 <span class="mono faint">${p.models.length}</span></h3></div><button class="btn sm ai-line" data-act="admAddModel">${I('plus')}添加模型</button></div>`;
    const dirty = p.models.some((m) => m.dirty) ? `<div style="padding:0 20px 12px">${note('warn', 'warn', '连接配置已变更，相关模型已停用并重置测试结果。请逐个「测试连接」，通过后重新启用。')}</div>` : '';
    const body = p.models.length ? table(['模型', '连接测试', '启用', '平台默认', { l: '' }], p.models.map((m) => modelRow(p, m, 't'))) + cards(p.models.map((m) => modelRow(p, m, 'c')))
      : `<div style="padding:0 20px 20px">${empty('sparkle', '还没有模型', '添加模型并测试连接通过后，才能对成员启用。', `<button class="btn ai" data-act="admAddModel">${I('plus')}添加模型</button>`)}</div>`;
    return `<div class="card adm-detail">${head}${conn}${mhead}${dirty}${body}</div>`;
  }
  function memberPreview() {
    const ai = S().ai;
    const models = [];
    ai.providers.forEach((p) => p.models.forEach((m) => { if (m.enabled) models.push({ m, pname: p.name }); }));
    let inner;
    if (!ai.enabled) inner = note('', 'info', '全局 AI 服务已关闭，成员端不显示 AI 创作入口。');
    else if (!models.length) inner = note('warn', 'warn', '没有已启用的模型。成员打开 AI 创作时会看到「管理员尚未配置可用模型」。');
    else {
      const def = models.find((x) => x.m.isDefault) || models[0];
      if (!models.some((x) => x.m.id === ui.pvModel)) ui.pvModel = def.m.id;
      const cur = models.find((x) => x.m.id === ui.pvModel).m;
      inner = `<div class="form-grid">
        <div class="field"><span class="field-label">模型</span>${App.select({ id: 'adm-pv-model', value: ui.pvModel, options: models.map((x) => ({ v: x.m.id, l: x.m.name + (x.m.isDefault ? ' · 默认' : ''), meta: x.pname })), act: 'admPvModel', label: '成员端预览：模型' })}<span class="hint">仅列出已启用的模型，共 <span class="mono">${models.length}</span> 个</span></div>
        <div class="field"><span class="field-label">推理强度</span>${App.select({ id: 'adm-pv-effort', value: cur.effort ? ui.pvEffort : 'default', options: EFFORTS, act: 'admPvEffort', label: '成员端预览：推理强度', disabled: !cur.effort })}<span class="hint">${cur.effort ? '服务商可能忽略推理强度设置' : '该模型不支持推理强度，成员端不可调整'}</span></div></div>`;
    }
    return `<div class="card card-pad adm-stack adm-preview"><div class="adm-row" style="gap:8px"><h3 class="grow" style="font-size:15px">成员端预览</h3><span class="tag ai">${I('sparkle', 12)}AI 创作</span></div><p class="faint" style="font-size:13px">成员在 AI 创作面板中看到的模型与推理选项，随上方配置实时变化。</p>${inner}</div>`;
  }
  function aiTab() {
    const ai = S().ai;
    if (!curProv()) ui.aiSel = ai.providers[0] ? ai.providers[0].id : null;
    const p = curProv();
    const head = `<div class="card card-pad adm-row adm-ai-head" style="gap:14px"><span class="adm-ico ai">${I('sparkle', 18)}</span>
      <div class="grow"><b>全局 AI 服务</b><p class="muted" style="font-size:13px">${ai.enabled ? '已开启：成员可在工作台使用 AI 创作，且只能选择已启用的模型。' : '已关闭：成员端隐藏 AI 创作入口；服务商与模型配置保留。'}</p></div>
      <button class="btn sm" id="adm-ai-refresh" data-act="admAiRefresh" ${ui.refreshing ? 'disabled' : ''}>${ui.refreshing ? '<span class="spin"></span>刷新中' : I('reset') + '刷新'}</button>
      ${sw({ id: 'adm-ai-global', on: ai.enabled, act: 'admAiGlobal', label: '全局 AI 服务' })}</div>`;
    const items = ai.providers.map((x) => {
      const s = provStatus(x);
      return `<button type="button" class="adm-prov" id="adm-pv-${x.id}" data-act="admPickProv" data-id="${x.id}" aria-current="${x.id === ui.aiSel}"><span class="adm-dot ${s.c}" aria-hidden="true"></span><b>${esc(x.name)}</b><span class="meta">${esc(x.kind)} · <span class="mono">${x.models.length}</span> 个模型 · ${s.l}</span></button>`;
    }).join('');
    const list = `<nav class="card" aria-label="服务商"><div class="adm-plist-head">服务商 · ${ai.providers.length}</div>${items || '<p class="faint" style="padding:14px;font-size:13px">暂无服务商</p>'}<div style="padding:12px"><button class="btn ai-line block" data-act="admAddProvider">${I('plus')}添加服务商</button></div></nav>`;
    const detail = p ? providerDetail(p) : empty('sparkle', '还没有 AI 服务商', '添加 OpenAI 兼容或自定义兼容的服务商，再为其添加模型并测试连接。', `<button class="btn ai" data-act="admAddProvider">${I('plus')}添加服务商</button>`);
    return `<div style="padding-top:20px">${head}${ai.enabled ? '' : note('warn', 'info', '全局 AI 服务已关闭。你仍可继续配置与测试，开启后立即对成员生效。')}<div class="adm-md">${list}<div class="adm-stack">${detail}${memberPreview()}</div></div></div>`;
  }
  on('admPickProv', (el) => { ui.aiSel = el.getAttribute('data-id'); App.update(); });
  on('admPvModel', (el, v) => { ui.pvModel = v; App.update(); });
  on('admPvEffort', (el, v) => { ui.pvEffort = v; App.update(); });
  on('admAiRefresh', () => {
    ui.refreshing = true; refresh();
    setTimeout(() => { ui.refreshing = false; refresh(); App.toast('服务状态已刷新'); }, 900);
  });
  on('admAiGlobal', (el) => {
    const ai = S().ai;
    if (!ai.enabled) { ai.enabled = true; App.save(); refresh(); App.toast('全局 AI 服务已开启，成员端立即可用', { tone: 'ai' }); return; }
    App.confirmNear(el, { title: '关闭全局 AI 服务？', text: '成员端将隐藏 AI 创作入口，进行中的生成会被中止。配置保留，可随时重新开启。', ok: '关闭',
      onOk: () => { ai.enabled = false; App.save(); refresh(); App.toast('全局 AI 服务已关闭', { action: { label: '撤销', run: () => { ai.enabled = true; App.save(); refresh(); } } }); } });
  });
  on('admProvKind', (el, v) => {
    const p = curProv();
    if (!p || p.kind === v) return;
    p.kind = v; const r = resetModels(p.models); App.save(); refresh();
    App.toast(`接口类型已改为「${v}」${resetMsg(r)}`, { tone: 'ai' });
  });
  on('admBaseDraft', (el) => { if (ui.aiSel) ui.baseDraft[ui.aiSel] = el.value; });
  on('admBaseCommit', (el) => {
    const p = curProv();
    if (!p) return;
    const v = el.value.trim();
    if (!/^https?:\/\/\S+$/.test(v)) { fieldErr(el, '请输入以 http:// 或 https:// 开头的地址'); return; }
    fieldErr(el, '');
    delete ui.baseDraft[p.id];
    if (v === p.base) return;
    p.base = v; const r = resetModels(p.models); App.save(); refresh();
    App.toast(`Base URL 已保存${resetMsg(r)}`, { tone: 'ai' });
  });
  on('admChangeKey', () => {
    const p = curProv();
    if (!p) return;
    const m = App.modal({
      title: p.keySet ? '更换 API Key' : '设置 API Key', sub: p.name, w: 480,
      body: `<form id="adm-ck" novalidate><div class="field"><label for="adm-ck-key">新的 API Key <span class="req">*</span></label><div class="input-wrap">${I('key')}<input class="input mono" id="adm-ck-key" type="password" autocomplete="off" style="padding-right:60px" aria-describedby="adm-ck-key-hint adm-ck-key-err"><button type="button" class="btn ghost xs clear" data-act="togglePw" aria-label="显示密钥">显示</button></div><span class="hint" id="adm-ck-key-hint">密钥加密保存，保存后不回显。更换后该服务商下的模型需重新测试连接。</span><span class="err" id="adm-ck-key-err" role="alert" hidden></span></div></form>`,
      foot: '<span class="grow"></span><button class="btn" data-close>取消</button><button class="btn primary" type="submit" form="adm-ck">保存密钥</button>',
    });
    const k = m.el.querySelector('#adm-ck-key');
    k.addEventListener('input', () => fieldErr(k, ''));
    m.el.querySelector('form').addEventListener('submit', (e) => {
      e.preventDefault();
      if (!k.value.trim()) { fieldErr(k, '请输入 API Key'); k.focus(); return; }
      p.keySet = true; const r = resetModels(p.models); App.save(); m.close(); refresh();
      App.toast(`密钥已加密保存${resetMsg(r)}`, { tone: 'ai' });
    });
  });
  on('admAddProvider', () => {
    const m = App.modal({
      title: '添加服务商', sub: '支持 OpenAI 兼容接口与自定义兼容接口', w: 560,
      body: `<form id="adm-ap" class="form-grid" novalidate>
        <div class="field full"><label for="adm-ap-name">名称 <span class="req">*</span></label><input class="input" id="adm-ap-name" maxlength="32" placeholder="例如 云端服务 B" aria-describedby="adm-ap-name-err"><span class="err" id="adm-ap-name-err" role="alert" hidden></span></div>
        <div class="field full"><span class="field-label">接口类型</span>${App.select({ id: 'adm-ap-kind', value: KINDS[0].v, options: KINDS, act: 'admApKind', label: '接口类型' })}</div>
        <div class="field full"><label for="adm-ap-base">Base URL <span class="req">*</span></label><input class="input mono" id="adm-ap-base" placeholder="https://api.example.com/v1" spellcheck="false" autocomplete="off" aria-describedby="adm-ap-base-err"><span class="err" id="adm-ap-base-err" role="alert" hidden></span></div>
        <div class="field full"><label for="adm-ap-key">API Key</label><div class="input-wrap">${I('key')}<input class="input mono" id="adm-ap-key" type="password" autocomplete="off" style="padding-right:60px" aria-describedby="adm-ap-key-hint"><button type="button" class="btn ghost xs clear" data-act="togglePw" aria-label="显示密钥">显示</button></div><span class="hint" id="adm-ap-key-hint">密钥加密保存，保存后不回显。内网服务无需密钥可留空。</span></div>
      </form>`,
      foot: '<span class="grow"></span><button class="btn" data-close>取消</button><button class="btn primary" type="submit" form="adm-ap">确定添加</button>',
    });
    const g = (id) => m.el.querySelector('#' + id);
    ['adm-ap-name', 'adm-ap-base'].forEach((id) => g(id).addEventListener('input', () => fieldErr(g(id), '')));
    g('adm-ap').addEventListener('submit', (e) => {
      e.preventDefault();
      const name = g('adm-ap-name').value.trim(), base = g('adm-ap-base').value.trim();
      const ne = !name ? '请填写服务商名称' : S().ai.providers.some((x) => x.name === name) ? '已有同名服务商' : '';
      const be = !base ? '请填写 Base URL' : !/^https?:\/\/\S+$/.test(base) ? '请输入以 http:// 或 https:// 开头的地址' : '';
      fieldErr(g('adm-ap-name'), ne); fieldErr(g('adm-ap-base'), be);
      if (ne || be) { g(ne ? 'adm-ap-name' : 'adm-ap-base').focus(); return; }
      const p = { id: App.uid('p'), name, kind: g('adm-ap-kind').getAttribute('data-value'), base, keySet: !!g('adm-ap-key').value.trim(), models: [] };
      S().ai.providers.push(p); ui.aiSel = p.id; App.save(); m.close(); refresh();
      App.toast(`已添加「${name}」，下一步：添加模型并测试连接`, { tone: 'ai', action: { label: '添加模型', run: () => {if(view==='admin'&&sub===3){trigger=$('[data-act=admAddModel]');trigger?.scrollIntoView({block:'center'});App.actions.admAddModel()}} } });
    });
  });
  on('admApKind', (el, v) => { el.setAttribute('data-value', v);  });
  on('admDelProv', (el) => {
    const p = curProv();
    if (!p) return;
    App.confirmNear(el, { title: `删除服务商「${p.name}」？`, text: `其下 ${p.models.length} 个模型将一并删除，成员端不再可选。密钥会从服务器清除。`, ok: '删除',
      onOk: () => {
        const hadDefault = p.models.some((m) => m.isDefault);
        S().ai.providers = S().ai.providers.filter((x) => x.id !== p.id); ui.aiSel = null; App.save(); refresh();
        App.toast(`已删除「${p.name}」${hadDefault ? '，请重新指定平台默认模型' : ''}`);
      } });
  });

  function modelModal(p, m) {
    const md = App.modal({
      title: m ? '编辑模型' : '添加模型', sub: p.name, w: 500,
      body: `<form id="adm-md" class="adm-stack" novalidate>
        <div class="field"><label for="adm-md-name">显示名称 <span class="req">*</span></label><input class="input" id="adm-md-name" maxlength="40" value="${m ? esc(m.name) : ''}" placeholder="例如 Atlas Vector Pro" aria-describedby="adm-md-name-hint adm-md-name-err"><span class="hint" id="adm-md-name-hint">成员在 AI 创作中看到的名称</span><span class="err" id="adm-md-name-err" role="alert" hidden></span></div>
        <div class="field"><label for="adm-md-id">模型 ID <span class="req">*</span></label><input class="input mono" id="adm-md-id" value="${m ? esc(m.model) : ''}" placeholder="例如 atlas-vector-pro" spellcheck="false" autocomplete="off" aria-describedby="adm-md-id-hint adm-md-id-err"><span class="hint" id="adm-md-id-hint">调用接口时传入的 model 参数</span><span class="err" id="adm-md-id-err" role="alert" hidden></span></div>
        <label class="check"><input type="checkbox" id="adm-md-eff" ${!m || m.effort ? 'checked' : ''}><span class="box">${I('check')}</span>支持推理强度参数</label>
        ${m ? note('', 'info', '修改模型 ID 或推理参数后，测试结果会重置，需重新测试通过才能启用。') : note('ai', 'sparkle', '添加后需「测试连接」通过（连通且返回合规 SVG），才能对成员启用。')}
      </form>`,
      foot: `<span class="grow"></span><button class="btn" data-close>取消</button><button class="btn primary" type="submit" form="adm-md">${m ? '保存' : '确定添加'}</button>`,
    });
    const g = (id) => md.el.querySelector('#' + id);
    ['adm-md-name', 'adm-md-id'].forEach((id) => g(id).addEventListener('input', () => fieldErr(g(id), '')));
    g('adm-md').addEventListener('submit', (e) => {
      e.preventDefault();
      const name = g('adm-md-name').value.trim(), id = g('adm-md-id').value.trim(), eff = g('adm-md-eff').checked;
      const ne = !name ? '请填写显示名称' : '';
      const ie = !id ? '请填写模型 ID' : /\s/.test(id) ? '模型 ID 不能包含空格' : p.models.some((x) => x.model === id && x !== m) ? '该服务商下已有相同模型 ID' : '';
      fieldErr(g('adm-md-name'), ne); fieldErr(g('adm-md-id'), ie);
      if (ne || ie) { g(ne ? 'adm-md-name' : 'adm-md-id').focus(); return; }
      if (m) {
        const changed = m.model !== id || !!m.effort !== eff;
        m.name = name; m.model = id; m.effort = eff;
        const r = changed ? resetModels([m]) : null;
        App.save(); md.close(); refresh();
        App.toast(changed ? `已保存，「${name}」需重新测试连接${r.lostDefault ? '，请重新指定平台默认模型' : ''}` : '已保存', { tone: 'ai' });
      } else {
        p.models.push({ id: App.uid('m'), name, model: id, status: 'untested', enabled: false, isDefault: false, effort: eff });
        App.save(); md.close(); refresh();
        App.toast(`已添加「${name}」，测试连接通过后即可启用`, { tone: 'ai' });
      }
    });
  }
  on('admAddModel', () => { const p = curProv(); if (p) modelModal(p); });
  on('admEditModel', (el) => { const { p, m } = findModel(el); if (m) modelModal(p, m); });
  on('admDelModel', (el) => {
    const { p, m } = findModel(el);
    if (!m) return;
    App.confirmNear(el, { title: `删除模型「${m.name}」？`, text: `成员端将不再可选${m.isDefault ? '；它是平台默认模型，删除后请重新指定' : ''}。`, ok: '删除',
      onOk: () => { p.models = p.models.filter((x) => x !== m); App.save(); refresh(); App.toast(`已删除「${m.name}」`); } });
  });
  function testModel(pid, mid) {
    if (ui.testing[mid]) return;
    ui.testing[mid] = 'queued'; refresh();
    setTimeout(() => { if (ui.testing[mid]) { ui.testing[mid] = 'testing'; refresh(); } }, 600 + Math.round(Math.random() * 500));
    setTimeout(() => {
      delete ui.testing[mid];
      const p = S().ai.providers.find((x) => x.id === pid), m = p && p.models.find((x) => x.id === mid);
      if (!m) return refresh();
      const host = (p.base.match(/\/\/([^/]+)/) || [])[1] || p.base;
      const priv = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|localhost|127\.)/.test(host);
      let reason = '';
      if (!p.keySet && !priv) reason = '未设置 API Key（401 Unauthorized）';
      else if (S().offline && !priv) reason = `内网离线：无法访问 ${host}`;
      else if (/text|chat|embed/i.test(m.model)) reason = '已连通，但返回内容不是合规 SVG（缺少 viewBox 或含脚本）';
      else if (m.status === 'fail' && m.failReason && !m.retried) { reason = m.failReason; m.retried = true; }
      m.status = reason ? 'fail' : 'ok'; m.failReason = reason || undefined; m.dirty = false;
      App.save(); refresh();
      App.toast(reason ? `「${m.name}」测试未通过` : `「${m.name}」连通且 SVG 合规，可以启用`, { tone: reason ? 'danger' : 'ai' });
    }, 2100 + Math.round(Math.random() * 700));
  }
  on('admTest', (el) => testModel(el.getAttribute('data-pid'), el.getAttribute('data-id')));
  on('admModelEnable', (el) => {
    const { m } = findModel(el);
    if (!m || (!m.enabled && m.status !== 'ok')) return;
    m.enabled = !m.enabled;
    let msg = m.enabled ? `已启用「${m.name}」，成员端可选择` : `已停用「${m.name}」`;
    const all = S().ai.providers.flatMap((p) => p.models);
    if (m.enabled && !all.some((x) => x.isDefault)) { m.isDefault = true; msg += '，并设为平台默认（此前没有默认模型）'; }
    if (!m.enabled && m.isDefault) { m.isDefault = false; msg += '；它原是平台默认模型，请重新指定'; }
    App.save(); refresh(); App.toast(msg, { tone: m.enabled ? 'ai' : '' });
  });
  on('admDefault', (el) => {
    const { m } = findModel(el);
    if (!m || !m.enabled) return;
    S().ai.providers.forEach((p) => p.models.forEach((x) => { x.isDefault = x === m; }));
    App.save(); refresh(); App.toast(`「${m.name}」已设为平台默认模型`, { tone: 'ai' });
  });


 function page(){
   state.members[0].name=person
   const tab=TABS[sub]
   return `<div class="wrap">${heading('平台管理')}<div class="split">${settingNav(TABS.map(t=>t.label))}<section class="pane wide adm"><h2>${tab.label}</h2><p>${tab.sub}</p>${[membersTab,backupTab,syncTab,aiTab][sub]()}</section></div></div>`
 }
  const PF_TABS = [
    { id: 'profile', label: '个人资料', icon: 'user', sub: '昵称与头像会显示在项目动态、版本记录与 AI 会话中。' },
    { id: 'devices', label: '登录设备', sub: '这里只显示你的有效登录。同一浏览器中共享登录的标签页只列一次。' },
    { id: 'password', label: '登录密码', icon: 'lock', sub: '修改后当前设备保持登录，其他设备上的登录会退出。' },
    { id: 'tokens', label: '访问令牌', icon: 'key', sub: '供编程助手等 MCP 客户端以只读方式检索图标、下载已发布版本。' },
  ];
  const EXP = [{ v: '7', l: '7 天' }, { v: '30', l: '30 天' }, { v: '90', l: '90 天' }, { v: '365', l: '365 天' }, { v: 'never', l: '不过期' }];
  const TOOLS = [
    ['list_libraries', '列出可访问的图标库'], ['list_releases', '列出图标库的已发布版本'], ['get_release', '获取版本详情与图标清单'],
    ['search_icons', '按名称、关键词检索图标'], ['get_icons', '获取图标 SVG 与 Unicode'], ['download_release', '下载已发布版本 ZIP'],
  ];
  // 离线样例。编号只表示示例登录，绝不存放真实账号、凭据或令牌。
  const examples = [
    ['A','MacBook Pro','macOS · Safari','今天 09:42'],
    ['B','办公电脑','Windows 11 · Chrome','昨天 16:18'],
    ['C','办公电脑','Windows 11 · Edge','昨天 09:26'],
  ];
  function newExample(id){
    if(!/^[BC][1-9][0-9]{0,5}$/.test(id)||examples.some(r=>r[0]===id))return;
    const [,name,client]=examples.find(r=>r[0]===id[0]);
    examples.push([id,name,client,'刚刚']);
  }

  const sampleKey = 'rinova.device-demo.v1';
  let sessions = ['A','B','C'];
  try {
    const saved = JSON.parse(sessionStorage.getItem(sampleKey));
    if (Array.isArray(saved) && saved.includes('A')){
      saved.filter(id=>typeof id==='string').forEach(newExample);
      sessions = examples.map(r=>r[0]).filter(id=>saved.includes(id));
    }
  } catch {}
  let selectedDevice = '', deviceMessage = '', deviceFailure = false, demoOpen = false;
  let scenario = 'normal', probe = '', demoRole = '管理员';
  function storeSessions(ids) {
    sessions = ids;
    try { sessionStorage.setItem(sampleKey,JSON.stringify(ids)); } catch {}
  }
  function clearOtherSessions() {
    storeSessions(['A']);
    selectedDevice = deviceMessage = probe = '';
    if(view==='profile' && sub===1) render();
  }
  function deviceInfo([id,name,client,time]) {
    const current = id==='A', pending = selectedDevice===id;
    if(current && innerWidth<=760){name='iPhone';client='iOS · Safari'}
    return `<li data-key="${id}" class="device-item">
      <div class="device-line"><span class="device-key" aria-hidden="true">${id.length>1?'新':id}</span>
        <div class="device-meta"><strong>${name}</strong><span>${client}</span><small>登录时间　${time}</small></div>
        ${current?'<span class="device-current">当前设备</span>':`<button class="btn sm" data-act="devicePick" data-id="${id}" aria-expanded="${pending}" aria-label="${pending?'取消退出':'退出'} ${name} ${client}">${pending?'取消':'退出'}</button>`}
      </div>
      ${pending?`<div class="device-confirm"><div>让 ${client.split(' · ')[1]} 退出登录？<small>仅退出这次登录，其他会话和访问令牌不受影响。</small></div>
      <button class="btn danger" data-act="deviceExit" data-id="${id}">确认退出</button></div>`:''}
    </li>`;
  }
  function pfDevices(){
    const rows = examples.filter(([id])=>sessions.includes(id));
    return `<section class="devices" aria-label="有效登录">
      <div class="adm-row"><strong class="grow">有效会话 · ${rows.length}</strong>
        <button class="btn sm" data-act="deviceRefresh">${glyph('refresh',16)}刷新列表</button></div>
      <div class="device-status ${deviceFailure?'failed':''}" role="status" aria-live="polite">${deviceMessage}</div>
      <ul>${rows.map(deviceInfo).join('')}</ul>
      ${rows.length===1?'<p>没有其他已登录设备。</p>':''}
      <details class="device-demo" ${demoOpen?'open':''}><summary>离线演示 · 验证会话状态</summary>
        <p>仅模拟本人账号。A 的多个标签页共用一次登录，B 和 C 在同一台电脑上分别登录。</p>
        <div class="adm-row"><label>身份<select data-select="deviceRole">${['管理员','成员'].map(v=>`<option ${demoRole===v?'selected':''}>${v}</option>`).join('')}</select></label>
        <label>下次退出<select data-select="deviceCase">${[['normal','正常退出'],['expired','目标已过期'],['renew','目标已重新登录'],['fail','请求失败']].map(([v,l])=>`<option value="${v}" ${scenario===v?'selected':''}>${l}</option>`).join('')}</select></label></div>
        <p>模拟从原会话访问项目</p>
        <div class="adm-row">${examples.slice(0,3).map(([id])=>`<button class="btn sm" data-act="deviceProbe" data-id="${id}">访问 ${id}</button>`).join('')}
        <button class="btn sm" data-act="deviceGuard">检查退出权限</button><button class="btn sm" data-act="deviceReset">重置样例</button></div>
        <div role="status">${probe}</div>
      </details>
    </section>`;
  }
  function updateDevices(message='',failed=false){
    deviceMessage=message;
    deviceFailure=failed;
    demoOpen=!!document.querySelector('.device-demo[open]');
    render();
  }
  on('deviceRole',(_,value)=>{demoRole=value;probe='';updateDevices()});
  on('deviceCase',(_,value)=>{scenario=value;updateDevices()});
  on('deviceProbe',el=>{
    const id=el.dataset.id;
    if(!['A','B','C'].includes(id))return;
    probe=`${demoRole} · ${id}：${sessions.includes(id)?'可以继续访问项目。':'原会话已失效，请重新登录。'}`;
    updateDevices(deviceMessage,deviceFailure);
  });
  on('deviceReset',()=>{
    storeSessions(['A','B','C']);
    scenario='normal'; selectedDevice=probe='';
    updateDevices('已恢复三条示例登录。');
  });
  on('deviceRefresh',()=>{
    selectedDevice='';
    updateDevices('已刷新，仅显示仍有效的登录。');
  });
  const mayExit=id=>id!=='A' && sessions.includes(id) && examples.some(r=>r[0]===id);
  on('deviceGuard',()=>{
    probe=!mayExit('A')&&!mayExit('foreign') ?
      demoRole+' · 当前登录和非本人登录均不可退出。' : '权限检查未通过。';
    updateDevices(deviceMessage,deviceFailure);
  });
  on('devicePick',el=>{
    const id=el.dataset.id;
    if(!mayExit(id))return;
    selectedDevice=selectedDevice===id?'':id;
    updateDevices();
  });
  on('deviceExit',el=>{
    const id=el.dataset.id;
    if(id!==selectedDevice || !mayExit(id))return;
    const mode=scenario, row=examples.find(r=>r[0]===id);
    scenario='normal'; selectedDevice=probe='';
    if(mode==='fail')return updateDevices('请求失败，未能确认退出。请刷新列表后重试。',true);
    const remaining=sessions.filter(x=>x!==id);
    if(mode==='renew'){
      const next=id[0]+(Number(id.slice(1))+1);
      if(!examples.some(r=>r[0]===next))newExample(next);
      remaining.push(next);
    }
    storeSessions(remaining);
    updateDevices(mode==='normal'?`已退出${row[1]}上的 ${row[2].split(' · ')[1]}。其他会话不受影响。`:
      '登录状态已变化，列表已刷新。'+(mode==='renew'?'新登录未受影响。':'原会话已过期。'));
    document.querySelector('[data-act=deviceRefresh]')?.focus({preventScroll:true});
  });

  /* ---------- 个人资料 ---------- */
  function pfProfile() {
    const s = S(), p = s.profile;
    const name = ui.pf.name != null ? ui.pf.name : p.name;
    const dirty = ui.pf.name != null && ui.pf.name !== p.name;
    const mem = s.members.find((x) => x.login === p.login);
    return `<section class="pf-avatar" aria-label="头像"><span class="avatar lg ${p.avatar ? 'pf-img' : ''}" aria-hidden="true">${portraitImage(p.name[0],p.avatar)}</span>
        <div class="adm-stack" style="gap:8px"><div class="adm-row" style="gap:8px"><button class="btn sm" id="pf-avatar" data-act="pfAvatar" ${ui.pf.avatarBusy ? 'disabled' : ''}>${ui.pf.avatarBusy ? '<span class="spin"></span>上传中…' : I('image') + '更换头像'}</button>${p.avatar && !ui.pf.avatarBusy ? '<button class="btn sm ghost" data-act="pfAvatarDel">移除头像</button>' : ''}</div>
        <span class="faint" style="font-size:12px">PNG、JPEG 或 WebP，原图不限大小。确认裁剪后自动压缩至 1 MB 以内。</span></div></section>
      <section class="form-grid" aria-label="账号信息">
        <div class="field"><label for="pf-name">显示昵称 <span class="req">*</span></label><input class="input" id="pf-name" value="${esc(name)}" maxlength="24" autocomplete="nickname" data-input="pfName" aria-describedby="pf-name-hint pf-name-err" ${ui.pf.nameErr ? 'aria-invalid="true"' : ''}><span class="hint" id="pf-name-hint">1–24 个字，团队成员可见</span><span class="err" id="pf-name-err" role="alert" ${ui.pf.nameErr ? '' : 'hidden'}>${esc(ui.pf.nameErr)}</span></div>
        <div class="field"><label for="pf-login">登录名</label><input class="input mono" id="pf-login" value="${esc(p.login)}" readonly aria-describedby="pf-login-hint"><span class="hint" id="pf-login-hint">登录名不可修改</span></div>
        <div class="field"><span class="field-label">角色</span><div>${s.role === 'admin' ? '<span class="tag accent">管理员</span>' : '<span class="tag">成员</span>'}</div><span class="hint">角色由管理员在「平台管理」中分配</span></div>
        <div class="field"><span class="field-label">账号创建</span><span class="mono">${mem ? App.fmtDate(mem.created) : '—'}</span></div>
      </section>
      ${dirty ? '<div class="save-bar" role="region" aria-label="未保存的更改"><span class="grow">昵称有未保存的更改</span><button class="btn" data-act="pfNameRevert">还原</button><button class="btn primary" data-act="pfNameSave">保存</button></div>' : ''}`;
  }
  on('pfName', (el, ev) => {
    if (ev && ev.isComposing) return;
    const was = ui.pf.name != null && ui.pf.name !== S().profile.name;
    ui.pf.name = el.value;
    const hadErr = !!ui.pf.nameErr;
    ui.pf.nameErr = '';
    if (was !== (el.value !== S().profile.name) || hadErr) App.update();
  });
  on('pfNameRevert', () => { ui.pf.name = null; ui.pf.nameErr = ''; App.update(); });
  on('pfNameSave', () => {
    const v = (ui.pf.name || '').trim();
    if (!v) { ui.pf.nameErr = '请填写显示昵称'; App.update(); const n = document.getElementById('pf-name'); if (n) n.focus(); return; }
    const s = S(), old = s.profile.name;
    const setName = (nm) => { s.profile.name = nm; const mem = s.members.find((x) => x.login === s.profile.login); if (mem) mem.name = nm; App.save(); App.render(); };
    ui.pf.name = null; setName(v);
    App.toast('昵称已更新', { tone: 'ok', action: { label: '撤销', run: () => setName(old) } });
  });
  on('pfAvatar',()=>$('#portraitFile').click())
  on('pfAvatarDel',()=>{
    const before=S().profile.avatar
    const set=src=>{S().profile.avatar=src;App.save();render()}
    set(null);App.toast('已移除头像，将显示昵称首字',{action:{label:'撤销',run:()=>set(before)}})
  })
  /* ---------- 登录密码 ---------- */
  const pwField = (id, label, ac, extra) => `<div class="field"><label for="${id}">${label} <span class="req">*</span></label><div class="input-wrap">${I('lock')}<input class="input" id="${id}" type="password" autocomplete="${ac}" style="padding-right:60px" data-input="pfPwIn" aria-describedby="${id}-err${extra ? ` ${id}-hint` : ''}"><button type="button" class="btn ghost xs clear" data-act="togglePw" aria-label="显示密码">显示</button></div>${extra || ''}<span class="err" id="${id}-err" role="alert" hidden></span></div>`;
  function pfPassword() {
    return `<form id="pf-pw" class="adm-stack" style="gap:18px" novalidate>
      ${pwField('pf-pw-cur', '当前密码', 'current-password')}
      ${pwField('pf-pw-new', '新密码', 'new-password', '<div class="pf-meter" id="pf-pw-meter" data-s="0" aria-hidden="true"><i></i><i></i><i></i><i></i></div><span class="hint" id="pf-pw-new-hint" aria-live="polite">至少 8 位，建议混合字母、数字与符号</span>')}
      ${pwField('pf-pw-cfm', '确认新密码', 'new-password')}
      ${note('', 'info', '修改成功后，当前设备保持登录，其他设备上的登录会话将自动退出。')}
      <div class="adm-row" style="gap:12px"><button class="btn primary" type="submit" id="pf-pw-submit">更新密码</button><span class="faint" style="font-size:12px">演示：当前密码输入 wrong 可查看错误提示</span></div>
    </form>`;
  }
  function pwScore(v) {
    if (!v) return [0, '至少 8 位，建议混合字母、数字与符号'];
    if (v.length < 8) return [1, `太短：还差 ${8 - v.length} 位`];
    let s = 2;
    if (/[a-z]/i.test(v) && /\d/.test(v)) s++;
    if (v.length >= 12 || /[^a-z0-9]/i.test(v)) s++;
    return [s, '强度：' + ['', '', '一般', '较强', '强'][s]];
  }
  on('pfPwIn', (el) => {
    fieldErr(el, '');
    if (el.id !== 'pf-pw-new') return;
    const [s, t] = pwScore(el.value);
    const m = document.getElementById('pf-pw-meter'), h = document.getElementById('pf-pw-new-hint');
    if (m) m.setAttribute('data-s', s);
    if (h) h.textContent = t;
  });
  function pwSubmit(e) {
    e.preventDefault();
    const g = (id) => document.getElementById(id);
    const cur = g('pf-pw-cur'), nw = g('pf-pw-new'), cf = g('pf-pw-cfm');
    const errs = [
      [cur, !cur.value ? '请输入当前密码' : cur.value === 'wrong' ? '当前密码不正确' : ''],
      [nw, !nw.value ? '请输入新密码' : nw.value.length < 8 ? '新密码至少 8 位' : nw.value === cur.value ? '新密码不能与当前密码相同' : ''],
      [cf, !cf.value ? '请再次输入新密码' : cf.value !== nw.value ? '两次输入的新密码不一致' : ''],
    ];
    errs.forEach(([i, msg]) => fieldErr(i, msg));
    const bad = errs.find((x) => x[1]);
    if (bad) { bad[0].focus(); return; }
    const btn = g('pf-pw-submit');
    btn.disabled = true; btn.innerHTML = '<span class="spin"></span>更新中…';
    setTimeout(() => {
      e.target.reset();
      btn.disabled = false; btn.textContent = '更新密码';
      App.actions.pfPwIn(nw);
      clearOtherSessions();
      App.toast('密码已更新，其他设备上的登录已退出', { tone: 'ok' });
    }, 700);
  }

  /* ---------- 访问令牌 ---------- */
  function tokExpiry(t) {
    if (!t.expires) return '<span class="faint">不过期</span>';
    const left = Math.ceil((t.expires - Date.now()) / DAY);
    const d = `<span class="mono">${App.fmtDate(t.expires)}</span>`;
    if (left <= 0) return `${d} <span class="tag danger">已过期</span>`;
    if (left <= 7) return `${d} <span class="tag warn">${left} 天后过期</span>`;
    return d;
  }
  function tokRow(t, v) {
    const used = t.lastUsed ? `<span title="${App.fmtDate(t.lastUsed, true)}">${App.ago(t.lastUsed)}</span>` : '<span class="faint">从未使用</span>';
    const pre = `<span class="mono">${esc(t.prefix)}…</span>`;
    const revoke = `<button class="btn sm danger" data-act="pfRevoke" data-id="${t.id}" data-focus-key="${v}-rv-${t.id}">撤销</button>`;
    if (v === 't') return `<tr><td><b>${esc(t.name)}</b></td><td>${pre}</td><td class="mono">${App.fmtDate(t.created)}</td><td>${used}</td><td>${tokExpiry(t)}</td><td><div class="cell-actions">${revoke}</div></td></tr>`;
    return `<div class="adm-card" role="listitem"><div class="adm-card-head"><b>${esc(t.name)}</b><span class="grow"></span>${pre}</div><div class="adm-card-meta"><span>创建 <span class="mono">${App.fmtDate(t.created)}</span></span><span>最近使用 ${used}</span><span>有效期 ${tokExpiry(t)}</span></div><div class="adm-card-acts">${revoke}</div></div>`;
  }
  function pfTokens() {
    const toks = S().tokens;
    const cfg = JSON.stringify({ mcpServers: { 'rinova-iconfont': { url: 'https://icons.example.com/api/mcp', headers: { Authorization: 'Bearer <你的访问令牌>' } } } }, null, 2);
    const create = `<section class="card card-pad adm-stack" aria-labelledby="pf-tk-new-l"><h2 class="pf-h" id="pf-tk-new-l">创建令牌</h2>
      <div class="pf-tk-form"><div class="field"><label for="pf-tk-name">备注名 <span class="req">*</span></label><input class="input" id="pf-tk-name" maxlength="32" placeholder="例如 Cursor 编程助手" value="${esc(ui.pf.tkName)}" data-input="pfTkName" aria-describedby="pf-tk-name-err" ${ui.pf.tkErr ? 'aria-invalid="true"' : ''}></div>
        <div class="field"><span class="field-label">有效期</span>${App.select({ id: 'pf-tk-exp', value: ui.pf.tkExp, options: EXP, act: 'pfTkExp', label: '有效期' })}</div>
        <button class="btn primary" id="pf-tk-create" data-act="pfTkCreate">${I('plus')}创建令牌</button></div>
      <span class="err" id="pf-tk-name-err" role="alert" style="font-size:12px;color:var(--danger)" ${ui.pf.tkErr ? '' : 'hidden'}>${esc(ui.pf.tkErr)}</span></section>`;
    const list = toks.length ? table(['名称', '前缀', '创建', '最近使用', '有效期', { l: '操作' }], toks.map((t) => tokRow(t, 't'))) + cards(toks.map((t) => tokRow(t, 'c')))
      : empty('key', '还没有访问令牌', '创建令牌后，可在 Cursor、Claude 等支持 MCP 的客户端中检索图标并下载已发布版本。');
    return `${note('', 'info', '只读访问令牌仅可调用 MCP 检索与下载已发布版本 ZIP，不能修改任何数据。')}${create}
      <section class="adm-stack" aria-labelledby="pf-tk-list-l"><h2 class="pf-h" id="pf-tk-list-l">我的令牌 <span class="mono faint">${toks.length}</span></h2>${list}</section>
      <section class="adm-stack" aria-labelledby="pf-mcp-l"><div class="adm-row"><h2 class="pf-h grow" id="pf-mcp-l">MCP 客户端配置</h2><button class="btn sm" data-act="pfCopyCfg">${I('copy')}复制配置</button></div>
        <p class="muted" style="font-size:13px">将以下配置加入 Cursor、Claude Desktop 等 MCP 客户端，并把占位符替换为你的令牌。</p>
        <pre class="code" aria-label="MCP 配置示例">${esc(cfg)}</pre>
        <span class="field-label">可用工具（全部只读）</span><ul class="pf-tools">${TOOLS.map(([n, d]) => `<li><span class="tag mono">${n}</span>${d}</li>`).join('')}</ul></section>`;
  }
  on('pfTkName', (el) => {
    ui.pf.tkName = el.value;
    if (ui.pf.tkErr) { ui.pf.tkErr = ''; fieldErr(el, ''); }
  });
  on('pfTkExp', (el, v) => { ui.pf.tkExp = v; App.update(); });
  on('pfCopyCfg', () => App.copy(JSON.stringify({ mcpServers: { 'rinova-iconfont': { url: 'https://icons.example.com/api/mcp', headers: { Authorization: 'Bearer <你的访问令牌>' } } } }, null, 2), 'MCP 配置'));
  on('pfTkCreate', () => {
    const n = ui.pf.tkName.trim();
    const err = !n ? '请填写备注名，便于日后识别用途' : S().tokens.some((t) => t.name === n) ? '已有同名令牌，换个备注名便于区分' : '';
    if (err) { ui.pf.tkErr = err; App.update(); const i = document.getElementById('pf-tk-name'); if (i) i.focus(); return; }
    const prefix = 'rnv_' + rand(4), secret = `${prefix}_${rand(36)}`;
    const days = ui.pf.tkExp === 'never' ? null : +ui.pf.tkExp;
    const tok = { id: App.uid('t'), name: n, prefix, created: Date.now(), lastUsed: null, expires: days ? Date.now() + days * DAY : null };
    S().tokens.unshift(tok); ui.pf.tkName = ''; ui.pf.tkErr = ''; App.save(); App.update();
    showSecret(tok, secret);
  });
  function showSecret(tok, secret) {
    let nudge = () => {};
    const escH = (e) => { if (e.key === 'Escape' && modal.open&&modal.querySelector('[data-saved]')) { e.preventDefault(); e.stopImmediatePropagation(); nudge(); } };
    const m = App.modal({
      onClose: () => document.removeEventListener('keydown', escH, true),
      title: '令牌已创建', sub: `${tok.name} · ${tok.expires ? App.fmtDate(tok.expires) + ' 到期' : '不过期'}`, w: 520,
      body: `<div class="adm-stack">${note('warn', 'warn', '<b>完整令牌只显示这一次。</b>关闭后无法再次查看，请立即复制并保存到安全位置；遗失后只能撤销并重新创建。')}
        <div class="code pf-secret" tabindex="0" aria-label="访问令牌明文">${secret}</div>
        <div class="adm-row" style="gap:10px"><button class="btn" data-copy autofocus>${I('copy')}复制令牌</button><span class="faint" style="font-size:12px">权限：只读 · MCP 检索与下载已发布版本 ZIP</span></div></div>`,
      foot: '<span class="grow faint" id="pf-secret-hint" style="font-size:12px">确认已保存后再关闭</span><button class="btn primary" data-saved>我已保存</button>',
    });
    /* 只能通过「我已保存」关闭：移除关闭按钮，替换遮罩以去掉点击关闭，拦截 Esc */
    m.el.querySelector('[data-do=dismiss]')?.remove()
    nudge = () => { const h = m.el.querySelector('#pf-secret-hint'); h.textContent = '请先复制保存令牌，再点「我已保存」关闭'; h.style.color = 'var(--warn)'; m.el.querySelector('[data-saved]').focus(); };

    document.addEventListener('keydown', escH, true);
    m.el.querySelector('[data-copy]').addEventListener('click', () => App.copy(secret, '访问令牌'));
    m.el.querySelector('[data-saved]').addEventListener('click', () => { m.close(); App.toast(`令牌「${tok.name}」已可使用`, { tone: 'ok' }); });
  }
  on('pfRevoke', (el) => {
    const t = S().tokens.find((x) => x.id === el.getAttribute('data-id'));
    if (!t) return;
    App.confirmNear(el, { title: `撤销令牌「${t.name}」？`, text: '使用此令牌的客户端会立即失去访问权限，此操作不可恢复。', ok: '撤销令牌',
      onOk: () => { S().tokens = S().tokens.filter((x) => x.id !== t.id); App.save(); App.update(); App.toast(`已撤销令牌「${t.name}」`, { tone: 'ok' }); } });
  });

 document.addEventListener('submit',e=>{if(e.target.id==='pf-pw')pwSubmit(e)})
 document.addEventListener('keydown',e=>{
   if(e.isComposing||modal.open)return
   if(e.target.id==='pf-name'&&ui.pf.name!==null){
     if(e.key==='Enter')actions.pfNameSave()
     if(e.key==='Escape')actions.pfNameRevert()
   }
   if(e.target.id==='pf-tk-name'&&e.key==='Enter'){trigger=$('#pf-tk-create');actions.pfTkCreate()}
 })
 function profilePage(){
   if(sub!==1)selectedDevice=''
   const tab=PF_TABS[sub]
   return `<div class="wrap">${heading('个人中心',b('logout','退出登录','logout'))}<div class="split">${settingNav(PF_TABS.map(t=>t.label))}<section class="pane wide adm pf"><h2>${tab.label}</h2><p>${tab.sub}</p><div class="adm-stack">${[pfProfile,pfDevices,pfPassword,pfTokens][sub]()}</div></section></div></div>`
 }
 return {page,profilePage,save,toast,state,syncSource,busy:id=>!!ui.syncing[id]}
})()
platform.save()

function openDevicePreview(){
  if(location.hash==='#devices'){go('profile');run('sub','1')}
}
openDevicePreview()
window.addEventListener('hashchange',openDevicePreview)
