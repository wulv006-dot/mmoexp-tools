<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import {
  Aim, Coin, Connection, Cpu, Document, Filter, Grid, Guide, Tools as ToolsIcon,
  Link, Medal, Moon, Present, Promotion, Reading, Sunny, TrendCharts,
} from '@element-plus/icons-vue'
import { fetchToolContexts } from '@/api/tools'
import { buildAssetUrl, buildToolPath, type ToolContext } from '@/config/tools'

const contexts = ref<ToolContext[]>([])
const loading = ref(true)
const loadError = ref('')
const isDark = ref(localStorage.getItem('tools-theme') !== 'light')
const isPromoCollapsed = ref(false)
const promoBar = ref<HTMLElement>()

const socialLinks = [
  { label: 'X', href: 'https://x.com/MmoexpService', icon: 'social-x' },
  { label: 'Discord', href: 'https://discord.gg/mmoexp', icon: 'social-discord' },
  { label: 'YouTube', href: 'https://www.youtube.com/@MMOEXP_Official', icon: 'social-youtube' },
  { label: 'Linktree', href: 'https://linktr.ee/mmoexp', icon: 'social-linktree' },
  { label: 'TikTok', href: 'https://www.tiktok.com/@mmoexp', icon: 'social-tiktok' },
  { label: 'Twitch', href: 'https://www.twitch.tv/mmoexp_service/about', icon: 'social-twitch' },
]

const footerGroups = [
  {
    title: 'About',
    links: [
      { label: 'About Us', href: 'https://www.mmoexp.com/About.html' },
      { label: 'Mascot', href: 'https://www.mmoexp.com/Official-mascot-max.html' },
      { label: 'News', href: 'https://www.mmoexp.com/News.html' },
      { label: 'Site Map', href: 'https://www.mmoexp.com/Sitemap.html' },
    ],
  },
  {
    title: 'Support',
    links: [
      { label: 'Help Center', href: 'https://www.mmoexp.com/About/help.html' },
      { label: 'Contact us', href: 'https://www.mmoexp.com/Contact.html' },
      { label: 'Refund Policy', href: 'https://www.mmoexp.com/Refund.html' },
    ],
  },
  {
    title: 'Promotions',
    links: [
      { label: 'Giveaways', href: 'https://www.mmoexp.com/Promotion.html' },
      { label: 'Member discount', href: 'https://www.mmoexp.com/Vip.html' },
    ],
  },
  {
    title: 'Partner',
    links: [
      { label: 'Sell to us', href: 'https://www.mmoexp.com/Sell-to-us.html' },
      { label: 'Affiliate', href: 'https://www.mmoexp.com/Affiliate.html' },
    ],
  },
  {
    title: 'Legal',
    links: [
      { label: 'Privacy Policy', href: 'https://www.mmoexp.com/Privat.html' },
      { label: 'Terms & Conditions', href: 'https://www.mmoexp.com/Terms.html' },
      { label: 'DMCA', href: 'https://www.mmoexp.com/Dmca.html' },
    ],
  },
  {
    title: 'Community',
    links: [{ label: 'Reviews', href: 'https://www.mmoexp.com/Guestbook.html' }],
  },
]

const collapseScrollThreshold = 56
const expandScrollThreshold = 18
const topExpansionThreshold = 20
let lastScrollY = 0
let accumulatedScroll = 0
let scrollFrame = 0

const iconMap: Record<string, unknown> = {
  aigear: Cpu,
  sword: TrendCharts,
  hammer: ToolsIcon,
  exchange: Coin,
  tree: Connection,
  filter: Filter,
  pin: Aim,
  book: Reading,
  grid: Grid,
}

const hubToolCount = computed(() => contexts.value.reduce((total, item) => total + item.tools.length, 0))
const hubAvailableCount = computed(() => contexts.value.reduce(
  (total, item) => total + item.tools.filter(tool => tool.kind !== 'comingSoon').length,
  0,
))

