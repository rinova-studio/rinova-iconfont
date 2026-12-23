/* 外壳、登录、找图标、图库、项目列表 */
let ORDER = [];
/* 键 = 项目|版本|图标，或 @图库|对象。每次按键取最新数据，撤销后不会指向旧对象 */
const ITEMS = { set() { }, get(k) { if (!k) return; if (k[0] === '@') return libItem(k); const [pid, v, id] = k.split('|'), P = proj(pid), r = v === 'draft' ? null : P?.releases.find(x => x.v === v), i = (v === 'draft' ? P : r)?.icons.find(x => x.id === id); return i && { k, P, i, r, cfg: r ? r.cfg : P.cfg }; } };
const keyOf = (P, i, r) => `${P.id}|${r ? r.v : 'draft'}|${i.id}`;
const item = (P, i, r) => { const k = keyOf(P, i, r), it = { k, P, i, r, cfg: r ? r.cfg : P.cfg }; ITEMS.set(k, it); return it; };
const glyphOf = (i, s = 26) => glyph(i.p, s, i.t);
const wait = ms => new Promise(r => setTimeout(r, S.fast ? ms / 8 : ms));
const KEYS = `<svg class="keys" data-raw="keys" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width=".06" aria-hidden="true"><path d="${Array.from({ length: 23 }, (_, i) => `M${i + 1} 0V24M0 ${i + 1}H24`).join('')}" opacity=".5"/><path d="M2 2h20v20H2zM12 0v24M0 12h24" stroke-width=".09"/><circle cx="12" cy="12" r="10" stroke-width=".09"/></svg>`;
function cell(it, o = {}) {
  ORDER.push(it.k); const { i } = it, sel = S.sel.includes(it.k), on = S.act === it.k && !S.sel.length;
  return `<div class="cell${sel ? ' sel' : ''}${on ? ' on' : ''}" data-k="${it.k}"><button type="button" class="face" data-a="cell" data-v="${it.k}" tabindex="${o.tab ? 0 : -1}" aria-pressed="${sel || on}" aria-label="${esc(i.name)}，${i.slug}${o.mk ? '，' + o.mk : ''}">${glyphOf(i, 28)}<span class="nm">${esc(i.name)}</span></button><button type="button" class="ck" tabindex="-1" data-a="check" data-v="${it.k}" aria-label="选择 ${esc(i.name)}"><i>${sel ? ic('check', 12) : ''}</i></button>${o.mk ? `<span class="mk">${o.mk}</span>` : i.mode === 'svg' ? '<span class="mk g">SVG</span>' : ''}</div>`;
}
const caseOf = (list, mk) => { const has = list.some(x => x.k === S.act); return `<div class="case" role="group" aria-label="图标">${list.map((x, n) => cell(x, { tab: has ? x.k === S.act : !n, mk: mk?.(x) })).join('')}</div>`; };
function setAct(k) { if (S.act === k) return; const f = () => { S.act = k; S.ed = null; S.dirty = null; paint(); }; S.dirty ? leave(f) : f(); }
let lastPick;
A.cell = (el, e) => { const k = el.dataset.v; if (S.sel.length || S.picking || e.metaKey || e.ctrlKey || e.shiftKey) return A.check(el, e); setAct(S.act === k ? null : k); };
A.check = (el, e) => {
  const k = el.dataset.v; if (S.dirty) return leave(() => { S.act = S.dirty = null; A.check(el, e); paint(); });
  if (e?.shiftKey && lastPick && ORDER.includes(lastPick)) { const [a, b] = [ORDER.indexOf(lastPick), ORDER.indexOf(k)].sort((x, y) => x - y); S.sel = [...new Set([...S.sel, ...ORDER.slice(a, b + 1)])]; }
  else S.sel = S.sel.includes(k) ? S.sel.filter(x => x !== k) : [...S.sel, k];
  lastPick = k; S.act = null;
};
A.picking = () => { S.picking = !S.picking; if (!S.picking) S.sel = []; S.act = null; };
A.selnone = () => { S.sel = []; S.picking = false; };
A.selall = () => { S.sel = ORDER.every(k => S.sel.includes(k)) ? [] : [...ORDER]; };
const picked = () => S.sel.map(k => ITEMS.get(k)).filter(Boolean);
A.setbg = el => { S.bg = el.dataset.v; };
const bgSeg = () => seg('预览底色', S.bg || document.documentElement.dataset.mode || 'light', 'setbg', [['light', '浅底'], ['dark', '深底']]);

