import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const workbenchSource = readFileSync(
  new URL('../../../../../apps/web/src/views/ProjectWorkbenchView.vue', import.meta.url),
  'utf8',
);

const headerBlock =
  /<header class="wb-bar"[^>]*>([\s\S]*?)<\/header>/.exec(workbenchSource)?.[1] ?? '';

describe('ProjectWorkbenchView M6-12 header & back entry', () => {
  it('removes "返回项目管理" and breadcrumb separator from the top-left project title bar', () => {
    expect(headerBlock).not.toContain('返回项目管理');
    expect(headerBlock).not.toContain('wb-crumb');
    expect(headerBlock).not.toContain('wb-sep');
    expect(headerBlock).toContain('wb-proj-name');
    expect(headerBlock).toContain('data-testid="wb-ai-create-btn"');
  });

  it('places an accessible "返回草稿" back icon before the project name in AI studio and removes right-side duplicate controls', () => {
    const leftBlock =
      /<div class="wb-bar-left">([\s\S]*?)<\/div>\s*<div/.exec(headerBlock)?.[1] ?? '';
    const backIdx = leftBlock.indexOf('data-testid="wb-creator-back-btn"');
    const projIdx = leftBlock.indexOf('class="wb-proj-name"');

    expect(backIdx).toBeGreaterThan(-1);
    expect(projIdx).toBeGreaterThan(backIdx);
    expect(leftBlock).toContain('aria-label="返回草稿"');
    expect(leftBlock).toContain('<AppIcon name="back"');
    expect(leftBlock).not.toContain('<span>返回草稿</span>');

    expect(headerBlock).toContain('<div v-if="!aiStudioOpen" class="wb-bar-right">');
    expect(headerBlock).not.toContain('wb-ai-context');
  });
});

describe('ProjectWorkbenchView M8 AI 创作入口与挂载', () => {
  const body = (start: string, end: string) => workbenchSource.split(start)[1]!.split(end)[0]!;

  it('选中已有图标进入独立编辑器，其余进入对话工作台，两者不会互相切换', () => {
    const editor = body('<AiIconEditor', '/>');
    const workspace = body('<AiWorkspace', '/>');
    expect(editor).toContain(`v-if="activeTab === 'draft' && aiStudioOpen && aiStudioTargetIcon"`);
    expect(editor).toContain(':icon="aiStudioTargetIcon"');
    expect(workspace).toContain(`v-else-if="activeTab === 'draft' && aiStudioOpen"`);
    expect(workspace).toContain('@refresh="refreshDraft"');
    // 换用户后重建，避免沿用上一个人的对话。
    expect(workspace).toContain("auth.user?.id ?? ''");
    expect(workbenchSource).toContain('if (!aiStudioTargetIcon.value) aiStudioOpen.value = false;');
  });

  it('入稿后只更新草稿数据，读取失败不离开正在进行的对话', () => {
    const refresh = body('async function refreshDraft()', '\n}\n');
    expect(refresh).toContain('await loadIcons();');
    expect(refresh).not.toMatch(/loadError|loadProjectAll|aiStudioOpen/);
  });

  it('对话顶栏提供左右面板开关和草稿数量，不放 Debug 与「新创作」', () => {
    const right = headerBlock.split('v-else-if="aiWorkspaceRef"')[1]!;
    expect(right).toContain('<AiPanelToggles');
    expect(right).toContain('data-testid="wb-ai-draft-btn"');
    expect(right).toContain('{{ icons.length }}');
    expect(headerBlock).not.toMatch(/Debug|新创作/);
    expect(workbenchSource).toMatch(/\.wb-bar-ai \{\s*min-height: 48px;/);
    expect(workbenchSource).toMatch(/@media \(max-width: 760px\) \{\s*\.wb-bar-ai \{\s*min-height: 40px;/);
  });

  it('离开前按当前界面提示未发送或正在处理的内容，确认后停止并清空', () => {
    expect(workbenchSource).toContain('const aiStudio = computed(() => aiWorkspaceRef.value ?? aiEditorRef.value);');
    expect(workbenchSource).toContain('aiStudioOpen.value && Boolean(aiStudio.value?.dirty)');
    expect(workbenchSource).toContain('aiStudio.value?.discard();');
    expect(workbenchSource).toContain('? aiStudio?.leaveMessage');
  });
});
