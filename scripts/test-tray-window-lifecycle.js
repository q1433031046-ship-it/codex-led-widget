const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { app, BrowserWindow } = require("electron");

// Can also read the installed app.asar through Electron's filesystem support.
const source = fs.readFileSync(process.argv[2] || path.join(__dirname, "../src/main/main.js"), "utf8");
function extract(name) {
  const start = source.indexOf(`function ${name}(`);
  const end = source.indexOf("\n}", start);
  assert.ok(start >= 0 && end > start);
  return source.slice(start, end + 2);
}
app.setPath("userData", path.join(app.getPath("temp"), "codex-tray-lifecycle-test"));
app.whenReady().then(() => {
  let created = 0;
  const context = vm.createContext({
    mainWindow: null, isQuitting: false,
    createWindow() { created++; context.mainWindow = new BrowserWindow({ show: false }); },
    magnetEnabled: () => false, magnetState: {},
    ensureMainWindowVisible() {}, applyAlwaysOnTop() {},
    lastTrayQuota: null, displayPreferences: {}, isAlwaysOnTop: false,
    showStatsWindow() {}, showSettingsWindow() {}, app
  });
  vm.runInContext(`${extract("toggleWindow")}\n${extract("buildQuickMenuTemplate")}`, context);
  context.createWindow();
  context.mainWindow.destroy();
  // This reproduces the reported exception before the fix.
  assert.doesNotThrow(() => context.toggleWindow());
  assert.equal(created, 2);
  assert.equal(context.mainWindow.isDestroyed(), false);
  context.toggleWindow();
  assert.equal(context.mainWindow.isVisible(), true);
  context.toggleWindow();
  assert.equal(context.mainWindow.isVisible(), false);
  context.mainWindow.close();
  assert.doesNotThrow(() => context.buildQuickMenuTemplate());
  context.toggleWindow();
  assert.equal(created, 3);
  context.mainWindow.destroy();
  context.mainWindow = null;
  context.toggleWindow();
  assert.equal(created, 4);
  context.mainWindow.destroy();
  const cleanupCalls = [];
  Object.assign(context, {
    stopMagnetAnimation() { cleanupCalls.push("animation"); },
    cancelMagnetRetract() { cleanupCalls.push("retract"); },
    rebuildTrayMenu() { cleanupCalls.push("menu"); },
    clearTimeout() {}, mainWindowStateSaveTimer: null,
    magnetProgrammaticMoveResetTimer: null, magnetProgrammaticMove: true,
    magnetNativeMoveActive: false, magnetNativeResizeActive: false,
    magnetUserMoveActive: false, magnetRendererResizeActive: false, magnetDragOrigin: null
  });
  const closedHandler = source.match(/mainWindow\.on\("closed", \(\) => \{[\s\S]*?\n  \}\);/);
  assert.ok(closedHandler, "main window must clear its reference on closed");
  context.createWindow();
  vm.runInContext(closedHandler[0], context);
  context.mainWindow.close();
  assert.equal(context.mainWindow, null);
  assert.equal(context.magnetProgrammaticMove, false);
  assert.deepEqual(cleanupCalls, ["animation", "retract", "menu"]);
  assert.doesNotThrow(() => context.buildQuickMenuTemplate());
  context.isQuitting = true;
  context.toggleWindow();
  assert.equal(created, 5);
  console.log("tray-window-lifecycle-runtime-passed");
  app.exit(0);
}).catch((error) => { console.error(error); app.exit(1); });
