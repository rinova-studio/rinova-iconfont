<script setup lang="ts">
import {
  changePasswordSchema,
  createApiTokenSchema,
  updateProfileSchema,
  type ApiTokenItem,
  type AuthUser,
} from '@rinova/shared';
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ApiError, apiDelete, apiPatch, apiPost, apiRequest } from '../api/client';
import { tokensApi } from '../api/tokens';
import AppIcon from '../components/base/AppIcon.vue';
import ManualCopyModal from '../components/base/ManualCopyModal.vue';
import RButton from '../components/base/RButton.vue';
import RInput from '../components/base/RInput.vue';
import RModal from '../components/base/RModal.vue';
import RSelect, { type SelectOption } from '../components/base/RSelect.vue';
import AvatarPresetModal from '../components/profile/AvatarPresetModal.vue';
import { presetFile, type AvatarPreset } from '../utils/avatar-presets';
import AvatarCropModal from '../components/profile/AvatarCropModal.vue';
import ProfileAboutPanel from '../components/profile/ProfileAboutPanel.vue';
import ProfileDevicesPanel from '../components/profile/ProfileDevicesPanel.vue';
import { useAboutStore } from '../stores/about';
import { useAuthStore } from '../stores/auth';
import { useToastStore } from '../stores/toast';
import {
  evaluatePasswordStrength,
  isAcceptedAvatarMime,
} from '../utils/avatar-crop';
import { writeClipboardText } from '../utils/clipboard';
import { formatErrorMessage } from '../utils/error-messages';
import { formatDate, formatDateTime } from '../utils/format';

type ProfileSection = 'profile' | 'devices' | 'password' | 'tokens' | 'about';

const SECTIONS: ReadonlyArray<{
  id: ProfileSection;
  label: string;
  subtitle: string;
}> = [
  {
    id: 'profile',
    label: '个人资料',
    subtitle: '昵称与头像会显示在项目动态、版本记录与顶栏身份区中。',
  },
  {
    id: 'devices',
    label: '登录设备',
    subtitle: '仅显示本人账号当前仍有效的登录会话；同一浏览器中共享会话的多个标签页只列一次。',
  },
  {
    id: 'password',
    label: '登录密码',
    subtitle: '修改成功后当前设备保持登录，其他设备上的登录会话将自动退出。',
  },
  {
    id: 'tokens',
    label: '访问令牌',
    subtitle: '供编程助手等 MCP 客户端以只读方式检索已发布图标并下载冻结版本 ZIP。',
  },
  {
    id: 'about',
    label: '关于 Rinova Iconfont',
    subtitle: '查看当前平台版本号、发布日期与各版本更新日志。',
  },
];

const EXPIRY_OPTIONS: SelectOption[] = [
  { value: '7', label: '7 天' },
  { value: '30', label: '30 天' },
  { value: '90', label: '90 天' },
  { value: '365', label: '365 天' },
  { value: 'never', label: '不过期' },
];

const MCP_TOOLS: ReadonlyArray<[string, string]> = [
  ['list_libraries', '列出可访问的已发布图标库'],
  ['list_releases', '列出指定图标库的已发布版本'],
  ['get_release', '获取版本详情与图标清单'],
  ['search_icons', '按名称、标识或关键词检索已发布图标'],
  ['get_icons', '获取指定图标 SVG 与 Unicode 编码'],
  ['download_release', '下载冻结的已发布版本 ZIP'],
];

const route = useRoute();
const router = useRouter();
const about = useAboutStore();
const auth = useAuthStore();
const toast = useToastStore();

function resolveInitialSection(): ProfileSection {
  if (route.hash === '#devices') {
    return 'devices';
  }
  if (route.hash === '#about') {
    return 'about';
  }
  const q = typeof route.query.tab === 'string' ? route.query.tab : '';
  if (
    q === 'profile' ||
    q === 'devices' ||
    q === 'password' ||
    q === 'tokens' ||
    q === 'about'
  ) {
    return q;
  }
  return 'profile';
}

const activeSection = ref<ProfileSection>(resolveInitialSection());
const requestedAboutVersion = computed(() =>
  typeof route.query.version === 'string' ? route.query.version : '',
);
const currentSectionMeta = computed(
  () => SECTIONS.find((s) => s.id === activeSection.value) ?? SECTIONS[0]!,
);

watch(
  () => [route.hash, route.query.tab] as const,
  ([hash, tab]) => {
    if (hash === '#devices') {
      activeSection.value = 'devices';
      return;
    }
    if (hash === '#about') {
      activeSection.value = 'about';
      return;
    }
    if (
      tab === 'profile' ||
      tab === 'devices' ||
      tab === 'password' ||
      tab === 'tokens' ||
      tab === 'about'
    ) {
      activeSection.value = tab;
    }
  },
);