/* 引用代码 */
const FMT = { html: 'HTML', class: '类名', uni: 'Unicode', svg: 'SVG' };
const codeOf = ({ i, cfg }, f = db.fmt) => i.mode === 'svg' || f === 'svg' ? svgFile(i.p, i.t).trim() : f === 'class' ? `${cfg.base} ${cls(cfg, i)}` : f === 'uni' ? `&#x${i.u};` : `<i class="${cfg.base} ${cls(cfg, i)}" aria-hidden="true"></i>`;
const fmtOf = it => it.i.mode === 'svg' ? 'svg' : db.fmt;
A.fmt = el => { db.fmt = el.dataset.v; save(); };
A.copy = () => { const it = ITEMS.get(S.act); if (it) useIt(it); };
function useIt(it) { copy(codeOf(it), `${it.i.name} 的 ${FMT[fmtOf(it)]}`); if (it.r) { db.recent = [it.k, ...db.recent.filter(k => k !== it.k)].slice(0, 12); save(); } }
A.dl1 = () => { const it = ITEMS.get(S.act); it && exportSvgs('', [it.i]); };
/* 图标篮 */
const inB = it => db.basket.some(b => b.k === it.k);
function toBasket(list) { const add = list.filter(x => !inB(x)); if (!add.length) return toast('这些图标已在图标篮'); doIt(`已放入图标篮 ${add.length} 枚`, () => db.basket.push(...add.map(x => ({ k: x.k, pid: x.P.id, from: x.P.name + (x.r ? ` v${x.r.v}` : ' 草稿'), i: clone(x.i) })))); }
A.basket1 = () => { const it = ITEMS.get(S.act); if (!it) return; inB(it) ? doIt('已移出图标篮', () => { db.basket = db.basket.filter(b => b.k !== it.k); }) : toBasket([it]); };
A.basketSel = () => { toBasket(picked()); A.selnone(); };
A.basket = () => { S.bk = { sel: db.basket.map(b => b.k), to: '', act: {} }; openDlg('basket'); };
A.exportSel = () => exportSvgs('icons', picked().map(x => ({ ...x.i, lib: new Set(picked().map(y => y.P.id)).size > 1 ? x.P.slug : '' })));
const sizeRow = i => `<div class="sizes" data-bg="${S.bg}">${[16, 20, 24, 32].map(s => `<div>${glyphOf(i, s)}${s}</div>`).join('')}</div>`;
const stage = i => `<div class="stage" data-bg="${S.bg}">${KEYS}${glyph(i.p, 24, i.t)}</div>`;
const useBlock = it => `<section class="stack" style="gap:10px"><div class="row"><h3>引用代码</h3><span class="sp"></span>${it.i.mode === 'svg' ? tag('多色，仅提供 SVG') : ''}</div>${it.i.mode === 'svg' ? '' : seg('代码格式', db.fmt, 'fmt', Object.entries(FMT))}<code class="code" style="max-height:92px">${esc(codeOf(it))}</code></section>`;
const metaBlock = it => `<dl class="kv"><dt>标识</dt><dd class="mono">${it.i.slug}</dd>${it.i.u ? `<dt>Unicode</dt><dd class="mono">U+${it.i.u}</dd>` : ''}<dt>来源</dt><dd>${esc(it.i.src.label)}</dd><dt>许可</dt><dd>${esc(it.i.src.lic)}</dd></dl>`;
function inspector(it) {
  const { i, P, r } = it;
  return `<aside class="insp" aria-label="图标详情"><header><div><h2>${esc(i.name)}</h2><small class="mut">${esc(P.name)} v${r.v}</small></div>${btn('关闭详情', 'unact', { i: 'x', only: 1, c: 'gh sm' })}</header><div class="scroll">${stage(i)}<div class="row">${bgSeg()}</div>${sizeRow(i)}${useBlock(it)}${metaBlock(it)}</div><footer>${btn('复制 ' + FMT[fmtOf(it)], 'copy', { i: 'copy', c: 'pri' })}${btn('下载 SVG', 'dl1', { i: 'down', only: 1 })}${btn(inB(it) ? '移出图标篮' : '放入图标篮', 'basket1', { i: 'basket', only: 1, 'aria-pressed': inB(it) })}</footer></aside>`;
}
A.unact = () => { const k = S.act; setAct(null); requestAnimationFrame(() => $(`[data-a=cell][data-v="${k}"]`)?.focus({ preventScroll: true })); };
function dock(edit) {
  const s = picked(); if (!s.length) return '';
  return `<section class="dock" aria-label="已选图标操作"><div class="pics">${s.slice(0, 4).map(x => glyphOf(x.i, 20)).join('')}</div><strong aria-live="polite">已选 ${s.length} 枚${s.length > 4 && !mobile() ? '' : ''}</strong>${edit ? btn('移入分组', 'moveMenu', { c: 'sm pri', 'aria-haspopup': 'menu' }) : ''}${btn('放入图标篮', 'basketSel', { c: 'sm' + (edit ? '' : ' pri') })}${edit ? btn('删除', 'delSel', { c: 'sm bad' }) : ''}${btn('更多', 'selMore', { c: 'sm', v: edit ? 1 : '', 'aria-haspopup': 'menu' })}${btn('取消选择', 'selnone', { i: 'x', only: 1, c: 'gh sm' })}</section>`;
}
A.selMore = el => openMenu('selMore', el, { edit: el.dataset.v });
MENU.selMore = m => mi(ORDER.every(k => S.sel.includes(k)) ? '取消全选' : `全选当前 ${ORDER.length} 枚`, 'selall', { i: 'check' }) + mi('导出 SVG', 'exportSel', { i: 'down' }) + mi('复制到其他项目', 'copyTo', { i: 'copy' }) + (m.edit ? mi('追加关键词', 'kwSel', { i: 'edit' }) : '');
A.copyTo = () => { S.bk = { items: picked().map(x => ({ k: x.k, pid: x.P.id, from: x.P.name, i: clone(x.i) })), sel: picked().map(x => x.k), to: '', act: {} }; openDlg('basket', { direct: 1 }); };

