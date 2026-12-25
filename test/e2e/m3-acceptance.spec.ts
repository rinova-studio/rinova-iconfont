import { createHash } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';

const ADMIN = { username: 'admin', displayName: '管理员', password: 'secret123' };

const MONO_PLUS_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 5v14M5 12h14"/></svg>';
const MONO_HOME_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 12l9-9 9 9"/><path d="M5 10v10h14V10"/></svg>';
const MONO_STAR_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 2l3 7h7l-5.5 4.2 2 6.8L12 16l-6.5 4 2-6.8L2 9h7z"/></svg>';
const COLOR_BADGE_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" fill="#2563eb"/><path d="M9 12l2 2 4-4" stroke="#ffffff" stroke-width="2" fill="none"/></svg>';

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

async function callMcp(
  page: Page,
  token: string,
  method: string,
  params?: Record<string, unknown>,
  id = 1,
): Promise<{ status: number; body: Record<string, unknown> }> {
  const res = await page.request.post('/api/mcp', {
    headers: {
      authorization: 'Bearer ' + token,
      'content-type': 'application/json',
    },
    data: { jsonrpc: '2.0', id, method, params },
  });
  return { status: res.status(), body: (await res.json()) as Record<string, unknown> };
}

test.describe.configure({ mode: 'default' });

let alphaProjectId = '';
let alphaPlusIconId = '';
let alphaHomeIconId = '';
let targetProjectId = '';
let basketTargetProjectId = '';

