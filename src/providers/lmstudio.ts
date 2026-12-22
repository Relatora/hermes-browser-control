import { request } from './http.ts';
import { OpenAiProvider } from './openai.ts';
import type { ModelInfo, ProviderConfig } from './types.ts';

interface LmStudioModel {
  id: string;
  type: 'llm' | 'vlm' | 'embeddings';
  capabilities?: string[];
  max_context_length?: number;
  loaded_context_length?: number;
}

/** LM Studio chats like OpenAI. Its own API adds which models use tools and see images. */
export class LmStudioProvider extends OpenAiProvider {
  constructor(config: ProviderConfig) {
    super(config, {
      name: 'LM Studio',
      startHint: 'Open LM Studio, go to Developer and start the server, then try again.',
    });
  }

  private get root(): string {
    return this.config.baseUrl.replace(/\/+$/, '').replace(/\/v1$/, '');
  }

  protected override get apiRoot(): string {
    return `${this.root}/v1`;
  }

  override async listModels(signal?: AbortSignal): Promise<ModelInfo[]> {
    const response = await request(this.server, `${this.root}/api/v0/models`, {
      headers: this.headers(),
      signal,
    });
    const { data } = (await response.json()) as { data: LmStudioModel[] };
    return data
      .filter((model) => model.type !== 'embeddings')
      .map((model) => ({
        id: model.id,
        tools: model.capabilities?.includes('tool_use') ?? false,
        vision: model.type === 'vlm',
        contextLength: model.loaded_context_length ?? model.max_context_length,
      }));
  }
}
