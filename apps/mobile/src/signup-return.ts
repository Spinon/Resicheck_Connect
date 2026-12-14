// Confirmation ends at the login screen. The fragment is untrusted, never a
// source of credentials or proof of confirmation. Leave other flows intact.
export function takeSignupReturn(port: Readonly<{
  location: {pathname: string; hash: string};
  history: {replaceState(state: unknown, unused: string, url: string): void};
}>): boolean {
  if (port.location.pathname !== '/' || !port.location.hash.startsWith('#')) return false;
  const fragment = new URLSearchParams(port.location.hash.slice(1));
  if (fragment.get('type') !== 'signup') return false;
  port.history.replaceState(null, '', '/');
  return true;
}
