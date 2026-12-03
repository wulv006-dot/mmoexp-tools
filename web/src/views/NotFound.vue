<script setup lang="ts">
import { buildToolsHubPath } from '@/config/tools'
</script>

<template>
  <main class="not-found">
    <h1>404</h1>
    <p>This path does not exist in the current tool Context.</p>
    <a :href="buildToolsHubPath()">Back to tools</a>
  </main>
</template>

<style scoped>
.not-found { min-height: 100vh; display: grid; align-content: center; justify-items: center; background: #0c111c; color: #e7ecf5; }
h1 { font-size: 90px; margin: 0; color: #d6a65a; } p { color: #8a95ab; } a { color: #84cc16; }
</style>
