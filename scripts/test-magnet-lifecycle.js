const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const geometry = require('../src/main/magnet-controller');
const { createMotionGuard } = require('../src/main/magnet-motion');
const source = fs.readFileSync(require.resolve('../src/main/main'), 'utf8');
function extract(name) {
  const start = source.indexOf('function '+name+'('), end=source.indexOf('\n}',start)+2;
  assert.ok(start>=0&&end>start,name);
  return source.slice(start,end);
}
const left={id:'L',scaleFactor:1,bounds:{x:-1920,y:0,width:1920,height:1080},workArea:{x:-1920,y:0,width:1920,height:1040}};
const right={id:'R',scaleFactor:1.5,bounds:{x:0,y:-100,width:1706,height:1060},workArea:{x:0,y:-100,width:1706,height:1020}};
let displays=[left,right], point={x:200,y:260}, clock=0,nextId=1, shapeFails=false;
const intervals=new Map(),timeouts=new Map(),frames=[],notices=[];
let native={x:-300,y:200,width:300,height:160};
const win={
  isDestroyed:()=>false,isVisible:()=>true,showInactive(){},
  getBounds:()=>({...native}),
  setShape(rects){if(shapeFails&&rects.length)throw Error('shape unavailable');frames.push({bounds:{...native},shape:JSON.parse(JSON.stringify(rects))});},
  webContents:{isDestroyed:()=>false,send:(name,value)=>notices.push([name,value])}
};
const ctx=vm.createContext({
  ...geometry,mainWindow:win,magnetState:{edge:'right',displayId:'L',displayScaleFactor:1,displayWorkArea:left.workArea,expanded:true,expandedBounds:{...native},meterSide:'left'},
  magnetMotion:createMotionGuard(),magnetGeometry:{sideVisible:7,keepMeter:false},magnetEnabled:()=>true,
  magnetUserMoveActive:false,magnetNativeResizeActive:false,magnetRendererResizeActive:false,magnetNativeMoveActive:false,magnetTopologyPending:false,magnetCollapseBlocked:false,magnetProgrammaticMove:false,
  magnetAnimationTimer:null,magnetRetractTimer:null,magnetMoveSettleTimer:null,magnetPollTimer:null,magnetMenuOpen:false,
  MAGNET_VISIBLE_STRIP:7,MAGNET_RETRACT_DELAY:0,MAGNET_ANIMATION_MS:210,
  screen:{getAllDisplays:()=>displays,getPrimaryDisplay:()=>displays[0],getDisplayMatching:(r)=>geometry.resolveDisplayForBounds(displays,r),getCursorScreenPoint:()=>point},
  process:{platform:'win32'},Date:{now:()=>clock},
  setInterval:f=>{const id=nextId++;intervals.set(id,f);return id;},clearInterval:id=>intervals.delete(id),
  setTimeout:f=>{const id=nextId++;timeouts.set(id,f);return id;},clearTimeout:id=>timeouts.delete(id),
  setMainWindowBoundsProgrammatically:r=>{native=Object.fromEntries(Object.entries(r).map(([k,v])=>[k,Math.round(v)]));},
  applyAlwaysOnTop(){},saveWindowState(){},windowStatePath(){return 'mock';},ensureMainWindowVisible(){throw Error('unexpected free recovery');}
});
for(const name of ['dockOwnerDisplay','rememberDisplay','magnetRuntimePayload','notifyMagnetState','stopMagnetAnimation','animateMainWindowTo','setMainWindowShape','magnetCollapsedBounds','recoverVisibleDock','clipDockFrame','cancelMagnetRetract','expandMagnetWindow','collapseMagnetWindow','scheduleMagnetRetract','pollMagnetCursor','reanchorMagnetWindow']) vm.runInContext(extract(name),ctx);
function step(ms){clock+=ms;for(const f of [...intervals.values()])f();}
assert.equal(ctx.dockOwnerDisplay().id,'L');
ctx.collapseMagnetWindow(); assert.equal(ctx.magnetMotion.phase,'collapsing'); assert.equal(intervals.size,1);
step(90); const stale=[...intervals.values()][0];
assert.ok(native.x>-300&&native.x<-7);
ctx.expandMagnetWindow();assert.equal(ctx.magnetMotion.phase,'expanding');
const before=JSON.stringify(native); stale();assert.equal(JSON.stringify(native),before,'cancelled frame cannot move the new animation');
step(250);assert.deepEqual(native,{x:-300,y:200,width:300,height:160}); assert.equal(intervals.size,0);
ctx.collapseMagnetWindow({immediate:true}); assert.equal(intervals.size,0,'immediate operation leaks no timer');
assert.equal(native.x,-7);assert.equal(ctx.dockOwnerDisplay().id,'L');
ctx.reanchorMagnetWindow();assert.equal(ctx.magnetState.displayId,'L');assert.equal(native.x,-7);
point={x:0,y:260};ctx.pollMagnetCursor();assert.equal(ctx.magnetState.expanded,false,'right monitor cannot trigger left owner');
point={x:-1,y:260};ctx.pollMagnetCursor();assert.equal(ctx.magnetState.expanded,true);step(300);
ctx.magnetUserMoveActive=true;point={x:200,y:300};ctx.pollMagnetCursor();assert.equal(ctx.magnetState.expanded,true,'drag cannot auto-retract');
ctx.reanchorMagnetWindow();assert.equal(ctx.magnetTopologyPending,true);
ctx.magnetUserMoveActive=false;ctx.reanchorMagnetWindow();assert.equal(ctx.magnetTopologyPending,false);
ctx.magnetRendererResizeActive=true;ctx.pollMagnetCursor();assert.equal(ctx.magnetState.expanded,true,"renderer resize cannot auto-retract");
ctx.magnetRendererResizeActive=false;
ctx.collapseMagnetWindow({immediate:true});displays=[right];ctx.reanchorMagnetWindow();
assert.equal(ctx.magnetState.displayId,'R');assert.equal(ctx.magnetState.expandedBounds.width,200);
assert.equal(native.x,right.workArea.x+right.workArea.width-7);
ctx.expandMagnetWindow({immediate:true});shapeFails=true;ctx.collapseMagnetWindow();
assert.equal(ctx.magnetState.expanded,true);assert.equal(ctx.magnetCollapseBlocked,true);assert.equal(intervals.size,0);
assert.ok(native.x>=right.workArea.x&&native.x+native.width<=right.workArea.x+right.workArea.width);
for(const frame of frames.filter(f=>f.bounds.x<0 && f.shape.length)){
  const display=geometry.resolveDisplayForBounds([left,right],frame.bounds);
  for(const region of frame.shape){
    assert.ok(frame.bounds.x+ (region.x+region.width)/display.scaleFactor <= 0.7,'native region cannot bleed into adjacent monitor');
  }
}
console.log('magnet-lifecycle-tests-passed');

