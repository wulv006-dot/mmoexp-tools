/* Read-only public news surface for the deployed Leonida Atlas frontend. */
const NewsDesk=(()=>{
  const timeZone = 'UTC';
  const endpoint = '/tools/gta6/leonida-atlas/api/news/feed';
  const cacheKey = 'mmoexp.gta6.published-news.v1';
  let articles = [], feedStatus = null, sync = {state: 'loading'};
  let timer, refreshing, signature = '', stats = null, lastRoute = '';
  function init() {
    try {
      const saved = JSON.parse(localStorage.getItem(cacheKey));
      if (saved && Array.isArray(saved.items)) {
        mergeFeed(saved);
        sync = {...sync, state: 'checking'};
      }
    } catch { /* A fresh browser can still load the server cache. */ }
  }
  function instant(n){return Date.parse(n.publishedAt||((n.date||'')+'T12:00:00Z'))||0}
  function published(now=Date.now()) {
    return articles.filter(item => item.published && instant(item) <= now)
      .sort((a,b) => instant(b) - instant(a) || a.id.localeCompare(b.id));
  }
  function day(now=Date.now()){return new Intl.DateTimeFormat('en-CA',{timeZone,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(now))}
  function timestamp(value,compact=false){const d=new Date(value);if(!Number.isFinite(d.getTime()))return String(value||'');return new Intl.DateTimeFormat('en-US',{timeZone,month:'short',day:'numeric',...(compact?{}:{year:'numeric'}),hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23',timeZoneName:'short'}).format(d)}
  function timeHTML(n,compact=false){const iso=n.publishedAt||((n.date||'')+'T12:00:00Z');return `<time datetime="${esc(iso)}" title="${esc(timestamp(iso))}">${esc(n.datePrecision==='day'?new Intl.DateTimeFormat('en-US',{timeZone,year:'numeric',month:'short',day:'numeric'}).format(new Date(iso)):n.publishedAt?timestamp(iso,compact):FrontLocale.date(n.date))}</time>`}
  function leader(now=Date.now()){
    const arr=published(now);if(!arr.length)return null;const shared=stats?.scope==='sitewide'&&stats.day===day(now),counts=shared?stats.counts:{};
    const sorted=[...arr].sort((a,b)=>(Number(counts[b.id])||0)-(Number(counts[a.id])||0)||instant(b)-instant(a)||a.id.localeCompare(b.id));
    return {article:sorted[0],reads:Number(counts[sorted[0].id])||0,shared,day:day(now),updatedAt:shared?stats.updatedAt:null};
  }
  function featureHTML(now=Date.now()){
    const top=leader(now);if(!top)return `<div class="news-feature news-feature-empty"><span class="tag">TODAY'S TOP STORY</span><h3>No published news yet.</h3></div>`;
    const raw=top.article,n=FrontLocale.news(raw);return `<a href="#/news/${esc(n.id)}" class="news-feature ${NewsImages.url(raw)?'':'no-image'}">${NewsImages.image(raw,'',false)}<div class="news-feature-copy"><div class="meta"><span class="tag">${top.shared?"Today's Top Story":'Latest Story'}</span><span>${esc(raw.sourceName||n.category)}</span></div><h3>${esc(n.title)}</h3><div class="meta">${timeHTML(raw,true)}</div><div class="daily-story-status">${top.shared?`<b>${top.reads.toLocaleString('en-US')} ${top.reads===1?'read':'reads'} today</b><span>Updated ${esc(timestamp(top.updatedAt,true))}</span>`:''}</div></div></a>`;
  }
  function categoryKey(n){const category=FrontLocale.news(n).category;if(n.topic==='tga'||/the game awards|\btga\b/i.test(category))return 'tga';if(/game design|gameplay|performance|world|game features/i.test(category))return 'gameplay';if(/music|culture|opinion|cast|character/i.test(category))return 'culture';return 'updates'}
  function filterOptions(){const available=new Set(published().map(categoryKey));return [{id:'全部',label:'All'},{id:'tga',label:'The Game Awards'},...([{id:'updates',label:'News & Updates'},{id:'gameplay',label:'Gameplay'},{id:'culture',label:'Culture & Opinion'}].filter(c=>available.has(c.id)))]}
  function matches(n,filter){return !filter||filter==='全部'||filter==='all'||categoryKey(n)===filter||n.category===filter}
  function sourceHTML(){return ''}
  function mergeFeed(data) {
    if (!Array.isArray(data.items) || !data.status || !data.mmoexpSync) throw Error('Invalid news response');
    feedStatus = data.status;
    sync = data.mmoexpSync;
    const next = JSON.stringify(data.items);
    if (next === signature) return false;
    signature = next;
    // Existing views call FrontLocale.news. Keep their raw-field fallback English as well.
    articles = data.items.map(item => {
      const en = item.frontEnglish || {};
      return {...item, title:en.title || '', summary:en.summary || '', body:en.body || '', category:en.category || ''};
    });
    return true;
  }
  function storyRoute() {
    const route = (location.hash.slice(1) || '/').split('?')[0];
    return route === '/' || route === '/news' || route.startsWith('/news/');
  }
  function paintStatus() {
    for (const node of document.querySelectorAll('[data-live-news-status]')) node.outerHTML = updateHTML();
    if (storyRoute() && !document.querySelector('[data-live-news-status]')) {
      const target = document.querySelector('.editorial-article .meta, .no-content h2, .editorial-topics');
      target?.insertAdjacentHTML('afterend', updateHTML());
    }
  }
  async function readFeed() {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 30000);
    try {
      const response = await fetch(endpoint, {cache:'no-store', credentials:'omit', signal:controller.signal});
      if (!response.ok) throw Error('News service unavailable');
      const data = await response.json();
      const changed = mergeFeed(data);
      try { localStorage.setItem(cacheKey, JSON.stringify(data)); } catch {}
      if (changed && storyRoute()) {
        const field = document.activeElement;
        if (field?.matches('input, textarea, select')) {
          field.addEventListener('blur', () => { if (storyRoute()) render(); }, {once:true});
        } else render();
      }
    } catch {
      sync = {...sync, state:articles.length ? 'stale' : 'unavailable'};
    } finally {
      clearTimeout(timeout);
      paintStatus();
      NewsImages.retry?.();
    }
  }
  function refresh() {
    if (!refreshing) refreshing = readFeed().finally(() => {refreshing = null;});
    return refreshing;
  }
  function updateHTML() {
    const parts = [];
    if (sync.state === 'loading' || sync.state === 'checking') parts.push('Checking for news updates…');
    if (sync.state === 'stale') parts.push('News sync delayed. Showing the last available stories.');
    if (sync.state === 'unavailable') parts.push('News is temporarily unavailable. Retrying automatically.');
    const time = value => '<time datetime="' + esc(value) + '">' + esc(timestamp(value)) + '</time>';
    if (feedStatus?.lastSuccessAt) parts.push('Publisher last checked ' + time(feedStatus.lastSuccessAt));
    if (feedStatus?.state === 'partial') parts.push('Some publisher sources were unavailable.');
    if (sync.lastSuccessAt) parts.push('MMOEXP last synced ' + time(sync.lastSuccessAt));
    return '<div class="news-update-status" data-live-news-status role="status">' +
      parts.map(part => '<span>' + part + '</span>').join('') + '</div>';
  }
  function tgaHTML(){if(Date.now()>Date.parse('2026-12-20T00:00:00Z'))return '';const stories=published().filter(n=>n.topic==='tga').slice(0,3);return '<section class="tga-feature" aria-label="The Game Awards 2026"><div class="tga-feature-heading"><div><span class="eyebrow">AWARDS SEASON</span><h2>The Game Awards 2026</h2><p>December 11 · 00:30 UTC <span>December 10 in Los Angeles</span></p></div><a class="btn ghost small" href="#/news?topic=tga">All TGA Coverage</a></div><div class="tga-story-grid">'+(stories.map(raw=>{const n=FrontLocale.news(raw);return '<a href="#/news/'+esc(n.id)+'"><span>'+esc(raw.sourceName)+'</span><h3>'+esc(n.title)+'</h3>'+timeHTML(raw,true)+'</a>'}).join('')||'<p>Nominees, event updates, and the road to the ceremony.</p>')+'</div></section>'}
  function onRoute(route, query='') {
    const routeKey = route + '?' + query;
    if (routeKey === lastRoute) return;
    if (route === '/news' && !query && lastRoute.includes('topic=tga')) {
      newsFilter='全部'; newsQuery=''; newsPage=1;
    }
    if (route === '/news' && new URLSearchParams(query).get('topic') === 'tga') {
      newsFilter='tga'; newsQuery=''; newsPage=1;
    }
    lastRoute = routeKey;
  }
  function bind() {
    if (!timer) {
      refresh();
      timer = setInterval(() => { if (!document.hidden) refresh(); }, 60000);
    }
    paintStatus();
  }
  function pageButtons(current,total,action='news-page'){const values=[...new Set([1,total,current-2,current-1,current,current+1,current+2].filter(v=>v>=1&&v<=total))].sort((a,b)=>a-b);let last=0;return values.map(v=>{const gap=last&&v-last>1?'<span class="page-gap" aria-hidden="true">…</span>':'';last=v;return gap+`<button class="${current===v?'active':''}" data-action="${action}" data-value="${v}" ${current===v?'aria-current="page"':''}>${v}</button>`}).join('')}
  function retentionHTML(){const all=published(),groups=[['all','全部新闻'],['tga','TGA 报道'],['updates','新闻动态'],['gameplay','玩法机制'],['culture','文化与观点']];return `<section id="news-retention-status" class="console-panel news-retention-panel"><div class="console-panel-head"><h2>资讯累积与清理提醒</h2><small>持续保留 · 不自动删旧</small></div><div class="console-panel-body"><p class="console-inline-note">新资讯持续加入，已发布旧闻继续保留；同一原文链接只更新原记录。每页 6 篇，各栏目约 10 页时仅提醒人工评估，不会自动删除。</p><div class="table-scroll"><table><thead><tr><th>前台栏目</th><th>篇数 / 页数</th><th>保留状态</th></tr></thead><tbody>${groups.map(([id,name])=>{const count=id==='all'?all.length:all.filter(n=>categoryKey(n)===id).length,pages=Math.ceil(count/6);return `<tr><td>${name}</td><td>${count} 篇 · ${pages} 页</td><td><span class="status-tag ${pages>=10?'retention-review':''}">${pages>=10?'已到约 10 页，建议人工评估':'继续累积'}</span></td></tr>`}).join('')}</tbody></table></div><p class="console-inline-note">来源范围包括 IGN、GameSpot、GamesRadar+、Kotaku、PC Gamer、Eurogamer、VGC、Polygon、Gematsu 等；TGA 栏目可收录上述媒体相关报道。采集和发布时间均使用 UTC。</p></div></section>`}

  function adminStatusBody(){const top=leader(),name=top?.article.title||'暂无新闻';return `<div class="daily-news-admin"><div><b>${esc(name)}</b><p>${stats?.scope==='sitewide'&&stats.day===day()?`今日全站阅读量：${top?.reads||0} 次 · 统计日：${esc(stats.day)} · 更新时间：${esc(timestamp(stats.updatedAt))}`:'正在连接全站统计；连接不可用时，前台显示最新新闻，不虚构阅读量。'}</p><p>该位置仅按本站新闻资讯当日阅读量排名；同阅读量按发布时间排序。每日UTC 时间 00:00 切换统计日，每分钟刷新。每位访客同篇新闻 30 分钟内重复打开只计一次。</p><p class="console-inline-note">资讯内容每日 UTC 00:00 自动更新。最近成功更新：${feedStatus?.lastSuccessAt?esc(timestamp(feedStatus.lastSuccessAt)):'尚未运行'}。自动更新内容保存到服务端；手动编辑可保留本机覆盖。</p></div><button class="btn ghost small" data-newsdesk="refresh">刷新统计</button></div>`}
  function adminStatus(){return `<section class="console-panel daily-news-admin-panel"><div class="console-panel-head"><h2>首页 · 本日阅读冠军</h2><small>全站每日统计</small></div><div id="daily-news-admin-status" class="console-panel-body">${adminStatusBody()}</div></section>${retentionHTML()}${typeof NewsImport==='undefined'?'':NewsImport.panel()}`}
  const localInput=value=>{if(!value)return '';try{return new Intl.DateTimeFormat('sv-SE',{timeZone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).format(new Date(value)).replace(' ','T')}catch{return ''}};
  function editorFields(n){return `<div class="field full locale-section-title"><h3>来源与发布时间</h3><p>首页头条按当日全站阅读量选出，置顶开关不会覆盖该排名。时间输入使用UTC 时间。</p></div><label class="field">前台英文来源名称<input name="sourceName" maxlength="80" value="${esc(n.sourceName||'')}"></label><label class="field">原文链接（HTTPS）<input name="sourceUrl" type="url" value="${esc(n.sourceUrl||'')}"></label><label class="field">原文发布时间（UTC 时间）<input name="publishedAt" type="datetime-local" step="1" required value="${esc(localInput(n.publishedAt||(n.date?n.date+'T12:00:00Z':new Date().toISOString())))}"></label><label class="field">原文更新时间（可留空）<input name="sourceUpdatedAt" type="datetime-local" step="1" value="${esc(localInput(n.sourceUpdatedAt))}"></label><label class="check-field full"><input type="checkbox" name="sourceBrief" ${n.sourceBrief?'checked':''}>媒体简讯（本站独立摘要，后台保留来源记录）</label>`}
  function readEditor(f,n){const name=String(f.get('sourceName')||'').trim(),url=String(f.get('sourceUrl')||'').trim(),published=String(f.get('publishedAt')||''),updated=String(f.get('sourceUpdatedAt')||'');if(!FrontLocale.validEnglish(name,'前台来源名称'))return false;if(url&&!SiteLibrary.safeUrl(url)){toast('请填写有效的 HTTPS 原文链接');return false}const timestamp=Date.parse(published+'Z');if(!Number.isFinite(timestamp)){toast('请填写有效的发布时间');return false}n.sourceName=name;n.sourceUrl=url;n.publishedAt=new Date(timestamp).toISOString();n.date=published.slice(0,10);n.sourceBrief=f.has('sourceBrief');n.sample=false;if(updated){const value=Date.parse(updated+'Z');if(!Number.isFinite(value)){toast('请检查原文更新时间');return false}n.sourceUpdatedAt=new Date(value).toISOString()}else delete n.sourceUpdatedAt;return true}
  document.addEventListener('click',e=>{if(e.target.closest('[data-newsdesk="refresh"]'))refresh(true)});
  document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')refresh(true)});
  return{init,instant,published,day,timestamp,timeHTML,leader,featureHTML,sourceHTML,refresh,onRoute,bind,adminStatus,editorFields,readEditor,mergeFeed,updateHTML,tgaHTML,categoryKey,filterOptions,matches,pageButtons,retentionHTML};
})();
