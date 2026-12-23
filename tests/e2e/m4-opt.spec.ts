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
    await page.getByLabel('登录名').fill(ADMIN.username);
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
  for(const target of ['.card-name','.thumb-tile','.card-thumbs','.card-metrics']){
    const box = await card.locator(target).boundingBox();
    expect(box).toBeTruthy();
    await page.mouse.click(box!.x+box!.width/2,box!.y+box!.height/2);
    await expect(page).toHaveURL(new RegExp('/use/'+p.id+'$'));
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
    await page.getByRole('tab',{name:'外部图标库'}).click();
    const grid = page.locator('.ext-scroll');
    await expect(grid.getByText('正在加载图标…')).toBeVisible();
    const height = ()=>grid.evaluate(el=>el.clientHeight);
    const h = await height();
    await page.setViewportSize({width,height:930});
    await expect.poll(height).toBeGreaterThan(h+90);
    const full = await height();
    resume();
    const tabs = page.locator('.ext-tools .rail-tab');
    await expect(tabs.first()).toHaveAttribute('aria-selected','true');
    await expect(tabs.first()).toHaveText('全部');
    await expect(page.locator('.ext-search')).toHaveValue('');
    const cards = grid.locator('.browse-card');
    await expect(cards.first()).toBeVisible();
    expect(await height()).toBe(full);
    await expect(grid.getByText(/上一页|下一页/)).toHaveCount(0);
    for(let i=0;i<20 && !(await grid.getByText('已显示全部').count());i++){
      await grid.evaluate(el=>el.scrollTop=el.scrollHeight);
      await page.waitForTimeout(150);
    }
    await expect(grid.getByText('已显示全部')).toBeAttached();
    const search = page.locator('.ext-search');
    await search.fill('sample');
    await expect(cards).toHaveCount(2);
    for(const lib of libs) await expect(cards.filter({hasText:lib}).first()).toBeVisible();
    await search.fill('');
    for(const lib of libs){
      await expect.poll(()=>Array.from(seen).filter(key=>key.startsWith(lib+'/')).length).toBe(110);
      await tabs.filter({hasText:lib}).click();
      const item = cards.filter({hasText:lib}).first();
      await item.click();
      await expect(item).toHaveAttribute('aria-pressed','true');
    }
    const query = page.locator('.ext-search');
    await query.fill(libs[0]!);
    await expect(grid.getByText(/没有匹配/)).toBeVisible();
    await grid.getByText('清空搜索').click();
    await expect(tabs.filter({hasText:libs[1]})).toHaveAttribute('aria-selected','true');
    await expect(cards.first()).toBeVisible();
    for(let i=0;i<12 && !(await grid.getByText('已显示全部').count());i++){
      await grid.evaluate(el=>el.scrollTop=el.scrollHeight);
      await page.waitForTimeout(200);
    }
    await expect(grid.getByText('已显示全部')).toBeAttached();
    await expect(page.locator('.selection-dock')).toContainText('已选 2 个');
    const add = page.locator('.selection-dock').getByText('加入',{exact:true});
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
    await expect(page.locator('.ext-view')).toContainText('2 个未加入');
    expect(await count()).toBe(0);
    await add.click();
    await expect(page.locator('.ext-view')).toContainText('1 个未加入');
    expect(await count()).toBe(1);
    await add.click();
    await expect(page.locator('.ext-view')).toContainText('已将 1 个图标加入「'+name+'」草稿');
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
      await page.getByRole('tab',{name:'外部图标库'}).click();
      await expect(tabs.filter({hasText:source.name})).toHaveCount(0);
      const remaining = libs.find(lib=>lib!==source.name)!;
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
    await page.getByRole('tab',{name:'外部图标库'}).click();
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
    await page.getByRole('button',{name:'新增图标库',exact:true}).click();
    const panel = page.locator('.catalog-panel');
    const height = ()=>panel.evaluate(el=>el.clientHeight);
    await expect(panel.getByText(/正在加载 Iconify/)).toBeVisible();
    const h = await height();
    await page.setViewportSize({width,height:930});
    await expect.poll(height).toBeGreaterThan(h+90);
    const full = await height();
    release();
    await panel.locator('.open').click();
    const catalog = panel.locator('.catalog');
    await expect(catalog.getByText('正在加载图标…')).toBeVisible();
    const inside = await catalog.evaluate(el=>el.clientHeight);
    await expect(catalog.locator('.tile').first()).toBeVisible();
    expect(await height()).toBe(full);
    expect(await catalog.evaluate(el=>el.clientHeight)).toBe(inside);
    await expect(panel.getByText(/上一页|下一页/)).toHaveCount(0);
    for(const n of [48,72]){
      await catalog.evaluate(el=>el.scrollTop=el.scrollHeight);
      await expect.poll(()=>catalog.locator('.tile').count()).toBeGreaterThanOrEqual(n);
    }
    await expect(catalog.locator('.tile')).toHaveCount(72);
    await expect(catalog.locator('.tile').last()).toHaveAttribute('title','tile-71');
  });
}

