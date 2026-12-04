import React from 'react';
import {AndroidExperiencePreview} from './AndroidExperienceEntry.tsx';
import {createCompanyPreviewLotAndroidRoot} from './company-preview-lot.android.tsx';

export function createActiveExperienceAndroidRoot(config: unknown, fetcher: typeof fetch, staffCompanies?: 'directory-v1') {
  const Root = createCompanyPreviewLotAndroidRoot(config, fetcher, 'candidate-private-v1', 'totp-v1', 'internal-v1', 'internal-v1');
  return function ActiveExperiencePrototype() {
    return <AndroidExperiencePreview.Provider value={staffCompanies ?? true}><Root/></AndroidExperiencePreview.Provider>;
  };
}
