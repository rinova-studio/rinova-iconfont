/// <reference lib="dom" />
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { expect, test, type Page } from '@playwright/test';

const ADMIN = { username: 'admin', displayName: '管理员', password: 'secret123' };


async function ensureAdminLoggedIn(page: Page): Promise<void> {
  const statusRes = await page.request.get('/api/auth/status');
  const status = (await statusRes.json()) as { initialized: boolean };
  if (!status.initialized) {
    await page.goto('/');
    await expect(page).toHaveURL(/\/setup$/);
    await page.getByLabel('登录名').fill(ADMIN.username);
    await page.getByLabel('显示昵称').fill(ADMIN.displayName);
    await page.getByLabel('密码').fill(ADMIN.password);
    await page.getByRole('button', { name: '完成初始化并进入' }).click();
  } else {
    await page.goto('/login');
    await page.getByLabel('账号').fill(ADMIN.username);
    await page.getByLabel('密码').fill(ADMIN.password);
    await page.getByRole('button', { name: /登录/ }).click();
  }
  await expect(page).toHaveURL(/\/home$/);
}

async function createProjectViaApi(page: Page, name: string, slug: string): Promise<{ id: string; slug: string }> {
  const res = await page.request.post('/api/projects', {
    data: { name, slug, description: name + ' 描述' },
  });
  expect(res.status()).toBe(201);
  const body = (await res.json()) as { project: { id: string; slug: string } };
  return body.project;
}

async function importIconViaApi(
  page: Page,
  projectId: string,
  slug: string,
  displayName: string,
  svg: string,
  keywords: string[] = [],
): Promise<{ id: string; slug: string }> {
  const res = await page.request.post('/api/projects/' + projectId + '/imports/commit', {
    data: { slug, displayName, svg, keywords },
  });
  expect(res.status()).toBe(201);
  const body = (await res.json()) as { icon: { id: string; slug: string } };
  return body.icon;
}

async function publishReleaseViaApi(
  page: Page,
  projectId: string,
  version: string,
  notes: string,
): Promise<{ id: string; version: string }> {
  const pRes = await page.request.get('/api/projects/' + projectId);
  expect(pRes.status()).toBe(200);
  const { project } = (await pRes.json()) as { project: { draftRevision: number } };
  const res = await page.request.post('/api/projects/' + projectId + '/releases', {
    data: { expectedDraftRevision: project.draftRevision, version, notes },
  });
  expect(res.status()).toBe(201);
  const body = (await res.json()) as { release: { id: string; version: string } };
  return body.release;
}

const run = Date.now().toString().slice(-7);
test.beforeEach(async ({page}) => ensureAdminLoggedIn(page));

test('M4 首页与独立下载', async ({page}) => {
  const p = await createProjectViaApi(page,'首页'+run,'home-'+run);
  await importIconViaApi(page,p.id,'plus','加号',
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 5v14M5 12h14"/></svg>');
  await publishReleaseViaApi(page,p.id,'1.0.0','正式版');
  await page.reload();
  const card = page.locator('.library-card').filter({hasText:'首页'+run});
  for(const target of ['.card-name','.proof-btn','.card-proof','.card-desc']){
    const box = await card.locator(target).boundingBox();
    expect(box).toBeTruthy();
    if(target==='.card-proof'){
      // 站点在图标缩略按钮上打开详情，空白命中另取卡片边缘
      const outer=(await card.boundingBox())!;
      await page.mouse.click(outer.x+4,box!.y+box!.height/2);
    }else await page.mouse.click(box!.x+box!.width/2,box!.y+box!.height/2);
    await expect(page).toHaveURL(new RegExp('/use/'+p.id+(target==='.proof-btn'?'\\?icon=plus$':'$')));
    await page.goto('/home');
  }
  const downloaded = page.waitForEvent('download');
  await card.locator('.card-zip-btn').click();
  const zip = await downloaded;
  expect(await zip.failure()).toBeNull();
  expect(zip.suggestedFilename()).toMatch(/\.zip$/);
  await expect(page).toHaveURL(/\/home$/);
});

for(const width of [1440,390]){
  test('M4 浏览及写入 '+width,async ({page})=>{
    const name = '验'+width+run.slice(-4);
    const p = await createProjectViaApi(page,name,'test-'+width+'-'+run);
    const other = await createProjectViaApi(page,'对照'+name,'control-'+width+'-'+run);
    const libs = ['alpha','beta'].map(x=>x+width+run);
    for(const [index,lib] of libs.entries()){
      const icons = Array.from({length:110},(_,i)=>({
        key:lib+'-'+i, displayName:lib+'-'+i, width:24,height:24,viewBox:'0 0 24 24',
        body:'<path d="M1 1h'+(index+3)+'v'+(i%19+2)+'z"/>',tags:i===0?['sample']:['regular']
      }));
      const res = await page.request.post('/api/sources/local-json',{multipart:{
        file:{name:lib+'.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({
          name:lib,author:'Rina',license:'MIT',icons
        }))}
      }});
      expect(res.status(),await res.text()).toBe(201);
    }
    await page.setViewportSize({width,height:830});
    await page.goto('/workbench/'+p.id+'/draft');
    await page.getByTestId('wb-add-icon-btn').click();
    let resume!:()=>void;
    const gate = new Promise<void>(r=>resume=r);
    const seen = new Set<string>();
    page.on('response',async response=>{
      if(response.url().endsWith('/api/sources/search') && response.ok()){
        for(const item of (await response.json()).results) seen.add(item.sourceName+'/'+item.iconName);
      }
    });
    await page.route('**/api/sources/search',async route=>{
      await gate;
      await route.continue();
    });
    await page.getByTestId('add-menu-external').click();
    const grid = page.locator('.source-grid-scroll');
    await expect(grid.getByText('正在加载图标…')).toBeVisible();
    const height = ()=>grid.evaluate(el=>el.clientHeight);
    const h = await height();
    await page.setViewportSize({width,height:930});
    // 88dvh，最高 800px，使用实际网格尺寸验证增量，避免移动端 clientHeight 舍入。
    await expect.poll(height).toBe(h+(width===390?69:70));
    const full=await height();
    resume();
    const tabs=page.locator('.source-pick');
    const cards=grid.locator('.ext-tile');
    const search=page.getByTestId('ext-icon-search');
    await expect(search).toHaveValue('');
    await expect(cards.first()).toBeVisible();
    expect(await height()).toBe(full);
    await expect(grid.getByText(/上一页|下一页/)).toHaveCount(0);
    await page.getByTestId('ext-multiselect-btn').click();
    for(const lib of libs){
      await pickLibrary(page,lib);
      await expect(cards.first()).toContainText(lib);
      await expect.poll(async()=>{
        await grid.evaluate(el=>el.scrollTop=el.scrollHeight);
        return cards.count();
      }).toBe(110);
      await expect.poll(()=>Array.from(seen).filter(key=>key.startsWith(lib+'/')).length).toBe(110);
      await search.fill('sample');
      await expect(cards).toHaveCount(1);
      await expect(cards.first()).toContainText(lib);
      await cards.first().click();
      await expect(cards.first()).toHaveAttribute('aria-pressed','true');
      await search.fill('');
    }
    await search.fill(libs[0]!);
    await expect(grid.getByText(/没有匹配/)).toBeVisible();
    await grid.getByText('清空搜索').click();
    await expect(tabs.filter({hasText:libs[1]})).toHaveAttribute('aria-pressed','true');
    await expect(cards.first()).toBeVisible();
    const summary=page.getByTestId('ext-picked-summary');
    await expect(summary).toContainText(/已选\s*2\s*枚/);
    const add=page.getByTestId('ext-commit-btn');
    const url = '/api/projects/'+p.id;
    const count = async()=> (await (await page.request.get(url+'/icons')).json()).total;
    let invalid = true;
    await page.route('**'+url+'/imports/commit',route=>{
      const data = route.request().postDataJSON();
      if(invalid) data.items[1].svg = '<svg/>';
      else data.items[1].skip = true;
      invalid = false;
      return route.continue({postData:JSON.stringify(data)});
    },{times:2});
    await add.click();
    await expect(page.locator('.ext-bottom-error')).toBeVisible();
    await expect(summary).toContainText(/已选\s*2\s*枚/);
    expect(await count()).toBe(0);
    await add.click();
    await expect(page.locator('.ext-bottom-error')).toContainText('1 枚未加入');
    await expect(summary).toContainText(/已选\s*1\s*枚/);
    expect(await count()).toBe(1);
    await add.click();
    await expect(page.getByText('已将 1 枚图标加入「'+name+' · 未分组」')).toBeVisible();
    await page.reload();
    expect(await count()).toBe(2);
    const saved = await (await page.request.get(url+'/icons')).json();
    for(const lib of libs) expect(JSON.stringify(saved.icons)).toContain(lib);
    expect((await (await page.request.get('/api/projects/'+other.id+'/icons')).json()).total).toBe(0);
    await expect(page.getByTestId('icon-specimen-grid').locator('[data-icon-slug]')).toHaveCount(2);
    const {sources} = await (await page.request.get('/api/sources')).json();
    for(const source of sources.filter((s:{name:string})=>libs.includes(s.name))){
      const disabled = await page.request.patch('/api/admin/sources/'+source.id,{data:{enabled:false}});
      expect(disabled.ok()).toBeTruthy();
      if(source.name !== sources.filter((s:{name:string})=>libs.includes(s.name))[0].name) continue;
      await page.reload();
      await page.getByTestId('wb-add-icon-btn').click();
      await page.getByTestId('add-menu-external').click();
      await expect(tabs.filter({hasText:source.name})).toHaveCount(0);
      const remaining = libs.find(lib=>lib!==source.name)!;
      await pickLibrary(page,remaining);
      await expect(cards.filter({hasText:remaining}).first()).toBeVisible();
      await search.fill(source.name);
      await expect(grid.getByText(/没有匹配/)).toBeVisible();
      await search.fill(remaining);
      await expect(cards.filter({hasText:remaining}).first()).toBeVisible();
      await search.fill('');
      await expect(cards.filter({hasText:remaining}).first()).toBeVisible();
    }
  });
}

