<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { RouterLink, useRoute } from 'vue-router'
import { ArrowLeft, ArrowRight, Aim, Collection, Connection, Grid } from '@element-plus/icons-vue'
import { fetchToolContexts } from '@/api/tools'
import { buildAssetUrl, buildToolPath, type ToolContext, type ToolMapping } from '@/config/tools'

const presets = [
  { id: 'fc27', label: 'EA SPORTS FC 27', matches: ['fc27', 'easportsfc27'] },
  { id: 'd4', label: 'Diablo IV', matches: ['d4', 'diablo4', 'diabloiv'] },
  { id: 'gta6', label: 'Grand Theft Auto VI', matches: ['gta6', 'gtavi', 'grandtheftauto6', 'grandtheftautovi'] },
  { id: 'poe2', label: 'Path of Exile 2', matches: ['poe2', 'pathofexile2'] },
]
const contexts = ref<ToolContext[]>([])
const gtaMapUrl = '/tools/gta6/leonida-atlas'
const loading = ref(true)
const failed = ref(false)
const route = useRoute()
const heading = ref<HTMLHeadingElement>()
const icons: Record<string, typeof Grid> = { pin: Aim, book: Collection, grid: Connection }
type Game = { id: string; label: string; logo?: string; tools: ToolMapping[] }
const normalize = (key: string) => key.toLowerCase().replace(/[^a-z0-9]/g, '')
const games = computed(() => {
  const entries: Game[] = presets.map(({id,label}) => ({ id, label, logo: buildAssetUrl('assets/game-' + id + '-v3.png'), tools: [] }))
  for (const context of contexts.value) {
    const preset = presets.find(p => [context.contextKey,context.label].some(key => p.matches.includes(normalize(key))))
    if (preset) entries.find(g => g.id === preset.id)!.tools.push(...context.tools)
    else entries.push({ id: context.contextKey, label: context.label, tools: context.tools })
  }
  return entries
})
const selection = computed(() => typeof route.query.game === 'string' ? route.query.game : '')
const current = computed(() => games.value.find(game => game.id === selection.value))
const activeTool = computed(() => current.value?.tools.find(tool => tool.slug === route.query.tool) ?? current.value?.tools[0])