async function draft(page:Page,id:string,tab:string){
  await page.goto('/workbench/'+id+'/draft');
  await page.getByTestId('wb-add-icon-btn').click();
  await page.getByRole('tab',{name:tab}).click();
}

function shape(i:number){
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M1 1h'+(i+2)+'v10H1z"/></svg>';
}

async function frame(item:import('@playwright/test').Locator){
  await item.hover();
  const border = await item.evaluate(el=>{
    const style = getComputedStyle(el,'::before');
    return [style.inset,style.pointerEvents,style.boxShadow,style.clipPath];
  });
  expect(border).toEqual(['0px','none',expect.stringContaining('2px'),'none']);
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
  expect(new Set(colors).size,colors.join('|')).toBe(1);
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
    const source = await createProjectViaApi(page,'来源'+run,'src-'+width+run);
    const target = await createProjectViaApi(page,'目标'+run,'dst-'+width+run);
    await importIconViaApi(page,source.id,'one','第一枚',shape(1));
    await publishReleaseViaApi(page,source.id,'1.0.0','第一版');
    await importIconViaApi(page,source.id,'two','第二枚',shape(2));
    await page.setViewportSize({width,height:900});
    await draft(page,target.id,'从其他项目导入');
    await page.locator('.other-proj-item').filter({hasText:source.slug}).click();
    const cards = page.locator('.ext-card');
    await expect(cards).toHaveCount(1);
    await expect(cards).toContainText('第一枚');
    await frame(cards.first());
    const scope = page.getByLabel('选择来源范围');
    await scope.click();
    await page.getByRole('option',{name:'未发布草稿'}).click();
    await expect(cards).toHaveCount(2);
    const query = page.getByLabel('搜索来源图标');
    await query.fill('two');
    await expect(cards).toHaveCount(1);
    await query.fill('');
    await expect(cards).toHaveCount(2);
    await cards.filter({hasText:'第二枚'}).click();
    await page.locator('.selection-dock button.btn-blue').click();
    const list = async()=> (await (await page.request.get('/api/projects/'+target.id+'/icons')).json()).icons.map((i:{slug:string})=>i.slug);
    await expect.poll(list).toEqual(['two']);
    await draft(page,target.id,'从其他项目导入');
    await page.locator('.other-proj-item').filter({hasText:source.slug}).click();
    await cards.filter({hasText:'第一枚'}).click();
    await page.locator('.selection-dock button.btn-blue').click();
    await expect.poll(async()=> (await list()).sort()).toEqual(['one','two']);
    await draft(page,target.id,'从其他项目导入');
    await page.route('**/api/projects/'+source.id+'/icons*',route=>route.fulfill({
      status:403,json:{error:{code:'FORBIDDEN',message:'无草稿权限'}}
    }));
    await page.locator('.other-proj-item').filter({hasText:source.slug}).click();
    await expect(cards).toHaveCount(1);
    await scope.click();
    await page.getByRole('option',{name:'未发布草稿'}).click();
    await expect(page.locator('.creator-right [role=alert]')).toBeVisible();
    await expect(cards).toHaveCount(0);
    await expect(page.locator('.selection-dock button.btn-blue')).toHaveCount(0);
    await scope.click();
    await expect(page.getByRole('option',{name:'未发布草稿'})).toHaveCount(0);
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
        if(home) await row.locator('.card-enter').click({position:{x:15,y:15}});
        else await row.locator('.row-open').click({position:{x:15,y:15}});
        await expect(page).toHaveURL(new RegExp(home?'/use/'+p.id:'/workbench/'+p.id+'/draft'));
        if(!home && n===1){
          await expect(page.getByRole('button',{name:/^更多$|下载.*ZIP/})).toHaveCount(0);
          await expect(page.getByText(/版本管理/).first()).toBeVisible();
          await page.getByRole('button',{name:'新建分组'}).click();
          await page.getByPlaceholder('例如：导航、操作、状态').fill('导航测试');
          await page.getByRole('dialog').getByText('确定').click();
          await expect(page.getByRole('tab',{name:'导航测试 (0)',exact:true})).toBeVisible();
          await page.reload();
          await expect(page.getByRole('tab',{name:'导航测试 (0)',exact:true})).toBeVisible();
        }
        await page.getByText('深底',{exact:true}).click();
        const panel = page.locator('.specimen-panel.specimen-surface-dark');
        const cells = panel.locator('.specimen-cell');
        await expect(cells).toHaveCount(n);
        await expect(panel).toHaveCSS('background-color','rgb(25, 33, 47)');
        expect(await panel.evaluate(el=>getComputedStyle(el.parentElement!).backgroundColor)).not.toBe('rgb(25, 33, 47)');
        expect(await panel.evaluate(el=>el.clientHeight)).toBeGreaterThan(260);
        await expect(panel.locator('.specimen-grid')).toHaveCSS('background-color','rgb(25, 33, 47)');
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
          expect(blank).toEqual(Array(3).fill('25,33,47,255'));
        }
        if(!home && n===1){
          await page.getByText('多选',{exact:true}).click();
          await cells.first().click();
          await page.getByTestId('inline-batch-copy-bar').getByText('加入图标篮').click();
          await page.getByTestId('basket-trigger').click();
          await frame(page.locator('.basket-tile').first());
          const basket=page.getByRole('dialog',{name:'跨项目图标篮'});
          await expect(basket.locator('.selection-dock')).toBeVisible();
          await page.keyboard.press('Escape');
          await expect(basket.locator('.selection-dock')).toHaveCount(0);
          await page.keyboard.press('Escape');
          await expect(basket).toHaveCount(0);
          await page.getByText(/版本管理/).first().click();
          await frame(page.locator('.snapshot-tile').first());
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
    const tabs = page.locator('.ext-tools .rail-tab').filter({hasText:name});
    await tabs.click();
    await page.locator('.browse-card').first().click();
    await expect(page.locator('.selection-dock')).toContainText('已选 1 个');
    await expect(page.getByTestId('wb-creator-back-btn')).toBeVisible();
    await expect(page.locator('.selection-dock')).not.toContainText(/点击图标选择|图标草稿/);
    const manage = page.getByRole('button',{name:'管理图标库',exact:true});
    await manage.click();
    const row = page.locator('.source-row').filter({hasText:name});
    await row.getByRole('button',{name:'停用'+name}).click();
    await expect(row).toContainText('已停用');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(tabs).toHaveCount(0);
    await expect(page.locator('.selection-dock .btn-blue')).toHaveCount(0);
    await manage.click();
    await row.getByRole('button',{name:'启用'+name}).click();
    await expect(row).toContainText('已启用');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await tabs.click();
    await expect(page.locator('.browse-card').first()).toBeVisible();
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
    await member.getByRole('button',{name:'管理图标库',exact:true}).click();
    const memberRow = member.locator('.source-row').filter({hasText:name});
    await expect(memberRow).toContainText('已启用');
    await expect(memberRow.getByRole('button')).toHaveCount(0);
    await member.close();
    expect((await page.request.patch('/api/admin/sources/'+id,{data:{enabled:false}})).ok()).toBeTruthy();
  });
}

