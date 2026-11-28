// The board's saved setup, as one JSON file in the app's data folder.
// Writes are atomic (temp file + rename) and the previous version is kept as .bak.
const fs = require('fs');
const path = require('path');

function createStateStore(dir) {
  const file = path.join(dir, 'board-state.json');
  const bak = file + '.bak';
  const read = f => JSON.parse(fs.readFileSync(f, 'utf8'));
  const ok = o => o && typeof o === 'object' && !Array.isArray(o);
  return {
    file,
    load() {
      for (const f of [file, bak]) { try { const o = read(f); if (ok(o)) return o; } catch {} }
      return null;
    },
    save(obj) {
      if (!ok(obj)) return false;
      fs.mkdirSync(dir, { recursive: true });
      const tmp = file + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(obj));
      if (fs.existsSync(file)) { try { fs.copyFileSync(file, bak); } catch {} }
      fs.renameSync(tmp, file);
      return true;
    },
  };
}
module.exports = { createStateStore };
