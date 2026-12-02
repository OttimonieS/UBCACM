/**
 * Grand Bib Draw - Tauri IPC & System Bridge
 * Provides safe abstraction for Tauri native commands and browser fallback mode
 */

export const isTauriEnvironment = (): boolean => {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
};

export async function invokeCommand<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  if (isTauriEnvironment()) {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      return await invoke<T>(cmd, args);
    } catch (err) {
      console.warn(`[Tauri IPC Error on ${cmd}]:`, err);
      throw err;
    }
  }

  // Pure browser/Vite dev simulation fallback
  console.info(`[Dev Browser Simulation] invoke("${cmd}")`, args);
  return getMockResponse<T>(cmd, args);
}

function getMockResponse<T>(cmd: string, _args?: Record<string, unknown>): T {
  switch (cmd) {
    case 'get_system_info':
      return {
        app_name: 'Grand Bib Draw',
        version: '1.0.0',
        os: 'Windows (Simulated)',
        is_tauri: false,
      } as unknown as T;
    case 'get_monitors':
      return [
        { name: 'Primary Stage Display (1080p)', width: 1920, height: 1080, isPrimary: true },
        { name: 'Secondary Control Monitor', width: 2560, height: 1440, isPrimary: false },
      ] as unknown as T;
    default:
      return null as unknown as T;
  }
}

