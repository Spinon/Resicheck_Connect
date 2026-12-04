type OptionalGetHeaders = {
  range?: string;
  'x-amz-security-token'?: string;
};

export function signS3Get(input: {
  host: string;
  path: string;
  region: string;
  accessKey: string;
  secret: string;
  stamp: string;
  headers?: OptionalGetHeaders;
}): {
  headers: OptionalGetHeaders & {
    host: string;
    'x-amz-content-sha256': string;
    'x-amz-date': string;
    authorization: string;
  };
  canonicalHash: string;
};
