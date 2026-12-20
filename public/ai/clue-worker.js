// Stage 10: language understanding for the מבצע רמז bots, on the TV itself.
// A small multilingual embedding model (multilingual-e5-small, about 120 MB, free, MIT)
// runs here in the browser through transformers.js: no API, no key, no cost. The first
// load downloads it from the Hugging Face CDN; after that the browser cache keeps it.
// The worker keeps the game smooth: the model never runs on the page's thread.
//
// In:  {type:'load'} | {type:'embed', id, texts: string[]}
// Out: {type:'ready'} | {type:'failed', error} | {type:'vectors', id, texts, vectors: number[][]}

const LIB = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2';
const MODEL = 'Xenova/multilingual-e5-small';

let extractorPromise = null;

function load() {
  if (!extractorPromise)
    extractorPromise = (async () => {
      const { pipeline, env } = await import(LIB);
      env.allowLocalModels = false;
      return pipeline('feature-extraction', MODEL, { dtype: 'q8' });
    })();
  return extractorPromise;
}

self.onmessage = async (e) => {
  const msg = e.data || {};
  try {
    const extractor = await load();
    if (msg.type === 'load') {
      self.postMessage({ type: 'ready' });
      return;
    }
    if (msg.type === 'embed') {
      const texts = msg.texts || [];
      // e5 reads short symmetric texts best with the "query: " prefix.
      const out = await extractor(
        texts.map((t) => 'query: ' + t),
        { pooling: 'mean', normalize: true },
      );
      self.postMessage({ type: 'vectors', id: msg.id, texts, vectors: out.tolist() });
    }
  } catch (err) {
    extractorPromise = null;
    self.postMessage({ type: 'failed', id: msg.id, error: String((err && err.message) || err) });
  }
};
