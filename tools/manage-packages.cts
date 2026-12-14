const cli = require('../dist/runtime/platform/package-cli.cjs');
module.exports = { run: cli.run };
if (require.main === module) cli.main(process.argv.slice(2)).then(code => { process.exitCode = code; });
