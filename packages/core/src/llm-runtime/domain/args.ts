import type { Device, FitTier } from '@onart/contracts';

// The command line of the studio's llama-server: pure and golden-tested, because a wrong
// flag is a server that does not start. No idle sleep: a loaded model stays until it is unloaded or idles out.
// Sampling is never here: it goes per request (`resolveSampling`), so a slider applies to the next call with no restart.
// Only the device and the context restart the server.

/** The model name the server reports and every request asks for (`--alias`); also what tells our server from a foreign one in logs. */
export const LLM_ALIAS = 'onart-llm';

/** llama-server listens on this address only (nothing of ours binds beyond loopback). */
const LLM_HOST = '127.0.0.1';

/** What the arguments are built from. Paths are absolute Windows paths. */
export interface LlamaArgsInput {
  /** The model's `.gguf`. */
  readonly model: string;
  /** The vision projector's `.gguf`; absent for a text-only model (a picture is then refused: `LLM_NO_VISION`). */
  readonly projector?: string | undefined;
  readonly port: number;
  /** Tokens of context (`-c`). */
  readonly context: number;
  readonly device: Device;
  /**
   * How the model fits this PC (contracts `fitTier`): `full` is placed entirely on the GPU; anything else lets
   * llama.cpp fit the layers to the memory free at the start. Ignored on the CPU.
   */
  readonly fit: FitTier;
  /**
   * «Частково»: how many of the model's layers sit on the GPU (`-ngl N`, 0 allowed). It replaces the fit's placement and is ignored on
   * the CPU; absent is «Авто», which keeps the fit's arguments.
   */
  readonly layers?: number | undefined;
  /**
   * An empty folder of the studio's (`--slot-save-path`): llama-server takes `POST /slots/0?action=erase` only when it has
   * one, and the anonymous session's end erases the slot so its last prompt does not stay in the server. Nothing is saved there.
   */
  readonly slotDir?: string | undefined;
  /**
   * The user's extra start flags (`llm.flags`), already judged against the installed llama-server's own help: appended after the
   * studio's, which they never name (the settings refuse the studio's own words under every alias).
   */
  readonly extra?: readonly string[] | undefined;
}

/**
 * The arguments of one start. `--jinja` stays although llama.cpp (the pinned build) enables it by default: it decides the chat
 * template, `--reasoning off` and vision, and the working `scripts/llm-start.cmd` passes it (pre-mortem 5). Layer
 * placement: fit `full` → `-ngl all`; otherwise `--fit on` (`--fit` fixes the split when the server
 * starts, so it is used only where the model does not fit whole); the CPU → `-ngl 0 --no-mmproj-offload --device none`
 * (`-ngl 0` alone still makes a CUDA context and sends large prompt batches to the GPU, so the CPU model would hold VRAM
 * its lease said it did not); «Частково» (`layers`) on the GPU → `-ngl <layers>` and no `--fit`, since the split is fixed by the user. `--no-slots`: no `GET /slots`, which would show the last call's state (an anonymous session's
 * prompt among them) after the call ended; nothing of ours reads it.
 * [U] `-ngl all`, `--fit on`, `--reasoning off`, `--parallel 1`, `--no-slots`, `--no-mmproj-offload` and `--device none` are
 * checked against `llama-server --help` of the pinned build by infra's test, offline.
 */
export function buildLlamaArgs(input: LlamaArgsInput): string[] {
  const args = ['-m', input.model];
  if (input.projector !== undefined) {
    args.push('--mmproj', input.projector);
  }
  args.push(
    '--alias',
    LLM_ALIAS,
    '--jinja',
    '--host',
    LLM_HOST,
    '--port',
    String(input.port),
    '-c',
    String(input.context),
    '--reasoning',
    'off',
    '--no-webui',
    '--no-slots',
    '--parallel',
    '1',
  );
  if (input.slotDir !== undefined) {
    args.push('--slot-save-path', input.slotDir);
  }
  if (input.device === 'cpu') {
    args.push('-ngl', '0', '--no-mmproj-offload', '--device', 'none');
  } else if (input.layers !== undefined) {
    args.push('-ngl', String(input.layers));
  } else if (input.fit === 'full') {
    args.push('-ngl', 'all');
  } else {
    args.push('--fit', 'on');
  }
  args.push(...(input.extra ?? []));
  return args;
}
