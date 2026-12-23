const test = require('node:test')
const assert = require('node:assert/strict')
const ts = require('typescript')
const fs = require('node:fs')
const path = require('node:path')
const compile = (file, dependencies = {}) => {
  const source = fs.readFileSync(path.resolve(__dirname,'../..',file),'utf8')
  const code=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText
  const result={}
  new Function('exports','require',code)(result,name=>dependencies[name])
  return result
}
const routing=compile('lib/sales-work-queue.ts')
function scenario({session={userId:'rep'},access=true,edit=true,quotes=[],lead={},conflict=false}={}) {
  const writes=[]
  const api=compile('app/api/sales/leads/[id]/classify/route.ts',{
    '@/lib/server/session':{getSessionUser:async()=>session},
    '@/lib/server/sales-permissions':{canAccessSalesWorkspace:()=>access,canEditLead:()=>edit},
    '@/lib/server/sales-repository':{
      getSalesLeadForUpdate:async()=>({lead:{id:'L',stage:'contacted',...lead},updatedAt:'revision'}),
      listSalesQuotes:async()=>quotes,
      saveSalesLead:async(next,version)=>{assert.equal(version,'revision'); if(conflict) throw Error('stale'); writes.push(next)}
    },
    '@/lib/sales-work-queue':routing
  })
  return {writes,send:(choice,version='')=>api.POST(new Request('https://example.invalid/',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({choice,version})}),{params:Promise.resolve({id:'L'})})}
}
test('invalid, unassigned, protected and stale requests cannot write',async()=>{
  for(const [cfg,choice,status] of [
    [{session:null},'spam',401],[{access:false},'spam',401],[{edit:false},'spam',403],[{},'__proto__',400],
    [{lead:{stage:'quoted'}},'spam',409],[{quotes:[{leadId:'L'}]},'pitch',409],
    [{lead:{callbackCommitment:{status:'open'}}},'wrong',409],[{conflict:true},'spam',409],
    [{lead:{commercialDisposition:'support_case'}},'sales',409],
    [{lead:{queueHistory:[{choice:'vendor',at:'later'}]}},'sales',409]
  ]) {
    const s=scenario(cfg)
    assert.equal((await s.send(choice)).status,status)
    assert.equal(s.writes.length,0)
  }
})
test('classification and undo only change routing history',async()=>{
  const lead={id:'L',stage:'contacted',automationStatus:'do_not_contact',notes:'Keep',followUpDate:'2026-12-28'}
  const a=scenario({lead})
  assert.equal((await a.send('contractors')).status,200)
  const {queueHistory,...rest}=a.writes[0]
  assert.deepEqual(rest,lead)
  assert.equal(queueHistory[0].by,'rep')
  const b=scenario({lead:a.writes[0]})
  assert.equal((await b.send(queueHistory[0].previous,queueHistory[0].at)).status,200)
  assert.equal(routing.getSalesWorkQueue(b.writes[0]),'sales')
  assert.equal(b.writes[0].automationStatus,'do_not_contact')
})
