// Optional Linux desktop-browser acceptance without disabling TLS checks. The
// temporary browser home trusts only the public CA created for this fixture.
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';import {join} from 'node:path';import {spawnSync} from 'node:child_process';
import {chromium} from 'playwright-core';
export async function checkLanBrowser({root,dir,token,origin,local,character}){
  const home=join(root,'browser');await mkdir(home,{recursive:true,mode:0o700});
  for(const rel of ['.pki/nssdb','.local/share/pki/nssdb']){
    const db=join(home,rel);await mkdir(db,{recursive:true,mode:0o700});
    for(const args of [['-N','-d','sql:'+db,'--empty-password'],['-A','-d','sql:'+db,'-n','carbon-test-ca','-t','C,,','-i',join(dir,'ca.crt')]]){
      const r=spawnSync('certutil',args,{stdio:'pipe'});assert.equal(r.status,0,'test requires NSS certutil');
    }
  }
  const browser=await chromium.launch({headless:true,executablePath:process.env.CARBON_LAN_CHROMIUM,
    env:{...process.env,HOME:home,XDG_DATA_HOME:join(home,'.local/share')}});
  try{
    const phone=await browser.newContext({viewport:{width:390,height:844},httpCredentials:{username:'carbon',password:token,origin}});
    const page=await phone.newPage();page.setDefaultTimeout(12000);await page.goto(origin+'/');
    await page.locator('#people').selectOption(character);const body='Mobile browser draft for review.';
    await page.locator('#draft').fill(body);await page.getByRole('button',{name:'提交本机审核'}).click();
    await page.locator('#queue').getByText(body).waitFor();
    assert.equal(await page.locator('#draft').inputValue(),'');
    const pc=await browser.newContext(),review=await pc.newPage();await review.goto(local+'/mail/lan-review');
    const row=review.locator('section').filter({hasText:body}).last();await row.getByRole('button',{name:'拒绝，不寄出'}).click();
    await row.waitFor({state:'detached'});await page.getByRole('button',{name:'刷新'}).click();
    await page.locator('#queue article').filter({hasText:body}).getByText('本机已拒绝').waitFor();
    await pc.close();await phone.close();
    console.log('PASS: Chromium 390px validated the temporary CA, selected a recipient, submitted a draft and displayed the local review decision');
  }finally{await browser.close()}
}
