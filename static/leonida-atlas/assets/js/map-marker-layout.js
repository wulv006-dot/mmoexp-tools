/* Separate crowded icons in screen pixels without changing saved map coordinates. */
const MapMarkerLayout=(()=>{
  function spread(anchors){
    const spacing=36,cells=new Map(),key=(x,y)=>`${x},${y}`,cell=p=>[Math.floor(p.x/spacing),Math.floor(p.y/spacing)];
    const free=p=>{const [x,y]=cell(p);for(let dx=-1;dx<=1;dx++)for(let dy=-1;dy<=1;dy++)for(const other of cells.get(key(x+dx,y+dy))||[])if(Math.hypot(p.x-other.x,p.y-other.y)<spacing-.01)return false;return true};
    return anchors.map(anchor=>{
      let position={x:anchor.x,y:anchor.y};
      // Nearest available ring; co-located records get their own selectable icon.
      for(let ring=1;!free(position);ring++){
        const radius=spacing*ring,count=Math.ceil(2*Math.PI*radius/spacing);
        for(let i=0;i<count;i++){const angle=-Math.PI/2+i*2*Math.PI/count;position={x:anchor.x+Math.cos(angle)*radius,y:anchor.y+Math.sin(angle)*radius};if(free(position))break}
      }
      const [x,y]=cell(position),bucket=key(x,y);if(!cells.has(bucket))cells.set(bucket,[]);cells.get(bucket).push(position);return position;
    });
  }
  return{spread};
})();
