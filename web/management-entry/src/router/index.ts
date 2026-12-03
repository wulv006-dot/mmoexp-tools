import { createRouter, createWebHistory } from 'vue-router'

const router = createRouter({
  history: createWebHistory('/'),
  routes: [
    { path: '/tools-hub/admin/login', name: 'tools-admin-login', component: () => import('@/views/AdminLogin.vue') },
    { path: '/tools-hub/admin', name: 'tools-admin', component: () => import('@/views/AdminPage.vue') },
    { path: '/tools', name: 'tools-hub', component: () => import('@/views/tools/index.vue') },
	{ path: '/tools/:pathMatch(.*)*', name: 'tools', component: () => import('@/views/tools/ToolResolver.vue') },
    { path: '/:context/tools', redirect: '/tools' },
    { path: '/:context/tools/:slug', redirect: route => `/tools/${encodeURIComponent(String(route.params.slug))}` },
    { path: '/:pathMatch(.*)*', name: 'not-found', component: () => import('@/views/NotFound.vue') },
  ],
  scrollBehavior: () => ({ top: 0 }),
})

router.afterEach((to) => {
  document.documentElement.lang = to.path.startsWith('/tools-hub/admin') ? 'zh-CN' : 'en'
})

export default router