/* 外壳 */
const RAIL = () => { const { p } = route(), n = (h, i, t, on, x = '', c = '') => `<a class="nav ${c}" href="#${h}"${on ? ' aria-current="page"' : ''}>${ic(i, 20)}<span>${t}</span>${x}</a>`;
  return `<nav class="rail" aria-label="主导航"><a class="logo" href="#/find" aria-label="Rinova Iconfont 首页">${mark(28)}</a>${n('/find', 'search', '找图标', ['find', 'lib'].includes(p[0]))}${n('/projects', 'folder', '项目', ['projects', 'p'].includes(p[0]))}${isAdmin() ? n('/admin/members', 'shield', '管理', p[0] === 'admin') : ''}<span class="sp"></span><button type="button" class="nav" data-a="basket" aria-label="图标篮，${db.basket.length} 枚">${ic('basket', 20)}<span>图标篮</span>${db.basket.length ? `<b>${db.basket.length}</b>` : ''}</button><button type="button" class="nav dsk" data-a="demo">${ic('demo', 20)}<span>演示</span></button><button type="button" class="nav" data-a="userMenu" aria-haspopup="menu"${p[0] === 'me' ? ' aria-current="page"' : ''}>${ava(me())}<span>我的</span></button></nav>`; };
const ava = (u, c = '') => `<span class="ava a${u.hue} ${c}" aria-hidden="true">${u.pic ? `<img src="${u.pic}" alt="">` : esc(u.name[0])}</span>`;
A.userMenu = el => openMenu('user', el);
const PALS = [['slate', '雾蓝石青', '#33599A'], ['terra', '陶土柔砂', '#A5472F'], ['sage', '鼠尾草玉', '#2A6555']];
MENU.user = () => `<h3>${esc(me().name)}，${isAdmin() ? '管理员' : '成员'}</h3>${mi('个人中心', 'goto', { v: '/me', i: 'user' })}${mi('搜索与跳转', 'cmd', { i: 'search', d: mobile() ? '' : '⌘K / Ctrl K' })}${mobile() ? mi('演示控制', 'demo', { i: 'demo' }) : ''}<hr><h3>明暗</h3>${[['auto', '跟随系统'], ['light', '浅色'], ['dark', '深色']].map(([v, t]) => mi(t, 'theme', { v, on: db.theme === v })).join('')}<hr><h3>主色</h3>${PALS.map(([v, t, c]) => mi(t, 'pal', { v, on: db.pal === v, lead: `<i class="sw" style="background:${c}"></i>` })).join('')}<hr>${mi('退出登录', 'logout', { i: 'out' })}`;
A.goto = el => { S.dlg = []; go(el.dataset.v); };
A.theme = el => { db.theme = el.dataset.v; save(); }; A.pal = el => { db.pal = el.dataset.v; save(); };
A.logout = () => leave(() => { S.dirty = null; db.session = null; save(); go('/login'); });

