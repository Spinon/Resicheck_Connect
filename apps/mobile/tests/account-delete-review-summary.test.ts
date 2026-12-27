import test from 'node:test';import assert from 'node:assert/strict';
import {accountDeleteReviewSummary} from '../src/account-delete-review-summary.ts';
import {ACCOUNT_DELETION_REVIEW_CATEGORIES,type AccountDeletionReviewAssessment,type AccountDeletionReviewBlocker} from '../../../packages/access/src/account-deletion-review.ts';
const subject='e4000000-0000-4000-8000-000000000001',revision='private_inventory_revision',policy='private_policy_version',eventRef='private_event_reference';
const labels=['Acesso à conta','Perfil e informações de cadastro','Histórico de vínculos com empresas','Mensagens compartilhadas','Arquivos compartilhados','Registros de segurança','Outras cópias dos arquivos','Cópias de segurança e recuperação'];
const reasons:AccountDeletionReviewBlocker[]=['unavailable','scope-mismatch','inventory-unresolved','policy-unresolved','stale-review','shared-content-review','management-review','reference-review','storage-review','restore-review','sessions-review'];
const clone=<T>(value:T):T=>JSON.parse(JSON.stringify(value)) as T;
function reviewed():AccountDeletionReviewAssessment{return{status:'impact-reviewed',canExecuteDeletion:false,canConfirmDeletion:false,binding:{subjectId:subject,inventoryRevision:revision,policyVersion:policy},blockers:[],decisions:ACCOUNT_DELETION_REVIEW_CATEGORIES.map(category=>({category,presence:'present',action:'remove',retention:null})),requiresDetailedDisclosure:true};}
function blocked(blockers:readonly AccountDeletionReviewBlocker[]):AccountDeletionReviewAssessment{return{...reviewed(),status:'review-blocked',decisions:[],blockers};}
const generic=()=>accountDeleteReviewSummary(null);

