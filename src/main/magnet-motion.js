// Motion generations are independent of Electron and renderer state: only the
// currently active generation may apply a frame or complete a transition.
function createMotionGuard() {
  let generation = 0;
  let phase = 'idle';
  return {
    get phase() { return phase; },
    begin(nextPhase) {
      phase = nextPhase;
      return ++generation;
    },
    isCurrent(token) { return generation === token && phase !== 'idle'; },
    finish(token) {
      if (generation !== token || phase === 'idle') return false;
      phase = 'idle';
      return true;
    },
    cancel() {
      ++generation;
      phase = 'idle';
    }
  };
}
module.exports = { createMotionGuard };
