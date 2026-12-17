import {NativeModules, PermissionsAndroid, Platform} from 'react-native';

// Bind only after the current, authenticated account reaches its own profile.
// A delayed system permission reply must never revive a session after logout.
export function withPush(transport: typeof fetch): typeof fetch {
  let epoch = 0;
  let request: Promise<boolean> | undefined;
  const origin = 'https://ibdlvlwdzmsrbqadrudb.supabase.co';
  const permission = async () => {
    if (Number(Platform.Version) < 33) return true;
    const p = PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS;
    if (await PermissionsAndroid.check(p)) return true;
    request ??= PermissionsAndroid.request(p).then(result => result === PermissionsAndroid.RESULTS.GRANTED);
    return request;
  };
  return async (input, init) => {
    const url = typeof input === 'string' ? input : String(input);
    const path = url.startsWith(origin + '/') ? url.slice(origin.length).split('?')[0] : '';
    const bridge = NativeModules.ConnectPush;
    if (bridge && ['/auth/v1/token','/auth/v1/logout','/auth/v1/signup'].includes(path)) {
      ++epoch;
      bridge.bind(null);
    }
    const response = await transport(input,init);
    if (bridge && response.status === 200 && path === '/rest/v1/rpc/my_profile_registration') {
      const bearer = new Headers(init?.headers).get('Authorization');
      if (bearer?.startsWith('Bearer ')) {
        const ticket = ++epoch;
        void permission().then(granted => {
          if (ticket === epoch) bridge.bind(granted ? bearer.slice(7) : null);
        }).catch(() => {});
      }
    }
    return response;
  };
}
