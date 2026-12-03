const MapBase=(()=>{
  let map=null,markers=null,lastView=null,resizeObserver=null,visible=true,nextFocus=null,nextBounds=null;
  let admin=null,adminLastView=null,adminNextFocus=null,adminRecords=[];
  const bounds=[[-900,0],[0,1200]];
  function destroy(){if(map){lastView={center:map.getCenter(),zoom:map.getZoom()};map.remove();map=null;markers=null}if(admin){adminLastView={center:admin.getCenter(),zoom:admin.getZoom()};admin.remove();admin=null}resizeObserver?.disconnect();resizeObserver=null;}
  function create(container,last,status=()=>{}){
    const highDpi=window.devicePixelRatio>1,maxZoom=highDpi?5:6;
    const crs=L.extend({},L.CRS.Simple,{transformation:new L.Transformation(34000/1200/64,0,-44000/900/64,0)});
    const instance=L.map(container,{crs,attributionControl:false,zoomControl:false,minZoom:-2,maxZoom,zoomSnap:.25,zoomDelta:1,wheelPxPerZoomLevel:110,maxBounds:[[-1250,-350],[350,1550]],maxBoundsViscosity:.65});
    // The overview must remain below the sharp native tiles, also during zoom animation.
    instance.createPane('previewPane');instance.getPane('previewPane').style.zIndex='150';instance.getPane('previewPane').style.pointerEvents='none';
    L.imageOverlay('assets/map-base.svg',bounds,{pane:'previewPane',interactive:false}).addTo(instance);
    let failures=0;
    const tiles=L.tileLayer('https://map.stateofleonida.net/tiles/gtavi/day/{z}/{x}/{y}.png',{bounds,minZoom:-2,maxZoom,minNativeZoom:highDpi?-1:0,maxNativeZoom:maxZoom,tileSize:highDpi?128:256,zoomOffset:highDpi?1:0,noWrap:true,keepBuffer:1,updateWhenIdle:true,referrerPolicy:'no-referrer',errorTileUrl:'data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs='});
    tiles.on('loading',()=>{failures=0;status('Loading high-resolution tiles…')});tiles.on('tileerror',()=>{failures++;status('Tile loading failed · Overview available')});tiles.on('load',()=>{if(!failures)status(instance.getZoom()>=maxZoom?'Maximum native detail':'High-resolution map ready')});
    instance.on('zoomend',()=>{if(!failures&&!tiles.isLoading())status(instance.getZoom()>=maxZoom?'Maximum native detail':'High-resolution map ready')});tiles.addTo(instance);
    if(last)instance.setView(last.center,Math.min(last.zoom,maxZoom),{animate:false});else instance.fitBounds(bounds,{padding:[28,28],animate:false});
    resizeObserver=new ResizeObserver(()=>instance._container&&instance.invalidateSize({pan:false}));resizeObserver.observe(container);
    return instance;
  }
  function clusters(instance,records,isAdmin){
    const group=L.markerClusterGroup({animate:false,showCoverageOnHover:false,maxClusterRadius:zoom=>zoom<1?62:42,spiderfyOnMaxZoom:true,removeOutsideVisibleBounds:true,iconCreateFunction:cluster=>L.divIcon({className:'studio-cluster',html:`<span>${cluster.getChildCount()}</span>`,iconSize:[42,42]})});
    const points=records.filter(p=>Number.isFinite(p.x)&&Number.isFinite(p.y)&&(p.enabled!==false||isAdmin));
    const marker=(p,interactive=true)=>L.marker([-p.y,p.x],{icon:L.divIcon({className:'leonida-marker',html:MapStudio.markerHtml(p,isAdmin),iconSize:[30,30],iconAnchor:[15,15]}),interactive,keyboard:false,zIndexOffset:!isAdmin&&p.id===selectedPoint?2000:0,title:isAdmin?p.name:FrontLocale.point(p,MapDetails.effective(p)).name});
    const list=points.map(p=>marker(p)),layer=L.layerGroup().addTo(instance),detail=L.layerGroup(),drawn=new Map();let expanded=null,maxLayout=null,frame=0;
    const renderDetails=()=>{
      if(!expanded)return;
      const zoom=instance.getMaxZoom();
      if(!maxLayout){const anchors=points.map(p=>instance.project([-p.y,p.x],zoom));maxLayout={anchors,positions:MapMarkerLayout.spread(anchors)}}
      const pixelBounds=instance.getPixelBounds(),padding=160,wanted=new Set();
      maxLayout.positions.forEach((position,i)=>{if(position.x>=pixelBounds.min.x-padding&&position.x<=pixelBounds.max.x+padding&&position.y>=pixelBounds.min.y-padding&&position.y<=pixelBounds.max.y+padding)wanted.add(i)});
      // Keep only nearby DOM nodes; retain existing icons while dragging the map.
      for(const [i,entry]of drawn)if(!wanted.has(i)){detail.removeLayer(list[i]);if(entry.leader)detail.removeLayer(entry.leader);drawn.delete(i)}
      for(const i of wanted){if(drawn.has(i))continue;const p=points[i],position=instance.unproject(maxLayout.positions[i],zoom),anchor=[-p.y,p.x];let leader=null;
        if(Math.hypot(maxLayout.positions[i].x-maxLayout.anchors[i].x,maxLayout.positions[i].y-maxLayout.anchors[i].y)>1)leader=L.polyline([anchor,position],{className:'map-marker-leader',color:'#f5d8ed',weight:1.2,opacity:.7,interactive:false}).addTo(detail);
        list[i].setLatLng(position).addTo(detail);drawn.set(i,{leader});
      }
    };
    const update=()=>{
      const atMax=instance.getZoom()>=instance.getMaxZoom();if(atMax===expanded){if(atMax)renderDetails();return}expanded=atMax;
      if(frame){cancelAnimationFrame(frame);frame=0}layer.clearLayers();group.clearLayers();detail.clearLayers();drawn.clear();
      if(atMax){detail.addTo(layer);renderDetails()}
      else{list.forEach((m,i)=>m.setLatLng([-points[i].y,points[i].x]));group.addLayers(list);group.addTo(layer);const selected=!isAdmin&&points.find(p=>p.id===selectedPoint);if(selected)marker(selected).addTo(layer)}
    };
    instance.on('zoomend',update);instance.on('moveend resize',()=>{if(expanded)renderDetails()});
    instance.on('move',()=>{if(expanded&&!frame)frame=requestAnimationFrame(()=>{frame=0;renderDetails()})});
    instance.on('unload',()=>{expanded=false;if(frame)cancelAnimationFrame(frame);drawn.clear()});
    update();return layer;
  }

  function labelLayer(instance,records,edit=false){
    instance.createPane('placeNames');instance.getPane('placeNames').style.zIndex='650';instance.getPane('placeNames').style.pointerEvents=edit?'auto':'none';
    const layer=L.layerGroup().addTo(instance);let signature='';
    const update=()=>{const arr=records.filter(l=>(edit||l.enabled!==false)&&(edit||instance.getZoom()>=(l.minZoom??0)));const next=arr.map(l=>l.id).join();if(next===signature)return;signature=next;layer.clearLayers();for(const l of arr){const text=edit?l:FrontLocale.label(l);const html=`<${edit?'button':'div'} ${edit?`data-studio="select" data-id="${esc(l.id)}"`:''} class="studio-place-name ${edit?'editable':''}" style="font-size:${Math.max(10,Math.min(36,l.size||16))}px;color:${/^#[0-9a-f]{6}$/i.test(l.color)?l.color:'#fff0d6'}"><strong>${esc(text.name)}</strong>${text.subtitle?`<small>${esc(text.subtitle)}</small>`:''}</${edit?'button':'div'}>`;L.marker([-l.y,l.x],{pane:'placeNames',interactive:edit,keyboard:false,icon:L.divIcon({className:'studio-place-marker',html,iconSize:[0,0]})}).addTo(layer)}};
    instance.on('zoomend',update);update();return layer;
  }
  function init(){
    const container=document.getElementById('leonida-map');if(!container)return;if(!window.L){document.getElementById('map-layer-status').textContent='The map could not load. Please refresh.';return}
    const setStatus=text=>{for(const id of ['map-layer-status','map-detail-status']){const el=document.getElementById(id);if(el)el.textContent=text}};
    map=create(container,lastView,setStatus);
    const controls=()=>{const plus=document.querySelector('[data-action="zoom-in"]'),minus=document.querySelector('[data-action="zoom-out"]');if(plus)plus.disabled=map.getZoom()>=map.getMaxZoom();if(minus)minus.disabled=map.getZoom()<=map.getMinZoom()};map.on('zoomend',controls);controls();
    if(nextBounds){map.fitBounds(nextBounds,{padding:[48,48],maxZoom:3,animate:false});nextBounds=null}
    if(nextFocus){const p=[...db.points,...db.labels].find(p=>p.id===nextFocus);if(p&&Number.isFinite(p.x)&&Number.isFinite(p.y))map.setView([-p.y,p.x],Math.max(3,map.getZoom()),{animate:false});nextFocus=null}
    if(visible)markers=clusters(map,visiblePoints(),false);
    if(MapStudio.labelsVisible)labelLayer(map,db.labels);
  }
  function initAdmin({kind,records,chosen,picking,onPick}){
    const container=document.getElementById('studio-map');if(!container||!window.L)return;adminRecords=records;
    admin=create(container,adminLastView);L.control.zoom({position:'topright',zoomInTitle:'放大',zoomOutTitle:'缩小'}).addTo(admin);
    if(kind==='points')clusters(admin,records,true);else labelLayer(admin,records,true);
    const selection=records.find(p=>p.id===chosen);if(selection&&Number.isFinite(selection.x)&&Number.isFinite(selection.y))L.circleMarker([-selection.y,selection.x],{radius:20,color:'#58a6ff',weight:3,fillOpacity:.16,interactive:false}).addTo(admin);
    if(adminNextFocus){adminLocate(adminNextFocus);adminNextFocus=null}
    admin.on('click',e=>{if(!picking||e.originalEvent.target.closest('.studio-pin,.studio-place-name,.studio-cluster,.leaflet-control'))return;const {lat,lng}=e.latlng;if(lng<0||lng>1200||lat>0||lat< -900){toast('请在地图范围内选择位置');return}onPick({x:+lng.toFixed(3),y:+(-lat).toFixed(3)})});
  }
  function toggle(value){visible=value;if(!value)selectedPoint=null;render()}
  function reset(){if(map)map.fitBounds(bounds,{padding:[28,28],animate:false})}
  function zoom(direction){if(map)map.setZoom(direction>0?Math.floor(map.getZoom())+1:Math.ceil(map.getZoom())-1)}
  function focus(id){visible=true;nextFocus=id}
  function fitRecords(records){visible=true;nextFocus=null;const points=records.filter(p=>Number.isFinite(p.x)&&Number.isFinite(p.y)),xs=points.map(p=>p.x),ys=points.map(p=>-p.y);nextBounds=points.length?[[Math.min(...ys),Math.min(...xs)],[Math.max(...ys),Math.max(...xs)]]:bounds}
  function adminFocus(id){adminNextFocus=id}
  function adminLocate(id){const p=adminRecords.find(p=>p.id===id);if(p&&(!Number.isFinite(p.x)||!Number.isFinite(p.y))){toast('该地点尚无位置，请使用“在地图上定位”');return}if(p&&admin)admin.setView([-p.y,p.x],Math.max(3,admin.getZoom()),{animate:false})}
  return{init,destroy,reset,zoom,focus,fitRecords,toggle,initAdmin,adminFocus,adminLocate,get visible(){return visible}};
})();