test('M3-01: PAT 个人令牌管理与 MCP 只读服务全链路（已发布隔离、版本锁定、SHA-256 与撤销）', async ({ page }) => {
  await ensureAdminLoggedIn(page);

  const alpha = await createProjectViaApi(page, 'M3 正式图标库', 'm3-alpha');
  alphaProjectId = alpha.id;
  const draftOnly = await createProjectViaApi(page, 'M3 纯草稿库', 'm3-draft-only');
  const target = await createProjectViaApi(page, 'M3 复制目标库', 'm3-target');
  targetProjectId = target.id;
  const basketTarget = await createProjectViaApi(page, 'M3 图标篮目标库', 'm3-basket-target');
  basketTargetProjectId = basketTarget.id;

  const plus = await importIconViaApi(page, alpha.id, 'plus', '加号', MONO_PLUS_SVG, ['add', 'create']);
  alphaPlusIconId = plus.id;
  const home = await importIconViaApi(page, alpha.id, 'home', '首页', MONO_HOME_SVG, ['index']);
  alphaHomeIconId = home.id;
  await importIconViaApi(page, alpha.id, 'brand-badge', '彩色徽标', COLOR_BADGE_SVG, ['color']);
  await importIconViaApi(page, draftOnly.id, 'draft-only-icon', '纯草稿图标', MONO_PLUS_SVG);

  await publishReleaseViaApi(page, alpha.id, '1.0.0', '首个 M3 正式版本');

  // 发布后再新增一枚未发布草稿，绝不能出现在首页跨库检索或 MCP 中
  await importIconViaApi(page, alpha.id, 'secret-draft', '未发布秘密图标', MONO_STAR_SVG);

  // 在个人资料页创建只读 MCP 访问令牌
  await page.goto('/profile?tab=tokens');
  const mcpSection = page.getByTestId('profile-mcp-tokens');
  await expect(mcpSection).toBeVisible();
  await mcpSection.getByLabel('令牌有效期').click();
  await page.getByRole('option',{name:'365 天'}).click();
  await expect(mcpSection.getByLabel('令牌有效期')).toContainText('365 天');
  await mcpSection.getByLabel('名称').fill('M3 验收令牌');
  await mcpSection.getByRole('button', { name: '创建令牌' }).click();

  const tokenDialog = page.getByRole('dialog', { name: '只读访问令牌已创建' });
  await expect(tokenDialog).toBeVisible();
  const plainToken = (await tokenDialog.locator('.code.mono').first().innerText()).trim();
  expect(plainToken).toMatch(/^rin_/);
  await tokenDialog.getByRole('button', { name: /我已保存|关闭/ }).first().click();
  await expect(tokenDialog).toBeHidden();
  await expect(mcpSection).toContainText('M3 验收令牌');

  // 1. initialize & tools/list
  const initRes = await callMcp(page, plainToken, 'initialize', {});
  expect(initRes.status).toBe(200);
  expect((initRes.body.result as { serverInfo: { name: string } }).serverInfo.name).toBeTruthy();

  const toolsRes = await callMcp(page, plainToken, 'tools/list', {});
  expect(toolsRes.status).toBe(200);
  const toolNames = (toolsRes.body.result as { tools: Array<{ name: string }> }).tools.map((t) => t.name);
  expect(toolNames).toEqual(
    expect.arrayContaining(['list_libraries', 'list_releases', 'get_release', 'search_icons', 'get_icons', 'download_release']),
  );
  expect(toolNames).toHaveLength(6);

  // 2. list_libraries: 仅返回已发布库，不泄露纯草稿库
  const libsRes = await callMcp(page, plainToken, 'tools/call', { name: 'list_libraries', arguments: {} });
  expect(libsRes.status).toBe(200);
  const libs = (libsRes.body.result as { structuredContent: { libraries: Array<{ slug: string }> } }).structuredContent.libraries;
  expect(libs.map((l) => l.slug)).toContain('m3-alpha');
  expect(libs.map((l) => l.slug)).not.toContain('m3-draft-only');

  // 3. search_icons: 命中 plus，不泄露 secret-draft
  const searchPlus = await callMcp(page, plainToken, 'tools/call', { name: 'search_icons', arguments: { q: 'plus' } });
  const plusItems = (searchPlus.body.result as { structuredContent: { icons: Array<{ slug: string; librarySlug: string }> } }).structuredContent.icons;
  expect(plusItems.some((i) => i.slug === 'plus' && i.librarySlug === 'm3-alpha')).toBe(true);

  const searchSecret = await callMcp(page, plainToken, 'tools/call', { name: 'search_icons', arguments: { q: 'secret-draft' } });
  const secretItems = (searchSecret.body.result as { structuredContent: { icons: unknown[] } }).structuredContent.icons;
  expect(secretItems).toHaveLength(0);

  // 4. get_icons: 单色图标含字体用法，彩色 svg-only 不虚构字体用法
  const getIconsRes = await callMcp(page, plainToken, 'tools/call', {
    name: 'get_icons',
    arguments: { library: 'm3-alpha', version: 'v1.0.0', icons: ['plus', 'brand-badge'] },
  });
  const iconsContent = (getIconsRes.body.result as { structuredContent: { results: Array<{ found: boolean; icon?: { slug: string; svg: string; className: string | null; htmlSnippet: string | null; source: { license: string } } }> } }).structuredContent.results;
  const plusIcon = iconsContent.find((r) => r.icon?.slug === 'plus')?.icon;
  const badgeIcon = iconsContent.find((r) => r.icon?.slug === 'brand-badge')?.icon;
  expect(plusIcon?.svg).toContain('<svg');
  expect(plusIcon?.className).toBeTruthy();
  expect(badgeIcon?.svg).toContain('<svg');
  expect(badgeIcon?.className).toBeNull();
  expect(badgeIcon?.htmlSnippet).toBeNull();

  // 5. download_release SHA-256 与 Web 下载完全一致
  const dlMcp = await callMcp(page, plainToken, 'tools/call', {
    name: 'download_release',
    arguments: { library: 'm3-alpha', version: 'v1.0.0' },
  });
  const dlInfo = (dlMcp.body.result as { structuredContent: { sha256: string; downloadPath: string; sizeBytes: number } }).structuredContent;
  expect(dlInfo.sha256).toMatch(/^[a-f0-9]{64}$/);
  const zipRes = await page.request.get(dlInfo.downloadPath, {
    headers: { authorization: 'Bearer ' + plainToken },
  });
  expect(zipRes.status()).toBe(200);
  const zipBuf = await zipRes.body();
  const actualSha = createHash('sha256').update(zipBuf).digest('hex');
  expect(actualSha).toBe(dlInfo.sha256);

  // 6. 版本锁定：发布 v2 后再查 v1 仍锁定 v1 快照
  await publishReleaseViaApi(page, alpha.id, '2.0.0', '新增 secret-draft');
  const lockedV1 = await callMcp(page, plainToken, 'tools/call', {
    name: 'get_icons',
    arguments: { library: 'm3-alpha', version: 'v1.0.0', icons: ['secret-draft'] },
  });
  const lockedData = (lockedV1.body.result as { structuredContent: { missing: string[]; results: Array<{ found: boolean }> } }).structuredContent;
  expect(lockedData.missing).toContain('secret-draft');
  expect(lockedData.results[0]?.found).toBe(false);

  // 7. 只读边界：PAT 访问写接口返回 403
  const forbiddenWrite = await page.request.post('/api/projects', {
    headers: { authorization: 'Bearer ' + plainToken },
    data: { name: '非法写入', slug: 'illegal-pat' },
  });
  expect(forbiddenWrite.status()).toBe(403);

  // 8. 撤销令牌后立即返回 401
  await mcpSection.getByRole('button', { name: '撤销' }).first().click();
  await page.getByRole('button',{name:'确认撤销'}).click();
  await expect(mcpSection).toContainText('还没有创建任何访问令牌');
  const afterRevoke = await callMcp(page, plainToken, 'tools/list', {});
  expect(afterRevoke.status).toBe(401);
});