test('coherent review maps eight categories but never enables execution, confirmation or claims deletion',()=>{
 const summary=accountDeleteReviewSummary(reviewed());assert.deepEqual(summary.items.map(item=>item.label),labels);assert.equal(summary.canExecuteDeletion,false);assert.equal(summary.canConfirmDeletion,false);assert.equal(summary.requiresDetailedDisclosure,true);assert(summary.explanation.includes('plano está consistente'));assert(summary.explanation.includes('não remove contas nem dados'));assert(summary.nextStep.includes('finalidade'));assert(summary.nextStep.includes('prazos'));assert(summary.nextStep.includes('confirmação final'));assert(!JSON.stringify(summary).includes('excluída com sucesso'));
});
for(const [index,category]of ACCOUNT_DELETION_REVIEW_CATEGORIES.entries())test('public label for '+category+' never returns the internal category identifier',()=>{
 const summary=accountDeleteReviewSummary(reviewed());assert.equal(summary.items[index].label,labels[index]);assert(!JSON.stringify(summary).includes(category));
});
test('retention date/event produce distinct fixed notices and never expose internal reference or timestamps',()=>{
 const input=clone(reviewed()) as unknown as {decisions:{category:string;presence:string;action:string;retention:unknown}[]};input.decisions[3]={category:'shared-messages',presence:'present',action:'retain',retention:{kind:'until-date',at:777777777}};input.decisions[7]={category:'backups-restoration',presence:'present',action:'retain',retention:{kind:'until-event',eventRef,reviewAt:888888888}};
 const summary=accountDeleteReviewSummary(input);assert(summary.items[3].detail.includes('manter por um período'));assert(summary.items[7].detail.includes('manter até uma condição'));const serialized=JSON.stringify(summary);for(const raw of [subject,revision,policy,eventRef,'777777777','888888888','until-date','until-event','retention'])assert(!serialized.includes(raw));
});
test('absence is not presented as completed removal or actual retained data',()=>{
 for(const action of ['remove','retain']){const input=clone(reviewed()) as unknown as {decisions:{category:string;presence:string;action:string;retention:unknown}[]};input.decisions[4]={category:'shared-attachments',presence:'absent',action,retention:action==='remove'?null:{kind:'until-date',at:99999999}};const detail=accountDeleteReviewSummary(input).items[4].detail;assert(detail.includes('Não foi identificado'));assert(detail.includes('não comprova'));assert(!detail.includes('Remoção prevista'));assert(!detail.includes('manter'));}
});
for(const reason of reasons)test('recognized blocker '+reason+' is fixed user text without internal code',()=>{
 const summary=accountDeleteReviewSummary(blocked([reason]));assert.equal(summary.items.length,0);assert.equal(summary.notices.length,1);assert(!JSON.stringify(summary).includes(reason));assert.equal(summary.canConfirmDeletion,false);assert.equal(summary.canExecuteDeletion,false);assert.equal(summary.requiresDetailedDisclosure,true);
});
test('blockers and decisions have canonical output ordering independent of source ordering',()=>{
 const input=clone(reviewed()) as unknown as {decisions:unknown[]};input.decisions.reverse();assert.deepEqual(accountDeleteReviewSummary(input),accountDeleteReviewSummary(reviewed()));assert.deepEqual(accountDeleteReviewSummary(blocked([...reasons].reverse())),accountDeleteReviewSummary(blocked(reasons)));
});
test('unknown status/category/presence/action/blocker and extra diagnostics are generic, never forwarded',()=>{
 const base=reviewed();const inputs:unknown[]=[{...base,status:'login-removed'},{...base,diagnostic:'Private diagnostic'},{...blocked(['unavailable']),blockers:['Private diagnostic']},{...base,decisions:base.decisions.map((d,i)=>i===1?{...d,category:'private-category'}:d)},{...base,decisions:base.decisions.map((d,i)=>i===1?{...d,presence:'unknown'}:d)},{...base,decisions:base.decisions.map((d,i)=>i===1?{...d,action:'anonymize'}:d)}];for(const value of inputs)assert.equal(accountDeleteReviewSummary(value),generic());assert(!JSON.stringify(generic()).includes('Private diagnostic'));
});
test('missing, duplicated, sparse or extended decision arrays cannot claim a coherent review',()=>{
 const base=reviewed(),sparse=[...base.decisions];delete sparse[2];const extended=[...base.decisions];Object.defineProperty(extended,'diagnostic',{value:'Private diagnostic'});
 for(const decisions of [base.decisions.slice(1),[base.decisions[0],...base.decisions.slice(0,7)],sparse,extended])assert.equal(accountDeleteReviewSummary({...base,decisions}),generic());
});
test('false authority flags and required disclosure cannot be weakened by input',()=>{
 for(const patch of [{canExecuteDeletion:true},{canConfirmDeletion:true},{requiresDetailedDisclosure:false},{canConfirmDeletion:'false'},{binding:null},{blockers:['unavailable']}])assert.equal(accountDeleteReviewSummary({...reviewed(),...patch}),generic());
});
test('invalid retention shapes and account-access retention are generic without interpreting a legal basis',()=>{
 const base=reviewed();for(const patch of [{action:'retain',retention:null},{action:'retain',retention:{kind:'until-date',at:-1}},{action:'retain',retention:{kind:'until-event',eventRef,reviewAt:NaN}},{action:'retain',retention:{kind:'forever',reason:'shared'}},{action:'remove',retention:{kind:'until-date',at:1000}}]){const decisions=base.decisions.map((d,i)=>i===3?{...d,...patch}:d);assert.equal(accountDeleteReviewSummary({...base,decisions}),generic());}assert.equal(accountDeleteReviewSummary({...base,decisions:base.decisions.map((d,i)=>i===0?{...d,action:'retain',retention:{kind:'until-date',at:1000}}:d)}),generic());
});
test('legacy loginRemoved receipt and old retainedCategories-only plan are not full review success',()=>{
 for(const old of [{subjectId:subject,intentId:'e4000000-0000-4000-8000-000000000002',loginRemoved:true,policyVersion:policy},{status:'ready',planId:'e4000000-0000-4000-8000-000000000003',revision,policyVersion:policy,retainedCategories:['messages','backups']},{stage:'login-removed',subjectId:subject,plan:null,blockers:[]}])assert.equal(accountDeleteReviewSummary(old),generic());
});
test('private binding and decision references are absent from every public output',()=>{
 for(const input of [reviewed(),blocked(reasons),{...reviewed(),message:'Private diagnostic'}]){const summary=accountDeleteReviewSummary(input),serialized=JSON.stringify(summary);for(const privateText of [subject,revision,policy,eventRef,'subjectId','inventoryRevision','policyVersion','binding','decisions','planId','revision','eventRef','Private diagnostic'])assert(!serialized.includes(privateText));for(const value of Object.values(summary))assert.notEqual(typeof value,'function');}
});
test('root, binding, nested decision, retention and array getters are never evaluated',()=>{
 let reads=0;const hostileGetter=()=>{reads++;throw Error('Private getter diagnostic');};const inputs:unknown[]=[];
 const root=clone(reviewed());Object.defineProperty(root,'status',{get:hostileGetter});inputs.push(root);
 const owned=clone(reviewed());Object.defineProperty(owned.binding!,'subjectId',{get:hostileGetter});inputs.push(owned);
 const nested=clone(reviewed());Object.defineProperty(nested.decisions[1],'category',{get:hostileGetter});inputs.push(nested);
 const array=clone(reviewed());Object.defineProperty(array.decisions,1,{get:hostileGetter});inputs.push(array);
 const retained=clone(reviewed()) as unknown as {decisions:{category:string;presence:string;action:string;retention:unknown}[]};const limit={kind:'until-event',eventRef,reviewAt:1000};Object.defineProperty(limit,'eventRef',{get:hostileGetter});retained.decisions[3]={category:'shared-messages',presence:'present',action:'retain',retention:limit};inputs.push(retained);
 for(const input of inputs)assert.equal(accountDeleteReviewSummary(input),generic());assert.equal(reads,0);
});
test('hostile or revoked proxies produce generic output without raw exceptions',()=>{
 const hostile=new Proxy({},{ownKeys(){throw Error('Private proxy diagnostic');}});assert.doesNotThrow(()=>accountDeleteReviewSummary(hostile));assert.equal(accountDeleteReviewSummary(hostile),generic());const revoked=Proxy.revocable({},{});revoked.revoke();assert.equal(accountDeleteReviewSummary(revoked.proxy),generic());const nested=clone(reviewed());Object.defineProperty(nested,'binding',{value:hostile});assert.equal(accountDeleteReviewSummary(nested),generic());assert(!JSON.stringify(generic()).includes('Private proxy diagnostic'));
});
test('all public output is immutable and independent of later source mutation',()=>{
 const input=clone(reviewed()) as unknown as {binding:{subjectId:string};decisions:{category:string;presence:string;action:string;retention:unknown}[]};const summary=accountDeleteReviewSummary(input),before=JSON.stringify(summary);input.binding.subjectId='Private diagnostic';input.decisions[1].category='private-category';input.decisions.length=0;assert.equal(JSON.stringify(summary),before);assert(Object.isFrozen(summary));assert(Object.isFrozen(summary.items));assert(summary.items.every(Object.isFrozen));assert(Object.isFrozen(summary.notices));assert.throws(()=>{(summary.items as {label:string;detail:string}[]).push({label:'Private diagnostic',detail:'Private diagnostic'});});assert.throws(()=>{(summary.items[0] as {label:string}).label='Private diagnostic';});assert(Object.isFrozen(generic()));
});
test('unrelated primitives, objects and functions cannot trigger any operation',()=>{
 for(const input of [null,undefined,0,false,'loginRemoved',()=>{throw Error('Do not call');},new Date(0),Promise.resolve({})])assert.equal(accountDeleteReviewSummary(input),generic());const output=accountDeleteReviewSummary(reviewed()) as unknown as Record<string,unknown>;for(const name of ['commit','delete','reauthenticate','confirm','binding','eventRef'])assert.equal(Object.hasOwn(output,name),false);
});
