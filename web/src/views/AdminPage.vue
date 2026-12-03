<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, reactive, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import {
  fetchManifest, removeContext, removeTool, saveContext, saveTool,
  type AdminTool, type RouteManifest,
} from '@/api/tools'
import { changeAdminCredentials, logoutAdmin, restoreAdminSession } from '@/api/adminAuth'
import { adminSessionInfo, adminSessionStatus, clearAdminSession } from '@/auth/adminSession'
import { buildToolPath, buildToolsHubPath, type ToolKind } from '@/config/tools'

const router = useRouter()
const manifest = ref<RouteManifest>()
const busy = ref(false)
const ready = ref(false)
const message = ref('正在验证管理会话。')
const isError = ref(false)
const activeContextKey = ref('')
const activeToolKey = ref('')
const credentialsOpen = ref(false)
const credentialsBusy = ref(false)
const credentialsError = ref('')
const contextKeyInput = ref<HTMLInputElement>()
const currentPasswordInput = ref<HTMLInputElement>()
const credentialDialog = ref<HTMLElement>()
let dialogOpener: HTMLElement | null = null
let expiryTimer: ReturnType<typeof setTimeout> | undefined
const originalTitle = document.title

const contextForm = reactive({ contextKey: '', label: '', shortLabel: '' })
const credentialForm = reactive({
  newUsername: '', currentPassword: '', newPassword: '', newPasswordConfirm: '',
})
const toolForm = reactive<AdminTool & { contextKey: string }>({
  contextKey: '', slug: '', path: '', name: '', description: '', icon: 'grid', kind: 'comingSoon',
  target: '', upstreamKey: '', proxyPath: '', pathRewriteEnabled: true, pageTitle: '', pageMessage: '',
  buttonLabel: '', autoRedirectSeconds: 0, staticIndex: '',
})

const managedRouteKinds: ToolKind[] = ['proxy', 'comingSoon', 'static']
const legacyRouteKinds: ToolKind[] = ['page', 'external']
const routeKindLabels: Record<ToolKind, string> = {
  page: '历史中转页',
  external: '历史外部跳转',
  proxy: '已上线',
  comingSoon: '即将开放',
  static: '本地静态活动页',
}
const iconOptions = [
  { value: 'aigear', label: 'AI 装备' },
  { value: 'sword', label: '战斗数据' },
  { value: 'hammer', label: '制作工具' },
  { value: 'exchange', label: '货币兑换' },
  { value: 'tree', label: '技能树' },
  { value: 'filter', label: '筛选器' },
  { value: 'pin', label: '地图定位' },
  { value: 'book', label: '图鉴' },
  { value: 'grid', label: '通用网格' },
]
const errorMessages: Record<number, string> = {
  40001: '游戏空间参数不合法。',
  40002: '路由参数不合法。',
  40003: '配置校验失败，请检查填写内容。',
  40111: '管理会话已失效，请重新登录。',
  40310: '请求安全校验失败，请刷新页面后重试。',
  40401: '未找到指定的游戏空间或路由。',
  40901: '路由配置冲突，请检查重复标识。',
  50001: '路由配置服务暂不可用。',
  50301: '管理接口当前未启用。',
}

const contexts = computed(() => manifest.value?.contexts || [])
const isEditingContext = computed(() => Boolean(
  activeContextKey.value && contexts.value.some(item => item.contextKey === activeContextKey.value),
))
const isEditingTool = computed(() => Boolean(activeToolKey.value))
const legacyToolKind = computed(() => legacyRouteKinds.includes(toolForm.kind))
const knownToolIcon = computed(() => iconOptions.some(option => option.value === toolForm.icon))
const routePreview = computed(() => toolForm.slug
  ? buildToolPath(toolForm.slug, toolForm.path)
  : '')
const sessionExpiresAt = computed(() => {
  const value = adminSessionInfo.value?.expiresAt
  if (!value) return '—'
  return new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit' }).format(new Date(value))
})

function report(text: string, error = false) {
  message.value = text
  isError.value = error
}

async function refreshManifest() {
  manifest.value = await fetchManifest()
}

