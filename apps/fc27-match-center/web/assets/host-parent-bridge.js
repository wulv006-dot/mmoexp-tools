/* Load on the main site. Does not log users in or accept identity data. */
(function(g){'use strict';g.mountMatchCenter=function(frame,options){options=options||{};var origin=location.origin;var u=new URL(frame.getAttribute('src'),origin);if(u.origin!==origin)throw Error('match_frame_must_be_same_origin');
 function changed(){if(frame.contentWindow)frame.contentWindow.postMessage({channel:'mmoexp-match-center',type:'session-changed'},origin);}
 async function receive(e){if(e.origin!==origin||e.source!==frame.contentWindow||!e.data||e.data.channel!=='mmoexp-match-center')return;
 if(e.data.type==='height'){var h=e.data.height;if(Number.isFinite(h)&&h>=200&&h<=50000)frame.style.height=Math.ceil(h)+'px';}
 if(e.data.type==='login-request'&&typeof options.openLogin==='function'){try{await options.openLogin();changed();}catch{if(typeof options.onError==='function')options.onError('main_login_failed');}}
 }
 g.addEventListener('message',receive);return {sessionChanged:changed,destroy:function(){g.removeEventListener('message',receive);}};
};})(window);
