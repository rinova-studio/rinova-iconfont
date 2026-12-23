/* 模拟数据：全部虚构。状态保存在本机 localStorage，可在「演示控制」里重置。 */
const KEY = 'rinova-platform-experience-v1';
const pad = n => String(n).padStart(2, '0');
const stamp = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
const nid = (p = 'i') => p + Math.random().toString(36).slice(2, 9);
const clone = x => JSON.parse(JSON.stringify(x));
const uni = n => 'E' + n.toString(16).toUpperCase().padStart(3, '0');
const cfgOf = (slug, prefix) => ({ family: slug, base: 'iconfont', prefix, file: slug, dir: '', formats: ['woff2', 'woff', 'ttf'] });

function mkIcon(P, key, x = {}) {
  const D = DEF[key], own = { kind: 'local', label: '本地 SVG', lic: '团队自有' };
  return { id: nid(), slug: key, name: D.name, kw: D.kw, g: null, p: { sub: key, ...P.style }, t: { ...T0 }, u: uni(P.nextU++), src: own, by: '陆青禾', at: '2026-11-18 10:20', mode: 'font', ...x };
}
function mkProject(o, keys) {
  const P = { id: o.slug, archived: false, creator: '沈知行', icons: [], releases: [], groups: [], used: {}, nextU: 1, at: '2026-12-18 16:40', ...o };
  P.cfg = cfgOf(o.slug, o.prefix); P.groups = GROUPS.map((n, i) => ({ id: 'g' + i, name: n }));
  P.icons = keys.map(k => mkIcon(P, k, { g: 'g' + GROUPS.indexOf(DEF[k].group) }));
  P.groups = P.groups.filter(g => P.icons.some(i => i.g === g.id));
  P.icons.forEach(i => P.used[i.slug] = i.u);
  return P;
}
const snap = (P, v, icons, notes, by, at) => ({ id: nid('r'), v, at, by, notes, cfg: clone(P.cfg), groups: clone(P.groups), icons: clone(icons), size: 18 + icons.length * 1.9 | 0 });

