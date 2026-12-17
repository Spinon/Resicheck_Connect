// The Web login root never consumes credentials from a redirect. Only return
// a hint for the login screen. Dedicated flows own their respective routes.
export function takeSignupReturn(port: Readonly<{
  location: {pathname: string; hash: string; search?: string; replace?(url: string): void};
  history: {replaceState(state: unknown, unused: string, url: string): void};
}>): boolean {
  const {location, history} = port;
  if (location.pathname !== '/') return false;
  const fragment = new URLSearchParams(location.hash.slice(1));
  const query = new URLSearchParams(location.search);
  const signup = fragment.get('type') === 'signup' || query.get('type') === 'signup';
  const hasCredentials = (params: URLSearchParams) =>
    ['access_token', 'refresh_token', 'provider_token', 'provider_refresh_token', 'token_hash']
      .some(key => params.has(key));
  if (!signup && !hasCredentials(fragment) && !hasCredentials(query)) return false;
  try {
    history.replaceState(null, '', '/');
  } catch {
    location.replace?.('/');
    throw Error('Não foi possível limpar o retorno.');
  }
  return signup && !fragment.has('error') && !query.has('error');
}
