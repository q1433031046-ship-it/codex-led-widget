const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const { scaleShapeRects, expandedShapeRects, collapsedShapeRects, constrainBoundsToWorkArea, planDragPlacement } = require("../src/main/magnet-controller");

const bounds = { x: 2560, y: 400, width: 300, height: 180 };
const area = { x: 2560, y: 359, width: 1708, height: 1019 };
for (const scale of [1, 1.25, 1.5, 2]) {
  assert.deepEqual(scaleShapeRects(expandedShapeRects(bounds, area), scale), [
    { x: 0, y: 0, width: 300 * scale, height: 180 * scale }
  ]);
  for (const edge of ["left", "right", "top", "bottom"]) {
    const [shape] = scaleShapeRects(collapsedShapeRects(bounds, edge, { strip: 7 }), scale);
    assert.ok(shape.width > 0 && shape.height > 0);
    assert.ok(shape.x + shape.width <= Math.round(bounds.width * scale));
    assert.ok(shape.y + shape.height <= Math.round(bounds.height * scale));
    if (edge === "left") assert.equal(shape.x + shape.width, Math.round(bounds.width * scale));
    if (edge === "top") assert.equal(shape.y + shape.height, Math.round(bounds.height * scale));
  }
}
const source = fs.readFileSync(require.resolve("../src/main/main.js"), "utf8");
const start = source.indexOf("function setMainWindowShape(");
const fn = source.slice(start, source.indexOf("\n}", start) + 2);
let shape;
const context = vm.createContext({
  mainWindow: { isDestroyed: () => false, getBounds: () => bounds, setShape: (r) => { shape = r; } },
  magnetState: { edge: "left", expanded: true }, magnetUserMoveActive: false, magnetNativeResizeActive: false,
  magnetEnabled: () => true, magnetGeometry: { keepMeter: false, sideVisible: 7 },
  MAGNET_VISIBLE_STRIP: 7, dockOwnerDisplay: () => ({ workArea: area }),
  screen: { getDisplayMatching: () => ({ scaleFactor: 1.5 }) },
  process: { platform: "win32" }, scaleShapeRects, expandedShapeRects, collapsedShapeRects
});
vm.runInContext(fn, context);
context.setMainWindowShape("expanded");
assert.equal(shape[0].width, 450, "native shape must cover all 450 physical pixels at 150% DPI");
context.setMainWindowShape("collapsed");
assert.equal(shape[0].x + shape[0].width, 450);
context.magnetUserMoveActive = true;
context.setMainWindowShape("expanded");
assert.equal(shape.length, 0, "drag clears the previous native region");
context.magnetUserMoveActive = false;
context.magnetState.edge = null;
context.setMainWindowShape("expanded");
assert.equal(shape.length, 0, "free window must not clip at screen seams");
const finishStart = source.indexOf("function handleMagnetMoveFinished(");
vm.runInContext(source.slice(finishStart, source.indexOf("\n}", finishStart) + 2), context);
Object.assign(context, {
  magnetEnabled: () => false, magnetProgrammaticMove: false,
  constrainBoundsToWorkArea, planDragPlacement, magnetDragOrigin:null, MAGNET_SNAP_DISTANCE:30,MAGNET_CORNER_HYSTERESIS:10,
  magnetDisplay:()=>({id:1,workArea:area,scaleFactor:1.5}),sameDisplayId:(a,b)=>a===b,rememberDisplay(){},
  undockMainWindow(){context.setMainWindowShape("expanded");},
  saveWindowState() {}, windowStatePath: () => "unused",
  setMainWindowBoundsProgrammatically: (value) => Object.assign(bounds, value)
});
context.screen.getDisplayMatching = () => ({ workArea: area, scaleFactor: 1.5 });
bounds.x = area.x + area.width - 40;
context.handleMagnetMoveFinished();
assert.equal(bounds.x + bounds.width, area.x + area.width, "release keeps the complete free window on the target display");
assert.equal(shape.length, 0);
console.log("shape-dpi-tests-passed");