/* 初始化与登录 */
const V = {};
const authShell = (t, d, form) => { const ks = 'home search bell heart map-pin cart user gear star calendar camera lock cloud mail gift key'.split(' '); return `<div class="auth"><div class="l"><div class="row">${mark(28)}<b>Rinova Iconfont</b></div><div class="stack"><h1 tabindex="-1">${t}</h1><p class="d">${d}</p></div><div class="forme" aria-hidden="true">${ks.map((k, n) => `<div class="${[1, 6, 11, 12].includes(n) ? 'k' : ''}">${glyph({ sub: k, w: 1.75, r: 0, st: 'line' }, 30)}</div>`).join('')}</div></div><div class="r">${form}</div></div>`; };
V.setup = () => authShell('先建一位管理员', '平台不开放注册，其他成员由管理员添加。数据只保存在你们自己的服务器上。', `<form data-a="setup" novalidate><h2>初始化平台</h2>${field('登录名', 'f.login', { err: S.err?.login, autocomplete: 'username', hint: '小写字母开头，创建后不能修改', autocapitalize: 'none' })}${field('显示昵称', 'f.name', { err: S.err?.name, autocomplete: 'nickname' })}${field('密码', 'f.pw', { type: 'password', err: S.err?.pw, hint: '至少 8 位', autocomplete: 'new-password' })}${field('再输入一次', 'f.pw2', { type: 'password', err: S.err?.pw2, autocomplete: 'new-password' })}<button class="btn pri big">创建管理员并进入</button><button type="button" class="lnk" data-a="demo">演示控制</button></form>`);
const errFocus = () => { render(); $('[aria-invalid=true]')?.focus(); };
A.setup = () => { const f = S.f, e = {}; if (slugErr(f.login)) e.login = slugErr(f.login).replace('英文标识', '登录名'); if (!f.name?.trim()) e.name = '请填写昵称'; if ((f.pw || '').length < 8) e.pw = '密码至少 8 位'; else if (f.pw !== f.pw2) e.pw2 = '两次输入不一致'; S.err = e; if (Object.keys(e).length) return errFocus();
  db.users = [{ id: 'u1', login: f.login, name: f.name.trim(), role: 'admin', on: true, at: stamp().slice(0, 10), hue: 0 }]; db.init = true; db.session = 'u1'; save(); go('/projects'); toast('平台已就绪，先建第一个项目'); };
V.login = () => authShell('团队的图标，<br>从草稿到字体', '找现成的，画新的，核对后发布成一份可离线使用的字体包。', `<form data-a="login" novalidate><h2>登录</h2>${S.expired ? `<p class="tag warn" role="status">登录已过期，重新登录后回到刚才的页面</p>` : ''}${S.err?.form ? `<p class="err" role="alert">${S.err.form}</p>` : ''}${field('登录名', 'f.login', { err: S.err?.login, autocomplete: 'username', autocapitalize: 'none' })}${field('密码', 'f.pw', { type: 'password', err: S.err?.pw, autocomplete: 'current-password' })}<button class="btn pri big">登录</button><p class="hint">忘记密码时请联系管理员重置。</p><div class="pan" style="gap:10px;padding:14px"><small class="mut">演示账号，密码任意 6 位以上</small><div class="row">${db.users.filter(u => u.on).slice(0, 3).map(u => `<button type="button" class="btn sm" data-a="quick" data-v="${u.id}">${esc(u.name)}<small class="mut">${u.role === 'admin' ? '管理员' : '成员'}</small></button>`).join('')}</div><button type="button" class="lnk" data-a="demo" style="font-size:12px;justify-self:start">演示控制</button></div></form>`);
A.quick = el => signIn(db.users.find(u => u.id === el.dataset.v));
A.login = () => { const f = S.f, u = db.users.find(x => x.login === (f.login || '').trim()), e = {}; if (!f.login) e.login = '请输入登录名'; if (!f.pw) e.pw = '请输入密码'; if (!Object.keys(e).length) { if (!u || f.pw.length < 6) e.form = '登录名或密码不正确'; else if (!u.on) e.form = '账号已停用，请联系管理员'; } S.err = e; if (Object.keys(e).length) return errFocus(); signIn(u); };
function signIn(u) { db.session = u.id; S.expired = false; save(); const to = S.back || '/find'; S.back = null; S.f = {}; go(to); }

