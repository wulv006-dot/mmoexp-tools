<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { loginAdmin, restoreAdminSession } from '@/api/adminAuth'

const router = useRouter()
const route = useRoute()
const username = ref('')
const password = ref('')
const busy = ref(true)
const errorMessage = ref('')
const showPassword = ref(false)
const usernameInput = ref<HTMLInputElement>()
const originalTitle = document.title
const expiredNotice = computed(() => route.query.reason === 'expired')
const credentialsChangedNotice = computed(() => route.query.reason === 'credentials-changed')

async function submitLogin() {
  errorMessage.value = ''
  if (!username.value || !password.value) {
    errorMessage.value = '请输入管理员账号和密码。'
    return
  }
  busy.value = true
  try {
    await loginAdmin(username.value, password.value)
    password.value = ''
    await router.replace('/tools-hub/admin')
  }
  catch (error: unknown) {
    const code = (error as { response?: { data?: { code?: number } } }).response?.data?.code
    if (code === 40110) errorMessage.value = '账号或密码错误。'
    else if (code === 40010) errorMessage.value = '账号或密码格式不正确。'
    else if (code === 50010) errorMessage.value = '登录服务暂不可用，请稍后重试。'
    else errorMessage.value = '无法连接路由服务，请稍后重试。'
    password.value = ''
    await nextTick()
    usernameInput.value?.focus()
  }
  finally {
    busy.value = false
  }
}

onMounted(async () => {
  document.title = '登录路由管理中心 - MMOEXP'
  const session = await restoreAdminSession()
  if (session) {
    await router.replace('/tools-hub/admin')
    return
  }
  busy.value = false
  await nextTick()
  usernameInput.value?.focus()
})

onUnmounted(() => {
  document.title = originalTitle
})
</script>

<template>
  <main class="login-page">
    <section class="login-card" :aria-busy="busy">
      <span class="eyebrow">GVA 工具路由中转站</span>
      <h1>登录路由管理中心</h1>
      <p class="intro">
        使用管理员账号和密码登录。登录状态只保存在安全 Cookie 中，不会保存到浏览器脚本存储。
      </p>
      <p v-if="expiredNotice" class="expired-notice" role="status">
        管理会话已过期，请重新登录。
      </p>
      <p v-if="credentialsChangedNotice" class="changed-notice" role="status">
        账号密码已修改，请使用新账号密码重新登录。
      </p>
      <form @submit.prevent="submitLogin">
        <label>管理员账号
          <input ref="usernameInput" v-model="username" autocomplete="username" maxlength="64" placeholder="请输入管理员账号">
        </label>
        <label>管理员密码
          <span class="password-field">
            <input v-model="password" :type="showPassword ? 'text' : 'password'" autocomplete="current-password" maxlength="72" placeholder="请输入管理员密码">
            <button type="button" class="show-password" :aria-pressed="showPassword" @click="showPassword = !showPassword">
              {{ showPassword ? '隐藏' : '显示' }}
            </button>
          </span>
        </label>
        <p v-if="errorMessage" class="error" role="alert">
          {{ errorMessage }}
        </p>
        <button class="submit" type="submit" :disabled="busy">
          {{ busy ? '正在验证…' : '登录' }}
        </button>
      </form>
      <p class="security-note">
        连续 30 分钟无操作会自动过期，单次登录最长 8 小时。
      </p>
    </section>
  </main>
</template>

<style scoped>
.login-page{min-height:100dvh;padding:28px 18px;background:radial-gradient(circle at 50% 0,#172235 0,#0c111c 48%);color:#e7ecf5}.login-card{width:min(440px,100%);margin:8vh auto 0;padding:32px;border:1px solid #ffffff17;border-radius:16px;background:#0f1624;box-shadow:0 28px 80px #0008}.eyebrow{color:#d6a65a;font-size:11px;font-weight:700;letter-spacing:.16em}.login-card h1{margin:10px 0 8px;font-size:30px}.intro,.security-note{color:#8d98ac;line-height:1.7}.expired-notice{padding:11px 12px;border:1px solid #d6a65a55;border-radius:8px;color:#f3c875;background:#d6a65a12}.login-card form{display:grid;gap:16px;margin-top:24px}.login-card label{display:grid;gap:7px;color:#aeb7c8;font-size:13px}.login-card input{width:100%;min-height:48px;padding:12px;border:1px solid #ffffff20;border-radius:8px;background:#090e18;color:#edf2f7;font:inherit;font-size:16px}.password-field{position:relative;display:block}.password-field input{padding-right:70px}.show-password{position:absolute;top:5px;right:5px;min-height:38px;padding:0 12px;border:0;border-radius:6px;background:#273244;color:#e7ecf5;cursor:pointer}.submit{min-height:48px;border:0;border-radius:8px;background:#d6a65a;color:#171109;font-weight:700;cursor:pointer}.submit:disabled{opacity:.55;cursor:not-allowed}.error{margin:0;color:#f87171}.security-note{margin:20px 0 0;font-size:12px}.login-card input:focus-visible,.login-card button:focus-visible{outline:2px solid #c7f57b;outline-offset:2px}@media(max-width:520px){.login-page{padding:16px}.login-card{margin:12px auto 0;padding:24px 18px}.login-card h1{font-size:26px}}@media(prefers-reduced-motion:reduce){*{scroll-behavior:auto!important;transition:none!important}}
.changed-notice{padding:11px 12px;border:1px solid #84cc1655;border-radius:8px;color:#c7f57b;background:#84cc1612}
</style>