function seed() {
  const K = Object.keys(DEF);
  const core = mkProject({ slug: 'mobile-core', prefix: 'mc-', name: '移动端通用', desc: '主 App 与小程序共用的基础图标，圆角线性。', style: { w: 1.75, r: 2, st: 'line' } },
    'search home menu arrow-right chevron-right map-pin scan plus check close edit trash share link refresh filter gear send eye mail chat camera image file play mic volume user users bell heart star clock info warning help lock cart ticket tag wallet card store crown phone headset truck package'.split(' '));
  const n = k => core.icons.find(i => i.slug === k), all = core.icons;
  n('ticket').src = n('crown').src = { kind: 'ai', label: 'AI 创作', lic: '团队自有（AI 生成）' };
  core.releases.push(snap(core, '1.0.0', all.slice(0, 30), '首个正式版本，覆盖导航、操作与常用内容图标。', '陆青禾', '2026-10-12 15:02'));
  const early = clone(all.slice(0, 41)); early.find(i => i.slug === 'bell').p.w = 1.5;
  core.releases.unshift(snap(core, '1.1.0', early, '补齐状态类图标，新增购物车、卡券与标签。', '周以宁', '2026-11-09 11:26'));
  core.releases.unshift(snap(core, '1.2.0', all, '新增门店、会员与物流图标，通知铃铛线宽统一到 1.75。', '沈知行', '2026-12-02 17:48'));
  /* 当前草稿相对 v1.2.0 的 5 处变化 */
  const me = { by: '沈知行', at: '2026-12-22 14:10' }, zy = { by: '周以宁', at: '2026-12-21 09:35' };
  Object.assign(n('cart').p, { r: 3 }); Object.assign(n('cart'), me);
  Object.assign(n('headset'), { slug: 'service', name: '在线客服', ...zy }); core.used.service = n('service').u;
  core.icons = core.icons.filter(i => i.slug !== 'volume');
  core.icons.push(mkIcon(core, 'gift', { g: 'g4', ...me }), mkIcon(core, 'calendar', { g: 'g2', slug: 'calendar-check', name: '签到', kw: '签到 打卡 日历 完成', p: { sub: 'calendar', ...core.style, badge: 'check', o: { 4: { h: 1 }, 5: { h: 1 }, 3: { h: 1 } } }, src: { kind: 'ai', label: 'AI 创作', lic: '团队自有（AI 生成）' }, ai: 's-seed', ...me }));
  core.used.gift = n('gift').u; core.used['calendar-check'] = n('calendar-check').u; core.at = me.at;

  const adm = mkProject({ slug: 'admin-kit', prefix: 'ad-', name: '后台管理', desc: '运营后台与内部系统，直角细线，强调密度。', creator: '周以宁', style: { w: 1.5, r: 0, st: 'line' }, at: '2026-12-10 10:12' },
    'search home menu chevron-right globe plus check close edit trash copy download upload link refresh filter sliders gear eye calendar mail folder file book user users bell clock info warning help lock shield chart trend pie database server cloud code terminal key monitor'.split(' '));
  adm.releases.push(snap(adm, '2.0.0', adm.icons.slice(0, 32), '后台改版配套，全部改为直角细线。', '周以宁', '2026-09-28 18:30'));
  adm.releases.unshift(snap(adm, '2.1.0', adm.icons, '新增数据与运维类图标。', '周以宁', '2026-12-10 10:12'));

  const camp = mkProject({ slug: 'campaign', prefix: 'cp-', name: '营销活动', desc: '活动会场与权益中心，实心与多色并用。', style: { w: 1.75, r: 1.5, st: 'solid' }, at: '2026-12-20 19:22' },
    'home map-pin share camera image video play mic user bell heart star sun moon cart gift ticket tag wallet store crown trophy medal fire bolt truck package rocket coffee'.split(' '));
  [['gift', '#E2574C', '#F2B544'], ['ticket', '#F08A3C', '#C9562B'], ['medal', '#F2B544', '#D9483B'], ['trophy', '#F2B544', '#B7791F']].forEach(([k, a, b]) => { const i = camp.icons.find(x => x.slug === k); i.p = { ...i.p, st: 'multi', c: [a, b] }; i.mode = 'svg'; i.u = null; });
  camp.releases.push(snap(camp, '1.0.0', camp.icons, '双旦会场首发。', '陆青禾', '2026-12-15 20:05'));
  camp.icons.find(i => i.slug === 'fire').kw += ' 爆款'; Object.assign(camp.icons.find(i => i.slug === 'fire'), { by: '陆青禾', at: '2026-12-20 19:22' });

  const wall = mkProject({ slug: 'data-wall', prefix: 'dw-', name: '数据大屏', desc: '指挥中心大屏，双层填充，项目已结项。', creator: '陆青禾', style: { w: 1.6, r: 1, st: 'duo' }, archived: true, at: '2026-08-30 09:00' },
    'home map-pin globe refresh filter eye calendar users bell clock warning shield chart trend pie database server cloud terminal bolt monitor truck package leaf'.split(' '));
  wall.releases.push(snap(wall, '1.4.0', wall.icons, '结项版本。', '陆青禾', '2026-08-29 21:14'));

  const car = mkProject({ slug: 'car-hmi', prefix: 'car-', name: '车机界面', desc: '车载大屏，加粗线条，远距可读。', style: { w: 2.25, r: 3, st: 'line' }, at: '2026-12-21 18:03' },
    'search home map-pin phone mic volume play pause user bolt sun moon'.split(' '));

  const db = {
    v: 1, init: true, me: 'u1', session: null, theme: 'auto', pal: 'slate', fmt: 'html', recent: [], offline: false,
    users: [
      { id: 'u1', login: 'zhixing', name: '沈知行', role: 'admin', on: true, at: '2026-09-01', hue: 0 },
      { id: 'u2', login: 'qinghe', name: '陆青禾', role: 'member', on: true, at: '2026-09-01', hue: 1 },
      { id: 'u3', login: 'yining', name: '周以宁', role: 'member', on: true, at: '2026-09-14', hue: 2 },
      { id: 'u4', login: 'heyu', name: '何屿', role: 'member', on: false, at: '2026-10-08', hue: 3 }],
    projects: [core, adm, camp, car, wall], basket: [], sessions: [],
    sources: [
      { id: 'line', name: 'Outline Basic', lic: 'MIT', style: { w: 1.5, r: 2, st: 'line' }, on: true, sync: '2026-12-22 03:00', state: 'ok', n: K.length },
      { id: 'fill', name: 'Solid Basic', lic: 'Apache-2.0', style: { w: 1.5, r: 1.5, st: 'solid' }, on: true, sync: '2026-12-22 03:00', state: 'ok', n: K.length },
      { id: 'duo', name: 'Duotone Basic', lic: 'MIT', style: { w: 1.6, r: 2, st: 'duo' }, on: true, sync: null, state: 'online', n: K.length },
      { id: 'sharp', name: 'Sharp Basic', lic: 'CC BY 4.0', style: { w: 1.75, r: 0, st: 'line' }, on: false, sync: '2026-12-20 03:00', state: 'fail', n: K.length }],
    syncOn: true,
    ai: {
      on: true, def: 'm1', providers: [
        { id: 'pv1', name: '团队推理网关', url: 'https://ai.example.internal/v1', proto: 'OpenAI 兼容', key: true, models: [
          { id: 'm1', name: '造型标准', mid: 'glyph-standard', on: true, test: 'ok', at: '2026-12-20 10:02', effort: '' },
          { id: 'm2', name: '造型精细', mid: 'glyph-fine', on: true, test: 'ok', at: '2026-12-20 10:03', effort: 'high' }] },
        { id: 'pv2', name: '本机模型', url: 'http://127.0.0.1:11434', proto: 'Ollama', key: false, models: [{ id: 'm3', name: '离线草图', mid: 'sketch-local', on: false, test: null, at: null, effort: '' }] }] },
    tokens: [{ id: 't1', name: '编程助手 · 本机', pre: 'rnv_pat_7Qd2', at: '2026-12-01 09:12', used: '2026-12-22 18:40', exp: '2027-03-01' }],
    projBackups: [{ id: 'b1', pid: 'campaign', why: '覆盖导入前自动留存', at: '2026-12-14 21:30', size: '412 KB' }],
    siteBackups: [{ id: 's1', why: '整站恢复前自动备份', at: '2026-11-30 02:10', size: '18.4 MB', by: '沈知行' }],
  };
  db.sessions.push(seedSession(core));
  return db;
}
/* 预置一段四轮创作记录，用来演示回看 */
function seedSession(P) {
  const b = { ...P.style }, hide = { 3: { h: 1 }, 4: { h: 1 }, 5: { h: 1 } };
  const N = (id, parent, turn, p, title, note) => [id, { id, parent, turn, p: { ...b, ...p }, t: { ...T0 }, undo: [], redo: [], title, note }];
  return {
    id: 's-seed', pid: P.id, title: '签到入口图标', cur: '4', draft: '', at: '2026-12-22 14:08', by: '沈知行', count: 1, model: 'm1', effort: '', style: 'proj', ref: '', icon: P.icons.find(i => i.slug === 'calendar-check')?.id,
    turns: [
      { id: 1, prompt: '会员中心的签到入口，要一眼看出“今天已签”', count: 4, parent: null, status: 'done', at: '2026-12-22 13:58', concept: '签到有两层意思：日期和完成。先从四个方向分别强调日期、地点、荣誉和奖励。', nodes: ['1A', '1B', '1C', '1D'] },
      { id: 2, prompt: '选日历这稿，去掉里面的日期点，太碎了', count: 1, parent: '1A', status: 'done', at: '2026-12-22 14:01', concept: '去掉三个日期点，只留页眉和对勾。小尺寸下更清楚。', nodes: ['2'] },
      { id: 3, prompt: '试试实心的', count: 1, parent: '2', status: 'done', at: '2026-12-22 14:04', concept: '主体改为实心，对勾用留白隔开。它会比项目里其他线性图标更重。', nodes: ['3'] },
      { id: 4, prompt: '还是线性吧，对勾加粗一点', count: 1, parent: '2', status: 'done', scope: ['对勾'], at: '2026-12-22 14:07', concept: '从第 2 稿继续，只加粗对勾，日历主体不变。', nodes: ['4'] }],
    nodes: Object.fromEntries([
      N('1A', null, 1, { sub: 'calendar', badge: 'check' }, '日历签到', '日历页加对勾'), N('1B', null, 1, { sub: 'map-pin', badge: 'check' }, '到场签到', '定位针加对勾'),
      N('1C', null, 1, { sub: 'medal' }, '签到勋章', '强调连续签到的荣誉'), N('1D', null, 1, { sub: 'gift', badge: 'check' }, '签到有礼', '强调奖励'),
      N('2', '1A', 2, { sub: 'calendar', badge: 'check', o: hide }, '日历签到', '去掉日期点'), N('3', '2', 3, { sub: 'calendar', badge: 'check', o: hide, st: 'solid' }, '日历签到', '主体改为实心'),
      N('4', '2', 4, { sub: 'calendar', badge: 'check', o: { ...hide, badge: { w: .35 } } }, '日历签到', '对勾线宽 +0.35')]),
  };
}
const emptyDb = () => { const d = seed(); return { ...d, init: false, projects: [], sessions: [], users: [], basket: [], tokens: [], projBackups: [], siteBackups: [], ai: { on: false, def: null, providers: [] } }; };
let db;
try { db = JSON.parse(localStorage.getItem(KEY)) } catch { }
if (!db || db.v !== 1) db = seed();
let saveT; const save = () => { clearTimeout(saveT); saveT = setTimeout(saveNow, 120); };
const saveNow = () => { try { localStorage.setItem(KEY, JSON.stringify(db)) } catch { S.noStore = true } };
addEventListener('pagehide', saveNow);

