import { describe, expect, it } from 'vitest';

import { classifyStartFailure } from './start-failure.ts';

describe('classifyStartFailure', () => {
  it('reads each kind of failed start from the server log', () => {
    for (const [log, reason] of [
      [
        'ggml_backend_cuda_buffer_type_alloc_buffer: allocating 9120.00 MiB on device 0: cudaMalloc failed: out of memory',
        'out-of-memory',
      ],
      ['CUDA error: out of memory\n  current device: 0', 'out-of-memory'],
      [
        'llama_model_load: error loading model: unable to allocate CUDA0 buffer\nllama_model_load_from_file_impl: failed to load model',
        'out-of-memory',
      ],
      [
        "llama_model_load: error loading model: error loading model architecture: unknown model architecture: 'gemma9'\nllama_model_load_from_file_impl: failed to load model",
        'unknown-architecture',
      ],
      [
        "srv    load_model: failed to load multimodal model, 'E:\\models\\llm\\mmproj-F16.gguf'",
        'vision',
      ],
      ['clip_model_loader: failed to load the vision encoder tensor', 'vision'],
      [
        "gguf_init_from_file_impl: invalid magic characters: '<htm', expected 'GGUF'\nllama_model_load: error loading model: llama_model_loader: failed to load model from x.gguf",
        'broken-file',
      ],
      ["common_init_from_params: failed to load model 'x.gguf'", 'broken-file'],
      [
        "llama_model_loader: tensor 'blk.0.attn_q.weight' data is not within the file bounds, model is corrupted",
        'broken-file',
      ],
      ["couldn't bind HTTP server socket, hostname: 127.0.0.1, port: 9250", 'ports-busy'],
      [
        'bind: Only one usage of each socket address (protocol/network address/port) is normally permitted.',
        'ports-busy',
      ],
    ] as const) {
      expect(classifyStartFailure(log), reason).toBe(reason);
    }
  });

  it('names nothing for a log of a healthy start, including the lines that mention the projector and the model', () => {
    const healthy = [
      'build: 11620 (abc) with MSVC for x64',
      'load_tensors: offloaded 33/33 layers to GPU',
      'clip_model_loader: model name: Qwen3.5-4B mmproj',
      'srv    load_model: loaded multimodal model, mmproj-F16.gguf',
      'main: model loaded',
      'main: server is listening on http://127.0.0.1:9250',
    ].join('\n');
    expect(classifyStartFailure(healthy)).toBeUndefined();
    expect(classifyStartFailure('')).toBeUndefined();
  });

  it('prefers an out-of-memory over the generic load failure that follows it', () => {
    expect(
      classifyStartFailure('cudaMalloc failed: out of memory\nfailed to load model\nmmproj'),
    ).toBe('out-of-memory');
  });
});
