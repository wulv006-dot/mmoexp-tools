"use strict";
const el = id => document.getElementById(id);
const prefix = "mmoexp.leonida.v1.";
const personal = "my-pin";
const mobile = matchMedia("(max-width:720px)");
const quiet = matchMedia("(prefers-reduced-motion:reduce)").matches;
const map = L.map("map",{crs:L.CRS.Simple,minZoom:-1,maxZoom:7,zoomSnap:.25,zoomControl:false,attributionControl:false,zoomAnimation:!quiet,fadeAnimation:!quiet,maxBounds:[[-860,110],[-125,720]],maxBoundsViscosity:.9});
const markers = L.layerGroup().addTo(map);
const names = L.layerGroup().addTo(map);
const state = new Map();
let atlas, records = [], filtered = [], limit = 35, selected = null, placing = false, pendingPosition, specificIds;
const fmt = n => n.toLocaleString("en-US");
const latlng = p => [-p.y,p.x];
const normalize = s => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();
const at = (id,key) => state.get(key+"."+id);
function readState(){
  state.clear();
  try {
    for(let i=0;i<localStorage.length;i++){
      const key=localStorage.key(i);
      if(key && key.startsWith(prefix)) {
        try {state.set(key.slice(prefix.length), JSON.parse(localStorage.getItem(key)));} catch {}
      }
    }
  } catch {}
}
function write(id,key,value){
  const name=key+"."+id;
  try {
    if(value){localStorage.setItem(prefix+name,JSON.stringify(value));state.set(name,value);}
    else{localStorage.removeItem(prefix+name);state.delete(name);}
    return true;
  } catch {el("feedback").textContent="This browser could not save the change.";return false;}
}
function setEntries(){
  const pins=[...state.entries()].filter(([key,p])=>key.startsWith("pin.") && p && typeof p.id==="string" && typeof p.name==="string" && Number.isFinite(p.x) && Number.isFinite(p.y)).map(([,p])=>p);
  records=[...atlas.points,...pins].sort((a,b)=>a.name.localeCompare(b.name,"en"));
}
function fit(){map.fitBounds([[-775,205],[-212,609]],{padding:[28,28],animate:false});}
function closeExplorer(){if(el("drawer").open)el("drawer").close();}
function placeExplorer(){
  closeExplorer();
  (mobile.matches?el("drawer"):el("sidebar")).append(el("explorer"));
  map.invalidateSize();
}
function button(label, handler){
  const b=document.createElement("button");b.type="button";b.textContent=label;b.addEventListener("click",handler);return b;
}
function refresh(reset=true){
  const words=normalize(el("search").value.trim()).split(/\s+/).filter(Boolean);
  const group=el("category").value, collection=el("collection").value;
  filtered=records.filter(p=>{
    if(specificIds && !specificIds.has(p.id))return false;
    if(group && p.kind!==group)return false;
    if(collection==="personal" && p.kind!==personal)return false;
    if(collection==="saved" && !at(p.id,"saved"))return false;
    if(collection==="found" && !at(p.id,"found"))return false;
    if(collection==="unfound" && at(p.id,"found"))return false;
    const text=normalize([p.name,p.type,p.area,atlas.kinds[p.kind]?.name].join(" "));
    return words.every(w=>text.includes(w));
  });
  if(reset)limit=35;
  el("total").textContent=fmt(filtered.length)+(filtered.length===1?" location":" locations");
  el("found-total").textContent=fmt(records.filter(p=>at(p.id,"found")).length)+" found";
  renderList();drawMap();
}
function renderList(){
  const root=el("results");root.replaceChildren();
  if(specificIds)root.append(button("Clear map selection",()=>{specificIds=null;refresh();}));
  if(!filtered.length){
    const no=document.createElement("p");no.textContent="No locations match these filters.";root.append(no);
    root.append(button("Reset filters",resetFilters));
  }
  for(const p of filtered.slice(0,limit)){
    const row=button(p.name,()=>openPoint(p));row.className="row";
    if(selected?.id===p.id)row.setAttribute("aria-current","true");
    const sub=document.createElement("span");sub.className="sub";
    sub.textContent=[p.type,p.area,at(p.id,"found")?"Found":null,at(p.id,"saved")?"Saved":null].filter(Boolean).join(" / ");
    row.append(sub);root.append(row);
  }
  el("more").hidden=limit>=filtered.length;
}
function resetFilters(){el("search").value="";el("category").value="";el("collection").value="";specificIds=null;refresh();}
function openPoint(p,updateUrl=true){
  closeExplorer();selected=p;el("detail").hidden=false;el("detail-type").textContent=atlas.kinds[p.kind]?.name || "Personal pin";
  el("place-name").textContent=p.name;el("place-area").textContent=[p.type,p.area].filter(Boolean).join(" / ");
  el("description").textContent=p.description || "";el("note").value=at(p.id,"note") || "";
  el("feedback").textContent="";updateActions();
  if(updateUrl){const u=new URL(location.href);u.searchParams.delete("place");if(p.kind!==personal)u.searchParams.set("place",p.id);history.replaceState(null,"",u);}
  const zoom=Math.max(4,map.getZoom());map.setView(latlng(p),zoom,{animate:false});
  if(mobile.matches)map.panBy([0,Math.min(95,map.getSize().y*.15)],{animate:false});
  drawMap();renderList();el("place-name").focus({preventScroll:true});
}
function updateActions(){
  for(const [key,on,off] of [["found","Found","Mark found"],["saved","Saved","Save"]]){
    const b=el(key==="saved"?"save":key), active=!!at(selected.id,key);
    b.textContent=active?on:off;b.setAttribute("aria-pressed",String(active));
  }
  el("share").hidden=selected.kind===personal;
}
function closeDetail(){selected=null;el("detail").hidden=true;const u=new URL(location.href);u.searchParams.delete("place");history.replaceState(null,"",u);renderList();drawMap();}
function drawMap(){
  if(!atlas)return;
  markers.clearLayers();names.clearLayers();
  const z=map.getZoom(), bounds=map.getBounds().pad(.12);
  const cell=z>=6?26:z>=3?46:z>=1.5?80:130, buckets=new Map();
  for(const p of filtered){
    if(!bounds.contains(latlng(p)))continue;
    const px=map.project(latlng(p),z);
    const key=Math.floor(px.x/cell)+","+Math.floor(px.y/cell);
    if(!buckets.has(key))buckets.set(key,[]);
    buckets.get(key).push(p);
  }
  for(const items of buckets.values()){
    const n=items.length,p=items[0];
    const point=n===1?latlng(p):[-items.reduce((v,i)=>v+i.y,0)/n,items.reduce((v,i)=>v+i.x,0)/n];
    const size=n===1?19:n<10?24:n<100?30:35;
    const sign=n>1?String(n):at(p.id,"found")?"✓":p.kind===personal?"+":"•";
    const style=n===1?" single"+(at(p.id,"found")?" checked":"")+(p.kind===personal?" personal":""):"";
    const mark=L.marker(point,{icon:L.divIcon({className:"spot-icon",iconSize:[size,size],html:'<span class="spot'+style+'">'+sign+'</span>'}),keyboard:false,title:n===1?p.name:n+" locations",bubblingMouseEvents:false}).addTo(markers);
    mark.on("click",()=>{
      if(placing){promptPin(L.latLng(point));return;}
      if(n===1){openPoint(p);return;}
      if(z<6){map.setView(point,Math.min(7,z+1.5),{animate:!quiet});return;}
      specificIds=new Set(items.map(i=>i.id));refresh();if(mobile.matches)el("drawer").showModal();else el("results").scrollIntoView({block:"nearest"});
    });
  }
  if(selected){
    L.circleMarker(latlng(selected),{radius:14,color:"#ffd8a4",weight:3,fill:false,interactive:false,pane:"markerPane"}).addTo(markers);
  }
  for(const p of atlas.labels){
    if(!bounds.contains(latlng(p)) || (z<1.5 && !["Vice City","Port Gellhorn","Key Lento"].includes(p.name)))continue;
    const label=document.createElement("span");label.textContent=p.name;
    L.marker(latlng(p),{interactive:false,keyboard:false,zIndexOffset:-800,icon:L.divIcon({className:"district",iconSize:[110,18],iconAnchor:[55,-14],html:label})}).addTo(names);
  }
}
function promptPin(pos){placing=false;el("instruction").hidden=true;pendingPosition=pos;el("pin-name").value="";el("pin-dialog").showModal();el("pin-name").focus();}
async function init(){
  const response=await fetch("atlas.json");if(!response.ok)throw Error("data");
  atlas=await response.json();readState();setEntries();
  const Tiles=L.TileLayer.extend({getTileUrl(c){
    const r=atlas.tiles[c.z];
    if(!r||c.x<r[0]||c.x>=r[1]||c.y<r[2]||c.y>=r[3])return "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";
    return "tiles/"+c.z+"/"+c.x+"-"+c.y+".webp";
  }});
  new Tiles("",{minZoom:-1,maxZoom:7,minNativeZoom:0,maxNativeZoom:4,noWrap:true}).addTo(map);fit();
  const present=new Set(records.map(p=>p.kind));present.delete(personal);
  for(const p of atlas.labels)el("district").add(new Option(p.name,p.name));
  for(const k of [...present].map(key=>atlas.kinds[key]).sort((a,b)=>a.name.localeCompare(b.name))){
    el("category").add(new Option(k.name,k.key));
  }
  map.on("moveend zoomend",drawMap);map.on("click",e=>{if(placing)promptPin(e.latlng);});
  refresh();const id=new URL(location.href).searchParams.get("place"),p=records.find(i=>i.id===id);
  if(p)openPoint(p,false);
}
placeExplorer();mobile.addEventListener("change",placeExplorer);
el("open-menu").onclick=()=>el("drawer").showModal();el("close-menu").onclick=closeExplorer;
el("about").onclick=()=>el("credit-dialog").showModal();
el("drawer").onclick=e=>{if(e.target===el("drawer") && e.clientX>el("drawer").getBoundingClientRect().right)closeExplorer();};
el("search").oninput=el("collection").onchange=el("category").onchange=()=>{specificIds=null;if(atlas)refresh();};
el("more").onclick=()=>{limit+=50;renderList();};
el("plus").onclick=()=>map.zoomIn(1);el("minus").onclick=()=>map.zoomOut(1);el("fit").onclick=fit;
el("district").onchange=()=>{
  const place=atlas?.labels.find(p=>p.name===el("district").value);
  if(place){closeExplorer();map.setView(latlng(place),3.75,{animate:false});}
  el("district").value="";
};
el("close-detail").onclick=()=>{closeDetail();map.getContainer().focus();};
for(const [id,key] of [["save","saved"],["found","found"]])el(id).onclick=()=>{if(selected && write(selected.id,key,!at(selected.id,key))){updateActions();refresh(false);}};
el("note").oninput=()=>{if(selected)write(selected.id,"note",el("note").value);};
el("share").onclick=async()=>{try {await navigator.clipboard.writeText(location.href);el("feedback").textContent="Link copied.";}catch{el("feedback").textContent=location.href;}};
el("add-pin").onclick=()=>{if(!atlas)return;placing=true;el("instruction").hidden=false;el("detail").hidden=true;};
el("cancel-pin").onclick=()=>{placing=false;el("instruction").hidden=true;if(selected)el("detail").hidden=false;};
el("center-pin").onclick=()=>promptPin(map.getCenter());
el("dismiss-pin").onclick=()=>el("pin-dialog").close();
el("pin-form").onsubmit=e=>{
  e.preventDefault();const name=el("pin-name").value.trim();if(!name)return;
  const p={id:"my-"+crypto.randomUUID(),name,type:"Personal pin",kind:personal,x:pendingPosition.lng,y:-pendingPosition.lat};
  if(!write(p.id,"pin",p)){el("pin-name").setCustomValidity("This browser could not save your pin.");el("pin-name").reportValidity();return;}
  el("pin-dialog").close();setEntries();resetFilters();openPoint(p);
};
el("pin-name").oninput=()=>el("pin-name").setCustomValidity("");
addEventListener("storage",e=>{if(atlas&&(!e.key||e.key.startsWith(prefix))){readState();setEntries();refresh(false);if(selected){updateActions();if(document.activeElement!==el("note"))el("note").value=at(selected.id,"note")||"";}}});
init().catch(()=>{el("total").textContent="Map data could not load.";el("results").replaceChildren(button("Try again",()=>location.reload()));});
