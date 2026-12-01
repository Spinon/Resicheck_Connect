const project = 'ibdlvlwdzmsrbqadrudb';
const origin = 'https://' + project + '.supabase.co';
const el = id => document.getElementById(id);
const uuid = s => typeof s === 'string' && /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(s);
let key, token, subject, offer, factor, challenge, busy = false, generation = 0;

async function api(path, body, bearer = token, method = 'POST') {
  const response = await fetch(origin + path, {
    method, redirect:'error', credentials:'omit', referrerPolicy:'no-referrer', cache:'no-store',
    signal:AbortSignal.timeout(12000),
    headers:{apikey:key, ...(bearer ? {Authorization:'Bearer '+bearer} : {}),
      ...(body ? {'Content-Type':'application/json'} : {})},
    body:body ? JSON.stringify(body) : undefined
  });
  if (!response.ok) throw Error();
  if (response.status === 204) return null;
  return response.json();
}
function logout(bearer) {
  if (bearer) void api('/auth/v1/logout?scope=local',undefined,bearer).catch(()=>{});
}
let qrUrl;
function clearSetup() {
  el('setup').hidden=true; el('qr').hidden=true;
  el('qr').removeAttribute('src'); el('authenticator').removeAttribute('href');
  if(qrUrl) URL.revokeObjectURL(qrUrl);
  qrUrl=undefined; el('secret').textContent='';
  el('setup').querySelector('details').open=false;
}
function showSetup(totp, email) {
  const secret=totp?.secret;
  if (!/^[A-Z2-7]{16,128}=*$/.test(secret??'')) throw Error();
  el('secret').textContent=secret;
  const issuer='ResiCheck Connect';
  el('authenticator').href='otpauth://totp/'+encodeURIComponent(issuer+':'+email)
    +'?'+new URLSearchParams({secret,issuer,algorithm:'SHA1',digits:'6',period:'30'});
  // GoTrue supplies the QR. Only display it as a passive image in a blob URL.
  const svg=totp.qr_code;
  if(typeof svg==='string' && svg.length<=2*1024*1024 && /<svg[\s>]/.test(svg)){
    qrUrl=URL.createObjectURL(new Blob([svg],{type:'image/svg+xml'}));
    el('qr').src=qrUrl; el('qr').hidden=false;
  }
  el('setup').hidden=false;
}
function clear(message) {
  clearSetup();
  generation++;
  logout(token);
  token=subject=offer=factor=challenge=undefined;
  el('password').value=el('email').value=el('code').value='';
  el('secret').textContent=el('scope').textContent='';
  el('factor').hidden=el('offer').hidden=el('cancel').hidden=true;
  el('login').hidden=false;
  el('status').textContent=message;
}
function checked(current) { if (generation!==current) throw Error(); }
async function once(action) {
  if (busy) return;
  busy=true;
  const current=generation;
  const buttons=document.querySelectorAll('form button,#start');
  buttons.forEach(b=>b.disabled=true);
  try { await action(current); }
  catch {
    if (generation===current) clear('Não foi possível concluir. Entre novamente para conferir o estado da designação.');
  } finally { busy=false; buttons.forEach(b=>b.disabled=false); }
}
el('login').onsubmit=e=>{
  e.preventDefault();
  void once(async current=>{
    const password=el('password').value;
    el('password').value='';
    const session=await api('/auth/v1/token?grant_type=password',{email:el('email').value.trim(),password},null);
    if (generation!==current) { logout(session.access_token); return; }
    if (typeof session.access_token!=='string' || !uuid(session.user?.id)) throw Error();
    token=session.access_token; subject=session.user.id;
    const result=await api('/rest/v1/rpc/my_operator_enrollment_v1',{});
    checked(current);
    if (!result) return clear('Não há designação disponível para esta conta.');
    if (!uuid(result.id) || !Array.isArray(result.capabilities) || !result.capabilities.every(s=>typeof s==='string')) throw Error();
    if (result.accepted === true) return clear('A designação desta conta já foi confirmada.');
    if (result.accepted !== false || !Number.isFinite(Date.parse(result.roleUntil))) throw Error();
    offer=result.id;
    el('scope').textContent=result.capabilities.join(', ')+' · Validade '+new Date(result.roleUntil).toLocaleString('pt-BR');
    el('login').hidden=true;
    el('offer').hidden=el('cancel').hidden=false;
    el('status').textContent='Confira as permissões propostas antes de confirmar.';
  });
};
el('start').onclick=()=>void once(async current=>{
  const user=await api('/auth/v1/user',undefined,token,'GET'); checked(current);
  if (user.id!==subject || !Array.isArray(user.factors??[])) throw Error();
  const existing=user.factors?.find(f=>f.factor_type==='totp' && f.status==='verified');
  const selected=existing??await api('/auth/v1/factors',{factor_type:'totp',issuer:'ResiCheck Connect'});
  checked(current);
  if (!uuid(selected.id)) throw Error();
  const q=await api('/auth/v1/factors/'+selected.id+'/challenge',{}); checked(current);
  if (!uuid(q.id)) throw Error();
  factor=selected.id; challenge=q.id;
  if (!existing) {
    showSetup(selected.totp,user.email);
  }
  el('instructions').textContent=existing?'Use o autenticador já associado à sua conta.':
    'Neste telefone, abra seu autenticador ou insira a chave manualmente. Em outro aparelho, escaneie o QR. Depois, volte aqui e informe o código.';
  el('offer').hidden=true; el('factor').hidden=false; el('status').textContent='Verificação em duas etapas';
});
el('factor').onsubmit=e=>{
  e.preventDefault();
  void once(async current=>{
    const code=el('code').value;
    if (!/^\d{6}$/.test(code)) throw Error();
    el('code').value=''; clearSetup();
    const result=await api('/auth/v1/factors/'+factor+'/verify',{challenge_id:challenge,code});
    if (generation!==current) { logout(result.access_token); return; }
    if (typeof result.access_token!=='string') throw Error();
    token=result.access_token;
    const confirmed=await api('/rest/v1/rpc/confirm_operator_enrollment_v1',{p_id:offer});
    checked(current); if (confirmed!==true) throw Error();
    clear('Autenticador verificado e designação confirmada. A liberação do painel tem verificação própria.');
  });
};
el('cancel').onclick=()=>clear('Sessão de primeiro acesso encerrada.');
window.addEventListener('pagehide',()=>clear('Sessão encerrada.'));
el('login').querySelector('button').disabled=true;
try {
  const r=await fetch('../connect-public-config.json',{credentials:'same-origin',redirect:'error',cache:'no-store'});
  if (!r.ok) throw Error();
  const cfg=await r.json();
  if (cfg.projectRef!==project || cfg.projectUrl!==origin || !/^sb_publishable_[A-Za-z0-9_-]{20,200}$/.test(cfg.publishableKey)) throw Error();
  key=cfg.publishableKey;
  el('login').querySelector('button').disabled=false;
} catch { el('status').textContent='Configuração do Connect indisponível.'; }
