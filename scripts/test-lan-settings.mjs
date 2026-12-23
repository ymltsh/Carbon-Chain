import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {lanSettings,saveLanSettings,savedListener} from '../dist/src/carbon/lan-settings.js';
const root=mkdtempSync(join(tmpdir(),'cc-lan-'));
try{
  assert.deepEqual(lanSettings(root),{enabled:false,https:true,host:''});
  assert.equal(savedListener(root),undefined);
  const v={enabled:true,https:false,host:'192.168.31.90'};
  assert.throws(()=>saveLanSettings(root,v));
  assert.throws(()=>saveLanSettings(root,{...v,https:true,host:'0.0.0.0'}));
  saveLanSettings(root,{...v,confirmHttp:true});
  const http=savedListener(root);
  assert.ok(http.httpTest);
  assert.notEqual(http.token,savedListener(root).token);
  saveLanSettings(root,{...v,https:true});
  const tls=savedListener(root);
  assert.ok(tls.cert);
  assert.notEqual(http.token,tls.token);
  assert.equal(savedListener(root).token,tls.token);
  saveLanSettings(root,{...v,enabled:false});
  assert.equal(savedListener(root),undefined);
  console.log('PASS LAN settings');
}finally{rmSync(root,{force:true,recursive:true})}
