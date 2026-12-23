import {homedir} from 'node:os';
import {join,resolve} from 'node:path';
const args=process.argv.slice(2);
if(args.length>1)throw Error('Usage: npm run start:lan -- [config.json]');
process.env.CARBON_LAN_CONFIG=resolve(args[0]??process.env.CARBON_LAN_CONFIG??join(homedir(),'.config','carbon-chain','lan','config.json'));
await import('../dist/src/server.js');