for(const width of [1440,390]){
  test('M4 目录和库内连续浏览 '+width,async({page})=>{
    const p = await createProjectViaApi(page,'目录'+width+run,'catalog-'+width+'-'+run);
    await page.setViewportSize({width,height:830});
    await page.goto('/workbench/'+p.id+'/draft');
    await page.getByTestId('wb-add-icon-btn').click();
    let release!:()=>void;
    const pending = new Promise<void>(r=>release=r);
    await page.route('**/api/sources/iconify/catalog*',async route=>{
      await pending;
      await route.fulfill({json:{total:1,query:'',items:[{
        name:'Fixture',prefix:'fixture',samples:[],total:72,canEnable:true
      }]}});
    });
    await page.route('**/api/sources/iconify/preview',async route=>{
      const n = route.request().postDataJSON().page || 1;
      await page.waitForTimeout(300);
      await route.fulfill({json:{total:72,query:'',icons:Array.from({length:24},(_,i)=>({
        name:'tile-'+((n-1)*24+i),svg:'<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/></svg>'
      }))}});
    });
    await page.getByTestId('add-menu-external').click();
    const panel=page.getByRole('dialog',{name:'外部图库'});
    if(width<760)await panel.locator('.mobile-rail-toggle').click();
    await expect(panel.getByText('正在读取在线图库目录…')).toBeVisible();
    const height=()=>panel.evaluate(el=>el.clientHeight);
    const h=await height();
    await page.setViewportSize({width,height:930});
    await expect.poll(height).toBe(h+70);
    const full=await height();
    release();
    await page.getByTestId('ext-unsynced-preview-btn').filter({hasText:'Fixture'}).click();
    const catalog=page.getByTestId('ext-icon-scroll');
    await expect(catalog.getByText('正在加载图标…')).toBeVisible();
    const inside = await catalog.evaluate(el=>el.clientHeight);
    await expect(catalog.locator('.ext-tile').first()).toBeVisible();
    expect(await height()).toBe(full);
    expect(await catalog.evaluate(el=>el.clientHeight)).toBe(inside);
    await expect(panel.getByText(/上一页|下一页/)).toHaveCount(0);
    for(const n of [48,72]){
      await catalog.evaluate(el=>el.scrollTop=el.scrollHeight);
      await expect.poll(()=>catalog.locator('.ext-tile').count()).toBeGreaterThanOrEqual(n);
    }
    await expect(catalog.locator('.ext-tile')).toHaveCount(72);
    await expect(catalog.locator('.ext-tile').last()).toHaveAttribute('title','tile-71 · Fixture');
  });
}

async function openRail(page:Page){
  const toggle=page.locator('.mobile-rail-toggle');
  if(await toggle.isVisible() && !(await page.getByTestId('ext-library-search').isVisible())) await toggle.click();
}
async function pickLibrary(page:Page,name:string){
  await expect(page.getByRole('dialog',{name:'外部图库'})).toBeVisible();
  await openRail(page);
  await page.locator('.source-pick').filter({hasText:name}).click();
  await expect(page.getByTestId('ext-source-title')).toHaveText(name);
}
async function draft(page:Page,id:string,tab:string){
  await page.goto('/workbench/'+id+'/draft');
  await page.getByTestId('wb-add-icon-btn').click();
  await page.getByTestId(tab==='从其他项目导入'?'add-menu-cross':'add-menu-external').click();
}

function shape(i:number){
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M1 1h'+(i+2)+'v10H1z"/></svg>';
}

async function frame(item:import('@playwright/test').Locator){
  if(await item.evaluate(el=>el.classList.contains('project-row'))){
    const title=item.locator('.proj-name');
    await item.hover();
    await expect(title).toHaveCSS('color','rgb(51, 89, 154)');
    return;
  }
  await item.hover();
  if(await item.evaluate(el=>el.classList.contains('library-card'))){
    await expect(item).toHaveCSS('box-shadow', /inset.*1\.5px|1\.5px.*inset/);
  }else{
    // 当前标本用径向底色替代旧描边，验证铺满且不拦截点击。
    await expect.poll(()=>item.evaluate(el=>{
      const css=getComputedStyle(el,'::before');
      return [css.inset,css.pointerEvents,css.opacity,css.backgroundImage,css.clipPath];
    })).toEqual(['0px','none','1',expect.stringContaining('radial-gradient'),'none']);
    await expect(item).toBeInViewport({ratio:1});
    return;
  }
  const png = await item.screenshot({animations:'disabled'});
  // 截图向外取整，按实际边框内沿定位 2px 阴影，避免采到外层 1px 分隔线。
  const edges = await item.evaluate(el=>{
    const box = el.getBoundingClientRect();
    const css = getComputedStyle(el);
    return [Math.round(box.left)-Math.floor(box.left)+parseFloat(css.borderLeftWidth),
      Math.round(box.top)-Math.floor(box.top)+parseFloat(css.borderTopWidth),
      Math.ceil(box.right)-Math.round(box.right)+parseFloat(css.borderRightWidth),
      Math.ceil(box.bottom)-Math.round(box.bottom)+parseFloat(css.borderBottomWidth)];
  });
  const colors = await item.page().evaluate(async ({data,edges})=>{
    const img = new Image();
    img.src = 'data:image/png;base64,'+data;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.width;
    c.height = img.height;
    const ctx = c.getContext('2d')!;
    ctx.drawImage(img,0,0);
    const xs = [edges[0]!+1,Math.floor(c.width/2),c.width-2-edges[2]!];
    const ys = [edges[1]!+1,Math.floor(c.height/2),c.height-2-edges[3]!];
    return ys.flatMap(y=>xs.map(x=>Array.from(ctx.getImageData(x,y,1,1).data).join(','))).filter((_,i)=>i!==4);
  },{data:png.toString('base64'),edges});
  // 浏览器对子像素边界混色时，RGB 每通道允许一次整数舍入，透明度必须完全一致。
  for (const [channel,base] of colors[0]!.split(',').entries()){
    for (const value of colors) expect(Math.abs(Number(value.split(',')[channel])-Number(base))).toBeLessThanOrEqual(channel===3?0:1);
  }
}

