<script setup lang="ts">
import { buildToolPath, type ToolContext, type ToolMapping } from '@/config/tools'

defineProps<{ context: ToolContext, tool: ToolMapping }>()
</script>

<template>
  <main class="route-reserved">
    <section class="route-card">
      <span class="eyebrow">{{ context.shortLabel }} · TOOLS ROUTE</span>
      <h1>{{ tool.name }}</h1>
      <p>This route is normally handled by the server-side transfer gateway.</p>
      <code>{{ buildToolPath(tool.slug, tool.path) }}</code>
      <p class="hint">
        If this diagnostic appears in production, verify that Nginx forwards the /tools path to the Go router.
      </p>
    </section>
  </main>
</template>

<style scoped>
.route-reserved { min-height: 100vh; display: grid; place-items: center; padding: 24px; background: #0c111c; color: #e7ecf5; }
.route-card { width: min(720px, 100%); padding: 44px; border: 1px solid #ffffff18; border-radius: 18px; background: #0f1624; text-align: center; }
.eyebrow { color: #d6a65a; font-size: 12px; font-weight: 700; letter-spacing: .16em; }
h1 { margin: 14px 0 10px; font-size: clamp(30px, 5vw, 52px); }
p { color: #9aa5b9; line-height: 1.8; }
code { display: block; margin: 24px 0; padding: 12px; overflow-wrap: anywhere; border: 1px solid #d6a65a44; border-radius: 8px; color: #d6a65a; background: #d6a65a0d; }
.hint { margin-bottom: 0; font-size: 13px; }
</style>
