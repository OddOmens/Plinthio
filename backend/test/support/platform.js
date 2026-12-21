// Loaded before every test file (see "test" in package.json).
//
// Windows won't delete a file that is still open, and a test's SQLite database stays open
// until its process ends, so removing the test's temp folder in an after() hook fails with
// EPERM there even though every test passed. On Windows only, a temp folder that can't be
// removed yet is left for the system's temp cleanup instead of failing the run.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

if (process.platform === 'win32') {
  const tmp = path.resolve(os.tmpdir()).toLowerCase();
  const rmSync = fs.rmSync;
  fs.rmSync = function tolerantRmSync(target, options) {
    try {
      return rmSync.call(fs, target, options);
    } catch (err) {
      const inTemp = path.resolve(String(target)).toLowerCase().startsWith(tmp);
      if (inTemp && (err.code === 'EPERM' || err.code === 'EBUSY')) return undefined;
      throw err;
    }
  };
}