// Bind the actual main.js native event callbacks to a fake BrowserWindow.
// Verify that a paused native Windows drag never settles until "moved".
const handlers={};let releases=0,retracts=0,moveTimers=0,stored=0;
Object.assign(ctx,{
  magnetProgrammaticMove:true,magnetProgrammaticMoveResetTimer:null,
  magnetNativeMoveActive:false,magnetNativeResizeActive:false,magnetUserMoveActive:false,
  magnetState:{edge:'right',displayId:'R',displayScaleFactor:1.5,displayWorkArea:right.workArea,
    expanded:true,expandedBounds:{...native},meterSide:'left'},
  scheduleMagnetMoveFinished(){moveTimers++;},
  handleMagnetMoveFinished(){releases++;ctx.magnetUserMoveActive=false;},
  scheduleMainWindowStateSave(){stored++;},
  cancelMagnetRetract(){retracts++;},
  magnetDisplay:(r)=>geometry.resolveDisplayForBounds(displays,r),
  notifyMagnetState(){},setMainWindowShape(){return true;},
});
vm.runInContext(extract('finishNativeMove'),ctx);
vm.runInContext(extract('finishNativeResize'),ctx);
win.on=(name,fn)=>handlers[name]=fn;
for(const name of ['will-move','move','moved','will-resize','resized']) {
  const pattern=new RegExp('  mainWindow\\.on\\("'+name+'", \\(\\) => \\{[\\s\\S]*?\\n  \\}\\);');
  const match=source.match(pattern);assert.ok(match,name);vm.runInContext(match[0],ctx);
}
handlers['will-move']();
assert.equal(ctx.magnetProgrammaticMove,false,'native gesture overrides old programmatic movement suppression');
assert.equal(ctx.magnetNativeMoveActive,true);
const firstOrigin=JSON.stringify(ctx.magnetDragOrigin);
native={...native,x:100,y:50};
handlers.move();handlers['will-move']();handlers.move();
assert.equal(JSON.stringify(ctx.magnetDragOrigin),firstOrigin,'drag baseline is captured once');
assert.equal(moveTimers,0,'no mid-drag settling timer on Windows');
assert.equal(releases,0);
handlers.moved();
assert.equal(releases,1);assert.equal(ctx.magnetNativeMoveActive,false);assert.equal(ctx.magnetDragOrigin,null);
handlers.moved();assert.equal(releases,1,'duplicate moved event does not settle twice');
assert.ok(stored>=2 && retracts>=1);
handlers['will-move']();handlers.move();
ctx.finishNativeMove();assert.equal(releases,2,'native end can complete when moved was missed');
handlers.moved();assert.equal(releases,2,'late moved after native end is a no-op');
ctx.finishNativeMove();assert.equal(releases,2);

console.log('native-gesture-order-tests-passed');