function updatePromoFromScroll() {
  const currentScrollY = Math.max(window.scrollY, 0)

  if (currentScrollY <= topExpansionThreshold) {
    isPromoCollapsed.value = false
    lastScrollY = currentScrollY
    accumulatedScroll = 0
    return
  }

  const delta = currentScrollY - lastScrollY
  if (Math.abs(delta) < 1) return

  if (Math.sign(delta) !== Math.sign(accumulatedScroll)) accumulatedScroll = delta
  else accumulatedScroll += delta

  if (accumulatedScroll >= collapseScrollThreshold) {
    const focusIsInsidePromoBar = promoBar.value?.contains(document.activeElement) ?? false
    if (!focusIsInsidePromoBar) isPromoCollapsed.value = true
    accumulatedScroll = 0
  }
  else if (accumulatedScroll <= -expandScrollThreshold) {
    isPromoCollapsed.value = false
    accumulatedScroll = 0
  }

  lastScrollY = currentScrollY
}

function handlePageScroll() {
  if (scrollFrame) return
  scrollFrame = window.requestAnimationFrame(() => {
    scrollFrame = 0
    updatePromoFromScroll()
  })
}

async function loadTools() {
  loading.value = true
  loadError.value = ''
  try {
    contexts.value = await fetchToolContexts()
  }
  catch {
    contexts.value = []
    loadError.value = 'Tools are temporarily unavailable. Please try again later.'
  }
  finally {
    loading.value = false
  }
}

watch(isDark, (value) => {
  document.documentElement.dataset.theme = value ? 'dark' : 'light'
  localStorage.setItem('tools-theme', value ? 'dark' : 'light')
}, { immediate: true })

onMounted(() => {
  void loadTools()
  lastScrollY = Math.max(window.scrollY, 0)
  isPromoCollapsed.value = lastScrollY > topExpansionThreshold
  window.addEventListener('scroll', handlePageScroll, { passive: true })
})

onBeforeUnmount(() => {
  window.removeEventListener('scroll', handlePageScroll)
  if (scrollFrame) window.cancelAnimationFrame(scrollFrame)
})
</script>