test('R3-15 样例首开、滚动、重开和故障恢复',async({page})=>{
  test.setTimeout(45000);
  const old = process.env.RINOVA_CATALOG_BASELINE==='1';
  const project = await createProjectViaApi(page,'目录测量','perf-'+run);
  await page.setViewportSize({width:1024,height:720});
  await draft(page,project.id,'外部图标库');
  const items = Array.from({length:36},(_,i)=>({prefix:'kit'+i,name:'Kit '+i,samples:['one'],total:100,canEnable:true}));
  const calls:string[]=[];
  let fail = false;
  await page.route('**/api/sources/iconify/catalog*',r=>r.fulfill({json:{items,total:36,query:''}}));
  await page.route('**/api/sources/iconify/preview',async r=>{
    const {prefix}=r.request().postDataJSON();
    calls.push(prefix);
    await page.waitForTimeout(65);
    if(fail && prefix==='fail0'){
      fail=false;
      return r.fulfill({status:503,json:{error:{code:'OFFLINE',message:'模拟失败'}}});
    }
    return r.fulfill({json:{icons:[{name:'one',svg:shape(4)}],total:100,query:''}});
  });
  const catalog=page.locator('.catalog');
  const open=page.getByRole('button',{name:'新增图标库',exact:true});
  const close=page.getByText('返回选图',{exact:true});
  const measure=async(stage:string,action:()=>Promise<unknown>,index:number)=>{
    const start=calls.length;
    const t=Date.now();
    await action();
    const img=catalog.locator('.library').nth(index).locator('img').first();
    await expect(img).toBeInViewport();
    await expect.poll(()=>img.evaluate(i=>(i as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
    const ms=Date.now()-t;
    await page.waitForTimeout(650);
    const batch=calls.slice(start);
    console.log(stage,{ms,requests:batch.length,repeated:batch.filter(k=>calls.slice(0,start).includes(k)).length});
    expect(new Set(batch).size).toBe(batch.length);
  };
  await measure('首开',()=>open.click(),0);
  if(!old) expect(calls.length).toBeLessThan(12);
  await measure('滚动',async()=>{
    for(let i=0;i<30;i++){
      const end=await catalog.evaluate(el=>{
        el.scrollTop+=Math.round(el.clientHeight*0.8);
        return el.scrollTop+el.clientHeight>=el.scrollHeight-2;
      });
      await page.waitForTimeout(270);
      if(end && await catalog.locator('.library').count()===36) break;
    }
    await catalog.evaluate(el=>el.scrollTop=el.scrollHeight);
  },35);
  await expect(catalog.locator('.library')).toHaveCount(36);
  await close.click();
  const before=calls.length;
  await measure('重开',()=>open.click(),0);
  if(old) return;
  expect(calls.length).toBe(before);
  await close.click();
  items.forEach((item,i)=>item.prefix='fail'+i);
  fail=true;
  await open.click();
  await expect(catalog.locator('.library').nth(1).locator('img')).toBeVisible();
  await catalog.getByText(/样例加载失败.*重试/).click();
  await expect(catalog.locator('.library').first().locator('img')).toBeVisible();
  expect(calls.filter(p=>p==='fail0')).toHaveLength(2);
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
      await page.getByTestId('wb-add-icon-btn').click();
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
        if(n>1) await page.getByText('新创作',{exact:true}).click();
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
        await expect(page.locator('main.dark '+block)).toHaveCSS('background-color','rgb(24, 34, 48)');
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
      await expect(page.getByLabel('V2 当前版本')).toBeVisible();
      await page.getByText('对比',{exact:true}).first().click();
      await expect(submit).toBeDisabled();
      await page.getByText('收起',{exact:true}).first().click();
      await page.getByText('回退',{exact:true}).first().click();
      await expect(page.getByLabel('V1 当前版本')).toBeVisible();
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
    await page.getByText('新建分组',{exact:true}).click();
    await page.getByPlaceholder('例如：导航、操作、状态').fill('批量导航');
    await page.getByRole('dialog').getByText('确定').click();
    await page.getByText('多选',{exact:true}).click();
    const dock=page.locator('.selection-dock');
    const cell=page.locator('.specimen-cell');
    await expect(dock).toHaveCount(0);
    const slugs=[await cell.first().getAttribute('data-icon-slug'),await cell.last().getAttribute('data-icon-slug')];
    await cell.first().click();
    await expect(dock).toBeInViewport();
    await cell.last().click();
    await expect(dock).toContainText('已选 2 个');
    for(const action of ['移入分组','加入图标篮','批量删除','导出 SVG','复制到项目']) await expect(dock.getByText(action)).toBeInViewport();
    await expect(page.getByLabel('选择目标项目')).toHaveCount(0);
    await dock.getByText('复制到项目').click();
    await expect(page.getByLabel('选择目标项目')).toBeVisible();
    await dock.getByText('取消复制').click();
    await dock.getByText('批量删除').click();
    const confirm=page.getByLabel('确认批量删除草稿图标');
    await expect(confirm).toContainText('2 枚');
    await confirm.getByText('取消').click();
    await expect(dock).toContainText('已选 2 个');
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
    const tabs=page.locator('.ext-tools .rail-tab');
    const tab=tabs.filter({hasText:libs[0]});
    const status=page.getByLabel('加入状态',{exact:true});
    const q=page.locator('.ext-search');
    const grid=page.locator('.ext-scroll');
    const cards=grid.locator('.browse-card');
    const geometry=async()=>{
      const a=await status.boundingBox(),b=await q.boundingBox();
      if(!a||!b) throw Error('控件不可见');
      console.log(width,'状态/搜索',a,b);
      expect(Math.abs(a.y+a.height/2-b.y-b.height/2)).toBeLessThan(2);
      expect(a.x+a.width).toBeLessThanOrEqual(b.x);
      expect(a.width).toBeLessThan(145);
      expect(b.x+b.width).toBeLessThanOrEqual(width);
      expect(await page.locator('.ext-query').evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
    };
    const filter=async(label:string)=>{
      await status.click();
      await page.getByRole('option',{name:label,exact:true}).click();
      await expect(status).toContainText(label);
      await geometry();
    };
    await expect(tab).toContainText('(104)');
    await expect(tabs.filter({hasText:libs[2]})).toHaveCount(0);
    await expect(status).toContainText('全部');
    await geometry();
    await expect(page.locator('.ext-heading')).not.toContainText('选择图标');
    for(const [word,east,west] of [['购物车','shopping-cart','shopping-cart'],['设置','setting','settings'],['首页','house','home'],['搜索','search','search'],['查找','search','search']] as const){
      await q.fill(word);
      await expect(grid.getByText('已显示全部')).toBeAttached();
      for(const [index,key] of [east,west].entries()){
        await expect(cards.filter({hasText:libs[index]}).locator('.browse-name')).toHaveText([key]);
      }
      await expect(cards.filter({hasText:libs[2]})).toHaveCount(0);
    }
    await tab.click();
    await expect(cards).toHaveCount(1);
    await cards.first().click();
    const add=page.locator('.selection-dock').getByText('加入',{exact:true});
    await expect(add).toBeEnabled();
    await filter('未加入');
    await expect(cards).toHaveCount(1);
    await filter('已加入');
    await expect(cards).toHaveCount(0);
    await q.fill('');
    await add.click();
    await expect(cards).toHaveCount(1);
    await expect(cards.first()).toContainText('已加入');
    await filter('未加入');
    await q.fill('查找');
    await expect(grid).toContainText('没有匹配');
    await q.fill('mark');
    await expect(cards.first()).toBeVisible();
    await cards.first().click();
    await expect(add).toBeEnabled();
    const pickedName = await cards.first().locator('.browse-name').innerText();
    await grid.evaluate(el=>el.scrollTop=400);
    const top=await grid.evaluate(el=>el.scrollTop);
    expect(top).toBeGreaterThan(0);
    const url=page.url();
    await page.getByRole('button',{name:'管理图标库',exact:true}).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.getByRole('dialog').getByRole('button',{name:'关闭',exact:true}).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page).toHaveURL(url);
    expect(await grid.evaluate(el=>el.scrollTop)).toBe(top);
    await expect(q).toHaveValue('mark');
    await expect(status).toContainText('未加入');
    await expect(tab).toHaveAttribute('aria-selected','true');
    await expect(tab).toContainText('(104)');
    await expect(add).toBeEnabled();
    // QA04-02：有查询、筛选和滚动位置时，Esc 仅关闭最上层。
    await page.getByRole('button',{name:'管理图标库',exact:true}).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(q).toHaveValue('mark');
    await expect(status).toContainText('未加入');
    await expect(tab).toHaveAttribute('aria-selected','true');
    expect(await grid.evaluate(el=>el.scrollTop)).toBe(top);
    await expect(page.locator('.selection-dock')).toContainText('已选 1 个');
    await filter('全部');
    await expect(q).toHaveValue('mark');
    await q.fill('绝无结果');
    await expect(grid).toContainText('没有匹配');
    await q.fill('');
    await expect(cards.first()).toBeVisible();
    await expect(add).toBeEnabled();
    await page.getByRole('button',{name:'管理图标库',exact:true}).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(add,'Esc 关闭管理后仍保留原选择').toBeEnabled();
    const chosen = cards.filter({has:page.getByText(pickedName,{exact:true})});
    await expect(chosen).toHaveAttribute('aria-pressed','true');
    await page.keyboard.press('Escape');
    await expect(page.locator('.selection-dock')).toHaveCount(0);
    await expect(chosen).toHaveAttribute('aria-pressed','false');
    await expect(page).toHaveURL(url);
    await expect(tab).toHaveAttribute('aria-selected','true');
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
  const add=member.locator('.selection-dock').getByText('加入',{exact:true});
  const list=member.locator('.browse-card');
  const tab=member.locator('.ext-tools .rail-tab').filter({hasText:name});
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
    await draft(member,project.id,'外部图标库');
    await tab.click();
    await list.first().click();
    await expect(add).toBeEnabled();
    await change(false);
    const denied=await member.request.post('/api/sources/fetch-icons',{data:{sourceId,iconKeys:['sample']}});
    expect(denied.status()).toBe(400);
    expect((await denied.json()).error.code).toBe('SOURCE_DISABLED');
    await add.click();
    await expect(tab).toHaveCount(0);
    await expect(add).toHaveCount(0);
    expect(await target()).toBe(0);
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
  const icons=Array.from({length:105},(_,i)=>({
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
  const opening:number[]=[];
  let inTab=false;
  const names:string[]=[];
  await page.setViewportSize({width:390,height:844});
  await page.route('**/api/sources/search',async r=>{
    const input=r.request().postDataJSON();
    if(input.sourceIds[0]!==id) return r.continue();
    if(!inTab){
      opening.push(input.start);
      return r.continue();
    }
    if(input.start===48 && ++attempts===1)
      return r.fulfill({status:503,json:{error:{code:'SOURCE_UNAVAILABLE',message:'模拟追加失败'}}});
    const response=await r.fetch();
    const data=await response.json();
    names.push(...data.results.map((item:{iconName:string})=>item.iconName));
    return r.fulfill({response});
  });
  await draft(page,project.id,'外部图标库');
  const grid=page.locator('.ext-scroll');
  const cards=grid.locator('.browse-card');
  await expect(cards.first()).toBeVisible();
  console.log('默认范围首次打开请求 start',opening);
  inTab=true;
  await page.locator('.ext-tools .rail-tab').filter({hasText:name}).click();
  await expect.poll(()=>names.length).toBe(48);
  await expect(cards.first()).toBeVisible();
  await cards.first().click();
  await grid.evaluate(el=>el.scrollTop=el.scrollHeight);
  const retry=grid.getByRole('button',{name:/重试失败库/});
  await expect(retry).toBeVisible();
  expect(names).toHaveLength(48);
  const scroll=await grid.evaluate(el=>el.scrollTop);
  expect(scroll).toBeGreaterThan(0);
  await retry.click();
  await expect.poll(()=>names.length).toBeGreaterThanOrEqual(96);
  await expect(retry).toHaveCount(0);
  expect(await grid.evaluate(el=>el.scrollTop)).toBeGreaterThanOrEqual(scroll-100);
  await grid.evaluate(el=>el.scrollTop=el.scrollHeight);
  await expect(grid.getByText('已显示全部')).toBeAttached();
  expect(attempts).toBe(2);
  expect(names).toHaveLength(105);
  expect(new Set(names).size).toBe(105);
  await expect(page.locator('.selection-dock')).toContainText('已选 1 个');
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
    for(const [label,selector] of [['图标草稿','.wb-draft-split'],['版本管理','.versions-layout'],['项目设置','.settings-layout']] as const){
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

test('R5-工具栏 左侧库和右侧紧凑操作',async({page})=>{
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
  const toolbar=page.locator('.ext-tools');
  await expect(toolbar.locator('strong')).toHaveCount(0);
  await expect(page.locator('.browse-card svg').first()).toBeVisible();
  await expect(toolbar.locator('.rail-tab')).toHaveCount(4);
  for(const width of [1512,390,320]){
    await page.setViewportSize({width,height:width===1512?982:844});
    const grid=page.locator('.ext-scroll');
    await grid.evaluate(el=>el.scrollTop=0);
    await page.mouse.move(0,0);
    await page.waitForTimeout(350);
    if(process.env.RINOVA_CAPTURE_DIR){
      await page.screenshot({path:process.env.RINOVA_CAPTURE_DIR+'/gallery-'+width+'.png',animations:'disabled'});
      await page.locator('.creator-shell').screenshot({path:process.env.RINOVA_CAPTURE_DIR+'/content-'+width+'.png',animations:'disabled'});
    }
    const edges=await grid.evaluate(el=>{
      const box=el.getBoundingClientRect();
      const first=el.querySelector('.browse-card')!.getBoundingClientRect();
      const last=el.querySelector('.row-end')!;
      const style=getComputedStyle(el);
      const right=last.getBoundingClientRect().right;
      return {left:first.left,right:innerWidth-right,width:box.width,view:innerWidth,
        overflow:el.scrollWidth-el.clientWidth,borders:[style.borderLeftWidth,style.borderRightWidth,
          style.borderTopWidth,style.borderBottomWidth,getComputedStyle(last).borderRightWidth],
        firstHit:el.querySelector('.browse-card')!.contains(document.elementFromPoint(first.left,first.top+20)),
        lastHit:last.contains(document.elementFromPoint(innerWidth-1,first.top+20))};
    });
    console.log(width,'网格',edges);
    expect.soft(edges.left).toBe(0);
    expect.soft(edges.width).toBe(edges.view);
    expect.soft(Math.round(Math.abs(edges.right))).toBe(0); // 按可见像素验证末列，并命中最右整数像素。
    expect.soft(edges.overflow).toBe(0);
    expect.soft(edges.borders).toEqual(Array(5).fill('0px'));
    expect.soft(edges.firstHit && edges.lastHit).toBe(true);
    const positions=await toolbar.evaluate(el=>{
      const rect=(selector:string)=>el.querySelector(selector)!.getBoundingClientRect().toJSON();
      return {tabs:rect('[role=tablist]'),filter:rect('[role=combobox]'),search:rect('input'),
        manage:rect('.ext-actions button:first-child'),add:rect('.ext-actions button:last-child'),
        box:el.getBoundingClientRect().toJSON(),overflow:el.scrollWidth-el.clientWidth};
    });
    const {tabs,filter,search,manage,add,box,overflow}=positions;
    console.log(width,'左侧间距',tabs.left-box.left,'右侧间距',box.right-add.right,'搜索宽',search.width,'溢出',overflow);
    expect(overflow).toBe(0);
    expect(box.right).toBeLessThanOrEqual(width);
    expect(tabs.left-box.left).toBe(width===1512?32:10);
    expect(box.right-add.right).toBe(width===1512?32:10);
    expect(search.width).toBeLessThanOrEqual(248);
    expect(filter.right).toBeLessThan(search.left);
    expect(filter.top).toBe(search.top);
    expect(manage.right).toBeLessThan(add.left);
    expect(manage.top).toBe(add.top);
    if(width===1512){
      expect(tabs.right).toBeLessThan(filter.left);
      expect(search.right).toBeLessThan(manage.left);
      expect(Math.abs(search.top-manage.top)).toBeLessThan(2);
    }else{
      expect(manage.top).toBeGreaterThanOrEqual(search.bottom);
    }
    await grid.evaluate(el=>el.scrollTop=el.scrollHeight);
    await expect(grid.getByText('已显示全部')).toBeInViewport();
    await expect(grid.locator('.browse-card').last()).toBeInViewport({ratio:1});
  }
  }finally{
    for(const id of uploadedIds) await page.request.patch('/api/admin/sources/'+id,{data:{enabled:false}});
    for(const id of disabledExisting) await page.request.patch('/api/admin/sources/'+id,{data:{enabled:true}});
  }
});