for(const width of [1440,390]){
  test('R2-04 模型等待与独立反馈 '+width,async({page})=>{
    const api = '/api/admin/ai-config/catalog';
    const change = async(change:object)=>{
      const {revision} = await (await page.request.get(api)).json();
      const response = await page.request.post(api,{data:{revision,change}});
      expect(response.status(),await response.text()).toBe(200);
      return response.json();
    };
    const name = '模拟'+width+run;
    const state = await change({action:'connection',name,mode:'local',provider:'ollama',baseUrl:'http://127.0.0.1:1'});
    const connectionId = state.connections.find((c:{name:string})=>c.name===name).id;
    for(const model of ['first','second']) await change({action:'add',connectionId,model:model+run+width,displayName:model+run+width,initial:null});
    const fixture = await (await page.request.get(api)).json();
    let unlock!:()=>void;
    const gate = new Promise<void>(r=>unlock=r);
    const calls:string[]=[];
    await page.route('**'+api,async route=>{
      if(route.request().method()==='GET') return route.continue();
      const {change} = route.request().postDataJSON();
      const model = fixture.connections.flatMap((c:{models:unknown[]})=>c.models).find((m:{key:string})=>m.key===change.key);
      calls.push(model.model.split(/\d/)[0]);
      if(model.model.split(/\d/)[0]==='first') await gate;
      model.lastTestStatus = model.model.split(/\d/)[0]==='first'?'passed':'failed';
      model.lastTestMessage = model.model.split(/\d/)[0]==='first'?'已连接':'模拟拒绝';
      fixture.revision++;
      await route.fulfill({json:fixture});
    });
    await page.setViewportSize({width,height:900});
    await page.goto('/admin');
    await page.getByTestId('admin-tab-ai').click();
    await page.locator('button[title="'+name+'"]').click();
    const a = page.locator('.ai-admin .row').filter({hasText:'first'});
    const b = page.locator('.ai-admin .row').filter({hasText:'second'});
    await a.getByText('测试连接').click();
    await expect(a.getByRole('status')).toContainText('测试中');
    await expect(b.getByRole('status')).toContainText('待测试');
    await b.getByText('测试连接').click();
    await expect(b.getByRole('status')).toContainText('排队中');
    for(const [row,label] of [[a,'测试中'],[b,'排队中']] as const){
      const button = row.getByRole('button',{name:label});
      await expect(button).toBeDisabled();
      await expect(button.locator('.test-spinner')).toBeVisible();
      await expect(button.locator('.test-spinner')).not.toHaveCSS('animation-name','none');
    }
    await expect(page.getByText(/正在处理，请稍候/)).toHaveCount(0);
    await expect(a.getByRole('status')).toContainText('测试中');
    expect(calls).toEqual(['first']);
    unlock();
    await expect(b.getByRole('status')).toContainText('连接失败');
    await expect(a.getByRole('status')).toContainText('连接成功');
    expect(calls).toEqual(['first','second']);
    for(const row of [a,b]) await expect(row.getByText('测试连接')).toBeEnabled();
  });

  test('R2-09 版本草稿和直接写入 '+width,async({page})=>{
    const source = await createProjectViaApi(page,'来源'+width+run,'src-'+width+run);
    const target = await createProjectViaApi(page,'目标'+run,'dst-'+width+run);
    await importIconViaApi(page,source.id,'one','第一枚',shape(1));
    await publishReleaseViaApi(page,source.id,'1.0.0','第一版');
    await importIconViaApi(page,source.id,'two','第二枚',shape(2));
    await page.setViewportSize({width,height:900});
    await draft(page,target.id,'从其他项目导入');
    await page.getByLabel('来源项目',{exact:true}).click();
    await page.getByRole('option',{name:new RegExp('来源'+width+run)}).click();
    const cards = page.locator('.cross-tile');
    await expect(cards).toHaveCount(1);
    await expect(cards).toContainText('第一枚');
    const normal=await cards.first().evaluate(el=>getComputedStyle(el).backgroundColor);
    await cards.first().hover();
    await expect(cards.first()).not.toHaveCSS('background-color',normal);
    const scope = page.getByLabel('版本',{exact:true});
    await scope.click();
    await page.getByRole('option',{name:'当前草稿'}).click();
    await expect(cards).toHaveCount(2);
    const query = page.getByLabel('搜索来源图标');
    await query.fill('two');
    await expect(cards).toHaveCount(1);
    await query.fill('');
    await expect(cards).toHaveCount(2);
    await cards.filter({hasText:'第二枚'}).click();
    await page.getByTestId('cross-commit-btn').click();
    const list = async()=> (await (await page.request.get('/api/projects/'+target.id+'/icons')).json()).icons.map((i:{slug:string})=>i.slug);
    await expect.poll(list).toEqual(['two']);
    await draft(page,target.id,'从其他项目导入');
    await page.getByLabel('来源项目',{exact:true}).click();
    await page.getByRole('option',{name:new RegExp('来源'+width+run)}).click();
    await cards.filter({hasText:'第一枚'}).click();
    await page.getByTestId('cross-commit-btn').click();
    await expect.poll(async()=> (await list()).sort()).toEqual(['one','two']);
    await draft(page,target.id,'从其他项目导入');
    await page.route('**/api/projects/'+source.id+'/icons*',route=>route.fulfill({
      status:403,json:{error:{code:'FORBIDDEN',message:'无草稿权限'}}
    }));
    await page.getByLabel('来源项目',{exact:true}).click();
    await page.getByRole('option',{name:new RegExp('来源'+width+run)}).click();
    await expect(cards).toHaveCount(1);
    await scope.click();
    await page.getByRole('option',{name:'当前草稿'}).click();
    // 无草稿权限回退已发布版本，禁止草稿图标残留和直接提交。
    await expect(scope).toContainText('1.0.0');
    await expect(cards).toHaveCount(1);
    await expect(cards).toContainText('第一枚');
    await expect(page.getByTestId('cross-commit-btn')).toBeDisabled();
    await scope.click();
    await expect(page.getByRole('option',{name:'当前草稿'})).toHaveCount(0);
  });
}