function selectSection(section: ProfileSection): void {
  activeSection.value = section;
  if (section === 'tokens' && tokens.value.length === 0 && !tokensLoading.value) {
    void loadTokens();
  }
  const { version: _ignoredVersion, ...restQuery } = route.query;
  const nextQuery =
    section === 'about'
      ? { ...route.query, tab: section }
      : { ...restQuery, tab: section };
  void router.replace({
    path: '/profile',
    query: nextQuery,
    hash: section === 'devices' && route.hash === '#devices' ? '#devices' : '',
  });
}

function updateAboutVersionQuery(version: string): void {
  if (activeSection.value !== 'about') {
    return;
  }
  void router.replace({
    path: '/profile',
    query: { ...route.query, tab: 'about', version },
    hash: '',
  });
}

const loggingOut = ref(false);
async function handleLogout(): Promise<void> {
  if (loggingOut.value) {
    return;
  }
  loggingOut.value = true;
  try {
    await auth.logout();
    await router.replace('/login');
  } finally {
    loggingOut.value = false;
  }
}

// ==================== 1. PROFILE & AVATAR CROP ====================
const displayName = ref(auth.user?.displayName ?? '');
const nicknameError = ref('');
const nicknameBusy = ref(false);

watch(
  () => auth.user?.displayName,
  (value) => {
    if (value !== undefined) {
      displayName.value = value;
    }
  },
);

const nicknameChanged = computed(
  () => displayName.value.trim() !== (auth.user?.displayName ?? ''),
);

const avatarInput = ref<HTMLInputElement | null>(null);
const pendingCropFile = ref<File | null>(null);
const presetOpen = ref(false);
const cropModalOpen = ref(false);
const avatarBusy = ref(false);
const avatarError = ref('');

const avatarUrl = computed(() => auth.avatarUrl);

const avatarInitial = computed(() => {
  const source = auth.user?.displayName || auth.user?.username || '?';
  return source.slice(0, 1).toUpperCase();
});

function pickAvatar(): void {
  avatarError.value = '';
  avatarInput.value?.click();
}

function onAvatarFileSelected(event: Event): void {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file) {
    return;
  }
  avatarError.value = '';
  // 原图仅检查格式（PNG / JPEG / WebP），不设原图文件字节门槛
  if (!isAcceptedAvatarMime(file.type)) {
    avatarError.value = '头像仅支持 PNG、JPEG 或 WebP 格式';
    toast.show(avatarError.value, 'danger');
    return;
  }
  pendingCropFile.value = file;
  cropModalOpen.value = true;
}

function onCropClose(): void {
  cropModalOpen.value = false;
  pendingCropFile.value = null;
}

function onCropDecodeFailed(message: string): void {
  cropModalOpen.value = false;
  pendingCropFile.value = null;
  avatarError.value = message;
  toast.show(message, 'danger');
}

async function saveAvatar(source: File | (() => Promise<File>)): Promise<void> {
  cropModalOpen.value = false;
  pendingCropFile.value = null;
  avatarBusy.value = true;
  avatarError.value = '';
  try {
    const form = new FormData();
    form.append('avatar', typeof source === 'function' ? await source() : source);
    const response = await apiRequest<{ user: AuthUser }>('/api/profile/avatar', {
      method: 'POST',
      body: form,
    });
    auth.setUser(response.user, true);
    presetOpen.value = false;
    toast.show('头像已更新', 'ok');
  } catch (error) {
    avatarError.value = formatErrorMessage(error, '头像上传失败，原头像已保留');
    toast.show(avatarError.value, 'danger');
  } finally {
    avatarBusy.value = false;
  }
}

function savePreset(sheet: HTMLImageElement, preset: AvatarPreset) {
  return saveAvatar(() => presetFile(sheet, preset));
}

async function removeAvatar(): Promise<void> {
  if (!auth.user?.avatarPath || avatarBusy.value) {
    return;
  }
  avatarBusy.value = true;
  avatarError.value = '';
  try {
    const response = await apiDelete<{ user: AuthUser }>('/api/profile/avatar');
    auth.setUser(response.user, true);
    toast.show('已移除头像，将显示昵称首字', 'ok');
  } catch (error) {
    avatarError.value = formatErrorMessage(error, '移除头像失败，请稍后重试');
    toast.show(avatarError.value, 'danger');
  } finally {
    avatarBusy.value = false;
  }
}

function revertNickname(): void {
  displayName.value = auth.user?.displayName ?? '';
  nicknameError.value = '';
}