async function run(action: () => Promise<void>, success: string): Promise<boolean> {
  busy.value = true
  try {
    await action()
    await refreshManifest()
    report(success)
    return true
  }
  catch (error: unknown) {
    const code = (error as { response?: { data?: { code?: number } } }).response?.data?.code
    if (code === 40111 || adminSessionStatus.value === 'expired') {
      manifest.value = undefined
      clearAdminSession(true)
      await router.replace({ path: '/tools-hub/admin/login', query: { reason: 'expired' } })
      return false
    }
    report((code && errorMessages[code]) || '操作失败，请检查填写内容或稍后重试。', true)
    return false
  }
  finally {
    busy.value = false
  }
}

async function submitContext() {
  activeContextKey.value = contextForm.contextKey
  activeToolKey.value = ''
  await run(
    () => saveContext(contextForm),
    `游戏空间 ${contextForm.contextKey} 已保存。`,
  )
}

async function startNewContext() {
  activeContextKey.value = ''
  activeToolKey.value = ''
  Object.assign(contextForm, { contextKey: '', label: '', shortLabel: '' })
  resetToolDraft()
  report('请填写新游戏信息。')
  await nextTick()
  contextKeyInput.value?.focus()
}

async function deleteSelectedContext() {
  if (!window.confirm(`确定删除游戏空间 ${contextForm.contextKey} 及其全部路由吗？`)) return
  const deleted = await run(
    () => removeContext(contextForm.contextKey),
    `游戏空间 ${contextForm.contextKey} 已删除。`,
  )
  if (deleted) {
    activeContextKey.value = ''
    activeToolKey.value = ''
    Object.assign(contextForm, { contextKey: '', label: '', shortLabel: '' })
    resetToolDraft()
  }
}

async function submitTool() {
  const payload: AdminTool = {
    slug: toolForm.slug,
    path: toolForm.path || undefined,
    name: toolForm.name,
    description: toolForm.description,
    icon: toolForm.icon,
    kind: toolForm.kind,
  }
  if (toolForm.kind === 'page') {
    payload.target = toolForm.target || undefined
    payload.pageTitle = toolForm.pageTitle || undefined
    payload.pageMessage = toolForm.pageMessage || undefined
    payload.buttonLabel = toolForm.buttonLabel || undefined
    payload.autoRedirectSeconds = Number(toolForm.autoRedirectSeconds) || undefined
  }
  else if (toolForm.kind === 'external') {
    payload.target = toolForm.target || undefined
  }
  else if (toolForm.kind === 'proxy') {
    payload.target = toolForm.target || undefined
    payload.upstreamKey = toolForm.upstreamKey || undefined
    payload.proxyPath = toolForm.proxyPath || undefined
    if (!toolForm.upstreamKey) payload.pathRewriteEnabled = toolForm.pathRewriteEnabled !== false
  }
  else if (toolForm.kind === 'static') {
    payload.staticIndex = toolForm.staticIndex || undefined
  }
  const saved = await run(
    () => saveTool(toolForm.contextKey, payload),
    `路由 ${routePreview.value} 已保存。`,
  )
  if (saved) {
    activeContextKey.value = toolForm.contextKey
    activeToolKey.value = `${toolForm.contextKey}/${toolForm.slug}`
  }
}

async function deleteSelectedTool() {
  const toolPath = buildToolPath(toolForm.slug, toolForm.path)
  if (!window.confirm(`确定删除路由 ${toolPath} 吗？`)) return
  const deleted = await run(
    () => removeTool(toolForm.contextKey, toolForm.slug),
    `路由 ${toolPath} 已删除。`,
  )
  if (deleted) {
    activeToolKey.value = ''
    resetToolDraft(activeContextKey.value)
  }
}

function resetToolDraft(contextKey = '') {
  Object.assign(toolForm, {
    contextKey, slug: '', path: '', name: '', description: '', icon: 'grid', kind: 'comingSoon',
    target: '', upstreamKey: '', proxyPath: '', pathRewriteEnabled: true, pageTitle: '', pageMessage: '',
    buttonLabel: '', autoRedirectSeconds: 0, staticIndex: '',
  })
}

