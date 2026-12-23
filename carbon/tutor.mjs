export async function check(body){
  const headers={'Content-Type':'application/json'};
  if(process.env.TUTOR_KEY) headers.Authorization='Bearer '+process.env.TUTOR_KEY;
  const response=await fetch(process.env.TUTOR_URL,{method:'POST',headers,signal:AbortSignal.timeout(30000),
    body:JSON.stringify({model:process.env.TUTOR_MODEL,messages:[
      {role:'system',content:'用中文简要解释来稿中的外语语法错误，逐条给出原文和最小修改。保留作者语气。只批改，不代写回信。'},
      {role:'user',content:body}
    ]})});
  if(!response.ok) throw Error('Tutor unavailable');
  const result=(await response.json()).choices?.[0]?.message?.content;
  if(typeof result!=='string') throw Error('Invalid output');
  return result;
}
