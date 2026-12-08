import type Vapi from '@vapi-ai/web';

/** The installed SDK is CommonJS; bundlers can expose its class under .default. */
export function resolveVapiConstructor(module: unknown): typeof Vapi {
  const candidate = typeof module === 'function' ? module : (module as { default?: unknown } | null)?.default;
  if (typeof candidate !== 'function') throw new Error('The installed Vapi browser SDK did not expose a constructor.');
  return candidate as typeof Vapi;
}