for(const width of [1440,390]){
  test('R2-05-06-10 面板与分组 '+width,async({page})=>{
    test.setTimeout(60000);
    await page.setViewportSize({width,height:900});
    for(const n of [1,2,15]){
      const slug = 'bg-'+width+'-'+n+'-'+run;
      const p = await createProjectViaApi(page,slug,slug);
      for(let i=0;i<n;i++) await importIconViaApi(page,p.id,'item-'+i,'图形'+i,shape(i));
      await publishReleaseViaApi(page,p.id,'1.0.0','测试');
      for(const home of [true,false]){
        await page.goto(home?'/home':'/projects');
        const row = page.locator(home?'.library-card':'.project-row').filter({hasText:slug});
        if(n===1) await frame(row);
        if(home) await row.locator('.card-cover-btn').click({position:{x:15,y:15}});
        else await row.locator('.row-open').click({position:{x:15,y:15}});
        await expect(page).toHaveURL(new RegExp(home?'/use/'+p.id:'/workbench/'+p.id+'/draft'));
        if(!home && n===1){
          await expect(page.getByRole('button',{name:/^更多$|下载.*ZIP/})).toHaveCount(0);
          await expect(page.getByText(/版本管理/).first()).toBeVisible();
          await page.getByRole('button',{name:'新建分组'}).click();
          await page.getByPlaceholder('例如：导航、操作、状态').fill('导航测试');
          await page.getByRole('dialog').getByText('确定').click();
          await expect(page.getByRole('button',{name:'导航测试 0',exact:true})).toBeVisible();
          await page.reload();
          await expect(page.getByRole('button',{name:'导航测试 0',exact:true})).toBeVisible();
        }
        await page.getByLabel('切换预览底色').click();
        const panel = page.locator('.specimen-panel.specimen-surface-dark');
        const cells = panel.locator('.specimen-cell');
        await expect(cells).toHaveCount(n);
        await expect(panel).toHaveCSS('background-color','rgb(20, 26, 36)');
        expect(await panel.evaluate(el=>getComputedStyle(el.parentElement!).backgroundColor)).not.toBe('rgb(20, 26, 36)');
        expect(await panel.evaluate(el=>el.clientHeight)).toBeGreaterThan(260);
        await expect(panel.locator('.specimen-grid')).toHaveCSS('background-color','rgb(20, 26, 36)');
        if(n===15) await frame(cells.last());
        if(n===1){
          await page.mouse.move(0,0);
          const image = await panel.screenshot({animations:'disabled'});
          const blank = await page.evaluate(async data=>{
            const img = new Image();
            img.src='data:image/png;base64,'+data;
            await img.decode();
            const canvas = document.createElement('canvas');
            canvas.width=img.width;
            canvas.height=img.height;
            const ctx=canvas.getContext('2d')!;
            ctx.drawImage(img,0,0);
            return [[img.width-25,40],[img.width-25,img.height-20],[20,img.height-20]].map(
              ([x,y])=>Array.from(ctx.getImageData(x!,y!,1,1).data).join(',')
            );
          },image.toString('base64'));
          expect(blank).toEqual(Array(3).fill('20,26,36,255'));
        }
        if(!home && n===1){
          await page.getByText('多选',{exact:true}).click();
          await cells.first().click();
          await page.getByTestId('inline-batch-copy-bar').getByText('加入图标篮').click();
          await page.getByTestId('basket-trigger').click();
          const basket=page.getByRole('dialog',{name:'图标篮'});
          const tile=basket.locator('.basket-tile').first();
          await tile.hover();
          await expect(tile).toBeInViewport({ratio:1});
          await tile.click();
          await expect(tile).toHaveAttribute('aria-pressed','true');
          await basket.getByRole('button',{name:'复制到项目'}).click();
          await expect(basket.getByLabel('选择目标项目')).toBeVisible();
          await page.keyboard.press('Escape');
          await expect(basket.getByLabel('选择目标项目')).toHaveCount(0);
          await expect(basket).toBeVisible();
          await page.keyboard.press('Escape');
          await expect(basket).toHaveCount(0);
          await page.getByText(/版本管理/).first().click();
          const snapshot=page.locator('.snapshot-tile').first();
          await snapshot.hover();
          await expect(snapshot.locator('.tile-cue')).toHaveCSS('opacity','1');
          await expect(snapshot).toBeInViewport({ratio:1});
        }
      }
    }
  });

  test('R2-08 管理启停与成员 '+width,async({page,browser})=>{
    const name = 'lib'+width+run;
    const p = await createProjectViaApi(page,name,name);
    const upload = await page.request.post('/api/sources/local-json',{multipart:{file:{
      name:name+'.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({
        name,author:'Test',license:'MIT',icons:[{key:'circle',displayName:'圆形',body:'<circle cx="12" cy="12" r="7"/>',width:24,height:24,viewBox:'0 0 24 24',tags:['circle']}]
      }))
    }}});
    expect(upload.status()).toBe(201);
    await page.setViewportSize({width,height:900});
    await draft(page,p.id,'外部图标库');
    await pickLibrary(page,name);
    await page.locator('.ext-tile').first().click();
    const picked=page.getByTestId('ext-picked-summary');
    await expect(picked).toContainText(/1\s*枚/);
    await expect(picked).not.toContainText(/点击图标选择|图标草稿/);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    // 图库管理已移到平台管理，启停后重新打开选图弹窗验证可见性。
    for(const enabled of [false,true]){
      await page.goto('/admin?tab=offline-sync');
      const toggle=page.getByRole('switch',{name:'启用 '+name,exact:true});
      await expect(toggle).toHaveAttribute('aria-checked',String(!enabled));
      await toggle.click();
      await expect(toggle).toHaveAttribute('aria-checked',String(enabled));
      await draft(page,p.id,'外部图标库');
      await expect(page.getByRole('dialog',{name:'外部图库'})).toBeVisible();
      await openRail(page);
      if(enabled){
        await pickLibrary(page,name);
        await expect(page.locator('.ext-tile')).toHaveCount(1);
      }else{
        await expect(page.locator('.source-pick').filter({hasText:name})).toHaveCount(0);
        await expect(page.getByTestId('ext-commit-btn')).toBeDisabled();
      }
    }
    const created = await page.request.post('/api/admin/users',{data:{username:name,displayName:name,role:'member'}});
    expect(created.status()).toBe(201);
    const info = await created.json();
    const member = await browser.newPage({viewport:{width,height:900}});
    const login = await member.request.post('/api/auth/login',{data:{username:name,password:info.temporaryPassword??info.password}});
    expect(login.status()).toBe(200);
    const {sources} = await (await member.request.get('/api/sources')).json();
    const id = sources.find((s:{name:string})=>s.name===name).id;
    expect((await member.request.patch('/api/admin/sources/'+id,{data:{enabled:false}})).status()).toBe(403);
    await draft(member,p.id,'外部图标库');
    await pickLibrary(member,name);
    const memberRow = member.locator('.source-row').filter({hasText:name});
    await expect(memberRow.locator('.source-pick')).toHaveAttribute('aria-pressed','true');
    await expect(memberRow.getByRole('switch')).toHaveCount(0);
    await expect(memberRow.locator('.source-sync-btn')).toHaveCount(0);
    await member.close();
    expect((await page.request.patch('/api/admin/sources/'+id,{data:{enabled:false}})).ok()).toBeTruthy();
  });
}

