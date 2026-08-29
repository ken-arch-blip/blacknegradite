process.env.BM_TEST = '1';
require('./server.js');
setTimeout(() => require('./stress-test.js'), 1200);
