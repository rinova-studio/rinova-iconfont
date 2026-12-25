import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const currentDir = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../../../apps/web/src/components/profile');
const aboutPanelSource = readFileSync(resolve(currentDir, 'ProfileAboutPanel.vue'), 'utf8');
const profileViewSource = readFileSync(resolve(currentDir, '../../views/ProfileView.vue'), 'utf8');
const mastheadSource = readFileSync(resolve(currentDir, '../layout/Masthead.vue'), 'utf8');
const appLayoutSource = readFileSync(resolve(currentDir, '../layout/AppLayout.vue'), 'utf8');

describe('About Rinova Iconfont UI integration', () => {
  it('mounts the update red dot beside the avatar in Masthead and binds about store in AppLayout', () => {
    // 子组件的 mounted 早于父组件，直达关于页必须提前绑定。
    expect(appLayoutSource).toContain(`onBeforeMount(() => {
  about.bindUser(auth.user?.id ?? null);
});`);
    expect(mastheadSource).toContain('data-testid="avatar-update-dot"');
    expect(mastheadSource).toContain('v-if="about.hasUnreadUpdate"');
  });

  it('adds 关于 Rinova Iconfont section to ProfileView without auto-loading it on default profile tab', () => {
    expect(profileViewSource).toContain("id: 'about'");
    expect(profileViewSource).toContain("label: '关于 Rinova Iconfont'");
    expect(profileViewSource).toContain('data-testid="profile-about-dot"');
    expect(profileViewSource).toContain('<ProfileAboutPanel');
  });

  it('renders version, release date, categorized changelogs, and guards markRead on error/loading/old version', () => {
    expect(aboutPanelSource).toContain('data-testid="about-current-version"');
    expect(aboutPanelSource).toContain('data-testid="about-release-date"');
    expect(aboutPanelSource).toContain('data-testid="about-retry-btn"');
    expect(aboutPanelSource).toContain('PLATFORM_CHANGE_CATEGORY_LABELS');
    expect(aboutPanelSource).toContain('canMarkCurrentVersionRead');
    expect(aboutPanelSource).toContain('if (about.loading || about.error)');
  });
});