test('R3-15 首开、滚动、重开不预加载，按需预览故障恢复',async({page})=>{
  test.setTimeout(45000);
  const project=await createProjectViaApi(page,'目录测量','perf-'+run);
  await page.setViewportSize({width:1024,height:720});
  const items=Array.from({length:36},(_,i)=>({prefix:'kit'+i,name:'Kit '+i,samples:['one'],total:1,canEnable:true}));
  const calls:string[]=[];
  await page.route('**/api/sources/iconify/catalog*',r=>r.fulfill({json:{items,total:36,query:''}}));
  await page.route('**/api/sources/iconify/preview',async r=>{
    const {prefix}=r.request().postDataJSON();
    calls.push(prefix);
    if(calls.length===1)return r.fulfill({status:503,json:{error:{code:'OFFLINE',message:'模拟失败'}}});
    return r.fulfill({json:{icons:[{name:'one',svg:shape(4)}],total:1,query:''}});
  });
  // 第六期明确禁止样例预加载。打开、滚动、查找、重开均保持零请求。
  const buttons=page.getByTestId('ext-unsynced-preview-btn');
  for(let round=0;round<2;round++){
    await draft(page,project.id,'外部图标库');
    await expect(buttons).toHaveCount(36);
    await buttons.last().scrollIntoViewIfNeeded();
    await expect(buttons.last()).toBeInViewport();
    const search=page.getByTestId('ext-library-search');
    await search.fill('one');
    await expect(buttons).toHaveCount(0);
    await search.fill('Kit 35');
    await expect(buttons).toHaveCount(1);
    await expect(page.getByTestId('ext-unsynced-group').locator('img')).toHaveCount(0);
    expect(calls).toHaveLength(0);
    if(!round)await page.keyboard.press('Escape');
  }
  await buttons.click();
  await expect(page.locator('.source-search-error')).toContainText('模拟失败');
  await page.locator('.source-search-error button').click();
  await expect(page.locator('.ext-tile svg')).toBeVisible();
  await expect(page.locator('.source-search-error')).toHaveCount(0);
  expect(calls).toEqual(['kit35','kit35']);
});
const ICONS = [
  ['方框', 'M4 4h16v16H4z'],
  ['圆环', 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18z'],
  ['三角', 'M12 3 21 20H3z'],
  ['菱形', 'M12 2 22 12 12 22 2 12z'],
].map(([name, d]) => ({
  name,
  svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="' + d + '" fill="currentColor"/></svg>',
}));
async function catalog(page: Page) {
  const res = await page.request.get('/api/admin/ai-config/catalog');
  expect(res.status()).toBe(200);
  return (await res.json()) as {
    revision: number;
    connections: Array<{ id: string; name: string; models: Array<{ key: string }> }>;
  };
}

async function mutate(page: Page, change: Record<string, unknown>) {
  const current = await catalog(page);
  const res = await page.request.post('/api/admin/ai-config/catalog', {
    data: { revision: current.revision, change },
  });
  expect(res.status(), await res.text()).toBe(200);
  return (await res.json()) as Awaited<ReturnType<typeof catalog>>;
}


for(const width of [1512,390]){
  test('R3-11 整卡、数量、历史和统一深浅 '+width,async({page})=>{
    test.setTimeout(40000);
    const name='model'+width+run;
    let upstreamCalls=0;
    let stopStarted=false;
    let stopClosed=false;
    const mock=createServer((req,res)=>{
      let raw='';
      req.on('data',chunk=>raw+=chunk);
      req.on('end',()=>{
        if(req.url==='/api/tags') return res.end(JSON.stringify({models:[{name}]}));
        upstreamCalls++;
        if(raw.includes('停止检查')){
          stopStarted=true;
          res.on('close',()=>{stopClosed=true;});
          return;
        }
        const body=JSON.parse(raw||'{}');
        const count=Number(raw.match(/生成 (\d) 套/)?.[1]??1);
        const content=JSON.stringify({concept:'测试方案',candidates:raw.includes('修改边角')?[ICONS[2]]:ICONS.slice(0,count),summary:'已修改',svg:shape(10)});
        res.writeHead(200,{'content-type':body.stream?'application/x-ndjson':'application/json'});
        res.end(JSON.stringify({message:{content},done:true})+'\n');
      });
    });
    await new Promise<void>(resolve=>mock.listen(0,'127.0.0.1',resolve));
    try{
      const address=mock.address();
      if(!address||typeof address==='string') throw Error('模拟服务未启动');
      const config=await mutate(page,{action:'connection',name,mode:'local',provider:'ollama',baseUrl:'http://127.0.0.1:'+address.port});
      const connectionId=config.connections.find(c=>c.name===name)!.id;
      const added=await mutate(page,{action:'add',connectionId,model:name,displayName:name,initial:null});
      const key=added.connections.find(c=>c.id===connectionId)!.models[0]!.key;
      await mutate(page,{action:'test',key});
      await mutate(page,{action:'enable',key,enabled:true,makeDefault:true});
      await mutate(page,{action:'service',enabled:true});
      const result=await page.request.post('/api/ai/generate',{data:{modelKey:key,prompt:'默认数量'}});
      expect(result.status(),await result.text()).toBe(200);
      const generated=await result.json();
      expect(generated.requestedCount).toBe(1);
      expect(generated.candidates).toHaveLength(1);
      if(width===1512){
        const before=upstreamCalls;
        for(const count of [0,-1,1.5,5,'invalid']){
          const denied=await page.request.post('/api/ai/generate',{data:{modelKey:key,prompt:'数量边界',count}});
          expect(denied.status()).toBe(400);
          expect((await denied.json()).error.code).toBe('VALIDATION_ERROR');
        }
        expect(upstreamCalls).toBe(before);
        for(const count of [1,2,3,4]){
          const explicit=await page.request.post('/api/ai/generate',{data:{modelKey:key,prompt:'显式数量',count}});
          expect(explicit.status()).toBe(200);
          const batch=await explicit.json();
          expect(batch.requestedCount).toBe(count);
          expect(batch.candidates).toHaveLength(count);
        }
      }
      const project=await createProjectViaApi(page,name,name);
      await page.setViewportSize({width,height:width===390?844:982});
      await page.goto('/workbench/'+project.id+'/draft');
      await page.getByTestId('wb-ai-create-btn').click();
      if(width===390)await page.getByTestId('ai-tab-talk').click();
      const picker=page.getByRole('combobox',{name:'选择模型'}).or(page.locator('.picker .single'));
      await expect(picker).toBeVisible();
      if(!(await picker.innerText()).includes(name)){
        await picker.click();
        await page.getByRole('option').filter({hasText:name}).click();
      }
      await expect(picker).toContainText(name);
      const cards=page.locator('.choices button');
      const selected=page.locator('.choices button[aria-pressed=true]');
      const submit=page.locator('.pick-tools .btn-blue');
      const description=page.getByLabel('图标描述',{exact:true});
      await description.fill('停止检查');
      await page.getByLabel('生成图标',{exact:true}).click();
      await expect.poll(()=>stopStarted).toBe(true);
      await page.locator('.composer .stopping').click();
      await expect.poll(()=>stopClosed).toBe(true);
      await expect(description).toHaveValue('停止检查');
      await expect(cards).toHaveCount(0);
      for(const n of [1,2,3,4]){
        if(n>1) await page.getByRole('button',{name:'新创作',exact:true}).first().click();
        const numbers=page.locator('.quantity button');
        await expect(numbers).toHaveCount(4);
        await expect(numbers.first()).toHaveAttribute('aria-pressed','true');
        await numbers.nth(n-1).click();
        await page.getByLabel('图标描述',{exact:true}).fill('几何图形'+n);
        const sent=page.waitForRequest(r=>r.url().includes('/api/ai/generate'));
        await page.getByLabel('生成图标',{exact:true}).click();
        if(n>1) await page.getByText('确认生成').click();
        expect((await sent).postDataJSON().count).toBe(n);
        await expect(cards).toHaveCount(n);
        await expect(cards.last()).toBeEnabled();
        await expect(selected).toHaveCount(1);
        await expect(cards.first()).toHaveAttribute('aria-pressed','true');
        await expect(submit).toBeEnabled();
        await page.locator('.pick-tools button').filter({hasText:'×'}).click();
        await expect(selected).toHaveCount(0);
        await expect(submit).toBeDisabled();
      }
      await expect(page.getByText(/核对清单/)).toHaveCount(0);
      for(const card of await cards.all()){
        await card.click();
        await expect(selected).toHaveCount(1);
        await expect(card).toHaveAttribute('aria-pressed','true');
      }
      await page.locator('.strip button').first().click();
      await expect(cards.first()).toHaveClass(/current/);
      await expect(cards.last()).toHaveAttribute('aria-pressed','true');
      await page.locator('.pick-tools').getByText('多选',{exact:true}).click();
      await cards.first().click();
      await expect(selected).toHaveCount(2);
      await cards.last().click();
      await expect(selected).toHaveCount(2);
      await cards.last().click();
      await expect(selected).toHaveCount(1);
      await page.locator('.strip button').first().click();
      await page.getByLabel('切换为深色预览').click();
      await expect(page.locator('main.dark .choices')).toBeVisible();
      await expect(page.locator('main.dark .pick-tools')).toBeVisible();
      await expect(page.locator('.samples.sample-dark')).toBeVisible();
      for(const block of ['.stage','.choices','.pick-tools','.samples']){
        await expect(page.locator('main.dark '+block)).toHaveCSS('background-color','rgb(20, 26, 36)');
      }
      await expect(page.getByLabel('切换为浅色预览')).toHaveCount(1);
      await page.locator('.samples').getByText('全部',{exact:true}).click();
      await expect(page.locator('.strip button')).toHaveCount(16);
      const prompt=page.getByLabel('修改描述',{exact:true});
      await prompt.fill('修改边角');
      await prompt.press('2');
      await expect(cards.first()).toHaveClass(/current/);
      await page.getByLabel('发送修改').click();
      const accept=page.getByText('接受修改',{exact:true}).first();
      await accept.click();
      if(width===390)await page.getByTestId('ai-tab-talk').click();
      await expect(page.getByLabel('V2 当前版本')).toBeVisible();
      await page.getByText('对比',{exact:true}).first().click();
      await expect(submit).toBeDisabled();
      if(width===390)await page.getByTestId('ai-tab-talk').click();
      await page.getByText('收起',{exact:true}).first().click();
      await page.getByText('回退',{exact:true}).first().click();
      if(width===390)await page.getByTestId('ai-tab-talk').click();
      await expect(page.getByLabel('V1 当前版本')).toBeVisible();
      if(width===390)await page.getByTestId('ai-tab-canvas').click();
      await page.getByLabel('放大',{exact:true}).click();
      await expect(page.locator('.pick-tools')).toContainText('手调');
      await page.getByLabel('切换为浅色预览').click();
      await expect(page.locator('.samples.sample-dark')).toHaveCount(0);
      await expect(selected).toHaveCount(1);
      await submit.click();
      const count=async()=> (await (await page.request.get('/api/projects/'+project.id+'/icons')).json()).total;
      await expect.poll(count).toBe(1);
      await expect(selected).toHaveCount(0);
      await cards.first().click();
      await expect(submit).toBeDisabled();
      expect(await count()).toBe(1);
      // 同一批次第二项返回 skipped，真实提交只重试保留的失败项。
      await page.locator('.pick-tools').getByText('多选',{exact:true}).click();
      await cards.nth(1).click();
      await cards.nth(2).click();
      await expect(selected).toHaveCount(2);
      const endpoint='/api/projects/'+project.id+'/imports/commit';
      await page.route('**'+endpoint,route=>{
        const batch=route.request().postDataJSON();
        batch.items[1].skip=true;
        return route.continue({postData:JSON.stringify(batch)});
      },{times:1});
      await submit.click();
      await expect.poll(count).toBe(2);
      await expect(selected).toHaveCount(1);
      await expect(cards.nth(2)).toHaveAttribute('aria-pressed','true');
      const retry=page.waitForRequest(r=>r.url().endsWith(endpoint));
      await submit.click();
      const retried=(await retry).postDataJSON().items;
      expect(retried).toHaveLength(1);
      expect(retried[0].displayName).toBe('三角');
      await expect.poll(count).toBe(3);
      await expect(selected).toHaveCount(0);
    }finally{
      mock.closeAllConnections();
      mock.close();
    }
  });
}

for(const width of [1512,390]){
  test('R3-07 B 浮条和移组 '+width,async({page})=>{
    const p=await createProjectViaApi(page,'批量'+run,'batch-'+width+run);
    for(let i=0;i<20;i++) await importIconViaApi(page,p.id,'item-'+i,'图标'+i,shape(i));
    await page.setViewportSize({width,height:844});
    await page.goto('/workbench/'+p.id+'/draft');
    await page.getByRole('button',{name:'新建分组',exact:true}).click();
    await page.getByPlaceholder('例如：导航、操作、状态').fill('批量导航');
    await page.getByRole('dialog').getByText('确定').click();
    await page.getByRole('button',{name:/全部图标.*20/}).click();
    await page.getByTestId('wb-multiselect-btn').click();
    const dock=page.locator('.selection-dock');
    const cell=page.locator('.specimen-cell');
    await expect(dock).toHaveCount(0);
    const slugs=[await cell.first().getAttribute('data-icon-slug'),await cell.last().getAttribute('data-icon-slug')];
    await cell.first().click();
    await expect(dock).toBeInViewport();
    await cell.last().click();
    await expect(dock).toContainText(/已选\s*2(?!\d)/);
    for(const action of ['移入分组','加入图标篮','批量删除']) await expect(dock.getByRole('button',{name:action})).toBeInViewport();
    await page.getByTestId('batch-more-btn').click();
    for(const action of ['导出 SVG','复制到项目']) await expect(page.getByRole('menuitem',{name:action})).toBeInViewport();
    await expect(page.getByLabel('选择目标项目')).toHaveCount(0);
    await page.getByRole('menuitem',{name:'复制到项目'}).click();
    await expect(page.getByLabel('选择目标项目')).toBeVisible();
    await dock.getByText('取消复制').click();
    await dock.getByRole('button',{name:'批量删除'}).click();
    const confirm=page.getByLabel('确认批量删除草稿图标');
    await expect(confirm).toContainText('2 枚');
    await confirm.getByText('取消').click();
    await expect(dock).toContainText(/已选\s*2(?!\d)/);
    await dock.getByText('移入分组').click();
    await page.getByLabel('目标分组').click();
    await page.getByRole('option',{name:/批量导航/}).click();
    await page.getByText('确认移动').click();
    await expect(dock).toHaveCount(0);
    const {icons}=await (await page.request.get('/api/projects/'+p.id+'/icons')).json();
    expect(icons).toHaveLength(20);
    expect(icons.filter((i:{groupId:string})=>i.groupId).map((i:{slug:string})=>i.slug).sort()).toEqual(slugs.sort());
  });

  test('R3-08-12-13-14-16 原位与交集 '+width,async({page})=>{
    test.setTimeout(45000);
    const name='交集'+width+run;
    const p=await createProjectViaApi(page,name,'filter-'+width+run);
    const libs=['east','west','off'].map(k=>k+width+run);
    for(const [j,lib] of libs.entries()){
      const keys=['shopping-cart',j===0?'setting':'settings',j===0?'house':'home','search',...Array.from({length:100},(_,i)=>'mark-'+i)];
      const icons=keys.map((key,i)=>({key,displayName:key,width:24,height:24,viewBox:'0 0 24 24',body:'<path d="M1 1h'+(3+j)+'v'+(i%18+1)+'z"/>',tags:['fixture']}));
      const result=await page.request.post('/api/sources/local-json',{multipart:{file:{
        name:lib+'.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({name:lib,author:'QA',license:'MIT',icons}))
      }}});
      expect(result.status()).toBe(201);
    }
    const {sources}=await (await page.request.get('/api/sources')).json();
    const setEnabled=async(lib:string,enabled:boolean)=>{
      const id=sources.find((s:{name:string})=>s.name===lib).id;
      expect((await page.request.patch('/api/admin/sources/'+id,{data:{enabled}})).ok()).toBeTruthy();
    };
    await setEnabled(libs[2]!,false);
    await page.setViewportSize({width,height:844});
    await draft(page,p.id,'外部图标库');
    const tabs=page.locator('.source-pick');
    const q=page.getByTestId('ext-icon-search');
    const grid=page.getByTestId('ext-icon-scroll');
    const cards=grid.locator('.ext-tile');
    await openRail(page);
    await expect(tabs.filter({hasText:libs[0]})).toContainText('104');
    await expect(tabs.filter({hasText:libs[2]})).toHaveCount(0);
    for(const [index,lib] of libs.slice(0,2).entries()){
      await pickLibrary(page,lib);
      for(const [word,east,west] of [['购物车','shopping-cart','shopping-cart'],['设置','setting','settings'],['首页','house','home'],['搜索','search','search'],['查找','search','search']] as const){
        await q.fill(word);
        await expect(cards.locator('.ext-tile-name')).toHaveText([index===0?east:west]);
      }
    }
    await pickLibrary(page,libs[0]!);
    await q.fill('mark');
    await expect(cards.first()).toContainText('mark-');
    const chosen=await cards.first().locator('.ext-tile-name').innerText();
    await cards.first().click();
    const add=page.getByTestId('ext-commit-btn');
    await expect(add).toBeEnabled();
    await grid.evaluate(el=>el.scrollTop=400);
    const top=await grid.evaluate(el=>el.scrollTop);
    expect(top).toBeGreaterThan(0);
    const url=page.url();
    // 现在用目标分组下拉验证 Esc 只关闭最上层，保持查询、滚动和选中。
    await page.getByLabel('目标分组',{exact:true}).click();
    await expect(page.getByRole('option').first()).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('option')).toHaveCount(0);
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(page).toHaveURL(url);
    await expect(q).toHaveValue('mark');
    expect(await grid.evaluate(el=>el.scrollTop)).toBe(top);
    await q.fill('绝无结果');
    await expect(grid).toContainText('没有匹配');
    await expect(add).toBeEnabled();
    await q.fill(chosen);
    await expect(cards.filter({has:page.getByText(chosen,{exact:true})})).toHaveAttribute('aria-pressed','true');
    await add.click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.locator('.specimen-cell')).toHaveCount(1);
    await draft(page,p.id,'外部图标库');
    await pickLibrary(page,libs[0]!);
    await q.fill(chosen);
    const joined=cards.filter({has:page.getByText(chosen,{exact:true})});
    await expect(joined).toBeDisabled();
    await expect(joined).toContainText('已加入');
    await pickLibrary(page,libs[1]!);
    await q.fill(chosen);
    await expect(cards.filter({has:page.getByText(chosen,{exact:true})})).toBeEnabled();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page).toHaveURL(url);
    for(const lib of libs.slice(0,2)) await setEnabled(lib,false);
  });
}

