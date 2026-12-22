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
    await page.locator('.ext-heading button').first().click();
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
