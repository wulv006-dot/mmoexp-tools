<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { fetchToolContexts } from '@/api/tools'
import type { ToolContext, ToolMapping } from '@/config/tools'
import ComingSoon from './components/ComingSoon.vue'
import RouteReserved from './components/RouteReserved.vue'

const route = useRoute()
const context = ref<ToolContext>()
const tool = ref<ToolMapping>()
const loading = ref(true)
const error = ref('')
const requestedPath = computed(() => route.path.replace(/\/$/, ''))

async function loadRoute() {
  loading.value = true
  error.value = ''
  try {
    const contexts = await fetchToolContexts()
	context.value = contexts.find(item => item.tools.some(tool => tool.path.toLowerCase() === requestedPath.value.toLowerCase()))
	tool.value = context.value?.tools.find(item => item.path.toLowerCase() === requestedPath.value.toLowerCase())
  }
  catch {
    context.value = undefined
    tool.value = undefined
    error.value = 'The route configuration service is unavailable.'
  }
  finally {
    loading.value = false
  }
}

watch(requestedPath, loadRoute, { immediate: true })
</script>

<template>
  <main v-if="loading" class="route-state">
    Loading route…
  </main>
  <main v-else-if="error" class="route-state error">
    {{ error }}
  </main>
  <ComingSoon v-else-if="tool?.kind === 'comingSoon' || !tool" :context="context" :tool="tool" />
  <RouteReserved v-else-if="context && tool" :context="context" :tool="tool" />
</template>

<style scoped>
.route-state { min-height: 100vh; display: grid; place-items: center; padding: 24px; background: #0c111c; color: #e7ecf5; }
.error { color: #f0a5a5; }
</style>
