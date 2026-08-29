process.env.BM_TEST = '1';
process.env.CHROME_PATH = '/opt/pw-browsers/chromium-1194/chrome-linux/chrome';
require('./server.js');
setTimeout(() => require('./browser-stress.js'), 1200);
