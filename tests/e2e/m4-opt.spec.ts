/// <reference lib="dom" />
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
    await expect(page.locator('.ext-footer')).toContainText('已选 2 个');
    const add = page.locator('.ext-footer').getByText('加入'+name,{exact:true});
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
    await expect(page.locator('.ext-footer')).toContainText('2 个未加入');
    expect(await count()).toBe(0);
    await add.click();
    await expect(page.locator('.ext-footer')).toContainText('1 个未加入');
    expect(await count()).toBe(1);
    await add.click();
    await expect(page.locator('.ext-footer')).toContainText('已将 1 个图标加入「'+name+'」草稿');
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
    await expect(b.getByRole('status')).toContainText('测试中');
    await expect(a.getByRole('status')).toContainText('测试中');
    expect(calls).toEqual(['first']);
    unlock();
    await expect(b.getByRole('status')).toContainText('连接失败');
    await expect(a.getByRole('status')).toContainText('连接成功');
    expect(calls).toEqual(['first','second']);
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
    await page.locator('.proj-import-bar button.btn-blue').click();
    const list = async()=> (await (await page.request.get('/api/projects/'+target.id+'/icons')).json()).icons.map((i:{slug:string})=>i.slug);
    await expect.poll(list).toEqual(['two']);
    await draft(page,target.id,'从其他项目导入');
    await page.locator('.other-proj-item').filter({hasText:source.slug}).click();
    await cards.filter({hasText:'第一枚'}).click();
    await page.locator('.proj-import-bar button.btn-blue').click();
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
    await expect(page.locator('.proj-import-bar button.btn-blue')).toBeDisabled();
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
          await page.keyboard.press('Escape');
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
    await expect(page.locator('.ext-footer')).toContainText('已选 1 个');
    await expect(page.getByTestId('wb-creator-back-btn')).toBeVisible();
    await expect(page.locator('.ext-footer')).not.toContainText(/点击图标选择|图标草稿/);
    const manage = page.getByRole('button',{name:'管理图标库',exact:true});
    await manage.click();
    const row = page.locator('.source-row').filter({hasText:name});
    await row.getByRole('button',{name:'停用'+name}).click();
    await expect(row).toContainText('已停用');
    await page.getByText('返回选图').click();
    await expect(tabs).toHaveCount(0);
    await expect(page.locator('.ext-footer .btn-blue')).toBeDisabled();
    await manage.click();
    await row.getByRole('button',{name:'启用'+name}).click();
    await expect(row).toContainText('已启用');
    await page.getByText('返回选图').click();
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
  });
}