// 仅在明确允许公网验证时注册。串行只读，任一错误即停止，禁止自动重试。
if (process.env.RINOVA_LIVE_ICONIFY === '1') {
  test('R5-live Iconify 公开库只读预览', async ({page}) => {
    test.setTimeout(60000);
    for (const [prefix,query,key] of [['lucide','',''],['lucide','shopping-cart','shopping-cart'],['ep','setting','setting']] as const) {
      const started=Date.now();
      const response=await page.request.post('/api/sources/iconify/preview',{
        data:{mode:'browse',prefix,query,page:1},timeout:15000,
      });
      const body=await response.json();
      console.log(prefix,query,response.status(),body.total,body.icons?.map((i:{name:string})=>i.name),Date.now()-started,body.error?.code);
      expect(response.status(),body.error?.message).toBe(200);
      expect(body.total).toBeGreaterThan(0);
      expect(body.icons.some((i:{name:string;svg:string})=>(!key||i.name===key)&&i.svg?.includes('<svg'))).toBe(true);
      if(prefix==='lucide') await page.waitForTimeout(2500);
    }
  });
}

test('R5-08-09 已登录成员的图库、项目和账号动态变更',async({page,browser})=>{
  const name='member'+run;
  const project=await createProjectViaApi(page,name,name);
  const base='/api/projects/'+project.id;
  const user=await page.request.post('/api/admin/users',{data:{username:name,displayName:name,role:'member'}});
  expect(user.status()).toBe(201);
  const {user:{id},temporaryPassword}=await user.json();
  const member=await browser.newPage();
  const login=async()=>member.request.post('/api/auth/login',{data:{username:name,password:temporaryPassword}});
  const setActive=async(isActive:boolean)=>{
    expect((await page.request.patch('/api/admin/users/'+id+'/status',{data:{isActive}})).status()).toBe(200);
  };
  const target=async()=> (await (await page.request.get(base+'/icons')).json()).total;
  const add=member.getByTestId('ext-commit-btn');
  const list=member.locator('.ext-tile');
  const tab=member.locator('.source-pick').filter({hasText:name});
  const data={items:[{slug:'new-icon',displayName:'新图标',svg:shape(3)}]};
  try{
    expect((await login()).status()).toBe(200);
    const uploaded=await page.request.post('/api/sources/local-json',{multipart:{file:{
      name:name+'.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({
        name,author:'test',license:'MIT',icons:[{key:'sample',displayName:'样例',body:'<path d="M3 3h12v12H3z"/>',width:24,height:24,viewBox:'0 0 24 24',tags:['sample']}]
      }))
    }}});
    expect(uploaded.status()).toBe(201);
    const {sources}=await (await page.request.get('/api/sources')).json();
    const sourceId=sources.find((s:{name:string})=>s.name===name).id;
    const change=async(enabled:boolean)=>{
      expect((await page.request.patch('/api/admin/sources/'+sourceId,{data:{enabled}})).status()).toBe(200);
    };
    const stale=await createProjectViaApi(page,'缓存校验','cached-'+run);
    await draft(member,stale.id,'外部图标库');
    await tab.click();
    await list.first().click();
    await expect(add).toBeEnabled();
    await change(false);
    const denied=await member.request.post('/api/sources/fetch-icons',{data:{sourceId,iconKeys:['sample']}});
    expect(denied.status()).toBe(400);
    expect((await denied.json()).error.code).toBe('SOURCE_DISABLED');
    await add.click();
    // Jove 放行停用前已经选择的缓存图形，仅限这次选中项。重新请求继续受限。
    await expect(add).toHaveCount(0);
    const cached = await (await page.request.get('/api/projects/'+stale.id+'/icons')).json();
    expect(cached.total).toBe(1);
    expect(cached.icons[0].slug).toBe('sample');
    await draft(member,stale.id,'外部图标库');
    await expect(member.getByTestId('ext-synced-group')).toBeVisible();
    await expect(tab).toHaveCount(0);
    const refetch=await member.request.post('/api/sources/fetch-icons',{data:{sourceId,iconKeys:['sample']}});
    expect(refetch.status()).toBe(400);
    expect((await refetch.json()).error.code).toBe('SOURCE_DISABLED');
    await change(true);
    await draft(member,project.id,'外部图标库');
    await tab.click();
    await list.first().click();
    await expect(add).toBeEnabled();
    expect((await page.request.post(base+'/archive')).status()).toBe(200);
    const refused=member.waitForResponse(r=>r.url().endsWith(base+'/imports/commit'));
    await add.click();
    const response=await refused;
    expect(response.status()).toBe(403);
    expect((await response.json()).error.code).toBe('PROJECT_ARCHIVED');
    expect(await target()).toBe(0);
    expect((await page.request.post(base+'/unarchive')).status()).toBe(200);
    expect((await member.request.get(base+'/icons')).status()).toBe(200);
    await setActive(false);
    expect((await member.request.get(base+'/icons')).status()).toBe(401);
    expect((await member.request.post(base+'/imports/commit',{data})).status()).toBe(401);
    expect((await login()).status()).toBe(403);
    await setActive(true);
    expect((await member.request.get(base+'/icons')).status()).toBe(401);
    expect(await target()).toBe(0);
    expect((await login()).status()).toBe(200);
    expect((await member.request.post(base+'/imports/commit',{data})).ok()).toBeTruthy();
    expect(await target()).toBe(1);
    await change(false);
  }finally{await member.close();}
});