async function saveNickname(): Promise<void> {
  nicknameError.value = '';
  const previousName = auth.user?.displayName ?? '';
  const parsed = updateProfileSchema.safeParse({ displayName: displayName.value.trim() });
  if (!parsed.success) {
    nicknameError.value = parsed.error.issues[0]?.message ?? '请填写显示昵称';
    return;
  }
  if (parsed.data.displayName === previousName) {
    return;
  }
  nicknameBusy.value = true;
  try {
    const response = await apiPatch<{ user: AuthUser }>('/api/profile', parsed.data);
    auth.setUser(response.user);
    toast.show('昵称已更新', {
      tone: 'ok',
      action: previousName
        ? {
            label: '撤销',
            onClick: async () => {
              try {
                const reverted = await apiPatch<{ user: AuthUser }>('/api/profile', {
                  displayName: previousName,
                });
                auth.setUser(reverted.user);
                displayName.value = reverted.user.displayName;
                toast.show('已恢复原昵称');
              } catch (err) {
                toast.show(formatErrorMessage(err, '撤销昵称修改失败'), 'danger');
              }
            },
          }
        : undefined,
    });
  } catch (error) {
    nicknameError.value = formatErrorMessage(error, '保存昵称失败，请稍后重试');
  } finally {
    nicknameBusy.value = false;
  }
}

// ==================== 2. DEVICES ====================
const devicesPanelRef = ref<InstanceType<typeof ProfileDevicesPanel> | null>(null);

// ==================== 3. PASSWORD ====================
const currentPassword = ref('');
const newPassword = ref('');
const confirmPassword = ref('');
const currentPasswordError = ref('');
const newPasswordError = ref('');
const confirmPasswordError = ref('');
const passwordError = ref('');
const passwordBusy = ref(false);

const passwordStrength = computed(() => evaluatePasswordStrength(newPassword.value));

async function savePassword(): Promise<void> {
  currentPasswordError.value = '';
  newPasswordError.value = '';
  confirmPasswordError.value = '';
  passwordError.value = '';

  const parsed = changePasswordSchema.safeParse({
    currentPassword: currentPassword.value,
    newPassword: newPassword.value,
  });
  let hasFieldError = false;
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      if (issue.path[0] === 'currentPassword') {
        currentPasswordError.value = issue.message;
        hasFieldError = true;
      } else if (issue.path[0] === 'newPassword') {
        newPasswordError.value = issue.message;
        hasFieldError = true;
      }
    }
  }
  if (!newPasswordError.value && newPassword.value && newPassword.value === currentPassword.value) {
    newPasswordError.value = '新密码不能与当前密码相同';
    hasFieldError = true;
  }
  if (!confirmPassword.value) {
    confirmPasswordError.value = '请再次输入新密码';
    hasFieldError = true;
  } else if (confirmPassword.value !== newPassword.value) {
    confirmPasswordError.value = '两次输入的新密码不一致';
    hasFieldError = true;
  }
  if (hasFieldError || !parsed.success) {
    return;
  }

  passwordBusy.value = true;
  try {
    const response = await apiPost<{ user: AuthUser }>('/api/profile/password', parsed.data);
    auth.setUser(response.user);
    currentPassword.value = '';
    newPassword.value = '';
    confirmPassword.value = '';
    void devicesPanelRef.value?.refresh();
    toast.show('密码已更新，其他设备上的登录会话已退出', 'ok');
  } catch (error) {
    if (error instanceof ApiError && error.code === 'INVALID_CURRENT_PASSWORD') {
      currentPasswordError.value = error.message;
    } else {
      passwordError.value = formatErrorMessage(error, '修改密码失败，请稍后重试');
    }
  } finally {
    passwordBusy.value = false;
  }
}

// ==================== 4. MCP READ-ONLY ACCESS TOKENS ====================
const tokens = ref<ApiTokenItem[]>([]);
const tokensLoading = ref(false);
const tokenName = ref('');
const tokenExpiry = ref<string>('90');
const tokenBusy = ref(false);
const tokenError = ref('');
const createdTokenInfo = ref<{ name: string; plainToken: string; expiresLabel: string } | null>(
  null,
);
const tokenCopied = ref(false);
const tokenModalNudge = ref('');
const revokeTarget = ref<ApiTokenItem | null>(null);
const revokingId = ref<string | null>(null);
const manualCopyText = ref('');
const manualCopyTitle = ref('');

const mcpEndpointUrl = computed(() => {
  if (typeof window === 'undefined') {
    return '/api/mcp';
  }
  return `${window.location.origin}/api/mcp`;
});

const mcpConfigSnippet = computed(
  () => `{
  "mcpServers": {
    "rinova-iconfont": {
      "url": "${mcpEndpointUrl.value}",
      "headers": {
        "Authorization": "Bearer ${createdTokenInfo.value?.plainToken || '<你的访问令牌>'}"
      }
    }
  }
}`,
);

async function loadTokens(): Promise<void> {
  tokensLoading.value = true;
  try {
    const res = await tokensApi.list();
    tokens.value = res.tokens;
  } catch (error) {
    toast.show(formatErrorMessage(error, '加载访问令牌失败'), 'danger');
  } finally {
    tokensLoading.value = false;
  }
}

