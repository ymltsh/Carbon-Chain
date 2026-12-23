import assert from 'node:assert/strict';

export async function managementAcceptance({page,address,service,stateDir,movedDir,cp,a,b,rp,tutor,ids,stopApp,startApp}){
  const el=id=>page.locator('#'+id),goto=async tab=>{
    await page.goto(address+'/mail/manage#'+tab);
    await page.waitForFunction(()=>document.querySelector('#person-select')?.options.length>1&&!document.querySelector('main').inert);
  };
  // Create a separate, local-only coaching profile through the setup page.
  await page.goto(address+'/mail/setup');
  const form=page.locator('#model-form');
  await form.getByLabel('配置名称').fill('独立指导模型');
  await form.getByLabel('服务地址').fill(service+'/v1');await form.getByLabel('模型名称').fill('coach');
  await form.getByRole('button').click();await el('model-status').getByText(/已新增/).waitFor();
  await goto('models');
  await el('model-select').selectOption({label:'独立指导模型'});
  const coach=await el('model-select').inputValue();
  await el('model-name').fill('写作指导测试');await el('temperature').fill('0.4');await el('tokens').fill('256');
  await page.getByRole('button',{name:'保存模型配置'}).click();await el('model-note').getByText('已保存模型配置。').waitFor();
  await el('discover').click();await el('model-note').getByText(/可用模型.*coach/).waitFor();
  page.once('dialog',d=>d.accept());await el('probe').click();await el('model-note').getByText(/连接成功/).waitFor();
  await goto('people');await el('person-select').selectOption(a);
  await el('person-name').fill('Aster Reed');await el('soul').fill('An English-writing pianist.');
  await page.getByRole('button',{name:'保存笔友资料'}).click();await el('person-note').getByText(/已保存/).waitFor();
  assert.equal(await page.evaluate(()=>localStorage.getItem('cc-recipient')),b,'editing A must not make A the current recipient');
  const tinyPng=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aDukAAAAASUVORK5CYII=','base64');
  await el('photo').setInputFiles({name:'fixture.png',mimeType:'image/png',buffer:tinyPng});
  await el('upload').click();await el('person-note').getByText('头像已保存。').waitFor();
  page.once('dialog',d=>d.accept());await el('remove-photo').click();await el('person-note').getByText('已移除自定义头像。').waitFor();

  await goto('tutor');
  await el('tutor-mode').selectOption('profile');await el('tutor-profile').selectOption(coach);
  await page.getByRole('button',{name:'保存指导设置'}).click();await el('tutor-note').getByText(/写作指导测试（可用）/).waitFor();
  const n=tutor.length;await page.goto(address+'/mail/draft');await page.locator('textarea').waitFor();
  await el('check').click();await el('feedback').getByText(/Tutor only/).waitFor();
  assert.equal(tutor.length,n+1);assert.equal(tutor.at(-1).model,'coach');
  assert.deepEqual(tutor.at(-1).messages.filter(m=>m.role==='user').map(m=>m.content),['legacy draft']);
  assert.doesNotMatch(JSON.stringify(tutor.at(-1)),/Can you hear the piano|An English-writing pianist/);
  await goto('tutor');await el('tutor-mode').selectOption('off');
  await page.getByRole('button',{name:'保存指导设置'}).click();await el('tutor-note').getByText(/已关闭（不可用）/).waitFor();

  // UUID conflict is not a successful replay. Never erase a changed draft on 409.
  const conflict=await page.evaluate(async v=>(await fetch('/letters?character='+v.a,{
    method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:v.id,body:'Different text'})
  })).status,{a,id:ids[0]});
  assert.equal(conflict,409);
  // A real, not-yet-due submission survives a stop and directory relocation.
  await page.goto(address+'/mail/inbox');await el('mail-recipient').selectOption(a);await el('new').click();
  await page.locator('textarea').fill('Please deliver after restarting.');
  await el('send').click();await page.waitForURL('**/mail/sent');
  const pending=await page.evaluate(async id=>(await(await fetch('/letters?character='+id)).json()).letters.find(l=>l.body==='Please deliver after restarting.'),a);
  assert.equal(pending?.delivered,null);
  await stopApp();await cp(stateDir,movedDir,{recursive:true});
  assert.equal(await startApp(movedDir,new URL(address).port,'0'),address);
  await page.goto(address+'/mail/favorite');await el('mail-recipient').waitFor();
  assert.equal(await page.locator('#list button').count(),0,'the relocated path gets its own browser namespace');
  await goto('tutor');assert.equal(await el('tutor-mode').inputValue(),'off');
  await goto('move');await el('move-person').selectOption(a);await el('old-path').fill(stateDir);
  await el('inspect').click();await el('move-note').getByText(/星标 1 条/).waitFor();
  await el('restore').click();await el('move-note').getByText(/已复制/).waitFor();
  await page.goto(address+'/mail/favorite');await page.locator('#list button').getByText(/Can you hear the piano/).waitFor();
  await page.waitForFunction(async ({a,id})=>(await(await fetch('/letters?character='+a)).json()).letters.filter(l=>l.id==='reply:'+id).length===1,{a,id:pending.id},{timeout:45000});

  // Moving a copied state without a draft export: no auto-merge; conflicts block.
  await goto('move');await el('move-person').selectOption(b);await el('old-path').fill(stateDir);
  const target=await page.evaluate(async id=>{const m=await(await fetch('/letters?character='+id)).json();
    const k=['carbon',m.scope,m.live,id].join(':');localStorage.setItem(k,'target fixture');return k},b);
  await el('inspect').click();await el('move-note').getByText(/避免覆盖/).waitFor();
  assert.equal(await el('restore').isDisabled(),true);assert.equal(await page.evaluate(k=>localStorage.getItem(k),target),'target fixture');
  // Clear only the value deliberately inserted into this disposable test origin.
  await page.evaluate(k=>localStorage.removeItem(k),target);
  await el('inspect').click();await el('move-note').getByText(/草稿 12 字符/).waitFor();
  await el('restore').click();await el('move-note').getByText(/已复制/).waitFor();
  assert.deepEqual(await page.evaluate(k=>[localStorage.getItem(k),localStorage.getItem(k+'id')],target),
    ['legacy draft','00000000-0000-4000-8000-000000000001']);
  await goto('tutor');await el('tutor-mode').selectOption('profile');await el('tutor-profile').selectOption(coach);
  await page.getByRole('button',{name:'保存指导设置'}).click();await el('tutor-note').getByText(/写作指导测试（可用）/).waitFor();
  await goto('models');await el('model-select').selectOption(coach);
  const removal=page.waitForResponse(r=>r.request().method()==='DELETE'&&r.url().includes('/model-profiles/'));
  page.once('dialog',d=>d.accept());await el('remove-model').click();
  const removed=await removal;assert.ok(removed.ok(),'model deletion: '+removed.status()+' '+(removed.ok()?'':await removed.text().catch(e=>String(e))));
  await el('model-note').getByText('模型已删除。').waitFor();
  await goto('tutor');await el('tutor-note').getByText(/已不存在（不可用）/).waitFor();
  const unavailable=await page.evaluate(async id=>(await fetch('/check?character='+id,{
    method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({body:'do not forward'})
  })).status,b);
  assert.equal(unavailable,400);assert.equal(tutor.length,n+1,'missing profile must not fall back to env');
  // Restore environment mode explicitly; deletion requires typing the exact name.
  await el('tutor-mode').selectOption('env');await page.getByRole('button',{name:'保存指导设置'}).click();
  await el('tutor-note').getByText(/环境变量（可用）/).waitFor();
  await goto('people');await el('person-select').selectOption(b);
  page.once('dialog',d=>d.accept('wrong name'));await el('depart').click();await el('person-note').getByText(/名字不符/).waitFor();
  // The control plane intentionally rejects destructive edits while RP cleanup is active.
  // Only retry this *known rejection* in the disposable fixture, never an unknown outcome.
  for(let attempt=0;;attempt++){
    const removal=page.waitForResponse(r=>r.request().method()==='DELETE'&&new URL(r.url()).pathname==='/api/v1/characters/'+b);
    page.once('dialog',d=>d.accept('Birch'));await el('depart').click();
    const res=await removal;
    if(res.ok())break;
    if(res.status()!==409||attempt>=19)assert.fail('character deletion: '+res.status());
    // The page consumes its fetch body once; DevTools may not retain a second
    // copy after a same-port restart. Only the exact known rejection is retried.
    await el('person-note').getByText('后台任务仍在执行，操作未执行。请稍后再试。',{exact:true}).waitFor();
    await page.waitForTimeout(350);
  }
  await el('person-note').getByText('笔友已移除。').waitFor();
  assert.ok(!JSON.stringify(rp).includes('legacy draft'),'writing tutor text must not enter role context');
  console.log('PASS: model management + local diagnostics, pen-pal edits and avatar, persistent tutor policy, UUID conflict, actual npm restart, same-origin path relocation with preview/conflict checks');
}