test('R5-03 本地库追加失败后原位重试',async({page})=>{
  const name='retry'+run;
  const project=await createProjectViaApi(page,name,name);
  const icons=Array.from({length:165},(_,i)=>({
    key:'fixture-'+String(i).padStart(3,'0'),displayName:'样例'+i,width:24,height:24,
    viewBox:'0 0 24 24',body:'<path d="M3 3h12v12H3z"/>',tags:['fixture']
  }));
  const uploaded=await page.request.post('/api/sources/local-json',{multipart:{file:{
    name:name+'.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({name,author:'QA',license:'MIT',icons}))
  }}});
  expect(uploaded.status()).toBe(201);
  const {sources}=await (await page.request.get('/api/sources')).json();
  const id=sources.find((s:{name:string})=>s.name===name).id;
  let attempts=0;
  const names:string[]=[];
  await page.setViewportSize({width:390,height:844});
  await page.route('**/api/sources/search',async r=>{
    const input=r.request().postDataJSON();
    if(input.sourceIds[0]!==id) return r.continue();
    if(input.start===60 && ++attempts===1)
      return r.fulfill({status:503,json:{error:{code:'SOURCE_UNAVAILABLE',message:'模拟追加失败'}}});
    const response=await r.fetch();
    const data=await response.json();
    names.push(...data.results.map((item:{iconName:string})=>item.iconName));
    return r.fulfill({response});
  });
  await draft(page,project.id,'外部图标库');
  const grid=page.locator('.source-grid-scroll');
  const cards=grid.locator('.ext-tile');
  await pickLibrary(page,name);
  await expect.poll(()=>names.length).toBe(60);
  await expect(cards.first()).toBeVisible();
  await cards.first().click();
  await grid.evaluate(el=>el.scrollTop=el.scrollHeight);
  const retry=page.locator('.source-search-error').getByRole('button',{name:'重试'});
  await expect(retry).toBeVisible();
  expect(names).toHaveLength(60);
  const scroll=await grid.evaluate(el=>el.scrollTop);
  expect(scroll).toBeGreaterThan(0);
  await retry.click();
  await expect.poll(()=>names.length).toBe(120);
  await expect.soft(retry).toHaveCount(0);
  expect(await grid.evaluate(el=>el.scrollTop)).toBeGreaterThanOrEqual(scroll-100);
  await grid.evaluate(el=>el.scrollTop=el.scrollHeight);
  await expect.soft(cards).toHaveCount(165);
  // 若旧错误挡住底部加载器，额外点一次以验证剩余图标可取；保留前面的失败判定。
  if(await retry.isVisible() && await cards.count()===120) await retry.click();
  await expect(cards).toHaveCount(165);
  expect(attempts).toBe(2);
  expect(names).toHaveLength(165);
  expect(new Set(names).size).toBe(165);
  await expect(page.getByTestId('ext-picked-summary')).toContainText(/1\s*枚/);
  await grid.evaluate(el=>el.scrollTop=0);
  await expect(cards.first()).toHaveAttribute('aria-pressed','true');
  expect((await page.request.patch('/api/admin/sources/'+id,{data:{enabled:false}})).ok()).toBeTruthy();
});

