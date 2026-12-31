/* Runs the solver off the main thread so the UI never freezes. */
importScripts('solver.js');
var ready = false;
function ensure() { if (!ready) { self.RubikSolver.init(); ready = true; } }
self.onmessage = function (e) {
  var d = e.data || {};
  try {
    if (d.type === 'init') { ensure(); self.postMessage({ type: 'ready' }); return; }
    if (d.type === 'solve') {
      ensure();
      var moves = self.RubikSolver.solve(d.facelets, { timeLimit: 2500, target: 20 });
      self.postMessage({ type: 'solved', id: d.id, moves: moves });
    }
  } catch (err) {
    self.postMessage({ type: 'error', id: d.id, message: err && err.message ? err.message : String(err) });
  }
};