function moveTab(event: KeyboardEvent) {
  const tabs = Array.from((event.currentTarget as HTMLElement).querySelectorAll<HTMLAnchorElement>('[role="tab"]'))
  const index = tabs.indexOf(event.target as HTMLAnchorElement)
  if (index < 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
  let next: number
  switch (event.key) {
    case 'ArrowRight': next = (index + 1) % tabs.length; break
    case 'ArrowLeft': next = (index + tabs.length - 1) % tabs.length; break
    case 'Home': next = 0; break
    case 'End': next = tabs.length - 1; break
    case ' ': next = index; break
    default: return
  }
  event.preventDefault()
  tabs[next].focus({ preventScroll: true })
  tabs[next].click()
}
const descriptions: Record<string,string> = {
  'gearing-exp': 'Plan your gear and compare equipment for your next build.',
  'city-paris-matchday': 'Explore the Manchester City and Paris matchday squads.',
}
function toolCount(count: number) {
  return count === 0 ? 'No tools yet' : count + (count === 1 ? ' tool' : ' tools')
}
async function loadTools() {
  failed.value = false
  loading.value = true
  try { contexts.value = await fetchToolContexts() }
  catch { failed.value = true }
  finally { loading.value = false }
}
watch(selection, async () => { await nextTick(); heading.value?.focus({preventScroll:true}) })
watch(() => current.value?.label, label => { document.title = label ? label + ' tools | MMOEXP' : 'Game Tool Center | MMOEXP' }, {immediate:true})
onMounted(loadTools)
</script>

<template>
  <main id="tool-library" class="frame directory" tabindex="-1">
    <template v-if="!selection">
      <div class="directory-title">
        <h1 ref="heading" tabindex="-1">
          Game tools<span aria-hidden="true">.</span>
        </h1>
        <p>Choose a game to explore its tools.</p>
      </div>
      <nav class="game-board" aria-label="Game directories">
        <component v-for="g in games" :key="g.id" :is="g.id === 'gta6' ? 'a' : RouterLink"
          class="game-tile" :class="'tile-' + g.id"
          v-bind="g.id === 'gta6' ? { href: gtaMapUrl } : { to: { path: '/tools', query: { game: g.id } } }"
          :aria-label="g.label + (g.id === 'gta6' ? ' map' : ' tools')">
          <span class="tile-art"><img v-if="g.logo" :src="g.logo" alt=""><strong v-else>{{ g.label }}</strong></span>
          <span class="tile-caption"><span><strong>{{ g.label }}</strong><small v-if="!loading && !failed">{{ toolCount(g.tools.length) }}</small></span><ArrowRight aria-hidden="true" /></span>
        </component>
      </nav>
    </template>
    <template v-else>
      <RouterLink class="back-link" to="/tools">
        <ArrowLeft aria-hidden="true" /> All games
      </RouterLink>
      <div v-if="current" class="detail-title">
        <div v-if="current.logo" class="detail-logo" :class="'tile-' + current.id">
          <img :src="current.logo" alt="">
        </div>
        <div>
          <h1 ref="heading" tabindex="-1">
            {{ current.label }}
          </h1><p>{{ !loading && !failed && current.tools.length ? toolCount(current.tools.length) : 'Game tools' }}</p>
        </div>
      </div>
    </template>
    <div v-if="failed" role="alert" class="message">
      The tool directory could not be loaded. <button type="button" @click="loadTools">
        Try again
      </button>
    </div>
    <template v-else-if="selection">
      <p v-if="loading" class="message" role="status">
        Loading tools…
      </p>
      <p v-else-if="!current" class="message">
        Game directory not found.
      </p>
      <div v-else-if="current.id === 'd4' && activeTool" class="diablo-tools">
        <div role="tablist" aria-label="Diablo IV tools" class="diablo-tabs" @keydown="moveTab">
          <RouterLink v-for="tool in current.tools" :key="tool.slug" role="tab"
            :to="{ path: '/tools', query: { ...route.query, tool: tool.slug } }"
            :id="'tab-' + tool.slug" :aria-controls="'panel-' + tool.slug"
            :tabindex="activeTool.slug === tool.slug ? 0 : -1" :aria-selected="activeTool.slug === tool.slug">
            {{ tool.name }}
          </RouterLink>
        </div>
        <section v-for="tool in current.tools" :key="tool.slug" role="tabpanel" tabindex="0"
          :hidden="tool.slug !== activeTool.slug" :id="'panel-' + tool.slug" :aria-labelledby="'tab-' + tool.slug"
          class="diablo-panel">
          <h2>{{ tool.name }}</h2>
          <p>{{ tool.description }}</p>
          <div class="panel-actions">
            <span v-if="tool.kind === 'comingSoon'">Coming soon</span>
            <a :href="buildToolPath(tool.slug, tool.path)">
              {{ tool.kind === 'comingSoon' ? 'View tool details' : 'Open tool' }}
              <ArrowRight aria-hidden="true" />
            </a>
          </div>
        </section>
      </div>
      <div v-else-if="current.tools.length" class="tool-list">
        <a v-for="tool in current.tools" :key="tool.slug" :href="buildToolPath(tool.slug,tool.path)" class="tool-row">
          <span class="row-icon"><component :is="icons[tool.icon] || Grid" aria-hidden="true" /></span>
          <div class="row-text"><h2>{{ tool.name }}</h2><p>{{ descriptions[tool.slug] || tool.description }}</p></div>
          <span class="row-state" :class="{live: tool.kind !== 'comingSoon'}">{{ tool.kind === 'comingSoon' ? 'Coming soon' : 'Open tool' }}</span><ArrowRight class="row-arrow" aria-hidden="true" />
        </a>
      </div>
      <div v-else class="message empty">
        <Grid aria-hidden="true" /><h2>No tools listed yet</h2><p>This game’s directory is ready for its first tool.</p>
      </div>
    </template>
  </main>
</template>

<style scoped>
.directory {min-height:45vh}
.directory-title {padding:clamp(32px,5vw,64px) 0 26px}
.directory h1 {font:400 clamp(2.65rem,5vw,4.75rem)/1.08 HubDisplay,'Arial Narrow',sans-serif;letter-spacing:-.025em;text-transform:uppercase;margin:0}
.directory h1:focus {outline:none}
.directory h1 span {color:var(--accent)}
.directory p {color:var(--dim);font-size:.93rem;line-height:1.6;margin:9px 0 0}
.game-board {display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:clamp(8px,1.25vw,18px)}
.game-tile,.detail-logo {--field:#272b30;--glow:#444c54;--tint:#c4cddd;background:radial-gradient(ellipse at 54% 30%,var(--glow),var(--field) 74%);color:white}
.tile-fc27 {--field:#132718;--glow:#335b31;--tint:#b7e3a7}
.tile-d4 {--field:#250f12;--glow:#542226;--tint:#efaca3}
.tile-gta6 {--field:#24192e;--glow:#52365e;--tint:#e6b2e3}
.tile-poe2 {--field:#261c10;--glow:#54402a;--tint:#e8c283}
.game-tile {box-sizing:border-box;aspect-ratio:1;display:grid;grid-template-rows:minmax(0,1fr) auto;min-width:0;border:1px solid color-mix(in srgb,var(--tint) 26%,var(--field));border-radius:12px;overflow:hidden;text-decoration:none}
.tile-art {display:grid;place-items:center;min-height:0;padding:clamp(12px,1.5vw,24px)}
.tile-art img {width:88%;height:100%;object-fit:contain;max-height:clamp(60px,9vw,138px);filter:drop-shadow(0 5px 8px #0006);transition:transform .32s cubic-bezier(.22,1,.36,1)}
.game-tile:hover .tile-art img {transform:scale(1.045)}
.game-tile:hover {border-color:var(--tint)}
.tile-caption {display:flex;align-items:center;justify-content:space-between;gap:4px;padding:12px clamp(10px,1.35vw,20px);border-top:1px solid #ffffff16;background:#0003}
.tile-caption strong,.tile-caption small {display:block}
.tile-caption strong {color:#fff;font-size:clamp(.78rem,1.12vw,1.02rem);line-height:1.3}
.tile-caption small {font-size:.7rem;color:var(--tint);margin-top:3px}
.tile-caption svg,.row-arrow,.back-link svg {width:16px;flex-shrink:0}
.tile-caption svg {color:var(--tint)}
.back-link {margin-top:28px;color:var(--dim);display:inline-flex;align-items:center;gap:6px;min-height:40px;font-size:13px}
.detail-title {display:flex;align-items:center;gap:22px;padding:20px 0 28px}
.detail-title h1 {font-size:clamp(2.1rem,4vw,3.65rem)}
.detail-logo {display:grid;place-items:center;width:84px;aspect-ratio:1;flex:none;border-radius:10px}
.detail-logo img {width:80%;height:72%;object-fit:contain}
.tool-list {display:grid;gap:10px}
.diablo-tabs {
  display: flex;
  background: #202d43;
  color: #d2dbe9;
}
.diablo-tabs a {
  flex: 0 1 220px;
  display: grid;
  place-items: center;
  min-height: 46px;
  min-width: 0;
  padding: 6px 12px;
  border-bottom: 3px solid transparent;
  color: #d2dbe9;
  text-decoration: none;
  text-align: center;
  font-size: clamp(.78rem, 1.5vw, .98rem);
  font-weight: 600;
  line-height: 1.25;
}
.diablo-tabs a:hover { background: #2c3c56; color: #fff; }
.diablo-tabs a[aria-selected="true"] { background: #344661; color: white; border-bottom-color: #ffa27e; }
.diablo-tabs a:focus-visible { outline: 2px solid white; outline-offset: -5px; }
.diablo-panel { padding: clamp(18px, 3vw, 32px); background: var(--surface); border: 1px solid var(--edge); border-top: 0; }
.diablo-panel h2 { font-size: clamp(1.25rem, 2vw, 1.6rem); line-height: 1.25; }
.diablo-panel p { max-width: 65ch; }
.panel-actions { display: flex; align-items: center; flex-wrap: wrap; gap: 18px; margin-top: 16px; font-size: .85rem; }
.panel-actions span { color: var(--dim); }
.panel-actions a { display: inline-flex; align-items: center; gap: 6px; min-height: 40px; color: var(--ink); text-underline-offset: 3px; font-weight: 600; }
.panel-actions a:hover { text-decoration: underline; }
.panel-actions svg { width: 16px; }
@media(max-width:560px) { .diablo-tabs a { flex: 1 1 0; padding-inline: 4px; } }
.tool-row {display:flex;align-items:center;gap:16px;border:1px solid var(--edge);background:var(--surface);border-radius:10px;padding:17px 22px}
.tool-row:hover {border-color:var(--dim)}
.row-icon {width:44px;height:44px;display:grid;place-items:center;border:1px solid var(--edge);border-radius:8px;color:var(--accent);flex:none}
.row-icon svg,.empty svg {width:22px}
.row-text {flex:1;min-width:0}
.row-text h2,.empty h2 {font-size:1.08rem;line-height:1.3;margin:0}
.row-text p,.empty p {font-size:.8rem;margin:4px 0 0}
.row-state {font-size:.75rem;color:var(--dim);white-space:nowrap}.row-state.live,.row-arrow {color:var(--accent)}
.message {margin-top:16px;border:1px solid var(--edge);border-radius:10px;padding:22px;background:var(--surface)}
.message button {margin-left:8px;color:var(--ink);background:transparent;border:1px solid var(--edge);border-radius:5px;padding:7px}
.empty svg {color:var(--dim);margin-bottom:12px}
@media(max-width:780px){.game-board{grid-template-columns:repeat(2,minmax(0,1fr))}.tile-art img{max-height:clamp(70px,18vw,140px)}}
@media(max-width:560px){.directory-title{padding:30px 0 19px}.game-tile{border-radius:9px}.tile-caption{padding:9px 10px}.tile-caption svg{width:13px}.directory p{font-size:.82rem}.detail-title{gap:14px}.detail-logo{width:62px}.tool-row{display:grid;grid-template-columns:auto minmax(0,1fr) auto;gap:5px 10px;padding:14px}.row-icon{grid-row:1 / 3;width:32px;height:32px}.row-icon svg{width:17px}.row-text{grid-column:2}.row-state{grid-column:2}.row-arrow{grid-column:3;grid-row:1/3}.row-text p{font-size:.75rem}}
@media(prefers-reduced-motion:reduce){.tile-art img{transition:none}.game-tile:hover .tile-art img{transform:none}}
</style>