const proj = id => db.projects.find(p => p.id === id);
const me = () => db.users.find(u => u.id === db.session);
const isAdmin = () => me()?.role === 'admin';
const canArchive = P => isAdmin() || P.creator === me()?.name;
const cls = (cfg, i) => cfg.prefix + i.slug;
/* 草稿与版本共用同一套差异计算 */
function diff(a, b, ca, cb) {
  const out = [], A = new Map((a || []).map(i => [i.id, i])), B = new Set(b.map(i => i.id));
  for (const i of b) {
    const o = A.get(i.id); if (!o) { out.push({ t: 'add', i }); continue; }
    if (o.slug !== i.slug) out.push({ t: 'slug', i, o, brk: o.mode === 'font' });
    if (o.mode !== i.mode) out.push({ t: 'mode', i, o, brk: i.mode === 'svg' });
    if (sigOf(o.p, o.t) !== sigOf(i.p, i.t)) out.push({ t: 'draw', i, o });
    if (o.slug === i.slug && (o.name !== i.name || o.kw !== i.kw || o.g !== i.g)) out.push({ t: 'meta', i, o });
  }
  for (const o of a || []) if (!B.has(o.id)) out.push({ t: 'del', i: o, brk: o.mode === 'font' });
  if (ca && cb) for (const [k, l] of [['family', '字体名称'], ['base', '基础类名'], ['prefix', '类名前缀'], ['file', '文件名'], ['dir', '字体目录'], ['formats', '字体格式']]) if (String(ca[k]) !== String(cb[k])) out.push({ t: 'cfg', k: l, a: String(ca[k]) || '（空）', b: String(cb[k]) || '（空）', brk: ['base', 'prefix'].includes(k) });
  return out;
}
const T_LABEL = { add: '新增', slug: '改标识', mode: '改输出', draw: '改图形', meta: '改信息', del: '删除', cfg: '改配置' };
const draftDiff = P => { const r = P.releases[0]; return r ? diff(r.icons, P.icons, r.cfg, P.cfg) : diff([], P.icons); };
function statusOf(P) {
  if (P.archived) return { t: '已归档', c: 'mute' };
  if (!P.releases.length) return { t: '未发布', c: 'warn' };
  const n = draftDiff(P).length;
  return n ? { t: `${n} 处待发布`, c: 'ac', n } : { t: `与 v${P.releases[0].v} 一致`, c: 'ok' };
}
const published = () => db.projects.filter(p => p.releases.length);
function score(i, q) {
  if (!q) return 1; q = q.toLowerCase().replace(/^u\+/, ''); const s = i.slug, n = i.name.toLowerCase(), k = (i.kw || '').toLowerCase();
  if (s === q || n === q || (i.u || '').toLowerCase() === q) return 9;
  if (s.startsWith(q) || n.startsWith(q)) return 7; if (s.includes(q) || n.includes(q)) return 5;
  if (k.split(' ').includes(q)) return 4; if (k.includes(q)) return 3;
  return q.length > 1 && k.split(' ').some(w => w.length > 1 && q.includes(w)) ? 1 : 0;
}
const seek = (icons, q) => q ? icons.map(i => [score(i, q), i]).filter(x => x[0]).sort((a, b) => b[0] - a[0]).map(x => x[1]) : icons;
const freeSlug = (P, s, taken = []) => { s = (s || 'icon').toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '') || 'icon'; let r = s, n = 2; while (P.icons.some(i => i.slug === r) || taken.includes(r)) r = s + '-' + n++; return r; };
const slugErr = s => !s ? '请填写英文标识' : !/^[a-z][a-z0-9-]*$/.test(s) ? '用小写字母开头，只含字母、数字和 -' : '';
function touch(P) { P.at = stamp(); }
/* 把图标写入项目草稿。Unicode 永久分配：同名标识沿用历史码位。 */
function putIcon(P, x) {
  const i = { id: nid(), g: null, kw: '', t: { ...T0 }, mode: x.p.st === 'multi' || x.p.multi ? 'svg' : 'font', src: { kind: 'local', label: '本地 SVG', lic: '团队自有' }, ...clone(x), by: me().name, at: stamp() };
  i.u = i.mode === 'font' ? P.used[i.slug] || uni(P.nextU++) : null; if (i.u) P.used[i.slug] = i.u;
  P.icons.unshift(i); touch(P); return i;
}