/* 找图标 */
V.find = () => {
  const libs = published(), q = S.q.trim(), show = libs.filter(P => !S.lib || S.lib === P.id), hits = show.map(P => { const r = P.releases[0]; return { P, r, l: seek(r.icons, q).filter(i => !S.kind || i.mode === S.kind).map(i => item(P, i, r)) }; }).filter(x => x.l.length), total = hits.reduce((a, x) => a + x.l.length, 0);
  const lim = q || S.lib ? 999 : mobile() ? 8 : innerWidth > 1300 ? 24 : 16, rec = db.recent.map(k => { const [pid, v, id] = k.split('|'), P = proj(pid), r = P?.releases.find(x => x.v === v), i = r?.icons.find(x => x.id === id); return i && item(P, i, r); }).filter(Boolean).slice(0, mobile() ? 4 : 8);
  if (!libs.length) return `<div class="scroll"><div class="page"><h1 tabindex="-1">找图标</h1>${empty('还没有发布过的图标', '项目发布第一个版本后，图标会出现在这里，全员可以搜索和取用。', link('去建项目', '/projects', { c: 'pri' }))}</div></div>`;
  return `<div class="find-h"><div class="mtop">${mark(22)}<span>Rinova Iconfont</span></div><h1 tabindex="-1">找图标</h1>${searchBox('q', mobile() ? '搜名称、用途或 Unicode' : '搜名称、用途、标识或 Unicode，比如“提醒”“cart”“E01A”', { id: 'q', kbd: mobile() ? '' : '/' })}<div class="chips" role="group" aria-label="图库"><button type="button" class="chip" data-a="lib" data-v="" aria-pressed="${!S.lib}">全部图库</button>${libs.map(P => `<button type="button" class="chip" data-a="lib" data-v="${P.id}" aria-pressed="${S.lib === P.id}">${esc(P.name)}<span class="mono">${seek(P.releases[0].icons, q).length}</span></button>`).join('')}<button type="button" class="chip" data-a="kind" aria-pressed="${!!S.kind}">只看字体图标</button></div><p class="vh" role="status">${q ? `找到 ${total} 枚` : ''}</p></div>
  <div class="split"><div class="scroll${S.picking ? ' picking' : ''}">${total ? '' : noHit(q)}${!q && !S.lib && rec.length ? `<section class="shelf"><header><h2>最近用过</h2></header>${caseOf(rec)}</section>` : ''}${hits.map(({ P, r, l }) => `<section class="shelf" data-k="${P.id}"><header><h2><a class="lnk" href="#/lib/${P.id}" style="text-decoration:none;color:inherit">${esc(P.name)}</a></h2><small class="mono mut">v${r.v}</small>${P.archived ? tag('已归档，仍可取用') : ''}${q ? `<small class="mut">${l.length} 枚匹配</small>` : ''}<span class="sp"></span>${q && mobile() ? '' : btn('下载 ZIP', 'zip', { c: 'gh sm', i: 'down', v: P.id + '|' + r.v })}<a class="btn sm" href="#/lib/${P.id}">${mobile() ? `全部 ${r.icons.length} 枚` : `打开图库${q ? '' : `，共 ${r.icons.length} 枚`}`}</a></header>${caseOf(l.slice(0, lim))}</section>`).join('')}</div>${ITEMS.get(S.act)?.r && !S.sel.length ? inspector(ITEMS.get(S.act)) : ''}${dock()}</div>`;
};
const NEAR = [['提醒', '通知'], ['删', '删除'], ['钱', '钱包'], ['快递', '配送'], ['登录', '用户'], ['喜欢', '收藏'], ['报表', '统计']];
function noHit(q) { const P = db.projects.find(p => !p.archived); return empty(q ? `没有找到“${esc(q)}”` : '没有符合条件的图标', '只搜索已发布的版本。可以换个说法，或者直接做一枚。', `${btn('清空条件', 'findall')}${NEAR.slice(0, 3).map(([, b]) => btn('试试“' + b + '”', 'try', { v: b, c: 'gh' })).join('')}${P && q ? btn('让 AI 画一枚', 'aiFrom', { i: 'spark', c: 'pri', v: q }) : ''}`); }
A.lib = el => { S.lib = el.dataset.v; }; A.kind = () => { S.kind = S.kind ? '' : 'font'; }; A.findall = () => { S.q = S.lib = S.kind = ''; $('#q')?.focus(); }; A.try = el => { S.q = el.dataset.v; };
A.aiFrom = el => { const l = db.projects.filter(p => !p.archived); S.seed = el.dataset.v; l.length === 1 ? go(`/p/${l[0].id}/ai`) : openMenu('aiInto', el); };
MENU.aiInto = () => `<h3>画给哪个项目？会沿用它的线宽和圆角</h3>${db.projects.filter(p => !p.archived).map(p => mi(esc(p.name), 'goto', { v: `/p/${p.id}/ai`, lead: p.icons[0] ? glyphOf(p.icons[0], 18) : '' })).join('')}`;
A.zip = el => { const [p, v] = el.dataset.v.split('|'), P = proj(p); zipRelease(P, P.releases.find(r => r.v === v)); };

