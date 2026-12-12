/**
 * A5: Crop health scanner.
 *
 * 1. Hugging Face plant disease model, run inside the backend (free, no key).
 * 2. Gemini Vision when the crop is one the model was not trained on
 *    (rice, jute, wheat...) or the model is unsure.
 * 3. Kindwise Plant.id, only if KINDWISE_API_KEY_PLANT is set (optional, paid).
 */
const express = require('express');
const axios = require('axios');
const { inlineData } = require('../services/gemini');
const { cropKnownToModel } = require('../services/plantClassifier');
const diseases = require('../data/diseases');

const PLANT_ID_API_URL = 'https://plant.id/api/v3/health_assessment';
const MIN_HF_CONFIDENCE = 0.5;
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;

const GEMINI_SCHEMA = {
  type: 'OBJECT',
  properties: {
    isPlant: { type: 'BOOLEAN' },
    status: { type: 'STRING', enum: ['healthy', 'warning', 'diseased'] },
    diseaseName: { type: 'STRING' },
    diseaseNameBn: { type: 'STRING' },
    confidence: { type: 'INTEGER' },
    severity: { type: 'STRING', enum: ['None', 'Low', 'Medium', 'High'] },
    descriptionEn: { type: 'STRING' },
    descriptionBn: { type: 'STRING' },
    immediateEn: { type: 'ARRAY', items: { type: 'STRING' } },
    preventiveEn: { type: 'ARRAY', items: { type: 'STRING' } },
    immediateBn: { type: 'ARRAY', items: { type: 'STRING' } },
    preventiveBn: { type: 'ARRAY', items: { type: 'STRING' } },
  },
  required: ['isPlant', 'status', 'diseaseName', 'diseaseNameBn', 'confidence', 'severity',
    'descriptionEn', 'descriptionBn', 'immediateEn', 'preventiveEn', 'immediateBn', 'preventiveBn'],
};

const SEVERITY_BN = { None: 'নেই', Low: 'কম', Medium: 'মাঝারি', High: 'উচ্চ' };

function geminiPrompt(cropType) {
  return `You are a plant pathologist helping smallholder farmers in Bangladesh.
Look at the photo of a crop${cropType && cropType !== 'Unknown' ? ` (the farmer says it is: ${cropType})` : ''}.
Identify the most likely disease or say it is healthy. Give practical treatment that farmers in Bangladesh can get.
Write the *Bn fields in simple Bangla. Keep each list to at most 3 short items. confidence is 0-100.
If the photo is not a plant, set isPlant to false and status to "warning".`;
}

function decodeImage(image) {
  const base64 = image.includes(',') ? image.split(',')[1] : image;
  const buffer = Buffer.from(base64, 'base64');
  return buffer;
}