function editContext(contextKey: string) {
  const context = contexts.value.find((item) => item.contextKey === contextKey)
  if (!context) return
  Object.assign(contextForm, {
    contextKey: context.contextKey, label: context.label, shortLabel: context.shortLabel,
  })
  activeContextKey.value = context.contextKey
  activeToolKey.value = ''
  resetToolDraft(context.contextKey)
}

function editTool(contextKey: string, slug: string) {
  const tool = contexts.value.find((item) => item.contextKey === contextKey)?.tools.find((item) => item.slug === slug)
  const context = contexts.value.find((item) => item.contextKey === contextKey)
  if (!tool || !context) return
  activeContextKey.value = contextKey
  activeToolKey.value = `${contextKey}/${slug}`
  Object.assign(contextForm, {
    contextKey: context.contextKey, label: context.label, shortLabel: context.shortLabel,
  })
  Object.assign(toolForm, {
    contextKey, slug: tool.slug, path: tool.path || '', name: tool.name, description: tool.description,
    icon: tool.icon, kind: tool.kind, target: tool.target || '', upstreamKey: tool.upstreamKey || '',
    proxyPath: tool.proxyPath || '', pageTitle: tool.pageTitle || '', pageMessage: tool.pageMessage || '',
    pathRewriteEnabled: tool.pathRewriteEnabled ?? (tool.kind === 'proxy' ? Boolean(tool.target) : true),
    buttonLabel: tool.buttonLabel || '', autoRedirectSeconds: tool.autoRedirectSeconds || 0,
    staticIndex: tool.staticIndex || '',
  })
}

async function signOut() {
  busy.value = true
  try {
    await logoutAdmin()
  }
  catch {
    clearAdminSession(false)
  }
  finally {
    manifest.value = undefined
    busy.value = false
    await router.replace('/tools-hub/admin/login')
  }
}

async function openCredentialDialog() {
	dialogOpener = document.activeElement instanceof HTMLElement ? document.activeElement : null
  credentialForm.newUsername = adminSessionInfo.value?.username || ''
  credentialForm.currentPassword = ''
  credentialForm.newPassword = ''
  credentialForm.newPasswordConfirm = ''
  credentialsError.value = ''
  credentialsOpen.value = true
  await nextTick()
  currentPasswordInput.value?.focus()
}

function closeCredentialDialog() {
  if (credentialsBusy.value) return
  credentialsOpen.value = false
  credentialForm.currentPassword = ''
  credentialForm.newPassword = ''
  credentialForm.newPasswordConfirm = ''
  credentialsError.value = ''
	void nextTick(() => dialogOpener?.focus())
}