test('R5-标签 草稿与版本贴合主标签，设置保留内部间距',async({page})=>{
  const project=await createProjectViaApi(page,'间距'+run,'spacing-'+run);
  await importIconViaApi(page,project.id,'example','间距样例',shape(4));
  await publishReleaseViaApi(page,project.id,'1.0.0','布局验证');
  await page.goto('/workbench/'+project.id+'/draft');
  const tabs=page.getByRole('navigation',{name:'工作台子页签'});
  for(const width of [1512,390]){
    await page.setViewportSize({width,height:width===390?844:982});
    for(const [label,selector] of [['图标草稿','.wb-draft-workspace'],['版本管理','.versions-layout'],['项目设置','.settings-layout']] as const){
      await tabs.getByRole('button',{name:new RegExp(label)}).click();
      const content=page.locator(selector);
      await expect(content).toBeVisible();
      await expect(tabs).toHaveCSS('margin-bottom','0px');
      const gap=await content.evaluate(el=>el.getBoundingClientRect().top-document.querySelector('.wb-tabs')!.getBoundingClientRect().bottom);
      console.log(width,label,'内容与标签间距',gap);
      expect(gap).toBe(0);
      if(label==='项目设置'){
        const main=page.locator('.settings-main');
        await expect(main).toHaveCSS('padding-top','24px');
        const inset=await main.evaluate(el=>el.querySelector('.settings-panel')!.getBoundingClientRect().top-el.getBoundingClientRect().top+el.scrollTop);
        console.log(width,'设置内容起点',inset);
        expect(inset).toBe(24);
      }
    }
  }
});

test('R5-工具栏 选库后对齐、单区滚动和底部操作',async({page})=>{
  const p=await createProjectViaApi(page,'星河商城','shop-'+run);
  const existingSources=((await (await page.request.get('/api/sources')).json()) as {sources:Array<{id:string;enabled:boolean}>}).sources;
  const disabledExisting:string[]=[];
  for(const s of existingSources){
    if(s.enabled){
      expect((await page.request.patch('/api/admin/sources/'+s.id,{data:{enabled:false}})).ok()).toBeTruthy();
      disabledExisting.push(s.id);
    }
  }
  const uploadedIds:string[]=[];
  try{
  // 从本项目图形库取样，不依赖公网或第三方图库。
  const source=readFileSync(new URL('../../apps/web/src/components/base/AppIcon.vue',import.meta.url),'utf8');
  const shapes=Array.from(source.matchAll(/^  '?([a-z-]+)'?:\s*'(<[^']+)'/gm));
  expect(shapes.length).toBeGreaterThan(20);
  for(const [j,name] of ['基础图标','界面操作','导航符号'].entries()){
    const icons=shapes.map(([,key,svg])=>({
      key,displayName:key,width:24,height:24,viewBox:'0 0 24 24',tags:['ui'],
      body:'<g fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">'+svg!.replace(/<(path|circle|rect|ellipse|polyline|line|polygon)\b(?![^>]*\bfill=)/g,'<$1 fill="none"')+'</g>'
    })).filter((_,i)=>i%3===j);
    const result=await page.request.post('/api/sources/local-json',{multipart:{file:{
      name:'ui-'+j+'.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({name,author:'Rina',license:'Internal',icons}))
    }}});
    expect(result.status(),await result.text()).toBe(201);
    uploadedIds.push(((await result.json()) as {source:{id:string}}).source.id);
  }
  await draft(page,p.id,'外部图标库');
  const toolbar=page.getByTestId('ext-source-tools');
  await expect(page.locator('.source-pick')).toHaveCount(3);
  await expect(page.locator('.ext-tile svg').first()).toBeVisible();
  await expect(page.getByRole('dialog').getByRole('button',{name:/新增在线图库|自定义图库/})).toHaveCount(0);
  for(const width of [1512,390,320]){
    await page.setViewportSize({width,height:width===1512?982:844});
    const grid=page.getByTestId('ext-icon-scroll');
    await grid.evaluate(el=>el.scrollTop=0);
    await expect(toolbar).toBeInViewport();
    const first=grid.locator('.ext-tile').first();
    const search=page.locator('.source-search');
    expect(Math.abs((await first.boundingBox())!.x-(await search.boundingBox())!.x)).toBeLessThanOrEqual(1);
    for(const box of [grid,toolbar,page.getByTestId('ext-footer'),page.getByRole('dialog'),page.getByTestId('ext-source-main')]){
      expect(await box.evaluate(el=>el.scrollWidth-el.clientWidth)).toBe(0);
      if(box!==grid)expect(await box.evaluate(el=>el.scrollHeight-el.clientHeight)).toBeLessThanOrEqual(1);
    }
    await page.getByRole('dialog').evaluate(async el=>{
      await Promise.allSettled(el.getAnimations({subtree:true}).filter(a=>a.effect?.getTiming().iterations!==Infinity).map(a=>a.finished));
    });
    const start=(await toolbar.boundingBox())!.y;
    await grid.evaluate(el=>el.scrollTop=el.scrollHeight);
    await expect(grid.locator('.ext-tile').last()).toBeInViewport({ratio:1});
    expect((await toolbar.boundingBox())!.y).toBe(start);
    const buttons=[page.getByLabel('目标分组',{exact:true}),page.getByTestId('ext-new-group-btn'),page.getByRole('button',{name:'取消',exact:true}),page.getByTestId('ext-commit-btn')];
    const boxes=await Promise.all(buttons.map(async btn=>{await expect(btn).toBeInViewport();return (await btn.boundingBox())!}));
    for(const [i,box] of boxes.entries()){
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x+box.width).toBeLessThanOrEqual(width);
      if(i===0)continue;
      const prev=boxes[i-1]!;
      if(width===1512||i===1)expect(Math.abs(box.y-prev.y)).toBeLessThan(2);
      expect(box.x>=prev.x+prev.width || box.y>=prev.y+prev.height).toBeTruthy();
    }
  }
  }finally{
    for(const id of uploadedIds) await page.request.patch('/api/admin/sources/'+id,{data:{enabled:false}});
    for(const id of disabledExisting) await page.request.patch('/api/admin/sources/'+id,{data:{enabled:true}});
  }
});
