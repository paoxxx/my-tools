const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const main = read('main.js');
const installer = read('scripts/install-app.sh');
const pkg = JSON.parse(read('package.json'));
const failures = [];

const expect = (condition, message) => { if (!condition) failures.push(message); };
expect(pkg.name === 'notepro-next', 'package name is not isolated');
expect(pkg.productName === 'NotePro-Next', 'product name is not NotePro-Next');
expect(main.includes("app.setPath('userData', path.join(app.getPath('appData'), 'NotePro-Next'))"), 'userData path is not isolated');
expect(main.includes("path.join(app.getPath('documents'), 'NotePro-Next')"), 'documents path is not isolated');
expect(!main.includes("path.join(app.getPath('documents'), '笔记软件')"), 'main process still points to original note data');
expect(installer.includes('/Applications/NotePro-Next.app'), 'installer target is not isolated');
expect(!installer.includes('/Applications/Note Pro.app'), 'installer can target the original app');
expect(!installer.includes('/Applications/笔记软件.app'), 'installer can target the legacy app');
expect(installer.includes('com.laobob.notepro-next'), 'bundle identifier is not isolated');

for (const file of [
  'main.js', 'preload.js', 'docx.js', 'share-files.js',
  'src/mind/xmind-codec.js', 'src/mind/store.js',
  'src/pdf/library.js', 'src/browser/incognito.js', 'src/lesson/manager.js', 'src/recorder/manager.js', 'src/recorder/doubao-asr.js', 'src/recorder/transcript.js', 'src/recorder/meeting-link.js', 'src/controller/bridge.js',
  'controller/main.js', 'controller/preload.js', 'controller/controller.js', 'controller/sidebar.js', 'controller/lessons.js',
  ...fs.readdirSync(path.join(root, 'src/js')).filter((x) => x.endsWith('.js')).map((x) => `src/js/${x}`),
]) {
  try { new Function(read(file)); } catch (error) { failures.push(`${file}: ${error.message}`); }
}

if (failures.length) {
  console.error(failures.map((x) => `FAIL: ${x}`).join('\n'));
  process.exit(1);
}
console.log('OK: NotePro-Next identity, data paths, installer target, and JavaScript syntax are isolated.');