async function createToken(): Promise<void> {
  tokenError.value = '';
  const trimmedName = tokenName.value.trim();
  if (!trimmedName) {
    tokenError.value = '请填写令牌名称，便于识别用途';
    return;
  }
  if (tokens.value.some((t) => t.name === trimmedName)) {
    tokenError.value = '已有同名令牌，请换一个名称便于区分';
    return;
  }
  const expiresInDays =
    tokenExpiry.value === 'never' ? undefined : Number(tokenExpiry.value);
  const parsed = createApiTokenSchema.safeParse({
    name: trimmedName,
    expiresInDays,
  });
  if (!parsed.success) {
    tokenError.value = parsed.error.issues[0]?.message ?? '请检查令牌参数';
    return;
  }
  tokenBusy.value = true;
  try {
    const res = await tokensApi.create(parsed.data);
    const expLabel =
      EXPIRY_OPTIONS.find((o) => o.value === tokenExpiry.value)?.label ?? '90 天';
    createdTokenInfo.value = {
      name: trimmedName,
      plainToken: res.plainToken,
      expiresLabel: expLabel,
    };
    tokenCopied.value = false;
    tokenModalNudge.value = '';
    tokenName.value = '';
    await loadTokens();
  } catch (error) {
    tokenError.value = formatErrorMessage(error, '创建访问令牌失败');
  } finally {
    tokenBusy.value = false;
  }
}

function confirmSavedToken(): void {
  const name = createdTokenInfo.value?.name;
  createdTokenInfo.value = null;
  tokenCopied.value = false;
  manualCopyText.value = '';
  manualCopyTitle.value = '';
  tokenModalNudge.value = '';
  if (name) {
    toast.show(`令牌「${name}」已可使用`, 'ok');
  }
}

async function copyCreatedToken(): Promise<void> {
  if (!createdTokenInfo.value) {
    return;
  }
  const ok = await writeClipboardText(createdTokenInfo.value.plainToken);
  if (ok) {
    tokenCopied.value = true;
    toast.show('已复制访问令牌，请尽快保存至安全凭据管理器', 'ok');
  } else {
    manualCopyTitle.value = '访问令牌';
    manualCopyText.value = createdTokenInfo.value.plainToken;
  }
}

async function confirmRevokeToken(): Promise<void> {
  const target = revokeTarget.value;
  if (!target || revokingId.value) {
    return;
  }
  revokingId.value = target.id;
  try {
    await tokensApi.revoke(target.id);
    revokeTarget.value = null;
    toast.show(`已撤销令牌「${target.name}」`, 'ok');
    await loadTokens();
  } catch (error) {
    toast.show(formatErrorMessage(error, '撤销令牌失败'), 'danger');
  } finally {
    revokingId.value = null;
  }
}

function formatTokenExpiry(tok: ApiTokenItem): {
  text: string;
  tag?: string;
  tagCls?: string;
} {
  if (!tok.expiresAt) {
    return { text: '不过期' };
  }
  const leftDays = Math.ceil((tok.expiresAt - Date.now()) / 86_400_000);
  const dateText = formatDate(tok.expiresAt);
  if (leftDays <= 0) {
    return { text: dateText, tag: '已过期', tagCls: 'tag-danger' };
  }
  if (leftDays <= 7) {
    return { text: dateText, tag: `${leftDays} 天后到期`, tagCls: 'tag-warn' };
  }
  return { text: dateText };
}

async function copyString(title: string, value: string): Promise<void> {
  const ok = await writeClipboardText(value);
  if (ok) {
    toast.show(`已复制${title}`, 'ok');
  } else {
    manualCopyTitle.value = title;
    manualCopyText.value = value;
  }
}

onMounted(() => {
  void loadTokens();
});
</script>