function handleCredentialDialogKeydown(event: KeyboardEvent) {
	if (event.key === 'Escape') {
		event.preventDefault()
		closeCredentialDialog()
		return
	}
	if (event.key !== 'Tab' || !credentialDialog.value) return
	const focusable = [...credentialDialog.value.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [href], [tabindex]:not([tabindex="-1"])')]
	if (!focusable.length) return
	const first = focusable[0]
	const last = focusable[focusable.length - 1]
	if (event.shiftKey && document.activeElement === first) {
		event.preventDefault()
		last.focus()
	}
	else if (!event.shiftKey && document.activeElement === last) {
		event.preventDefault()
		first.focus()
	}
}

function scheduleSessionExpiry(expiresAt?: string) {
	if (expiryTimer) clearTimeout(expiryTimer)
	if (!expiresAt) return
	const delay = new Date(expiresAt).getTime() - Date.now()
	if (!Number.isFinite(delay)) return
	expiryTimer = setTimeout(async () => {
		manifest.value = undefined
		clearAdminSession(true)
		await router.replace({ path: '/tools-hub/admin/login', query: { reason: 'expired' } })
	}, Math.max(0, Math.min(delay, 2_147_483_647)))
}

watch(() => adminSessionInfo.value?.expiresAt, scheduleSessionExpiry)

async function submitCredentialChange() {
  credentialsError.value = ''
  const encoder = new TextEncoder()
  const usernameBytes = encoder.encode(credentialForm.newUsername).length
  const passwordBytes = encoder.encode(credentialForm.newPassword).length
  if (!credentialForm.newUsername || credentialForm.newUsername.trim() !== credentialForm.newUsername || usernameBytes > 64) {
    credentialsError.value = '新账号不能为空、不能包含首尾空格，且最多 64 字节。'
    return
  }
  if (!credentialForm.currentPassword) {
    credentialsError.value = '请输入当前密码。'
    return
  }
  if (passwordBytes < 12 || passwordBytes > 72) {
    credentialsError.value = '新密码长度必须为 12–72 个 UTF-8 字节。'
    return
  }
  if (credentialForm.newPassword !== credentialForm.newPasswordConfirm) {
    credentialsError.value = '两次输入的新密码不一致。'
    return
  }
  credentialsBusy.value = true
  try {
    await changeAdminCredentials({ ...credentialForm })
    credentialsOpen.value = false
    manifest.value = undefined
    clearAdminSession(false)
    await router.replace({ path: '/tools-hub/admin/login', query: { reason: 'credentials-changed' } })
  }
  catch (error: unknown) {
	const response = (error as { response?: { status?: number, data?: { code?: number } } }).response
	const code = response?.data?.code
	if (code === 40111 || (response?.status === 401 && code !== 40112)) {
		credentialsOpen.value = false
		manifest.value = undefined
		clearAdminSession(true)
		await router.replace({ path: '/tools-hub/admin/login', query: { reason: 'expired' } })
		return
	}
    const credentialErrors: Record<number, string> = {
      40011: '账号或密码格式不正确，请检查后重试。',
      40112: '当前密码不正确。',
      40910: '新账号密码不能与当前账号密码完全相同。',
      40911: '账号密码已被其他会话修改，请重新登录。',
      50011: '账号密码保存失败，请稍后重试。',
    }
    credentialsError.value = (code && credentialErrors[code]) || '修改失败，请稍后重试。'
    credentialForm.currentPassword = ''
    credentialForm.newPassword = ''
    credentialForm.newPasswordConfirm = ''
    await nextTick()
    currentPasswordInput.value?.focus()
  }
  finally {
    credentialsBusy.value = false
  }
}

onMounted(async () => {
  document.title = '路由管理中心 - MMOEXP'
  const session = await restoreAdminSession()
  if (!session) {
    await router.replace('/tools-hub/admin/login')
    return
  }
  try {
	scheduleSessionExpiry(session.expiresAt)
    await refreshManifest()
    ready.value = true
    report('路由清单已加载。')
  }
  catch {
    clearAdminSession(true)
    await router.replace({ path: '/tools-hub/admin/login', query: { reason: 'expired' } })
  }
})
onUnmounted(() => {
	if (expiryTimer) clearTimeout(expiryTimer)
  document.title = originalTitle
})
</script>

<template>
  <main v-if="ready" class="admin-page">
    <header>
      <div>
        <span class="eyebrow">GVA 工具路由中转站</span>
        <h1>路由管理中心</h1>
        <p>管理游戏分组、工具路径和上线状态，无需重新构建前端。</p>
      </div>
      <div class="header-actions">
        <a :href="buildToolsHubPath()">打开工具中心</a>
        <button class="secondary" :disabled="busy" type="button" @click="openCredentialDialog">
          修改账号密码
        </button>
        <button class="secondary" :disabled="busy" type="button" @click="signOut">
          退出登录
        </button>
      </div>
    </header>

    <section class="session-bar">
      <div><span>当前账号</span><strong>{{ adminSessionInfo?.username }}</strong></div>
      <div><span>无操作过期时间</span><strong>{{ sessionExpiresAt }}</strong></div>
      <span :class="{ error: isError }" :role="isError ? 'alert' : undefined" aria-live="polite">{{ message }}</span>
    </section>

    <div class="workspace">
      <aside aria-labelledby="route-list-title">
        <div class="aside-title">
          <h2 id="route-list-title">
            当前路由清单
          </h2>
          <button class="aside-add" type="button" @click="startNewContext">
            添加游戏
          </button>
        </div>
        <div v-if="!contexts.length" class="empty">
          当前没有可管理的路由。
        </div>
        <section v-for="context in contexts" :key="context.contextKey" class="context-group">
          <button
            class="context-button"
            :class="{ selected: activeContextKey === context.contextKey && !activeToolKey, 'context-active': activeContextKey === context.contextKey }"
            :aria-current="activeContextKey === context.contextKey && !activeToolKey ? 'true' : undefined"
            @click="editContext(context.contextKey)"
          >
            <strong>{{ context.label }}</strong>
          </button>
          <button
            v-for="tool in context.tools"
            :key="tool.slug"
            class="tool-button"
            :class="{ selected: activeToolKey === `${context.contextKey}/${tool.slug}` }"
            :aria-current="activeToolKey === `${context.contextKey}/${tool.slug}` ? 'true' : undefined"
            @click="editTool(context.contextKey, tool.slug)"
          >
            <span>{{ tool.name }}</span>
            <em>{{ routeKindLabels[tool.kind] }}</em>
          </button>
        </section>
      </aside>

      <div class="forms">
        <form @submit.prevent="submitContext">
          <div class="form-heading">
            <span>01</span><div><h2>游戏空间（Context）</h2><p>新建游戏命名空间或编辑展示名称。</p></div>
          </div>
          <div class="fields three">
            <label>游戏标识<input ref="contextKeyInput" v-model.trim="contextForm.contextKey" :readonly="isEditingContext" required placeholder="Poe-2"></label>
            <label>展示名称<input v-model.trim="contextForm.label" required placeholder="Path of Exile 2"></label>
            <label>简称<input v-model.trim="contextForm.shortLabel" required placeholder="POE 2"></label>
          </div>
          <div class="actions">
            <button :disabled="busy" type="submit">
              保存游戏空间
            </button>
            <button class="danger" :disabled="busy || !contextForm.contextKey" type="button" @click="deleteSelectedContext">
              删除
            </button>
          </div>
        </form>

        <form @submit.prevent="submitTool">
          <div class="form-heading">
            <span>02</span><div><h2>工具路由</h2><p>设置工具在主站的访问路径、展示内容和上线状态。</p></div>
          </div>
          <div class="fields three">
            <label>所属游戏
              <select v-model="toolForm.contextKey" :disabled="isEditingTool" required>
                <option disabled value="">请选择游戏</option>
                <option v-for="context in contexts" :key="context.contextKey" :value="context.contextKey">{{ context.label }}</option>
              </select>
            </label>
            <label>内部标识（Slug）<input v-model.trim="toolForm.slug" :readonly="isEditingTool" required placeholder="gearing-exp"></label>
            <label>上线状态
              <select v-model="toolForm.kind">
                <option v-if="legacyToolKind" :value="toolForm.kind">{{ routeKindLabels[toolForm.kind] }}（兼容）</option>
                <option v-for="kind in managedRouteKinds" :key="kind" :value="kind">{{ routeKindLabels[kind] }}</option>
              </select>
            </label>
          </div>
          <label>主站访问路径
            <input v-model.trim="toolForm.path" required placeholder="/tools/poe2/gearing" pattern="/tools/[A-Za-z0-9][A-Za-z0-9._~-]{0,127}(?:/[A-Za-z0-9][A-Za-z0-9._~-]{0,127})*">
          </label>
          <div v-if="routePreview" class="route-preview">
            <span>主站路径预览</span><code>{{ routePreview }}</code>
          </div>
          <div class="fields two">
            <label>名称<input v-model.trim="toolForm.name" required></label>
            <label>图标
              <select v-model="toolForm.icon" required>
                <option v-if="toolForm.icon && !knownToolIcon" :value="toolForm.icon">{{ toolForm.icon }}（兼容）</option>
                <option v-for="option in iconOptions" :key="option.value" :value="option.value">{{ option.label }}</option>
              </select>
            </label>
          </div>
          <label>描述<textarea v-model.trim="toolForm.description" rows="2" required /></label>
          <label v-if="toolForm.kind === 'page' || toolForm.kind === 'external'">历史目标地址
            <input v-model.trim="toolForm.target" :required="toolForm.kind === 'external'" placeholder="https://example.com/tool">
          </label>
          <label v-if="toolForm.kind === 'proxy' && !toolForm.upstreamKey">目标网址
            <input v-model.trim="toolForm.target" required placeholder="https://example.com/tool">
          </label>
          <label v-if="toolForm.kind === 'proxy' && !toolForm.upstreamKey">通用路径替换
            <select v-model="toolForm.pathRewriteEnabled">
              <option :value="true">开启（默认）</option>
              <option :value="false">关闭（目标应用已适配主站路径）</option>
            </select>
          </label>
          <p v-if="toolForm.kind === 'proxy' && !toolForm.upstreamKey" class="compatibility-notice">
            开启后，中转会替换 HTML、CSS、JavaScript 和 SVG 中的资源及接口路径。仅当目标应用已原生支持当前主站 Base Path 时关闭；请求转发、安全策略、SEO 和同源重定向不受此开关影响。
          </p>
          <p v-if="toolForm.kind === 'proxy' && toolForm.upstreamKey" class="compatibility-notice">
            该路由正在使用历史命名上游“{{ toolForm.upstreamKey }}”。本页保存时会原样保留；如需迁移，请由运维核对并调整配置。
          </p>
          <p v-if="toolForm.kind === 'static'" class="compatibility-notice">
            本地静态活动页直接将服务器静态目录挂载到该主站路径，不访问外网上游。文件按约定放在静态根目录下以 Slug 命名的子目录中（例如静态根目录为 /app/static、Slug 为 fc27 时对应 /app/static/fc27）。缺省首页为 index.html，可在下方覆盖；发布时由运维随版本一并更新静态资源。
          </p>
          <label v-if="toolForm.kind === 'static'">首页文件名（可留空，默认 index.html）
            <input v-model.trim="toolForm.staticIndex" placeholder="index.html">
          </label>
          <div class="actions">
            <button :disabled="busy" type="submit">
              保存路由
            </button>
            <button class="danger" :disabled="busy || !toolForm.contextKey || !toolForm.slug" type="button" @click="deleteSelectedTool">
              删除
            </button>
          </div>
        </form>
      </div>
    </div>

    <div v-if="credentialsOpen" class="dialog-backdrop" @mousedown.self="closeCredentialDialog">
      <section ref="credentialDialog" class="credential-dialog" role="dialog" aria-modal="true" aria-labelledby="credential-dialog-title" @keydown="handleCredentialDialogKeydown">
        <div class="dialog-heading">
          <div>
            <span class="eyebrow">账号安全</span>
            <h2 id="credential-dialog-title">
              修改账号密码
            </h2>
          </div>
          <button class="dialog-close" :disabled="credentialsBusy" type="button" aria-label="关闭" @click="closeCredentialDialog">
            ×
          </button>
        </div>
        <p class="credential-notice">
          修改成功后，所有已登录的管理会话都会立即失效，需要使用新账号密码重新登录。
        </p>
        <form class="credential-form" :aria-busy="credentialsBusy" @submit.prevent="submitCredentialChange">
          <label>新管理员账号
            <input v-model="credentialForm.newUsername" required autocomplete="username" maxlength="64">
          </label>
          <label>当前密码
            <input ref="currentPasswordInput" v-model="credentialForm.currentPassword" required type="password" autocomplete="current-password" maxlength="72">
          </label>
          <div class="fields two">
            <label>新密码
              <input v-model="credentialForm.newPassword" required type="password" autocomplete="new-password" maxlength="72">
            </label>
            <label>确认新密码
              <input v-model="credentialForm.newPasswordConfirm" required type="password" autocomplete="new-password" maxlength="72">
            </label>
          </div>
          <p class="password-rule">
            新密码长度为 12–72 个 UTF-8 字节。
          </p>
          <p v-if="credentialsError" class="credential-error" role="alert">
            {{ credentialsError }}
          </p>
          <div class="actions dialog-actions">
            <button :disabled="credentialsBusy" type="submit">
              {{ credentialsBusy ? '正在保存…' : '保存并重新登录' }}
            </button>
            <button class="secondary" :disabled="credentialsBusy" type="button" @click="closeCredentialDialog">
              取消
            </button>
          </div>
        </form>
      </section>
    </div>
  </main>
</template>

<style scoped>
.admin-page{min-height:100vh;padding:38px;background:#0c111c;color:#e7ecf5}header{display:flex;align-items:flex-end;justify-content:space-between;max-width:1440px;margin:auto auto 26px}header h1{margin:6px 0;font-size:36px}header p{margin:0;color:#8d98ac}.eyebrow{color:#d6a65a;font-size:11px;font-weight:700;letter-spacing:.16em}header a{color:#d6a65a;text-decoration:none}.header-actions{display:flex;align-items:center;gap:12px}.session-bar{max-width:1440px;margin:auto auto 18px;padding:16px;display:grid;grid-template-columns:180px 210px 1fr;align-items:center;gap:12px;border:1px solid #ffffff12;border-radius:12px;background:#0f1624}.session-bar>div{display:grid;gap:3px}.session-bar>div span{color:#7f8a9e;font-size:10px}.session-bar>div strong{font-size:13px}.session-bar>span{color:#84cc16;font-size:13px}.session-bar>span.error{color:#f87171}.workspace{max-width:1440px;margin:auto;display:grid;grid-template-columns:300px 1fr;gap:18px}aside,form{border:1px solid #ffffff12;border-radius:14px;background:#0f1624}aside{padding:18px}.aside-title{display:flex;justify-content:space-between;align-items:center;gap:12px}.aside-title h2{font-size:17px}.aside-add{flex:none;padding:8px 10px;background:#273244;color:#dbe3ef;font-size:12px}.context-group{margin-top:14px;padding-top:14px;border-top:1px solid #ffffff12}.context-button,.tool-button{width:100%;border:0;text-align:left;color:inherit;background:transparent;cursor:pointer}.context-button{padding:10px;border-radius:8px;background:#d6a65a10}.context-button strong{display:block}.tool-button{display:flex;justify-content:space-between;padding:9px 10px;color:#aeb7c8}.tool-button:hover{color:#fff}.tool-button em{color:#d6a65a;font-size:10px;font-style:normal}.empty{padding:30px 10px;color:#758096;text-align:center}.forms{display:grid;gap:18px}form{padding:24px}.form-heading{display:flex;gap:14px;align-items:flex-start;margin-bottom:20px}.form-heading>span{color:#d6a65a;font-weight:700}.form-heading h2{margin:0}.form-heading p{margin:4px 0;color:#7f8a9e}.fields{display:grid;gap:14px;margin-bottom:14px}.fields.three{grid-template-columns:repeat(3,1fr)}.fields.two{grid-template-columns:repeat(2,1fr)}label{display:grid;gap:7px;color:#aeb7c8;font-size:12px}input,select,textarea{width:100%;padding:11px 12px;border:1px solid #ffffff18;border-radius:8px;background:#090e18;color:#edf2f7;font:inherit}input[readonly],select:disabled{cursor:not-allowed;color:#8d98ac;background:#111827}textarea{resize:vertical}button{padding:11px 16px;border:0;border-radius:8px;background:#d6a65a;color:#171109;font-weight:700;cursor:pointer}button:disabled{opacity:.5;cursor:not-allowed}.secondary{background:#273244;color:#dbe3ef}.actions{display:flex;gap:10px;margin-top:18px}.danger{background:#3a1a20;color:#fca5a5}.route-preview{display:grid;gap:7px;margin:-2px 0 14px;color:#aeb7c8;font-size:12px}.route-preview code{padding:10px;border:1px solid #d6a65a33;border-radius:8px;color:#d6a65a;background:#d6a65a0b}.compatibility-notice{margin:14px 0 0;padding:12px;border:1px solid #d6a65a44;border-radius:8px;color:#f3c875;background:#d6a65a0d;font-size:12px;line-height:1.7}@media(max-width:900px){.workspace{grid-template-columns:1fr}.session-bar{grid-template-columns:1fr}.fields.three,.fields.two{grid-template-columns:1fr}header{align-items:flex-start;flex-direction:column;gap:14px}.admin-page{padding:22px}}
.context-button,.tool-button{position:relative;border:1px solid transparent;transition:color .18s ease,border-color .18s ease,background .18s ease,box-shadow .18s ease,transform .18s ease}.context-button{min-height:54px;padding:12px 14px}.context-button strong{display:flex;align-items:center;justify-content:space-between;gap:8px}.context-button.context-active{border-color:#d6a65a66;background:linear-gradient(110deg,#d6a65a1b,#111827 74%);box-shadow:inset 3px 0 #d6a65a88}.context-button.selected{transform:translateX(3px);border-color:#e5b45d;background:linear-gradient(110deg,#d6a65a32,#182131 76%);box-shadow:inset 4px 0 #e5b45d,0 10px 28px #0006}.tool-button{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:10px;min-height:44px;margin-top:5px;padding:9px 10px 9px 14px;border-radius:8px;background:#090f1a;font-weight:500}.tool-button>span{display:flex;min-width:0;align-items:center;gap:7px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.tool-button em{padding:3px 7px;border:1px solid #d6a65a30;border-radius:999px;background:#d6a65a0e;font-weight:600;white-space:nowrap}.tool-button:hover{border-color:#ffffff24;background:#151e2d}.tool-button.selected{transform:translateX(3px);border-color:#84cc1688;color:#fff;background:linear-gradient(100deg,#84cc1629,#142019 78%);box-shadow:inset 4px 0 #84cc16,0 10px 26px #0006}.tool-button.selected em{border-color:#84cc1688;color:#c7f57b;background:#84cc161c}.aside-add:focus-visible,.context-button:focus-visible,.tool-button:focus-visible{outline:2px solid #c7f57b;outline-offset:2px}@media(max-width:900px){aside{max-height:min(480px,46vh);overflow-y:auto;overscroll-behavior:contain;scrollbar-color:#d6a65a55 #0b111d}}@media(max-width:620px){.admin-page{padding:14px}aside{max-height:44vh;padding:14px}.aside-title{align-items:flex-start}.tool-button{min-height:48px}.tool-button em{max-width:92px;overflow:hidden;text-overflow:ellipsis}}
.dialog-backdrop{position:fixed;z-index:1000;inset:0;display:grid;place-items:center;padding:32px;overflow-y:auto;background:#030712cc;backdrop-filter:blur(7px)}.credential-dialog{width:min(720px,100%);max-height:calc(100vh - 64px);overflow-y:auto;padding:26px;border:1px solid #ffffff1f;border-radius:16px;background:#0f1624;box-shadow:0 32px 100px #000b}.dialog-heading{display:flex;align-items:flex-start;justify-content:space-between;gap:24px}.dialog-heading h2{margin:6px 0 0;font-size:26px}.dialog-close{width:38px;height:38px;padding:0;border:1px solid #ffffff1c;background:#202b3d;color:#dbe3ef;font-size:24px;line-height:1}.credential-notice{margin:18px 0;padding:12px;border:1px solid #d6a65a44;border-radius:8px;color:#f3c875;background:#d6a65a0d;line-height:1.7}.credential-form{padding:0;border:0;background:transparent}.credential-form>.fields{margin:14px 0}.password-rule{margin:0;color:#7f8a9e;font-size:12px}.credential-error{margin:14px 0 0;color:#f87171}.dialog-actions{justify-content:flex-end}.credential-dialog input:focus-visible,.credential-dialog button:focus-visible,.header-actions button:focus-visible{outline:2px solid #c7f57b;outline-offset:2px}@media(max-width:620px){.dialog-backdrop{padding:12px}.credential-dialog{max-height:calc(100vh - 24px);padding:18px}}
</style>
