import { createVoiceCredentialCache } from '../src/voice-credentials';

test('a call after sleep waits for the foreground refresh and shares its result', async () => {
  jest.useFakeTimers();
  try {
    const next = (token: string) => ({ token, expiresAt: new Date(Date.now() + 3_600_000).toISOString() });
    const load = jest.fn(async () => next('one'));
    const cache = createVoiceCredentialCache(load);
    expect((await cache.get()).token).toBe('one');
    await cache.get();
    jest.advanceTimersByTime(3_600_001);
    load.mockImplementationOnce(async () => next('two'));
    const refresh = cache.get(true);
    expect(cache.get()).toBe(refresh);
    expect((await refresh).token).toBe('two');
    expect(load).toHaveBeenCalledTimes(2);
    load.mockRejectedValueOnce(new Error('offline'));
    await expect(cache.get(true)).rejects.toThrow('offline');
    await cache.get();
    expect(load).toHaveBeenCalledTimes(4);
  } finally {
    jest.useRealTimers();
  }
});