<template>
  <div class="profile-page">
    <header class="profile-head">
      <div class="profile-head-left">
        <h1>个人中心</h1>
        <span class="tag" :class="auth.isAdmin ? 'tag-accent' : ''">
          {{ auth.isAdmin ? '管理员' : '普通成员' }}
        </span>
      </div>

      <button
        type="button"
        class="btn"
        :disabled="loggingOut"
        data-testid="profile-logout-btn"
        @click="handleLogout"
      >
        <span>{{ loggingOut ? '退出中…' : '退出登录' }}</span>
      </button>
    </header>

    <div class="profile-split">
      <!-- Left Navigation Rail (horizontal 4-column bar on <=960px) -->
      <aside class="profile-side" aria-label="个人中心分区">
        <button
          v-for="item in SECTIONS"
          :key="item.id"
          type="button"
          class="side-btn"
          :class="{ on: activeSection === item.id }"
          :aria-current="activeSection === item.id ? 'page' : undefined"
          :data-testid="`profile-tab-${item.id}`"
          @click="selectSection(item.id)"
        >
          <span>{{ item.label }}</span>
          <span
            v-if="item.id === 'about' && about.hasUnreadUpdate"
            class="side-btn-dot"
            aria-hidden="true"
            data-testid="profile-about-dot"
          />
        </button>
      </aside>

      <!-- Right Content Pane with Continuous 1px Left Border -->
      <section class="profile-pane">
        <div class="pane-head">
          <h2>{{ currentSectionMeta.label }}</h2>
          <p class="field-hint">{{ currentSectionMeta.subtitle }}</p>
        </div>

        <!-- ==================== 1. 个人资料 ==================== -->
        <div v-if="activeSection === 'profile'" class="pane-stack">
          <section class="pf-avatar-box" aria-label="头像设置">
            <div class="avatar avatar-xl">
              <img v-if="avatarUrl" :src="avatarUrl" alt="当前头像" />
              <span v-else>{{ avatarInitial }}</span>
            </div>

            <div class="pf-avatar-actions">
              <input
                ref="avatarInput"
                type="file"
                accept="image/png,image/jpeg,image/webp"
                class="visually-hidden"
                data-testid="profile-avatar-input"
                @change="onAvatarFileSelected"
              />
              <div class="pf-avatar-btns">
                <button
                  type="button"
                  class="btn btn-sm"
                  :disabled="avatarBusy"
                  @click="avatarError = ''; presetOpen = true"
                >
                  内置头像
                </button>
                <button
                  type="button"
                  class="btn btn-sm"
                  :disabled="avatarBusy"
                  data-testid="profile-avatar-change-btn"
                  @click="pickAvatar"
                >
                  {{ avatarBusy ? '处理中…' : '更换头像' }}
                </button>
                <button
                  v-if="auth.user?.avatarPath && !avatarBusy"
                  type="button"
                  class="btn btn-sm btn-flat"
                  data-testid="profile-avatar-remove-btn"
                  @click="removeAvatar"
                >
                  移除头像
                </button>
              </div>
              <span class="field-hint">
                支持 PNG、JPEG 或 WebP，原图不设大小门槛；确认裁剪后自动生成 512 × 512 并压缩至 1 MB 以内上传。
              </span>
              <div v-if="avatarError" class="form-error" role="alert">
                {{ avatarError }}
              </div>
            </div>
          </section>

          <form class="pf-form-grid" novalidate @submit.prevent="saveNickname">
            <RInput
              v-model="displayName"
              label="显示昵称"
              placeholder="输入显示昵称"
              :error="nicknameError"
              hint="团队成员在项目、版本与协作日志中可见"
              required
              @update:model-value="nicknameError = ''"
            />

            <div class="field">
              <label class="field-label" for="pf-readonly-username">登录名</label>
              <input
                id="pf-readonly-username"
                :value="auth.user?.username ?? ''"
                type="text"
                class="input mono is-readonly"
                readonly
              />
              <span class="field-hint">登录名创建后固定，不可修改</span>
            </div>

            <div class="field">
              <span class="field-label">账号角色</span>
              <div>
                <span class="tag" :class="auth.isAdmin ? 'tag-accent' : ''">
                  {{ auth.isAdmin ? '管理员' : '普通成员' }}
                </span>
              </div>
              <span class="field-hint">角色由管理员在「平台管理」中分配</span>
            </div>

            <div v-if="nicknameChanged" class="pf-save-bar" role="region" aria-label="未保存的昵称修改">
              <span class="pf-save-note">显示昵称有未保存的更改</span>
              <div class="pf-save-btns">
                <RButton type="button" :disabled="nicknameBusy" @click="revertNickname">
                  还原
                </RButton>
                <RButton type="submit" variant="primary" :disabled="nicknameBusy">
                  {{ nicknameBusy ? '保存中…' : '保存昵称' }}
                </RButton>
              </div>
            </div>
          </form>
        </div>

        <!-- ==================== 2. 登录设备 ==================== -->
        <ProfileDevicesPanel
          v-else-if="activeSection === 'devices'"
          ref="devicesPanelRef"
        />

        <!-- ==================== 3. 登录密码 ==================== -->
        <form
          v-else-if="activeSection === 'password'"
          class="pane-stack pf-pw-form"
          novalidate
          @submit.prevent="savePassword"
        >
          <div v-if="passwordError" class="form-error" role="alert">
            {{ passwordError }}
          </div>

          <RInput
            v-model="currentPassword"
            type="password"
            label="当前密码"
            autocomplete="current-password"
            password-toggle
            :error="currentPasswordError"
            required
            @update:model-value="currentPasswordError = ''"
          />

          <div class="pw-new-group">
            <RInput
              v-model="newPassword"
              type="password"
              label="新密码"
              autocomplete="new-password"
              password-toggle
              :error="newPasswordError"
              required
              @update:model-value="newPasswordError = ''"
            />
            <div
              class="pf-meter"
              :data-score="passwordStrength.score"
              aria-hidden="true"
            >
              <i /><i /><i /><i />
            </div>
            <span class="field-hint" aria-live="polite">{{ passwordStrength.label }}</span>
          </div>

          <RInput
            v-model="confirmPassword"
            type="password"
            label="确认新密码"
            autocomplete="new-password"
            password-toggle
            :error="confirmPasswordError"
            required
            @update:model-value="confirmPasswordError = ''"
          />

          <div class="pf-info-note">
            修改密码成功后，当前浏览器会话自动轮换保持登录，其他设备上的已登录会话立即失效。
          </div>

          <div>
            <RButton type="submit" variant="primary" :disabled="passwordBusy">
              {{ passwordBusy ? '更新中…' : '更新密码' }}
            </RButton>
          </div>
        </form>

        <!-- ==================== 4. 访问令牌 ==================== -->
        <div
          v-else-if="activeSection === 'tokens'"
          class="pane-stack"
          data-testid="profile-mcp-tokens"
        >
          <div class="pf-info-note">
            只读访问令牌仅可调用 <code class="mono">POST /api/mcp</code> 检索已发布图标及下载冻结版本
            ZIP，无法读取或修改草稿。
          </div>

          <form class="card-box token-create-card" novalidate @submit.prevent="createToken">
            <h3>创建访问令牌</h3>
            <div class="token-create-grid">
              <RInput
                v-model="tokenName"
                label="名称"
                placeholder="例如：Cursor 编程助手"
                :error="tokenError"
                required
                @update:model-value="tokenError = ''"
              />
              <div class="field">
                <label class="field-label">有效期</label>
                <RSelect
                  v-model="tokenExpiry"
                  :options="EXPIRY_OPTIONS"
                  aria-label="令牌有效期"
                />
              </div>
              <RButton type="submit" variant="primary" :disabled="tokenBusy">
                <AppIcon name="plus" :size="14" />
                <span>{{ tokenBusy ? '创建中…' : '创建令牌' }}</span>
              </RButton>
            </div>
          </form>

          <section class="pane-stack">
            <h3>
              我的令牌 <span class="mono field-hint">{{ tokens.length }}</span>
            </h3>

            <div v-if="tokensLoading" class="field-hint">正在加载令牌列表…</div>
            <div v-else-if="tokens.length === 0" class="card-box field-hint">
              还没有创建任何访问令牌。
            </div>
            <template v-else>
              <!-- Desktop Table (>=861px) -->
              <div class="table-wrap adm-table">
                <table class="data-table">
                  <thead>
                    <tr>
                      <th>名称</th>
                      <th>前缀</th>
                      <th>创建时间</th>
                      <th>最近使用</th>
                      <th>有效期</th>
                      <th style="text-align: right">操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr v-for="tok in tokens" :key="tok.id">
                      <td><strong>{{ tok.name }}</strong></td>
                      <td class="mono">{{ tok.tokenPrefix }}…</td>
                      <td class="mono">{{ formatDateTime(tok.createdAt) }}</td>
                      <td class="mono">
                        {{ tok.lastUsedAt ? formatDateTime(tok.lastUsedAt) : '尚未使用' }}
                      </td>
                      <td>
                        <span class="mono">{{ formatTokenExpiry(tok).text }}</span>
                        <span
                          v-if="formatTokenExpiry(tok).tag"
                          class="tag"
                          :class="formatTokenExpiry(tok).tagCls"
                          style="margin-left: 6px"
                        >
                          {{ formatTokenExpiry(tok).tag }}
                        </span>
                      </td>
                      <td style="text-align: right">
                        <button
                          type="button"
                          class="btn btn-sm btn-danger"
                          :disabled="revokingId === tok.id"
                          @click="revokeTarget = tok"
                        >
                          撤销
                        </button>
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>

              <!-- Mobile Cards (<=860px) -->
              <div class="adm-cards" role="list">
                <div
                  v-for="tok in tokens"
                  :key="tok.id"
                  class="adm-card"
                  role="listitem"
                >
                  <div class="adm-card-head">
                    <strong>{{ tok.name }}</strong>
                    <span class="mono">{{ tok.tokenPrefix }}…</span>
                  </div>
                  <div class="adm-card-meta">
                    <span>创建于 {{ formatDateTime(tok.createdAt) }}</span>
                    <span>
                      最近使用：{{ tok.lastUsedAt ? formatDateTime(tok.lastUsedAt) : '尚未使用' }}
                    </span>
                    <span>有效期：{{ formatTokenExpiry(tok).text }}</span>
                  </div>
                  <div class="adm-card-acts">
                    <button
                      type="button"
                      class="btn btn-sm btn-danger"
                      :disabled="revokingId === tok.id"
                      @click="revokeTarget = tok"
                    >
                      撤销令牌
                    </button>
                  </div>
                </div>
              </div>
            </template>
          </section>

          <section class="pane-stack mcp-config-sec">
            <div class="mcp-snippet-head">
              <h3>MCP 客户端配置</h3>
              <button
                type="button"
                class="btn btn-sm"
                @click="copyString('MCP 配置片段', mcpConfigSnippet)"
              >
                <AppIcon name="copy" :size="13" />
                <span>复制配置</span>
              </button>
            </div>
            <pre class="code">{{ mcpConfigSnippet }}</pre>

            <span class="field-label">可用工具（全部只读）</span>
            <ul class="mcp-tools-list">
              <li v-for="[toolName, desc] in MCP_TOOLS" :key="toolName">
                <span class="tag mono">{{ toolName }}</span>
                <span>{{ desc }}</span>
              </li>
            </ul>
          </section>
        </div>

        <!-- ==================== 5. 关于 Rinova Iconfont ==================== -->
        <ProfileAboutPanel
          v-else
          :requested-version="requestedAboutVersion"
          @update:requested-version="updateAboutVersionQuery"
        />
      </section>
    </div>

    <!-- Avatar Crop & Progressive Compression Modal -->
    <AvatarPresetModal
      v-if="presetOpen"
      :busy="avatarBusy"
      :error="avatarError"
      @close="presetOpen = false; avatarError = ''"
      @save="savePreset"
    />
    <AvatarCropModal
      :open="cropModalOpen"
      :file="pendingCropFile"
      @close="onCropClose"
      @cropped="saveAvatar"
      @decode-failed="onCropDecodeFailed"
    />

    <!-- One-Time Plain Token Modal (closable=false: closes ONLY via "我已保存") -->
    <RModal
      :open="Boolean(createdTokenInfo)"
      title="只读访问令牌已创建"
      size="sm"
      :closable="false"
    >
      <div v-if="createdTokenInfo" class="pane-stack">
        <div class="pf-warn-note">
          <strong>完整令牌只显示这一次。</strong>关闭后无法再次查看，请立即复制并妥善保存；遗失后只能撤销并重新创建。
        </div>
        <div class="field-hint">
          {{ createdTokenInfo.name }} · 有效期：{{ createdTokenInfo.expiresLabel }}
        </div>
        <div
          class="code mono pf-secret-code"
          tabindex="0"
          aria-label="访问令牌明文"
        >
          {{ createdTokenInfo.plainToken }}
        </div>
      </div>
      <template #footer>
        <RButton
          v-if="createdTokenInfo"
          @click="copyCreatedToken"
        >
          <AppIcon :name="tokenCopied ? 'check' : 'copy'" :size="13" />
          <span>{{ tokenCopied ? '已复制令牌' : '复制令牌' }}</span>
        </RButton>
        <RButton variant="primary" data-testid="token-saved-confirm-btn" @click="confirmSavedToken">
          我已保存
        </RButton>
      </template>
    </RModal>

    <!-- Revoke Token Confirmation Modal -->
    <RModal
      :open="Boolean(revokeTarget)"
      title="撤销访问令牌？"
      size="sm"
      @close="!revokingId && (revokeTarget = null)"
    >
      <p class="field-hint">
        撤销令牌「<strong>{{ revokeTarget?.name }}</strong>」后，使用该令牌的 MCP 客户端将立即失去访问权限，且不可恢复。
      </p>
      <template #footer>
        <RButton :disabled="Boolean(revokingId)" @click="revokeTarget = null">取消</RButton>
        <RButton
          variant="danger"
          :disabled="Boolean(revokingId)"
          @click="confirmRevokeToken"
        >
          {{ revokingId ? '撤销中…' : '确认撤销' }}
        </RButton>
      </template>
    </RModal>

    <ManualCopyModal
      :open="Boolean(manualCopyText)"
      :title="manualCopyTitle"
      :content="manualCopyText"
      @close="manualCopyText = ''"
    />
  </div>