/* 图库 */
V.lib = ({ p, q }) => {
  const P = proj(p[1]); if (!P?.releases.length) return lost('这个图库不存在或还没有发布', '/find', '回到找图标');
  const r = P.releases.find(x => x.v === q.get('v')) || P.releases[0]; S.f.ver = r.v; const all = r.icons.map(i => item(P, i, r)), l = seek(r.icons, S.q).filter(i => !S.grp || i.g === S.grp).map(i => item(P, i, r)); S.guide = { P, r };
  return `<header class="ph"><a class="btn gh only" href="#/find" aria-label="返回找图标">${ic('back')}</a><div class="who"><h1 tabindex="-1">${esc(P.name)}</h1></div>${pick('版本', 'f.ver', P.releases.map((x, n) => [x.v, `v${x.v}${n ? '' : ' 最新'}`]), { hide: 1, then: 'ver' })}${P.archived ? tag('已归档', 'hid') : ''}<span class="sp"></span><a class="btn gh hid" href="#/p/${P.id}">管理项目</a>${btn('接入方法', 'guide', { i: 'book' })}${btn('下载 ZIP', 'zip', { i: 'down', c: 'pri hid', v: P.id + '|' + r.v })}</header>
  <div class="split sidey">${sideGroups(r.groups, r.icons)}<div class="col"><div class="tool">${searchBox('q', '在这个版本里搜索', { id: 'q' })}<span class="sp"></span>${bgSeg()}${btn(S.picking || S.sel.length ? '完成' : '选择', 'picking', { 'aria-pressed': !!(S.picking || S.sel.length) })}</div><div class="scroll${S.picking ? ' picking' : ''}" data-bg="${S.bg}">${l.length ? caseOf(l) : empty('这里没有匹配的图标', '换个词，或查看其他分组。', btn('显示全部', 'resetdraft'))}</div>${dock()}</div>${ITEMS.get(S.act)?.r && !S.sel.length ? inspector(ITEMS.get(S.act)) : ''}</div>`;
};
A.ver = el => { const { p } = route(); S.act = null; S.sel = []; go(`/lib/${p[1]}?v=${el.value}`); };
A.resetdraft = () => { S.q = ''; S.grp = ''; S.only = false; };
const sideGroups = (groups, icons, edit) => { const none = icons.filter(i => !i.g || !groups.some(g => g.id === i.g)).length, b = (v, t, n) => `<button type="button" class="si" data-a="grp" data-v="${v}" aria-pressed="${S.grp === v}"><span>${esc(t)}</span><small>${n}</small></button>`; return `<nav class="side" aria-label="分组"><h2>分组</h2>${b('', '全部', icons.length)}${groups.map(g => b(g.id, g.name, icons.filter(i => i.g === g.id).length)).join('')}${none ? b('none', '未分组', none) : ''}${edit ? `<div class="addg" style="padding:10px 12px">${btn('新建分组', 'newGroup', { i: 'plus', c: 'gh sm' })}${S.grp && S.grp !== 'none' ? btn('重命名或删除', 'grpMenu', { c: 'gh sm', i: 'more', 'aria-haspopup': 'menu' }) : ''}</div>` : ''}</nav>`; };
A.grp = el => { S.grp = el.dataset.v; };
const lost = (t, h, l) => `<div class="scroll"><div class="page"><h1 tabindex="-1">${t}</h1><p class="dim" style="margin:8px 0 20px">可能已被删除，或链接不完整。</p>${link(l, h, { c: 'pri' })}</div></div>`;
A.guide = () => openDlg('guide', S.guide);
DLG.guide = ({ P, r }) => { const f = r.icons.find(i => i.mode === 'font') || r.icons[0], s = r.icons.find(i => i.mode === 'svg'), it = { i: f, cfg: r.cfg }, blk = (n, t, c, w) => `<section class="stack" style="gap:8px"><div class="row"><h3>${n}. ${t}</h3><span class="sp"></span>${c ? btn('复制', 'copyt', { c: 'gh sm', i: 'copy', v: c, 'data-w': w }) : ''}</div>${c ? `<pre class="code">${esc(c)}</pre>` : ''}</section>`;
  return { title: `接入 ${esc(P.name)} v${r.v}`, c: 'dr', body: `<p class="dim">字体包可完全离线使用，不依赖外部地址。</p>${blk(1, '下载并解压', '')}<div>${btn(`下载 ${P.slug}-v${r.v}.zip`, 'zip', { i: 'down', c: 'pri', v: P.id + '|' + r.v })}</div>${blk(2, '引入样式', `<link rel="stylesheet" href="./${P.slug}-v${r.v}/${r.cfg.file}.css">`, '样式引用')}${blk(3, '使用图标', codeOf(it, 'html'), '示例')}${blk(4, '调整大小和颜色', `.${cls(r.cfg, f)} {\n  font-size: 24px;\n  color: currentColor;\n}`, '样式')}${s ? `<p class="dim">这个版本有 ${r.icons.filter(i => i.mode === 'svg').length} 枚多色图标，请用 <span class="mono">svg/${s.slug}.svg</span> 引用。</p>` : ''}<p class="hint">字体格式 ${r.cfg.formats.join('、').toUpperCase()}，第三方许可见包内 LICENSES.txt。</p>` }; };
