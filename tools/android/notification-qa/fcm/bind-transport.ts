// Opt-in for the disposable Connect gateway. Auth secrets stay in the app process.
import {NativeModules} from 'react-native';

export function bindQaPushToTransport<T extends {status: number}>(
  transport: (url: string, init: RequestInit) => Promise<T>,
  exactOrigin: string
) {
  let epoch = 0;
  return async (url: string, init: RequestInit) => {
    if (!url.startsWith(exactOrigin + '/')) throw Error('Unexpected QA origin');
    const route = url.slice(exactOrigin.length);
    if (route.startsWith('/auth/v1/token?') || route.startsWith('/auth/v1/logout') || route === '/auth/v1/signup' || route.startsWith('/auth/v1/signup?')) {
      ++epoch;
      NativeModules.ConnectQaPush.bind(null);
    }
    const ticket = epoch;
    const response = await transport(url, init);
    if (ticket === epoch && response.status === 200 && route === '/rest/v1/rpc/my_profile_registration') {
      const auth = new Headers(init.headers).get('Authorization');
      if (auth?.startsWith('Bearer ')) NativeModules.ConnectQaPush.bind(auth.slice(7));
    }
    return response;
  };
}
