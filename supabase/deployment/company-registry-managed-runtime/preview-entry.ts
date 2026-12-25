import {createCompanyPreviewCandidate} from '../../candidates/company-registry-preview/index.CANDIDATE.ts';

// Read-only suggestions. Keep the gateway JWT check and both live authorization checks.
function startPreview(){
  try {
    const keys=JSON.parse(Deno.env.get('SUPABASE_PUBLISHABLE_KEYS') ?? '{}');
    return createCompanyPreviewCandidate({
      enabled:true, gatewayJwtRequired:true, publishableKey:keys.default,
      allowedOrigins:['https://connect.resicheck.com.br'],
      fetch:globalThis.fetch.bind(globalThis), now:Date.now, createId:()=>crypto.randomUUID(),
      schedule:(f,ms)=>{const timer=setTimeout(f,ms);return ()=>clearTimeout(timer);}
    });
  } catch {
    return createCompanyPreviewCandidate();
  }
}
const runtime=startPreview();
Deno.serve(request=>runtime.fetch(request));