A.copyt = el => copy(el.dataset.v, el.dataset.w);

/* 项目列表 */
V.projects = () => {
  const f = S.f.st || 'all', l = db.projects.filter(P => (f === 'all' || (f === 'arc') === P.archived) && (!S.q || (P.name + P.slug + P.desc).toLowerCase().includes(S.q.toLowerCase()))).sort((a, b) => a.archived - b.archived || b.at.localeCompare(a.at));
  return `<div class="scroll"><div class="page"><div class="bar"><h1 tabindex="-1">项目</h1><span class="sp"></span>${btn('导入备份', 'impBackup', { i: 'box' })}${btn('新建项目', 'newProject', { i: 'plus', c: 'pri' })}</div>${db.projects.length ? `<div class="bar" style="margin:18px 0 16px">${searchBox('q', '搜索项目', { id: 'q' })}${seg('项目状态', f, 'pstat', [['all', '全部'], ['on', '使用中'], ['arc', '已归档']])}</div>` : ''}
  ${l.length ? `<div class="list">${l.map(P => { const s = statusOf(P); return `<article class="pj" data-k="${P.id}"><div><div class="row"><a class="cover" href="#/p/${P.id}">${esc(P.name)}</a>${tag(s.t, s.c)}</div><p>${esc(P.desc) || '暂无说明'}</p></div><div class="minis" aria-hidden="true">${P.icons.slice(0, mobile() ? 9 : 7).map(i => glyphOf(i, 22)).join('') || '<small class="mut">还没有图标</small>'}</div><div class="num"><span class="mono">${P.icons.length}</span> 枚${P.releases[0] ? `，<span class="mono">v${P.releases[0].v}</span>` : ''}</div><small class="mut when">${P.at.slice(0, 10)}</small>${btn(`${esc(P.name)}的更多操作`, 'pjMenu', { i: 'more', only: 1, c: 'gh', v: P.id, 'aria-haspopup': 'menu' })}</article>`; }).join('')}</div>` : db.projects.length ? empty('没有匹配的项目', '换个关键词或状态。', btn('清空条件', 'pclear')) : empty('建一个项目，开始收集图标', '一个项目对应一套字体。可以用 AI 画、导入 SVG、从外部图库挑，或复制其他项目的图标。', btn('新建项目', 'newProject', { c: 'pri', i: 'plus' }))}</div></div>`;
};
A.pstat = el => { S.f.st = el.dataset.v; }; A.pclear = () => { S.q = ''; S.f.st = 'all'; };
A.pjMenu = el => openMenu('pj', el, { v: el.dataset.v, right: 1 });
MENU.pj = ({ v }) => { const P = proj(v); return `<h3>${esc(P.name)}</h3>${mi('版本与发布', 'goto', { v: `/p/${v}/versions`, i: 'layers' })}${P.releases[0] ? mi('打开已发布图库', 'goto', { v: `/lib/${v}`, i: 'ext' }) + mi('下载最新 ZIP', 'zip', { v: v + '|' + P.releases[0].v, i: 'down' }) : ''}${mi('项目设置', 'goto', { v: `/p/${v}/settings`, i: 'gear' })}${canArchive(P) ? '<hr>' + mi('导出项目备份', 'expProject', { v, i: 'box' }) + mi(P.archived ? '解除归档' : '归档', 'archive', { v, i: 'box' }) : ''}`; };
A.archive = el => { const P = proj(el.dataset.v); doIt(P.archived ? `「${P.name}」已恢复编辑` : `「${P.name}」已归档，草稿转为只读`, () => { P.archived = !P.archived; touch(P); }); };
A.expProject = el => { const P = proj(el.dataset.v); saveFile(`${P.slug}-backup.json`, JSON.stringify({ kind: 'rinova-demo-project', P }, null, 1)); toast(`已导出 ${P.name} 的备份`); };
A.newProject = () => { S.f.np = { name: '', slug: '', desc: '', st: 'line' }; S.slugTouched = 0; openDlg('newProject'); };
M['f.np.slug'] = () => { S.slugTouched = 1; };
DLG.newProject = () => ({ title: '新建项目', form: 'mkProject', body: field('项目名称', 'f.np.name', { err: S.err?.name, placeholder: '比如：会员中心' }) + field('英文标识', 'f.np.slug', { err: S.err?.slug, hint: '用于字体文件名和检索，创建后不能修改', placeholder: 'member-center', autocapitalize: 'none' }) + pick('默认风格', 'f.np.st', [['line', '圆角线性，线宽 1.75'], ['sharp', '直角细线，线宽 1.5'], ['solid', '实心'], ['duo', '双层填充']], { hint: 'AI 创作会默认沿用，之后每次都能单独指定' }) + field('说明', 'f.np.desc', { area: 1, opt: 1, rows: 2 }), foot: btn('取消', 'close') + '<button class="btn pri">创建项目</button>' });
A.mkProject = () => { const f = S.f.np, e = {}; if (!f.name.trim()) e.name = '请填写项目名称'; else if (db.projects.some(p => p.name === f.name.trim())) e.name = '已有同名项目'; if (slugErr(f.slug)) e.slug = slugErr(f.slug); else if (proj(f.slug)) e.slug = '这个标识已被使用'; S.err = e; if (Object.keys(e).length) return errFocus();
  const style = { line: { w: 1.75, r: 2, st: 'line' }, sharp: { w: 1.5, r: 0, st: 'line' }, solid: { w: 1.75, r: 1.5, st: 'solid' }, duo: { w: 1.6, r: 2, st: 'duo' } }[f.st];
  db.projects.unshift({ id: f.slug, slug: f.slug, prefix: 'icon-', name: f.name.trim(), desc: f.desc.trim(), style, archived: false, creator: me().name, icons: [], releases: [], groups: [], used: {}, nextU: 1, at: stamp(), cfg: cfgOf(f.slug, 'icon-') }); save(); S.dlg = []; go('/p/' + f.slug); toast('项目已创建'); };
