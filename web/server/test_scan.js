const { scanNetwork } = require('./services/networkScanner');

async function test() {
    console.log('Starting network scan...');
    const result = await scanNetwork();
    console.log('Scan result:');
    console.log(JSON.stringify(result, null, 2));
}

test().catch(console.error);
