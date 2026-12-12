/**
 * Plant disease classifier that runs a Hugging Face model inside the backend
 * with Transformers.js (ONNX Runtime). No API key or paid service is needed;
 * the model (about 9 MB) is downloaded from the Hugging Face Hub on first use
 * and cached on disk.
 *
 * Default model: onnx-community/mobilenet_v2_1.0_224-plant-disease-identification-ONNX,
 * an ONNX export of linkanjarad/mobilenet_v2_1.0_224-plant-disease-identification,
 * trained on PlantVillage (38 classes, 14 crops, 95% eval accuracy).
 */

const os = require('os');
const path = require('path');

// Crops the PlantVillage model was trained on. For anything else (rice, jute,
// wheat, lentils...) its answer is a guess, so the scanner asks Gemini instead.
const KNOWN_CROPS = [
  'apple', 'blueberry', 'cherry', 'corn', 'maize', 'grape', 'orange', 'peach',
  'pepper', 'potato', 'raspberry', 'soybean', 'squash', 'strawberry', 'tomato',
];

function cropKnownToModel(cropType) {
  if (!cropType) return true; // no hint: let the model try
  const c = String(cropType).toLowerCase();
  if (c === 'unknown') return true;
  return KNOWN_CROPS.some((k) => c.includes(k)) || c.includes('আলু') || c.includes('টমেটো');
}

function createPlantClassifier({ scannerModel, cacheDir, token }) {
  const enabled = Boolean(scannerModel) && scannerModel !== 'off';
  let pipelinePromise = null;
  let RawImage = null;

  async function load() {
    if (!pipelinePromise) {
      pipelinePromise = (async () => {
        const tf = await import('@huggingface/transformers');
        tf.env.cacheDir = cacheDir || path.join(os.tmpdir(), 'harvestguard-hf-cache');
        tf.env.allowLocalModels = false;
        if (token) {
          // Only needed for gated/private models; public models work without it.
          const baseFetch = tf.env.fetch || globalThis.fetch;
          tf.env.fetch = (url, init = {}) =>
            baseFetch(url, { ...init, headers: { ...(init.headers || {}), Authorization: `Bearer ${token}` } });
        }
        RawImage = tf.RawImage;
        return tf.pipeline('image-classification', scannerModel, { dtype: 'fp32' });
      })().catch((err) => {
        pipelinePromise = null; // allow a retry on the next request
        throw err;
      });
    }
    return pipelinePromise;
  }

  /**
   * Classify an image given as a Buffer. Resolves with
   * [{ label, score }] sorted by score, highest first.
   */
  async function classify(imageBuffer, { topk = 5 } = {}) {
    if (!enabled) throw new Error('Hugging Face scanner model is disabled');
    const classifier = await load();
    const image = await RawImage.fromBlob(new Blob([imageBuffer]));
    const out = await classifier(image, { top_k: topk });
    return (Array.isArray(out) ? out : [out]).sort((a, b) => b.score - a.score);
  }

  return { enabled, model: scannerModel, classify, warmUp: () => (enabled ? load() : Promise.resolve()) };
}

module.exports = { createPlantClassifier, cropKnownToModel, KNOWN_CROPS };