A.impBackup = () => { S.f.bk = null; openDlg('impBackup'); };
DLG.impBackup = () => { const b = S.f.bk; return { title: '导入项目备份', body: `<p class="dim">选择由本 Demo 导出的 JSON 备份，会作为新项目导入。正式产品使用 ZIP。</p><input type="file" accept=".json" data-keep data-then="readBackup" aria-label="选择备份文件"><div>${btn('用示例备份', 'demoBackup', { c: 'sm' })}</div>${S.err?.bk ? `<p class="err" role="alert">${S.err.bk}</p>` : ''}${b ? `<div class="pan"><h3>${esc(b.name)}</h3><p class="dim">${b.icons.length} 枚图标，${b.releases.length} 个版本。${proj(b.slug) ? `标识 ${b.slug} 已存在，将改为 ${freeId(b.slug)}。` : ''}</p></div>` : ''}`, foot: btn('取消', 'close') + btn('导入为新项目', 'doImport', { c: 'pri', disabled: !b }) }; };
const freeId = s => { let n = 2, r = s; while (proj(r)) r = `${s}-${n++}`; return r; };
A.readBackup = async el => { S.err = {}; try { const d = JSON.parse(await el.files[0].text()); if (d.kind !== 'rinova-demo-project' || !Array.isArray(d.P?.icons)) throw 0; const okP = x => x && typeof x === 'object' && (x.raw ? (x.raw = cleanSvg(`<svg viewBox="0 0 24 24">${x.raw}</svg>`).p.raw) : DEF[x.sub]); d.P.icons = d.P.icons.filter(i => okP(i.p)); d.P.releases.forEach(r => { r.icons = r.icons.filter(i => okP(i.p)); }); S.f.bk = d.P; } catch { S.f.bk = null; S.err.bk = '无法读取：不是有效的项目备份'; } paint(); };
A.demoBackup = () => { S.err = {}; const P = clone(seed().projects.find(p => p.id === 'car-hmi')); P.name = '车机界面备份'; S.f.bk = P; };
A.doImport = () => { const P = clone(S.f.bk), id = freeId(P.slug); S.dlg = []; doIt(`已导入「${P.name}」`, () => { Object.assign(P, { id, slug: id, creator: me().name, archived: false }); db.projects.unshift(P); }); go('/projects'); };
