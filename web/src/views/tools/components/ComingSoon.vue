<script setup lang="ts">
import { buildToolsHubPath, type ToolContext, type ToolMapping } from '@/config/tools'

defineProps<{ context?: ToolContext, tool?: ToolMapping }>()
</script>

<template>
  <main class="coming-soon">
    <section class="soon-card">
      <span class="eyebrow">{{ context?.shortLabel || 'UNKNOWN' }} TOOL SYSTEM</span>
      <h1>{{ tool?.name || 'Tool not found' }}</h1>
      <p>{{ tool?.description || 'This route is not configured for the current game context.' }}</p>
      <div class="status">
        {{ tool ? 'Coming Soon' : 'Not Configured' }}
      </div>
      <a v-if="context" :href="buildToolsHubPath()">← Back to all tools</a>
    </section>
  </main>
</template>

<style scoped>
.coming-soon { min-height: 100vh; display: grid; place-items: center; padding: 24px; background: radial-gradient(circle at top, #17243d, #0c111c 54%); color: #e7ecf5; }
.soon-card { width: min(640px, 100%); padding: 48px; border: 1px solid #ffffff18; border-radius: 18px; background: #0b0f1ae8; box-shadow: 0 24px 90px #0008; text-align: center; }
.eyebrow { color: #d6a65a; font-size: 12px; letter-spacing: .18em; }
h1 { margin: 14px 0; font-size: clamp(30px, 5vw, 52px); }
p { color: #8a95ab; line-height: 1.8; }
.status { display: inline-flex; margin: 22px 0; padding: 10px 18px; border: 1px solid #d6a65a66; border-radius: 999px; color: #d6a65a; }
a { display: block; color: #84cc16; text-decoration: none; }
</style>
