type Credential = { token: string; expiresAt: string };

export function createVoiceCredentialCache<T extends Credential>(load: () => Promise<T>) {
  let current: T | undefined;
  let pending: Promise<T> | undefined;

  return {
    get(refresh = false): Promise<T> {
      if (pending) return pending;
      if (!refresh && current && Date.parse(current.expiresAt) > Date.now() + 60_000) {
        return Promise.resolve(current);
      }
      current = undefined;
      pending = load().then(result => {
        if (!result.token || !(Date.parse(result.expiresAt) > Date.now() + 60_000)) {
          throw new Error('Company line returned an expired voice credential. Please reconnect.');
        }
        current = result;
        return result;
      }).finally(() => { pending = undefined; });
      return pending;
    },
  };
}
