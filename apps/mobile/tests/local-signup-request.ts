// Only for isolated GoTrue tests. Never imported by the app or its build config.
// The local frontend is reserved by supabase/config.toml. A harness must opt in
// explicitly and must never forward an arbitrary redirect from a form or URL.
import {signupEndpoint} from '../../../packages/session/src/supabase-auth-provider.ts';
import {AUTH_DIAGNOSTIC_ORIGIN} from '../src/auth-diagnostic-http.ts';

export function localSignupRequest(request: string) {
  if (request !== AUTH_DIAGNOSTIC_ORIGIN + '/auth/v1' + signupEndpoint) {
    throw Error('Unexpected signup destination');
  }
  return 'http://127.0.0.1:56321/auth/v1/signup?redirect_to=' + encodeURIComponent('http://127.0.0.1:56330');
}
