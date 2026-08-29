process.env.BM_TEST = '1';
require('./server.js');
setTimeout(() => require('./combat-test.js'), 1200);
