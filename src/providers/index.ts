import { HermesProvider } from './hermes.ts';
import { LmStudioProvider } from './lmstudio.ts';
import { OllamaProvider } from './ollama.ts';
import { OpenAiProvider } from './openai.ts';
import type { ChatProvider, ProviderConfig } from './types.ts';

export { ProviderError } from './http.ts';
export type * from './types.ts';

export function createProvider(config: ProviderConfig): ChatProvider {
  switch (config.kind) {
    case 'ollama':
      return new OllamaProvider(config);
    case 'lmstudio':
      return new LmStudioProvider(config);
    case 'hermes':
      return new HermesProvider(config);
    case 'openai':
      return new OpenAiProvider(config);
  }
}
