<script setup lang="ts">
import { ref, watch } from 'vue'
import { Moon, Sunny } from '@element-plus/icons-vue'
import { buildAssetUrl } from '@/config/tools'
import GameDirectory from './GameDirectory.vue'

const discordInvite = 'https://discord.gg/2TfjQhzHyS'
const socialLinks = [
  { label: 'X', href: 'https://x.com/MmoexpService', icon: 'social-x' },
  { label: 'Discord', href: discordInvite, icon: 'social-discord' },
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


const isDark = ref(localStorage.getItem('tools-theme') !== 'light')

watch(isDark, value => {
  document.documentElement.dataset.theme = value ? 'dark' : 'light'
  localStorage.setItem('tools-theme', value ? 'dark' : 'light')
}, { immediate: true })

</script>

<template>
  <div class="library" :class="{light: !isDark}">
    <a class="skip" href="#tool-library">Skip to tools</a>
    <header class="mast">
      <div class="mast-inner frame">
        <div class="brand">
          <a href="https://www.mmoexp.com/" aria-label="MMOEXP home"><img :src="buildAssetUrl(isDark ? 'assets/logo.webp' : 'assets/logo-light.webp')" alt="MMOEXP"></a>
          <span class="brand-section">Tools</span>
        </div>
        <a class="discord-link" :href="discordInvite" target="_blank" rel="noopener noreferrer">
          <span class="brand-icon social-discord" aria-hidden="true"></span>DISCORD
        </a>
        <button type="button" class="theme" :aria-label="isDark ? 'Switch to light mode' : 'Switch to dark mode'" @click="isDark = !isDark">
          <component :is="isDark ? Sunny : Moon" aria-hidden="true" />
        </button>
      </div>
    </header>
    <GameDirectory />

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

@font-face {font-family:HubDisplay;src:url('/tools/assets/anton-v2.ttf') format('truetype');font-style:normal;font-weight:400;font-display:swap}
.library {--paper:#151617;--surface:#202123;--ink:#f3f0e9;--dim:#a9a8a6;--edge:#37383a;--accent:#ff8964;min-height:100vh;background:var(--paper);color:var(--ink)}
.library.light {--paper:#f4f2ed;--surface:#fffefa;--ink:#242321;--dim:#635e58;--edge:#d6d3cb;--accent:#ad3d1c}
.frame,.brand-width {width:min(1232px,calc(100% - 96px));margin-inline:auto}
.library :is(h1,h2,h3,p,dl,dd){margin:0}
.library a{color:inherit;text-decoration:none}
.library button{cursor:pointer}
.library :is(a,button):focus-visible{outline:3px solid var(--accent);outline-offset:4px}
.skip{position:fixed;top:8px;left:8px;z-index:12;padding:10px 16px;background:var(--ink);color:var(--paper)!important;transform:translateY(-160%)}
.skip:focus{transform:none}
.mast{border-bottom:1px solid var(--edge);background:var(--paper)}
.mast-inner,.brand,.section-head,.game-filters,.totals,.action{display:flex;align-items:center}
.mast-inner{min-height:68px;gap:10px}
.brand{gap:19px}.brand a{display:flex}.brand img{width:143px;height:auto}
.brand-section{border-left:1px solid var(--edge);padding-left:18px;color:var(--dim);font-size:14px;font-weight:600}
.discord-link {
  margin-inline-start: auto;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
  height: 40px;
  padding-inline: 14px;
  border: 1px solid var(--edge);
  border-radius: 20px;
  background: var(--surface);
  font-size: 12px;
  font-weight: 600;
}
.discord-link .brand-icon { font-size: 17px; }
.discord-link:hover, .theme:hover { border-color: var(--dim); }
.theme{border:1px solid var(--edge);background:var(--surface);color:var(--ink);width:40px;height:40px;border-radius:50%;display:grid;place-items:center}.theme svg{width:17px}
.intro{display:flex;align-items:flex-end;justify-content:space-between;gap:16px;padding:48px 0 28px}
.intro h1,.cover h3,.totals dd{font-family:HubDisplay,'Arial Narrow',sans-serif;font-weight:400}
.intro h1{font-size:clamp(3.6rem,5.6vw,5.2rem);letter-spacing:-.025em;line-height:1;text-transform:uppercase}.intro h1 span{color:var(--accent)}
.intro p{margin-top:12px;color:var(--dim);font-size:15px;line-height:1.6}
.totals{gap:24px}.totals div{border-left:1px solid var(--edge);padding-left:18px;display:grid}.totals dt,.game-label,.small-label{font-family:ui-monospace,Consolas,monospace;text-transform:uppercase;letter-spacing:.095em;font-weight:600;font-size:11px}.totals dt{color:var(--dim);grid-row:2}.totals dd{line-height:1.12;font-size:32px;margin-bottom:4px}
.game-filters{gap:8px;flex-wrap:wrap}.game-filters button,.notice button{padding:9px 15px;border:1px solid var(--edge);border-radius:6px;color:var(--dim);background:transparent;font-size:13px;font-weight:600;line-height:1.4;min-height:40px}
.game-filters button[aria-pressed=true]{border-color:var(--ink);color:var(--paper);background:var(--ink)}.game-filters button:hover,.notice button:hover{border-color:var(--dim)}
.section-head{gap:12px;margin:32px 0 16px}.section-head h2{font-size:20px;line-height:1.3;letter-spacing:-.025em}.rule{height:1px;flex:1;background:var(--edge)}.live-dot,.wait-dot{display:inline-block;width:9px;height:9px;border-radius:50%;flex:none}.live-dot{background:#8ac596}.wait-dot{border:1.5px solid var(--dim)}
.covers{display:grid;grid-template-columns:minmax(0,1.53fr) minmax(0,1fr);gap:16px}.cover:only-child{grid-column:1/-1}
.cover{display:block;position:relative;isolation:isolate;overflow:hidden;border-radius:12px;border:1px solid #49413c;background:#292321;color:white!important}
.cover article{display:grid;align-items:end;min-height:342px;position:relative;height:100%}.cover-image,.cover-shade{position:absolute;inset:0;width:100%;height:100%;pointer-events:none}.cover-image{object-fit:cover;object-position:center 43%;transition:transform .5s cubic-bezier(.22,1,.36,1)}
.cover-gearing-exp .cover-image{object-position:62% 43%}.cover-shade{background:linear-gradient(0deg,rgba(9,10,12,.94),rgba(10,10,12,.39) 55%,transparent 88%)}.cover-gearing-exp .cover-shade{background:linear-gradient(90deg,rgba(12,10,10,.87),rgba(15,11,9,.46) 49%,transparent 77%),linear-gradient(0deg,rgba(7,5,3,.6),transparent 50%)}
.cover-copy{position:relative;z-index:1;padding:30px;max-width:510px}.game-label{display:inline-block;color:#ffe4d3;font-size:12px;letter-spacing:.14em;text-shadow:0 1px 7px #222}
.cover h3{margin:8px 0;font-size:clamp(2.2rem,3.9vw,3.65rem);letter-spacing:-.015em;line-height:1.04;text-transform:uppercase;text-wrap:balance}
.cover p{max-width:305px;color:#f0e9e3;font-size:13px;line-height:1.55}
.action{display:inline-flex;gap:24px;margin-top:20px;padding:10px 15px;border-radius:5px;background:#ff986e;color:#231913;font-size:13px;font-weight:700}.action svg{width:17px}
.cover-city-paris-matchday .action{background:#f4f0e8;color:#222}.cover-city-paris-matchday h3{font-size:clamp(2rem,3.1vw,2.9rem)}
.cover:hover .cover-image{transform:scale(1.025)}.cover:hover .action{background:white}.cover:active .action{transform:translateY(1px)}
.upcoming{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}.upcoming a{display:block;padding:18px;border:1px solid var(--edge);border-radius:9px;background:var(--surface)}.upcoming a:hover{border-color:var(--dim)}
.upcoming article{display:flex;align-items:flex-start;gap:14px}.tool-symbol{display:grid;place-items:center;flex:none;width:40px;height:40px;border:1px solid var(--edge);border-radius:8px;color:var(--accent)}.tool-symbol svg{width:21px}
.small-label{color:var(--dim);font-size:10px}.upcoming h3{font-size:17px;line-height:1.3;letter-spacing:-.025em;margin:3px 0 6px}.upcoming p{font-size:12px;color:var(--dim);line-height:1.6}
.notice{padding:32px 0;color:var(--dim)}.notice button{margin:6px;color:var(--ink)}
.library .site-footer{margin-top:55px;background:var(--paper);border-top-color:var(--edge);color:var(--dim);padding-top:30px}.library .footer-top{margin-bottom:26px}.library .footer-logo img{width:145px;height:auto}.library .footer-links-grid{grid-template-columns:repeat(6,minmax(0,1fr)) minmax(165px,1.5fr);gap:14px}.library .footer-link-group h2,.library .contact-card strong{color:var(--ink)}.library .footer-link-group a,.library .footer-copy{color:var(--dim)}.library .contact-card{width:auto;max-width:100%;min-height:auto;padding:10px;border-color:var(--edge);border-radius:8px}.library .contact-card p{white-space:normal}.library .chat-button{width:auto;padding-inline:8px}.library .footer-bottom{border-top-color:var(--edge)}
@media(max-width:930px){.frame,.brand-width{width:calc(100% - 48px)}.cover-copy{padding:22px}.upcoming article{display:block}.tool-symbol{margin-bottom:12px}.library .footer-links-grid{grid-template-columns:repeat(3,minmax(0,1fr))}.library .contact-card{justify-self:stretch;grid-column:1/-1}}
@media(max-width:700px){.frame,.brand-width{width:calc(100% - 32px)}.mast-inner{min-height:56px;gap:6px}.brand{gap:8px}.brand img{width:clamp(78px,25vw,115px)}.brand-section{padding-left:8px;font-size:12px}.discord-link{gap:5px;padding-inline:9px}.intro{padding:27px 0 17px}.intro h1{font-size:3.2rem}.intro p{margin-top:8px;font-size:13px}.totals{display:none}.game-filters{gap:5px}.game-filters button{padding:8px 10px;font-size:12px;min-height:38px}.covers,.upcoming{grid-template-columns:1fr}.cover article{min-height:245px}.cover-copy{padding:20px}.cover h3{font-size:2.65rem}.cover-city-paris-matchday article{min-height:215px}.cover p{max-width:245px}.section-head{margin:24px 0 12px}.section-head h2{font-size:18px}.upcoming article{display:flex}.tool-symbol{margin:0}.library .footer-links-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.library .footer-bottom{flex-wrap:wrap}.game-label{font-size:11px}}
@media(prefers-reduced-motion:reduce){.cover-image{transition:none}.cover:hover .cover-image,.cover:active .action{transform:none}}

</style>
