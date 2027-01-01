/* SRS ROYALE — MISTWOOD FOREST VISUAL UPGRADE */
(()=>{
 try{
  const trailPoints=trailCurve.getPoints(72),creekPoints=creekCurve.getPoints(72);
  const curveDistance=(x,z,points)=>{
   let best=1e9;
   for(let i=0;i<points.length-1;i++){
    const a=points[i],b=points[i+1],vx=b.x-a.x,vz=b.z-a.z,den=vx*vx+vz*vz||1;
    const t=THREE.MathUtils.clamp(((x-a.x)*vx+(z-a.z)*vz)/den,0,1);
    best=Math.min(best,Math.hypot(x-a.x-vx*t,z-a.z-vz*t));
   }
   return best;
  };
  const terrainLift=(x,z)=>{
   const broad=Math.sin(x*.034+Math.sin(z*.021)*1.3)*Math.cos(z*.039-x*.013)*.19;
   const detail=(Math.sin((x+z)*.12)+Math.cos((x-z)*.105))*.035;
   const routeFade=THREE.MathUtils.smoothstep(Math.min(curveDistance(x,z,trailPoints),curveDistance(x,z,creekPoints)),3.5,13);
   let clearingFade=1;
   for(const c of clearings){const d=Math.hypot(x-c.x,z-c.z);clearingFade*=THREE.MathUtils.smoothstep(d,c.r-1,c.r+10);}
   return (broad+detail)*routeFade*clearingFade;
  };
  const size=1024,canvas=document.createElement('canvas');canvas.width=canvas.height=size;
  const ctx=canvas.getContext('2d',{alpha:false}),image=ctx.createImageData(size,size);
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
   const i=(y*size+x)*4;
   const wave=Math.sin(x*.022+Math.sin(y*.017)*1.4)*.5+Math.cos(y*.027-x*.012)*.32+Math.sin((x+y)*.065)*.18;
   const n=(Math.random()-.5)*22;
   image.data[i]=Math.max(0,38+wave*13+n*.48);
   image.data[i+1]=Math.max(0,66+wave*19+n);
   image.data[i+2]=Math.max(0,41+wave*10+n*.44);
   image.data[i+3]=255;
  }
  ctx.putImageData(image,0,0);
  for(let i=0;i<460;i++){
   const x=Math.random()*size,y=Math.random()*size,r=10+Math.random()*82;
   const g=ctx.createRadialGradient(x,y,1,x,y,r);
   g.addColorStop(0,['rgba(115,145,70,.27)','rgba(126,91,54,.24)','rgba(22,48,27,.27)'][i%3]);
   g.addColorStop(1,'rgba(25,47,28,0)');ctx.fillStyle=g;ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);ctx.fill();
  }
  for(let i=0;i<48000;i++){
   const x=Math.random()*size,y=Math.random()*size,r=.35+Math.random()*1.8;
   ctx.globalAlpha=.07+Math.random()*.19;ctx.fillStyle=['#b0a477','#d2bd8e','#17291d','#71824b','#806346'][i%5];
   ctx.beginPath();ctx.ellipse(x,y,r,r*(.45+Math.random()*.8),Math.random()*Math.PI,0,Math.PI*2);ctx.fill();
  }
  for(let i=0;i<3200;i++){
   const x=Math.random()*size,y=Math.random()*size,a=Math.random()*Math.PI*2,len=2+Math.random()*8,w=.8+Math.random()*2.2;
   ctx.save();ctx.translate(x,y);ctx.rotate(a);ctx.globalAlpha=.18+Math.random()*.28;
   ctx.fillStyle=['#b18b50','#807b43','#536a37','#a56e48','#c4a06a'][i%5];
   ctx.beginPath();ctx.moveTo(-len,0);ctx.quadraticCurveTo(-len*.15,-w*1.8,len,0);ctx.quadraticCurveTo(-len*.15,w*1.8,-len,0);ctx.fill();
   ctx.strokeStyle='rgba(32,48,25,.38)';ctx.lineWidth=.45;ctx.beginPath();ctx.moveTo(-len,0);ctx.lineTo(len,0);ctx.stroke();ctx.restore();
  }
  ctx.globalAlpha=1;
  const soilMap=new THREE.CanvasTexture(canvas);soilMap.wrapS=soilMap.wrapT=THREE.RepeatWrapping;soilMap.repeat.set(10,10);
  soilMap.colorSpace=THREE.SRGBColorSpace;soilMap.anisotropy=Math.min(isMobile?8:12,renderer.capabilities.getMaxAnisotropy());
  const bumpCanvas=document.createElement('canvas');bumpCanvas.width=bumpCanvas.height=768;
  const bctx=bumpCanvas.getContext('2d'),bumpImage=bctx.createImageData(768,768);
  for(let y=0;y<768;y++)for(let x=0;x<768;x++){
   const i=(y*768+x)*4,v=128+Math.sin(x*.035+Math.sin(y*.021))*13+Math.cos(y*.043-x*.018)*9+(Math.random()-.5)*19;
   bumpImage.data[i]=bumpImage.data[i+1]=bumpImage.data[i+2]=Math.max(0,Math.min(255,v));bumpImage.data[i+3]=255;
  }
  bctx.putImageData(bumpImage,0,0);
  const soilBump=new THREE.CanvasTexture(bumpCanvas);soilBump.wrapS=soilBump.wrapT=THREE.RepeatWrapping;soilBump.repeat.set(10,10);
  soilBump.anisotropy=Math.min(8,renderer.capabilities.getMaxAnisotropy());
  const terrain=new THREE.PlaneGeometry(280,280,isMobile?104:152,isMobile?104:152),positions=terrain.attributes.position;
  for(let i=0;i<positions.count;i++)positions.setZ(i,terrainLift(positions.getX(i),-positions.getY(i)));
  positions.needsUpdate=true;terrain.computeVertexNormals();terrain.computeBoundingSphere();
  ground.geometry.dispose();ground.geometry=terrain;
  ground.material.map=soilMap;ground.material.bumpMap=soilBump;ground.material.bumpScale=.18;ground.material.roughness=.985;
  ground.material.color.set(0xffffff);ground.material.needsUpdate=true;
  const grass=worldGroup.getObjectByName('SRS Ultra Instanced Grass');
  if(grass&&grass.isInstancedMesh){
   const matrix=new THREE.Matrix4(),p=new THREE.Vector3(),q=new THREE.Quaternion(),sc=new THREE.Vector3();
   for(let i=0;i<grass.count;i++){
    grass.getMatrixAt(i,matrix);matrix.decompose(p,q,sc);p.y+=terrainLift(p.x,p.z);matrix.compose(p,q,sc);grass.setMatrixAt(i,matrix);
   }
   grass.instanceMatrix.needsUpdate=true;grass.computeBoundingSphere();
  }
  const leafGeo=new THREE.BufferGeometry();
  leafGeo.setAttribute('position',new THREE.Float32BufferAttribute([-.24,0,0,0,.075,.018,.24,0,0,0,-.075,.018,0,0,.052],3));
  leafGeo.setIndex([0,1,4,1,2,4,2,3,4,3,0,4]);leafGeo.computeVertexNormals();
  const leafMat=new THREE.MeshStandardMaterial({color:0xffffff,roughness:.97,side:THREE.DoubleSide});
  const leafCount=isMobile?2200:4200,leaves=new THREE.InstancedMesh(leafGeo,leafMat,leafCount),dummy=new THREE.Object3D(),color=new THREE.Color();
  const leafColors=[0x9b7746,0xb28b55,0x7b773f,0x465d32,0x6f5738,0xc1a06a,0x536b3b];let placed=0,tries=0;
  while(placed<leafCount&&tries<leafCount*5){
   tries++;const x=(Math.random()-.5)*266,z=(Math.random()-.5)*266;
   if(inClearing(x,z)||Math.hypot(x,z-17)<24||curveDistance(x,z,trailPoints)<3.6||curveDistance(x,z,creekPoints)<2.8)continue;
   dummy.position.set(x,-.105+terrainLift(x,z),z);dummy.rotation.set(-Math.PI/2,0,Math.random()*Math.PI*2);
   const s=.55+Math.random()*1.6;dummy.scale.set(s,s*(.65+Math.random()*.6),s);dummy.updateMatrix();leaves.setMatrixAt(placed,dummy.matrix);
   color.setHex(leafColors[(Math.random()*leafColors.length)|0]);color.multiplyScalar(.82+Math.random()*.32);leaves.setColorAt(placed,color);placed++;
  }
  leaves.count=placed;leaves.instanceMatrix.needsUpdate=true;if(leaves.instanceColor)leaves.instanceColor.needsUpdate=true;
  leaves.frustumCulled=false;worldGroup.add(leaves);
  const pebbleGeo=new THREE.DodecahedronGeometry(.12,0),pebbleMat=new THREE.MeshStandardMaterial({color:0xffffff,roughness:.95});
  const pebbleCount=isMobile?700:1400,pebbles=new THREE.InstancedMesh(pebbleGeo,pebbleMat,pebbleCount),stoneColors=[0x667064,0x898575,0x554f43,0x786a54,0x9a947f];
  placed=0;tries=0;
  while(placed<pebbleCount&&tries<pebbleCount*5){
   tries++;const x=(Math.random()-.5)*266,z=(Math.random()-.5)*266;
   if(inClearing(x,z)||Math.hypot(x,z-17)<23||curveDistance(x,z,trailPoints)<3.8||curveDistance(x,z,creekPoints)<3)continue;
   dummy.position.set(x,-.12+terrainLift(x,z)+.045,z);dummy.rotation.set(Math.random()*Math.PI,Math.random()*Math.PI,Math.random()*Math.PI);
   dummy.scale.set(.65+Math.random()*1.5,.55+Math.random()*.9,.7+Math.random()*1.2);dummy.updateMatrix();pebbles.setMatrixAt(placed,dummy.matrix);
   color.setHex(stoneColors[(Math.random()*stoneColors.length)|0]);pebbles.setColorAt(placed,color);placed++;
  }
  pebbles.count=placed;pebbles.instanceMatrix.needsUpdate=true;if(pebbles.instanceColor)pebbles.instanceColor.needsUpdate=true;
  pebbles.frustumCulled=false;pebbles.receiveShadow=true;worldGroup.add(pebbles);
  console.info('SRS Mistwood terrain and forest-floor detail upgraded');
 }catch(error){console.warn('SRS forest visual patch skipped safely:',error);}
})();