<template>
  <div class="tools-page" :class="{ light: !isDark }">
    <header class="site-header" :class="{ 'promo-collapsed': isPromoCollapsed }">
      <div class="header-main brand-width">
        <a href="https://www.mmoexp.com/" aria-label="MMOEXP home">
          <img :src="buildAssetUrl('assets/logo.webp')" alt="MMOEXP">
        </a>
        <button
          class="theme-switch"
          :aria-label="isDark ? 'Switch to light mode' : 'Switch to dark mode'"
          :aria-pressed="isDark"
          @click="isDark = !isDark"
        >
          <component :is="isDark ? Moon : Sunny" />
        </button>
      </div>
      <nav
        ref="promoBar"
        class="promo-bar"
        aria-label="MMOEXP navigation"
        :aria-hidden="isPromoCollapsed"
        :inert="isPromoCollapsed"
        @focusin="isPromoCollapsed = false"
      >
        <div class="brand-width promo-links">
          <a href="https://www.mmoexp.com/Promotion.html"><Present aria-hidden="true" /><span>Giveaways</span></a>
          <a href="https://www.mmoexp.com/Vip.html"><Medal aria-hidden="true" /><span>Member discount</span></a>
          <a href="https://www.mmoexp.com/News.html"><Document aria-hidden="true" /><span>News</span></a>
          <a href="https://www.mmoexp.com/Affiliate.html"><Promotion aria-hidden="true" /><span>Affiliate</span></a>
        </div>
      </nav>
    </header>

    <nav class="breadcrumb-band" aria-label="Breadcrumb">
      <div class="brand-width breadcrumb">
        <a href="https://www.mmoexp.com/">Home</a><span>›</span>
        <b>All Tools</b>
      </div>
    </nav>

    <section class="context-hero">
      <div class="page-width">
        <div class="context-badge">
          ALL GAMES
        </div>
        <h1>Game Tool Center</h1>
        <p>Explore tools for every supported game in one place.</p>
        <div v-if="contexts.length" class="context-stats">
          <span><b>{{ contexts.length }}</b> games</span>
          <span><b>{{ hubToolCount }}</b> tools</span>
          <span><b>{{ hubAvailableCount }}</b> available now</span>
        </div>
      </div>
    </section>

    <main class="page-width tools-main">
      <div v-if="loading" class="context-empty">
        <Grid />
        <h2>Loading tools…</h2>
      </div>

      <div v-else-if="contexts.length" class="game-groups">
        <section v-for="item in contexts" :key="item.contextKey" class="game-group">
          <div class="section-heading game-heading">
            <div>
              <span>{{ item.shortLabel || 'GAME' }}</span>
              <h2>{{ item.label }}</h2>
            </div>
            <span>{{ item.tools.length }} tools</span>
          </div>
          <div class="tool-grid">
            <a v-for="tool in item.tools" :key="tool.slug" :href="buildToolPath(tool.slug, tool.path)" class="tool-card">
              <div class="card-top">
                <div class="tool-icon"><component :is="iconMap[tool.icon] || Guide" /></div>
                <span v-if="tool.kind === 'comingSoon'" class="status soon">COMING SOON</span>
                <span v-else class="status available">AVAILABLE</span>
              </div>
              <h3>{{ tool.name }}</h3>
              <p class="tool-description">{{ tool.description }}</p>
              <div class="card-footer">
                <span>{{ tool.kind === 'comingSoon' ? 'Coming soon' : 'Open tool' }}</span>
                <Link v-if="tool.kind !== 'comingSoon'" aria-hidden="true" />
                <span v-else aria-hidden="true">→</span>
              </div>
            </a>
          </div>
        </section>
      </div>

      <div v-else class="context-empty">
        <Grid />
        <h2>Tools unavailable</h2>
        <p>{{ loadError || 'No tools are available for this game yet.' }}</p>
      </div>
    </main>

    <footer class="site-footer">
      <div class="brand-width footer-content">
        <div class="footer-top">
          <a class="footer-logo" href="https://www.mmoexp.com/" aria-label="MMOEXP home">
            <img :src="buildAssetUrl(isDark ? 'assets/logo.webp' : 'assets/logo-light.webp')" alt="MMOEXP">
          </a>
          <ul class="social-list" aria-label="MMOEXP social channels">
            <li v-for="item in socialLinks" :key="item.label">
              <a :href="item.href" :aria-label="item.label" target="_blank" rel="noopener noreferrer">
                <span :class="['brand-icon', item.icon]" aria-hidden="true" />
              </a>
            </li>
          </ul>
        </div>

        <div class="footer-links-grid">
          <section v-for="group in footerGroups" :key="group.title" class="footer-link-group">
            <h2>{{ group.title }}</h2>
            <ul>
              <li v-for="item in group.links" :key="item.label">
                <a :href="item.href">{{ item.label }}</a>
              </li>
            </ul>
          </section>

          <aside class="contact-card" aria-label="Contact MMOEXP">
            <p><strong>Email:</strong> <a href="https://www.mmoexp.com/Contact.html">service_mmoexp</a></p>
            <p>Discord: service_mmoexp</p>
            <p>Whatsapp: +852 57495703</p>
            <a class="chat-button" href="https://www.mmoexp.com/Contact.html">
              <span>Chat with us</span><span class="brand-icon chat-icon" aria-hidden="true" />
            </a>
          </aside>
        </div>

        <div class="footer-bottom">
          <div class="footer-copy">
            <p>Copyright ©2026 <a href="https://www.mmoexp.com/">MMOEXP.COM</a>. All rights reserved</p>
            <p>MMOExp | Max My Online Exp — Trusted by 1M+ players for game currency, items, accounts &amp; more. Best price · Fast delivery · 365/24/7 support.</p>
          </div>
          <a class="google-preferred" href="https://www.google.com/preferences/source?q=mmoexp.com" target="_blank" rel="noopener noreferrer">
            <img :src="buildAssetUrl('assets/google-preferred.webp')" alt="Add MMOEXP as a preferred source on Google">
          </a>
        </div>
      </div>
    </footer>
  </div>
</template>