module.exports = function scannerRoutes({ auth, ai, config }) {
  const router = express.Router();
  const { plantClassifier, gemini } = ai;

  router.get('/health', (req, res) => {
    res.json({
      status: 'ok',
      providers: {
        huggingface: plantClassifier.enabled ? plantClassifier.model : null,
        gemini: gemini.configured ? gemini.model : null,
        plantId: Boolean(config.kindwise.plantKey),
      },
    });
  });

  async function viaHuggingFace(buffer) {
    const predictions = await plantClassifier.classify(buffer, { topk: 5 });
    return { predictions, result: diseases.resultFromLabel(predictions) };
  }

  async function viaGemini(image, cropType) {
    const g = await gemini.generateJson([{ text: geminiPrompt(cropType) }, inlineData(image)], GEMINI_SCHEMA);
    if (g.isPlant === false) {
      return {
        status: 'warning',
        diseaseName: 'Not a plant photo',
        diseaseNameBn: 'ছবিতে গাছ পাওয়া যায়নি',
        severity: 'None',
        severityBn: 'নেই',
        confidence: 0,
        descriptionEn: 'Please take a clear, close photo of the affected leaf or plant.',
        description: 'আক্রান্ত পাতা বা গাছের কাছ থেকে একটি পরিষ্কার ছবি তুলুন।',
        treatmentPlan: { immediateEn: [], preventiveEn: [], immediateBn: [], preventiveBn: [] },
        allPredictions: [],
      };
    }
    const severity = g.status === 'healthy' ? 'None' : g.severity || 'Low';
    return {
      status: g.status,
      diseaseName: g.diseaseName,
      diseaseNameBn: g.diseaseNameBn,
      severity,
      severityBn: SEVERITY_BN[severity] || 'কম',
      confidence: Math.max(0, Math.min(100, Math.round(g.confidence || 0))),
      descriptionEn: g.descriptionEn,
      description: g.descriptionBn,
      treatmentPlan: {
        immediateEn: (g.immediateEn || []).slice(0, 4),
        preventiveEn: (g.preventiveEn || []).slice(0, 3),
        immediateBn: (g.immediateBn || []).slice(0, 4),
        preventiveBn: (g.preventiveBn || []).slice(0, 3),
      },
      allPredictions: [],
    };
  }

  async function viaPlantId(image) {
    const base64 = image.includes(',') ? image.split(',')[1] : image;
    const { data } = await axios.post(
      `${PLANT_ID_API_URL}?details=common_names,description,treatment&disease_model=full`,
      { images: [base64] },
      { headers: { 'Api-Key': config.kindwise.plantKey }, timeout: 30000 }
    );
    const suggestions = data.result?.disease?.suggestions || [];
    if (data.result?.is_healthy?.binary || suggestions.length === 0) {
      return diseases.resultFromLabel([{ label: 'Healthy Plant', score: data.result?.is_healthy?.probability || 0.9 }]);
    }
    return diseases.resultFromLabel(
      suggestions.map((s) => ({ label: s.details?.common_names?.[0] || s.name, score: s.probability || 0 }))
    );
  }

  router.post('/analyze', auth.authMiddleware, async (req, res) => {
    const { image, cropType } = req.body || {};
    if (!image || typeof image !== 'string') {
      return res.status(400).json({ error: 'Image data required', errorBn: 'ছবি প্রয়োজন' });
    }
    const buffer = decodeImage(image);
    if (buffer.length === 0) {
      return res.status(400).json({ error: 'Image could not be read', errorBn: 'ছবিটি পড়া যায়নি' });
    }
    if (buffer.length > MAX_IMAGE_BYTES) {
      return res.status(413).json({ error: 'Image is too large (max 8 MB)', errorBn: 'ছবিটি অনেক বড় (সর্বোচ্চ ৮ MB)' });
    }

    const errors = [];
    let hf = null;

    // 1. Hugging Face model, for crops it knows
    if (plantClassifier.enabled && cropKnownToModel(cropType)) {
      try {
        hf = await viaHuggingFace(buffer);
        if (hf.predictions[0].score >= MIN_HF_CONFIDENCE || !gemini.configured) {
          return res.json({
            scanResult: { ...hf.result, source: 'huggingface', model: plantClassifier.model,
              lowConfidence: hf.predictions[0].score < MIN_HF_CONFIDENCE },
          });
        }
      } catch (err) {
        console.error('Hugging Face scanner failed:', err.message);
        errors.push(`huggingface: ${err.message}`);
      }
    }

    // 2. Gemini Vision
    if (gemini.configured) {
      try {
        const result = await viaGemini(image, cropType);
        return res.json({ scanResult: { ...result, source: 'gemini', model: gemini.model } });
      } catch (err) {
        console.error('Gemini scanner failed:', err.message);
        errors.push(`gemini: ${err.message}`);
        if (hf) {
          return res.json({
            scanResult: { ...hf.result, source: 'huggingface', model: plantClassifier.model, lowConfidence: true },
          });
        }
      }
    }

    // 3. Optional Plant.id
    if (config.kindwise.plantKey) {
      try {
        const result = await viaPlantId(image);
        return res.json({ scanResult: { ...result, source: 'plant.id' } });
      } catch (err) {
        console.error('Plant.id scanner failed:', err.response?.data || err.message);
        errors.push(`plant.id: ${err.message}`);
      }
    }

    const nothingConfigured = !plantClassifier.enabled && !gemini.configured && !config.kindwise.plantKey;
    const unsupportedCrop = plantClassifier.enabled && !cropKnownToModel(cropType) && !gemini.configured;
    return res.status(503).json({
      error: nothingConfigured
        ? 'No scanner is configured on the server'
        : unsupportedCrop
          ? `The offline model does not know ${cropType}. Set GEMINI_API_KEY on the server to scan it.`
          : 'Disease detection is unavailable right now. Please try again.',
      errorBn: 'রোগ সনাক্তকরণ এখন সম্ভব হচ্ছে না। কিছুক্ষণ পর আবার চেষ্টা করুন।',
      details: config.isProduction ? undefined : errors,
    });
  });

  return router;
};
