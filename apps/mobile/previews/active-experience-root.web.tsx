import {createConnectWebRoot} from '../App.web.tsx';

// Internal Web entry. The existing release factory keeps the previous landing screen.
export default createConnectWebRoot('candidate-on-demand-check', 'candidate-scoped-chat',
  'candidate-own-company', 'candidate-selection-v1', 'candidate-secret-v1', 'candidate-preview-v1',
  'candidate-private-v1', 'totp-v1', 'internal-v1', 'internal-v1', true);