</template>

<style scoped>
.profile-page {
  min-height: 100%;
  display: flex;
  flex-direction: column;
  background: var(--bg);
}

.profile-head {
  flex-shrink: 0;
  padding: 16px var(--edge);
  border-bottom: 1px solid var(--line);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}

.profile-head-left {
  display: flex;
  align-items: center;
  gap: 10px;
}

.profile-head h1 {
  margin: 0;
  font-size: 20px;
  font-weight: 700;
  letter-spacing: -0.02em;
}

.profile-split {
  flex: 1;
  display: grid;
  grid-template-columns: 216px minmax(0, 1fr);
  min-height: 0;
}

.profile-side {
  padding: 18px 12px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.side-btn {
  width: 100%;
  min-height: var(--ctrl-h);
  padding: 0 14px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  text-align: left;
  font-size: 13.5px;
  color: var(--ink-2);
}

.side-btn-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--danger);
  flex-shrink: 0;
}

.side-btn:hover {
  background: var(--soft);
  color: var(--ink);
}

.side-btn.on {
  background: var(--soft);
  color: var(--accent);
  font-weight: 600;
}

/* 右栏绘制左边线，保证短页到底、长页滚到底均上下连续贯通 */
.profile-pane {
  border-left: 1px solid var(--line);
  padding: 24px clamp(18px, 3vw, 40px) 64px;
  max-width: 920px;
  width: 100%;
  display: flex;
  flex-direction: column;
  gap: 20px;
}