async function restoreProjects(page:Page){
  const {projects}=await (await page.request.get('/api/projects')).json();
  const id=(slug:string)=>projects.find((p:{slug:string})=>p.slug===slug)?.id;
  alphaProjectId=id('m3-alpha');
  targetProjectId=id('m3-target');
  basketTargetProjectId=id('m3-basket-target');
  expect(alphaProjectId).toBeTruthy();
  const {icons}=await (await page.request.get('/api/projects/'+alphaProjectId+'/icons')).json();
  alphaPlusIconId=icons.find((i:{slug:string})=>i.slug==='plus').id;
  alphaHomeIconId=icons.find((i:{slug:string})=>i.slug==='home').id;
}

test('M3-02: 首页《聚焦成形》动效、非模态外观菜单、跨库搜图标直达消费态使用页', async ({ page }) => {
  await ensureAdminLoggedIn(page);
  await restoreProjects(page);
  await expect(page.getByTestId('home-brand-stage')).toBeVisible();

  // 非模态外观菜单：色系 + 夜间模式 + 刷新持久化
  await page.getByTestId('appearance-trigger').click();
  const appearanceMenu = page.getByTestId('appearance-menu');
  await expect(appearanceMenu).toBeVisible();
  await appearanceMenu.getByRole('button', { name: /陶土柔砂/ }).click();
  await expect(page.locator('body')).toHaveClass(/theme-terracotta/);
  await appearanceMenu.getByRole('switch', { name: /夜间模式/ }).click();
  await expect(page.locator('body')).toHaveClass(/invert/);
  await page.keyboard.press('Escape');
  await expect(appearanceMenu).toBeHidden();

  await page.reload();
  await expect(page.locator('body')).toHaveClass(/theme-terracotta/);
  await expect(page.locator('body')).toHaveClass(/invert/);

  // 恢复浅色石板蓝
  await page.getByTestId('appearance-trigger').click();
  await page.getByTestId('appearance-menu').getByRole('button', { name: /雾蓝石青/ }).click();
  const nightRestore = page.getByTestId('appearance-menu').getByRole('switch', { name: /夜间模式/ });
  if ((await nightRestore.getAttribute('aria-checked')) === 'true') {
    await nightRestore.click();
  }
  await page.keyboard.press('Escape');

  // 跨库搜索 plus -> 命中 m3-alpha，不出现 m3-draft-only
  const searchInput = page.getByTestId('home-search-input');
  await searchInput.fill('plus');
  const wall = page.getByTestId('home-library-wall');
  await expect(wall).toContainText('M3 正式图标库');
  await expect(wall).not.toContainText('M3 纯草稿库');

  // 命中卡片展示命中标识，整卡点击进入消费态使用页并点选图标打开无蒙层检视面板
  const alphaCard = wall.locator('[data-project-slug="m3-alpha"]');
  await expect(alphaCard).toContainText(/匹配.*plus/);
  await alphaCard.getByRole('button', { name: '进入 M3 正式图标库' }).click();
  await expect(page).toHaveURL(new RegExp('/use/' + alphaProjectId));
  await page.getByTestId('icon-specimen-grid').locator('[data-icon-slug="plus"]').click();
  await expect(page.getByTestId('icon-inspector')).toBeVisible();

  // DEF-M3-02: 消费态使用页运行态无原生表单控件
  await expect(page.locator('select, input[type="checkbox"], input[type="radio"], input[type="range"]')).toHaveCount(0);

  // 零生产态按钮
  await expect(page.getByRole('button', { name: '发布新版本' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: '添加图标' })).toHaveCount(0);

  // 打开接入指南抽屉并关闭
  await page.getByRole('button', { name: '接入指南' }).click();
  const guideDialog = page.getByRole('dialog');
  await expect(guideDialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(guideDialog).toBeHidden();
});

test('M3-03: 项目管理整行直达、统一工作台、导入菜单、四态保存守卫与跨项目复用/图标篮', async ({ page }) => {
  await ensureAdminLoggedIn(page);
  await restoreProjects(page);

  await page.goto('/projects');
  const list = page.getByTestId('projects-list');
  await expect(list).toBeVisible();
  await expect(list.getByRole('button', { name: '进入工作台' })).toHaveCount(0);

  // 整行点击直达工作台
  const alphaName = list.getByText('M3 正式图标库', { exact: true });
  const alphaBox = await alphaName.boundingBox();
  if (!alphaBox) throw new Error('项目名称不可见');
  await page.mouse.click(alphaBox.x + alphaBox.width / 2, alphaBox.y + alphaBox.height / 2);
  await expect(page).toHaveURL(new RegExp('/workbench/' + alphaProjectId + '/draft'));
  await expect(page.getByTestId('icon-specimen-grid')).toBeVisible();

  // 当前版本未启用 AI 时不显示创作入口，四项导入菜单各自打开单层弹窗。
  await expect(page.getByTestId('wb-ai-create-btn')).toHaveCount(0);
  await page.getByTestId('wb-add-icon-btn').click();
  await expect(page.getByRole('menuitem')).toHaveText(['导入 SVG','外部图库','从其他项目导入','自定义图库']);
  await page.getByTestId('add-menu-cross').click();
  const creator=page.getByRole('dialog',{name:'从其他项目导入'});
  await expect(creator).toBeVisible();
  await expect(creator.getByLabel('来源项目')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(creator).toBeHidden();

  // 检视面板 + 四态保存守卫 + 切换图标三分支守卫弹窗
  await page.getByTestId('icon-specimen-grid').locator('[data-icon-slug="plus"]').click();
  const inspector = page.getByTestId('icon-inspector');
  await expect(inspector).toBeVisible();
  await expect(page.getByTestId('inspector-save-state')).toContainText(/已保存/);

  const nameInput = inspector.locator('input[type="text"]').first();
  await nameInput.fill('加号已修改');
  await expect(page.getByTestId('inspector-save-state')).toContainText(/未保存/);

  // 切到另一枚图标应弹出未保存守卫弹窗
  await page.getByTestId('icon-specimen-grid').locator('[data-icon-slug="home"]').click();
  const guardModal = page.getByRole('dialog');
  await expect(guardModal).toBeVisible();
  await guardModal.getByRole('button', { name: /放弃修改/ }).first().click();
  await expect(guardModal).toBeHidden();

  // 跨项目复制 API（analyze + commit + 重名冲突核验）
  const copyAnalyze = await page.request.post('/api/projects/' + targetProjectId + '/copy/analyze', {
    data: {
      items: [
        { sourceProjectId: alphaProjectId, sourceType: 'draft', sourceIconId: alphaPlusIconId },
        { sourceProjectId: alphaProjectId, sourceType: 'draft', sourceIconId: alphaHomeIconId },
      ],
    },
  });
  expect(copyAnalyze.status()).toBe(200);
  const analyzeData = (await copyAnalyze.json()) as { readyCount: number; items: Array<{ sourceSlug: string; status: string }> };
  expect(analyzeData.readyCount).toBe(2);
  expect(analyzeData.items.every((i) => i.status === 'ready')).toBe(true);

  const copyCommit = await page.request.post('/api/projects/' + targetProjectId + '/copy/commit', {
    data: {
      items: [
        { sourceProjectId: alphaProjectId, sourceType: 'draft', sourceIconId: alphaPlusIconId },
        { sourceProjectId: alphaProjectId, sourceType: 'draft', sourceIconId: alphaHomeIconId },
      ],
    },
  });
  expect(copyCommit.status()).toBe(200);
  const commitData = (await copyCommit.json()) as { createdCount: number; failedCount: number; results: unknown[] };
  expect(commitData.results, JSON.stringify(commitData)).toBeTruthy();
  expect(commitData.createdCount, JSON.stringify(commitData)).toBe(2);
  expect(commitData.failedCount).toBe(0);

  // 再次 analyze 同名应标记 slug_conflict
  const conflictAnalyze = await page.request.post('/api/projects/' + targetProjectId + '/copy/analyze', {
    data: {
      items: [{ sourceProjectId: alphaProjectId, sourceType: 'draft', sourceIconId: alphaPlusIconId }],
    },
  });
  expect(conflictAnalyze.status()).toBe(200);
  const conflictData = (await conflictAnalyze.json()) as { items: Array<{ status: string }> };
  expect(conflictData.items[0]?.status).toBe('slug_conflict');

  // DEF-M3-01 闭环：目标项目工作台 UI 可见深拷贝后的 plus 与 home 图标
  await page.goto('/workbench/' + targetProjectId + '/draft');
  await expect(page.getByTestId('icon-specimen-grid').locator('[data-icon-slug="plus"]')).toHaveCount(1);
  await expect(page.getByTestId('icon-specimen-grid').locator('[data-icon-slug="home"]')).toHaveCount(1);
  await expect(page.locator('select, input[type="checkbox"], input[type="radio"], input[type="range"]')).toHaveCount(0);

  // DEF-M3-04: 验证图标篮抽屉打开并支持 Escape 键关闭
  await page.getByTestId('basket-trigger').click();
  const basketDialog = page.getByRole('dialog');
  await expect(basketDialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(basketDialog).toBeHidden();

  const btIcons = await page.request.get('/api/projects/' + basketTargetProjectId + '/icons');
  expect(btIcons.status()).toBe(200);
  const btBody = (await btIcons.json()) as { total: number };
  expect(btBody.total).toBe(0);
});

test('M3-04: 平台管理五项导航、防自停用、离线同步单开关与紫韵 AI 服务配置', async ({ page }) => {
  await ensureAdminLoggedIn(page);

  await page.goto('/admin');
  const tabs = page.locator('[data-testid^=admin-tab-]');
  await expect(tabs).toHaveCount(5);
  await expect(tabs.last()).toHaveText('登录日志');

  await expect(page.getByRole('button', { name: /添加成员/ })).toBeVisible();
  await expect(page.locator('table')).toContainText('我');

  await page.getByTestId('admin-tab-backup').click();
  await expect(page.getByRole('button', { name: /添加成员/ })).toHaveCount(0);

  await page.getByTestId('admin-tab-offline-sync').click();
  const syncSwitch = page.getByRole('switch', { name: /外部图标库离线同步总开关/ });
  await expect(syncSwitch).toBeVisible();

  await page.getByTestId('admin-tab-ai').click();
  const aiPanel = page.getByTestId('admin-ai-config');
  await expect(aiPanel).toBeVisible();
  await expect(aiPanel).toHaveClass(/ai-admin/);
  await expect(page.locator('select, input[type="checkbox"], input[type="radio"], input[type="range"]')).toHaveCount(0);
});
