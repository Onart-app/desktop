import { readFileSync } from 'node:fs';

// The `@onart/infra/testing` sub-entry: fakes for other packages' tests. Never imported by
// product code.
export {
  makeFakeMachine,
  makeSandbox,
  writeFixtureResources,
  writeFakeEngineHome,
} from './engine/install/fake-machine.ts';
export type { FakeMachineOptions, Sandbox } from './engine/install/fake-machine.ts';
export { fakeFetch, withFakeArchives } from './engine/install/fake-archive.ts';
export { makeSampleImage } from './files/sample-images.ts';
// The reader of the studio's zips (a support report, a gallery file), for a test that looks inside one.
export { openArchive } from './transfer/archive.ts';
// The fake of fal's queue API and CDN, for the engine's tests and the server's scene.
export { startFakeFal } from './remote/testing/fake-fal-server.ts';
export type {
  FakeFal,
  FakeFalBehavior,
  FakeFalOptions,
  FakeFalPrices,
} from './remote/testing/fake-fal-server.ts';
// The fake of OpenRouter's image API (its list, its endpoints' prices and the call that draws).
export { startFakeOpenRouter } from './remote/testing/fake-openrouter-server.ts';
export type {
  FakeOpenRouter,
  FakeOpenRouterOptions,
} from './remote/testing/fake-openrouter-server.ts';
// The fake of a service on the OpenAI images wire (OpenAI, Together and Recraft speak it): the call that draws, text and edit.
export { startFakeOpenAiImages } from './remote/testing/fake-openai-images-server.ts';
export type {
  FakeOpenAiImages,
  FakeOpenAiImagesBehavior,
  FakeOpenAiImagesOptions,
} from './remote/testing/fake-openai-images-server.ts';
// The fake of Black Forest Labs' API: the POST that draws, the result read until a sample, the credits.
export { startFakeBfl } from './remote/testing/fake-bfl-server.ts';
export type { FakeBfl, FakeBflOptions } from './remote/testing/fake-bfl-server.ts';
// The fake of Google's Gemini API: the generateContent POST that draws, and the list the key check reads.
export { startFakeGemini } from './remote/testing/fake-gemini-server.ts';
export type { FakeGemini, FakeGeminiOptions } from './remote/testing/fake-gemini-server.ts';
// The fake of Ideogram's API: the price quote, the POST that draws, the generation read until it is completed.
export { startFakeIdeogram } from './remote/testing/fake-ideogram-server.ts';
export type { FakeIdeogram, FakeIdeogramOptions } from './remote/testing/fake-ideogram-server.ts';
// The fake of Runware's API: the task that draws, the key check, the picture's address.
export { startFakeRunware } from './remote/testing/fake-runware-server.ts';
export type { FakeRunware, FakeRunwareOptions } from './remote/testing/fake-runware-server.ts';
// The fake of Replicate's API: the account check, the prediction POST (sync, 201 and 202), its read, its cancel, the picture.
export { startFakeReplicate } from './remote/testing/fake-replicate-server.ts';
export type {
  FakeReplicate,
  FakeReplicateOptions,
} from './remote/testing/fake-replicate-server.ts';
// The fake of Higgsfield's API: the price estimate, the POST that draws, the status address, the cancel address, the picture.
export { startFakeHiggsfield } from './remote/testing/fake-higgsfield-server.ts';
export type {
  FakeHiggsfield,
  FakeHiggsfieldOptions,
} from './remote/testing/fake-higgsfield-server.ts';
// Bytes of a small valid GGUF file and a free local port, for the server's fake Hugging Face and llama-server.
export { makeFakeGguf } from './llm/fake-gguf.ts';
export type { FakeGgufSpec } from './llm/fake-gguf.ts';
export { freeLocalPort } from './llm/fake-llama-launch.ts';
// A fake `onart mcp --http` (a plain Node script that listens, ends when its stdin closes and exits 12 on a taken port).
export { FAKE_MCP_SCRIPT } from './mcp/fake-mcp-launch.ts';
export { sendJson } from './engine/fake-script.ts';
export { encodePng, flatPng } from './stub/png.ts';
// The stub engine's memory registry and the held-part keys, for the server's fake ComfyUI.
export { makeHeldGraph } from './comfy/held-graph.ts';
export { buildPostProcessJob } from './comfy/postprocess-graphs.ts';
export { makeStubMemory } from './stub/stub-memory.ts';
export type { StubMemoryOptions } from './stub/stub-memory.ts';
// A fake of GitHub's releases API (port 0, loopback) that logs each request, for the feed's tests and the server's.
export { startFakeGithub } from './update/testing/fake-github-server.ts';
export type { FakeGithub } from './update/testing/fake-github-server.ts';
// What `Engine.forget` removes from an engine's folders, for the server's fake ComfyUI (a fake forgets the same way).
export { forgetJobFiles } from './comfy/forget-files.ts';
// The fake PyPI that serves the templates wheel.
export { makeFakePypi } from './template-catalog/fake-pypi.ts';
export type { FakeRelease } from './template-catalog/fake-pypi.ts';
// A fake llama.cpp release (two zips, the pin that names them, a `fetch` that serves them), for the server's tests and world.
export { makeFakeLlamaRelease } from './engine/llama/fake-llama-release.ts';
export type { FakeReleaseMode } from './engine/llama/fake-llama-release.ts';
// The `--help` of llama.cpp b12327's llama-server as recorded from the pinned zips, for the flag parser's tests and the world.
export const LLAMA_HELP = readFileSync(
  new URL('./llm/fixtures/llama-help-b12327.txt', import.meta.url),
  'utf8',
);
