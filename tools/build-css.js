// Merges the site's stylesheets, in the exact original cascade order, into public/css/bundle.css (minified).
// Run: npx esbuild is fetched on demand ->  node tools/build-css.js
const fs = require('fs'), path = require('path'), cp = require('child_process');
const ORDER = ['style','console-pro','parental','themes','aurora','roadmap','waonly','beta','beta-experience','beta-wa','redesign','social-gate','pricing-table','fresh','beta-motion'];
const dir = path.join(__dirname, '..', 'public', 'css');
const joined = ORDER.map((n) => fs.readFileSync(path.join(dir, n + '.css'), 'utf8')).join('\n');
const tmp = path.join(dir, '.bundle-src.css');
fs.writeFileSync(tmp, joined);
cp.execSync(`npx --yes esbuild "${tmp}" --minify --legal-comments=none --outfile="${path.join(dir, 'bundle.css')}"`, { stdio: 'inherit' });
fs.unlinkSync(tmp);
