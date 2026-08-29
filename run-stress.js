process.env.BM_TEST = '1';
process.env.BM_DATA_DIR = require('os').tmpdir() + '/blackmark-test-data';
require('./server.js');
setTimeout(() => require('./stress-test.js'), 1200);