.pane-head {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding-bottom: 14px;
  border-bottom: 1px solid var(--line);
}

.pane-head h2 {
  margin: 0;
  font-size: 18px;
  font-weight: 700;
}

.pane-stack {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.pane-stack h3 {
  margin: 0;
  font-size: 15px;
  font-weight: 700;
}

.pf-avatar-box {
  display: flex;
  align-items: center;
  gap: 18px;
  flex-wrap: wrap;
  padding: 16px;
  border: 1px solid var(--line);
  background: var(--bg-subtle);
}

.avatar-xl {
  width: 64px;
  height: 64px;
  font-size: 22px;
  flex-shrink: 0;
}

.pf-avatar-actions {
  flex: 1;
  min-width: 220px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.pf-avatar-btns {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.pf-form-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 16px;
}

.is-readonly {
  background: var(--bg-subtle);
  color: var(--ink-2);
}

.pf-save-bar {
  grid-column: 1 / -1;
  padding: 12px 14px;
  border: 1px solid var(--accent);
  background: var(--soft);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}

.pf-save-note {
  font-size: 13px;
  font-weight: 600;
  color: var(--ink);
}

.pf-save-btns {
  display: flex;
  align-items: center;
  gap: 8px;
}

.pf-pw-form {
  max-width: 520px;
}

.pw-new-group {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.pf-meter {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 6px;
  margin-top: 2px;
}

.pf-meter i {
  display: block;
  height: 4px;
  background: var(--bg-well);
}

.pf-meter[data-score='1'] i:nth-child(1) {
  background: var(--danger);
}

.pf-meter[data-score='2'] i:nth-child(-n + 2) {
  background: var(--warn);
}

.pf-meter[data-score='3'] i:nth-child(-n + 3) {
  background: var(--accent);
}

.pf-meter[data-score='4'] i {
  background: var(--mint);
}

.pf-info-note {
  padding: 10px 12px;
  border: 1px solid var(--line);
  background: var(--bg-subtle);
  color: var(--ink-2);
  font-size: 12.5px;
  line-height: 1.6;
}

.pf-warn-note {
  padding: 10px 12px;
  border: 1px solid var(--warn);
  background: var(--amber-soft);
  color: var(--ink);
  font-size: 12.5px;
  line-height: 1.6;
}

.pf-secret-code {
  overflow-wrap: anywhere;
  white-space: pre-wrap;
  user-select: all;
}

.token-create-card {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.token-create-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 148px auto;
  gap: 12px;
  align-items: end;
}

.table-wrap {
  border: 1px solid var(--line);
  overflow-x: auto;
}

.data-table {
  width: 100%;
  border-collapse: collapse;
  background: var(--bg);
}

.data-table th,
.data-table td {
  padding: 11px 14px;
  border-bottom: 1px solid var(--line);
  text-align: left;
  font-size: 12.5px;
}

.data-table th {
  background: var(--bg-subtle);
  color: var(--ink-2);
  font-size: 11.5px;
  font-weight: 600;
}

.data-table tr:last-child td {
  border-bottom: 0;
}

.adm-cards {
  display: none;
}

.mcp-snippet-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.mcp-tools-list {
  list-style: none;
  padding: 0;
  margin: 0;
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}

.mcp-tools-list li {
  padding: 8px 10px;
  border: 1px solid var(--line);
  background: var(--bg-subtle);
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12px;
  color: var(--ink-2);
}

@media (max-width: 960px) {
  .profile-split {
    grid-template-columns: 1fr;
  }

  .profile-side {
    flex-direction: row;
    overflow-x: auto;
    padding: 0 var(--edge);
    border-bottom: 1px solid var(--line);
    gap: 0;
  }

  .side-btn {
    flex: 1 0 auto;
    width: auto;
    justify-content: center;
    padding: 0 12px;
    border-bottom: 2px solid transparent;
    white-space: nowrap;
  }

  .side-btn.on {
    background: transparent;
    border-bottom-color: var(--accent);
  }

  .profile-pane {
    border-left: 0;
    padding: 20px var(--edge) 64px;
    max-width: none;
  }
}

@media (max-width: 860px) {
  .adm-table {
    display: none;
  }

  .adm-cards {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .adm-card {
    border: 1px solid var(--line);
    background: var(--bg);
    padding: 12px 14px;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .adm-card-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  .adm-card-meta {
    display: flex;
    flex-direction: column;
    gap: 3px;
    font-size: 12px;
    color: var(--ink-2);
  }

  .adm-card-acts {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
    padding-top: 4px;
  }
}

@media (max-width: 760px) {
  .pf-form-grid,
  .token-create-grid,
  .mcp-tools-list {
    grid-template-columns: 1fr;
  }
}
</style>