<style scoped>
@font-face { font-family: 'dragon-ico'; src: url('/tools/assets/dragon-ico.woff2') format('woff2'); font-display: block; }
.tools-page { --header-height: 108px; --promo-height: 66px; min-height: 100vh; padding-top: calc(var(--header-height) + var(--promo-height)); color: var(--text); background: var(--page-bg); }
.brand-width { width: min(1860px, calc(100% - 40px)); margin-inline: auto; }
.site-header { position: fixed; z-index: 1000; top: 0; right: 0; left: 0; height: var(--header-height); isolation: isolate; background: #0c111c; box-shadow: 0 12px 30px #0003; }
.site-header::before { content: ''; position: absolute; z-index: 2; inset: 0; background: #0c111c; pointer-events: none; }
.header-main { position: relative; z-index: 3; height: var(--header-height); display: flex; align-items: center; justify-content: space-between; }
.header-main img { width: 238px; display: block; }
.theme-switch { width: 56px; height: 32px; display: flex; align-items: center; justify-content: flex-end; padding: 4px 6px; border: 0; border-radius: 999px; background: #1f2937; color: #94a7c6; cursor: pointer; }
.theme-switch svg { width: 21px; }
.theme-switch:focus-visible, .promo-links a:focus-visible, .footer-content a:focus-visible { outline: 2px solid #f4f6fb; outline-offset: 3px; }
.light .theme-switch { justify-content: flex-start; background: #dce4ef; color: #8d651f; }
.promo-bar { position: absolute; z-index: 1; top: 100%; right: 0; left: 0; height: var(--promo-height); overflow: hidden; opacity: 1; background: linear-gradient(90deg, #053b75, #0759ad 48%, #0a2544); box-shadow: 0 12px 28px #00000047; transform: translateY(0); visibility: visible; will-change: transform; transition: opacity .18s ease, transform .24s ease, visibility 0s; }
.promo-collapsed .promo-bar { opacity: 0; pointer-events: none; transform: translateY(-100%); visibility: hidden; transition: opacity .16s ease, transform .24s ease, visibility 0s linear .24s; }
.promo-links { height: var(--promo-height); display: flex; align-items: center; gap: 24px; }
.promo-links a { min-height: 36px; display: inline-flex; align-items: center; gap: 10px; padding: 7px 12px; border-radius: 18px; color: #fff; text-decoration: none; font-weight: 600; transition: background-color .18s ease; }
.promo-links a:hover { background: #ffffff1a; }
.promo-links svg { width: 20px; }
.breadcrumb-band { min-height: 62px; display: flex; align-items: center; border-bottom: 1px solid #ffffff0c; background: linear-gradient(115deg, #061a2e, #0b1422 49%, #261213); }
.breadcrumb { display: flex; align-items: center; gap: 10px; color: #7e8aa1; font-size: 13px; }
.breadcrumb a { color: inherit; text-decoration: none; }
.breadcrumb a:hover { color: #f4f6fb; }
.breadcrumb b { color: #a8b0bd; font-weight: 500; }
.breadcrumb .tool-center-link { color: #a8b0bd; font-weight: 600; }
.breadcrumb .tool-center-link:hover { color: #f4f6fb; }
.breadcrumb .tool-center-link:focus-visible { outline: 2px solid #d6a65a; outline-offset: 3px; }
.context-hero { position: relative; overflow: hidden; min-height: 284px; padding: 42px 0; border-bottom: 1px solid var(--line); background: radial-gradient(circle at 80% 60%, #52201499 0, transparent 31%), linear-gradient(115deg, #05182b, #0b111d 48%, #1e1112); }
.context-hero::after { content: ''; position: absolute; width: 360px; height: 360px; right: 6%; top: 20px; border: 40px solid #742d2236; border-radius: 50%; box-shadow: inset 0 0 0 28px #742d221c; }
.context-hero .page-width { position: relative; z-index: 1; }
.context-badge { display: inline-flex; padding: 6px 12px; border: 1px solid #d6a65a66; border-radius: 999px; color: #d6a65a; background: #d6a65a12; font-size: 11px; font-weight: 700; letter-spacing: .14em; }
.context-hero h1 { margin: 14px 0 8px; color: #f4f6fb; font-size: clamp(30px, 4vw, 44px); line-height: 1.15; }
.context-hero p { max-width: 700px; color: #98a3b8; font-size: 16px; }
.context-stats { display: flex; gap: 12px; margin-top: 24px; }
.context-stats span { display: inline-flex; align-items: center; gap: 6px; padding: 8px 12px; border: 1px solid #ffffff16; border-radius: 8px; color: #8d98ac; background: #090e18aa; font-size: 12px; }
.context-stats b { color: #84cc16; }
.tools-main { padding: 52px 0 74px; }
.section-heading { display: flex; align-items: flex-end; justify-content: space-between; margin-bottom: 24px; }
.section-heading span { color: #d6a65a; font-size: 11px; font-weight: 700; letter-spacing: .16em; }
.section-heading h2 { margin: 5px 0 0; font-size: 26px; }
.section-heading p { margin: 0; color: var(--muted); font-size: 13px; }
.tool-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 280px), 395px)); gap: 16px; }
.game-groups { display: grid; gap: 56px; }
.game-group { min-width: 0; scroll-margin-top: calc(var(--header-height) + 24px); }
.game-heading { padding-bottom: 14px; border-bottom: 1px solid var(--line); }
.game-heading > a { min-height: 44px; display: inline-flex; align-items: center; color: #d6a65a; font-size: 13px; font-weight: 700; text-decoration: none; }
.game-heading > a:hover { text-decoration: underline; }
.game-heading > a:focus-visible { outline: 2px solid #d6a65a; outline-offset: 3px; }
.tool-card { min-height: 170px; display: flex; min-width: 0; flex-direction: column; padding: 22px; border: 1px solid var(--line); border-radius: 14px; color: inherit; background: var(--card); text-decoration: none; box-shadow: inset 0 1px #ffffff05; transition: transform .2s ease, border-color .2s ease, box-shadow .2s ease; }
.tool-card:hover { transform: translateY(-4px); border-color: #d6a65a77; box-shadow: 0 18px 50px #0005, inset 0 1px #ffffff0b; }
.tool-card:focus-visible { outline: 2px solid #d6a65a; outline-offset: 3px; }
.card-top { display: flex; align-items: center; justify-content: space-between; }
.tool-icon { width: 46px; height: 46px; display: grid; place-items: center; border: 1px solid #d6a65a55; border-radius: 11px; color: #d6a65a; background: radial-gradient(circle, #d6a65a20, transparent 72%); }
.tool-icon svg { width: 24px; }
.status { padding: 5px 8px; border-radius: 999px; font-size: 9px; font-weight: 700; letter-spacing: .08em; }
.status.available { color: #84cc16; background: #84cc1616; border: 1px solid #84cc1640; }
.status.soon { color: #aa9d8b; background: #aa9d8b12; border: 1px solid #aa9d8b2b; }
.tool-card h3 { margin: 22px 0 0; overflow-wrap: anywhere; font-size: 20px; }
.tool-description { margin: 10px 0 0; color: var(--muted); font-size: 13px; line-height: 1.65; }
.card-footer { display: flex; align-items: center; justify-content: space-between; margin-top: auto; padding-top: 24px; color: #d6a65a; font-size: 13px; font-weight: 700; }
.card-footer svg { width: 17px; }
.context-empty { display: grid; justify-items: center; padding: 58px 28px; border: 1px dashed #d6a65a66; border-radius: 14px; text-align: center; background: var(--card); }
.context-empty > svg { width: 42px; color: #d6a65a; }
.context-empty p { color: var(--muted); }
.site-footer { margin-top: 110px; padding-top: 60px; border-top: 1px solid #1f2937; color: #94a7c6; background: #0c111c; }
.site-footer ul { margin: 0; padding: 0; list-style: none; }
.site-footer a { text-decoration: none; }
.footer-top { min-height: 50px; display: flex; align-items: center; justify-content: space-between; margin-bottom: 40px; }
.footer-logo { display: flex; }
.footer-logo img { width: 238px; height: 43px; object-fit: contain; }
.social-list { display: flex; align-items: center; margin: -5px; }
.social-list li { padding: 5px; }
.social-list a { width: 40px; height: 40px; display: grid; place-items: center; border-radius: 4px; color: #94a7c6; background: #1f2937; transition: color .18s ease, background-color .18s ease; }
.social-list a:hover { color: #fff; background: #006ef5; }
.brand-icon { font-family: 'dragon-ico'; font-size: 20px; font-style: normal; line-height: 1; -webkit-font-smoothing: antialiased; }
.social-x::before { content: '\ecac'; }
.social-discord::before { content: '\ec93'; }
.social-youtube::before { content: '\ece6'; }
.social-linktree::before { content: '\ec36'; }
.social-tiktok::before { content: '\eca5'; }
.social-twitch::before { content: '\ecab'; }
.chat-icon::before { content: '\ea0f'; }
.footer-links-grid { display: grid; grid-template-columns: repeat(6, minmax(110px, 1fr)) 260px; gap: 30px; align-items: start; }
.footer-link-group { min-width: 0; margin-bottom: 20px; }
.footer-link-group h2 { margin: 0 0 10px; color: #f4f6fb; font-size: 16px; line-height: 24px; }
.footer-link-group a { display: block; margin-bottom: 6px; color: #6d7d96; font-size: 12.5px; font-weight: 500; line-height: 18.75px; transition: color .18s ease; }
.footer-link-group a:hover { color: #ff4f1d; }
.contact-card { width: 260px; min-height: 185px; justify-self: end; padding: 24px; border: 1px solid #94a7c6; border-radius: 20px; font-size: 12px; line-height: 24px; }
.contact-card p { margin: 0; white-space: nowrap; }
.contact-card strong { color: #f4f6fb; }
.contact-card p > a { color: #ff4f1d; font-weight: 600; }
.chat-button { width: 172px; height: 48px; display: flex; align-items: center; justify-content: center; gap: 10px; margin-top: 15px; border-radius: 8px; color: #f4f6fb; background: #1f2937; font-size: 16px; font-weight: 500; transition: background-color .18s ease; }
.chat-button:hover { background: #006ef5; }
.footer-bottom { display: flex; align-items: center; justify-content: space-between; gap: 40px; margin-top: 12px; padding: 32px 0 46px; border-top: 1px solid #1f2937; }
.footer-copy { min-width: 0; color: #6d7d96; font-size: 12.5px; font-weight: 500; line-height: 18px; }
.footer-copy p { margin: 0; }
.footer-copy p:first-child { margin-bottom: 5px; }
.footer-copy a { color: inherit; }
.google-preferred { display: flex; flex: 0 0 auto; }
.google-preferred img { width: 200px; height: auto; display: block; }
.light .site-footer { border-top-color: #dfdfdf; color: #0c111c; background: #fff; }
.light .social-list a { color: #0c111c; background: #f2f2f6; }
.light .social-list a:hover { color: #fff; background: #006ef5; }
.light .footer-link-group h2, .light .contact-card strong { color: #0c111c; }
.light .footer-link-group a, .light .footer-copy, .light .footer-copy a { color: #0c111c; }
.light .footer-link-group a:hover { color: #ff4f1d; }
.light .contact-card { border-color: #94a7c6; color: #0c111c; background: #fff; }
.light .contact-card p > a { color: #0c111c; }
.light .chat-button { color: #0c111c; background: #dfdfdf; }
.light .chat-button:hover { color: #fff; background: #006ef5; }
.light .footer-bottom { border-top-color: #dfdfdf; }
.light .footer-content a:focus-visible { outline-color: #006ef5; }
@media (max-width: 900px) {
  .promo-links { gap: 24px; }
  .footer-links-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .contact-card { grid-column: 1 / -1; justify-self: stretch; width: 100%; }
  .footer-bottom { align-items: flex-start; flex-direction: column; }
}
@media (max-width: 620px) {
  .tools-page { --header-height: 88px; }
  .brand-width { width: min(100% - 28px, 1860px); }
  .header-main img { width: 176px; }
  .promo-bar { overflow-x: auto; overflow-y: hidden; overscroll-behavior-inline: contain; scrollbar-width: none; }
  .promo-bar::-webkit-scrollbar { display: none; }
  .promo-links { width: max-content; min-width: 100%; padding: 0 20px; gap: 28px; }
  .promo-links a { min-height: 44px; flex: 0 0 auto; white-space: nowrap; }
  .breadcrumb-band { min-height: 56px; }
  .context-hero { min-height: 330px; }
  .context-stats { display: grid; grid-template-columns: 1fr 1fr; }
  .section-heading { align-items: flex-start; flex-direction: column; gap: 12px; }
  .tool-grid { grid-template-columns: 1fr; }
  .tools-main { padding-top: 36px; }
  .site-footer { margin-top: 72px; padding-top: 44px; }
  .footer-top { align-items: flex-start; flex-direction: column; gap: 26px; }
  .social-list { flex-wrap: wrap; }
  .social-list a { width: 44px; height: 44px; }
  .footer-links-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 24px 18px; }
  .contact-card { grid-column: 1 / -1; }
  .footer-bottom { padding-bottom: 38px; }
  .google-preferred img { width: min(200px, 100%); }
}
@media (prefers-reduced-motion: reduce) {
  .promo-bar, .promo-collapsed .promo-bar { transition: none; }
  .tool-card { transition: none; }
  .tool-card:hover { transform: none; }
  .promo-links a, .social-list a, .footer-link-group a, .chat-button { transition: none; }
}
</style>
