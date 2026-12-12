/**
 * B3: Pest identification.
 *
 * Gemini Vision identifies the insect and writes advice in Bangla and English.
 * When the pest is in our curated list (data/pests.js) its vetted Bangla name
 * and treatment plan replace Gemini's. Kindwise Insect.id is an optional
 * fallback when KINDWISE_API_KEY_INSECT is set.
 */
const express = require('express');
const axios = require('axios');
const { inlineData } = require('../services/gemini');
const { PEST_MAP, findPest } = require('../data/pests');

const KINDWISE_API_URL = 'https://insect.kindwise.com/api/v1/identification';
const RISK_BN = { Low: 'কম', Medium: 'মাঝারি', High: 'উচ্চ' };

const PEST_SCHEMA = {
  type: 'OBJECT',
  properties: {
    insectFound: { type: 'BOOLEAN' },
    scientificName: { type: 'STRING' },
    commonNameEn: { type: 'STRING' },
    commonNameBn: { type: 'STRING' },
    confidence: { type: 'INTEGER' },
    riskLevel: { type: 'STRING', enum: ['Low', 'Medium', 'High'] },
    descriptionEn: { type: 'STRING' },
    descriptionBn: { type: 'STRING' },
    immediateEn: { type: 'ARRAY', items: { type: 'STRING' } },
    preventiveEn: { type: 'ARRAY', items: { type: 'STRING' } },
    immediateBn: { type: 'ARRAY', items: { type: 'STRING' } },
    preventiveBn: { type: 'ARRAY', items: { type: 'STRING' } },
    alternatives: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: { scientificName: { type: 'STRING' }, commonNameEn: { type: 'STRING' }, confidence: { type: 'INTEGER' } },
        required: ['scientificName', 'commonNameEn', 'confidence'],
      },
    },
  },
  required: ['insectFound', 'scientificName', 'commonNameEn', 'commonNameBn', 'confidence', 'riskLevel',
    'descriptionEn', 'descriptionBn', 'immediateEn', 'preventiveEn', 'immediateBn', 'preventiveBn'],
};

function pestPrompt(cropType, location) {
  return `You are an entomologist helping farmers in Bangladesh.
Identify the insect or pest in this photo. Crop: ${cropType || 'unknown'}. Location: ${location || 'Bangladesh'}.
Rate how much damage it can do to this crop (riskLevel). Suggest treatment that is legal and available in Bangladesh,
preferring integrated pest management before chemicals. Write the *Bn fields in simple Bangla, at most 3 short items per list.
confidence is 0-100. List up to 2 alternatives. If there is no insect or pest in the photo, set insectFound to false.`;
}

const NO_INSECT = {
  pestName: 'No Insect Detected',
  pestNameBn: 'কোনো পোকা সনাক্ত হয়নি',
  riskLevel: 'Low',
  riskLevelBn: 'কম',
  descriptionEn: 'No insect was found in the photo. Take a close, clear photo of the pest.',
  description: 'ছবিতে কোনো পোকা পাওয়া যায়নি। পোকাটির কাছ থেকে পরিষ্কার ছবি তুলুন।',
  confidence: 0,
  treatmentPlan: {
    immediateEn: ['Continue regular field scouting'],
    preventiveEn: ['Maintain field hygiene', 'Use balanced fertilizer'],
    immediateBn: ['নিয়মিত ক্ষেত পর্যবেক্ষণ চালিয়ে যান'],
    preventiveBn: ['পরিষ্কার-পরিচ্ছন্নতা বজায় রাখুন', 'সুষম সার ব্যবহার করুন'],
  },
  allSuggestions: [],
};

function buildResult({ scientificName, commonNameEn, confidence, generated, source, alternatives = [] }) {
  const curated = findPest(scientificName, [commonNameEn]);
  const riskLevel = curated?.riskLevel || generated?.riskLevel || 'Medium';
  const nameBn = curated?.nameBn || generated?.commonNameBn || PEST_MAP.unknown.nameBn;
  const plan = curated || {
    immediateEn: generated?.immediateEn?.length ? generated.immediateEn : PEST_MAP.unknown.immediateEn,
    preventiveEn: generated?.preventiveEn?.length ? generated.preventiveEn : PEST_MAP.unknown.preventiveEn,
    immediateBn: generated?.immediateBn?.length ? generated.immediateBn : PEST_MAP.unknown.immediateBn,
    preventiveBn: generated?.preventiveBn?.length ? generated.preventiveBn : PEST_MAP.unknown.preventiveBn,
  };
  return {
    pestName: commonNameEn || scientificName,
    pestNameBn: nameBn,
    scientificName,
    riskLevel,
    riskLevelBn: RISK_BN[riskLevel],
    confidence,
    descriptionEn:
      generated?.descriptionEn ||
      `${commonNameEn} (${scientificName}) detected. Crop damage risk is ${riskLevel.toLowerCase()}.`,
    description:
      generated?.descriptionBn ||
      `${nameBn} (${scientificName}) সনাক্ত হয়েছে। ফসলের ক্ষতির সম্ভাবনা ${RISK_BN[riskLevel]}।`,
    treatmentPlan: {
      immediateEn: plan.immediateEn.slice(0, 4),
      preventiveEn: plan.preventiveEn.slice(0, 3),
      immediateBn: plan.immediateBn.slice(0, 4),
      preventiveBn: plan.preventiveBn.slice(0, 3),
    },
    curatedAdvice: Boolean(curated),
    source,
    allSuggestions: [
      { name: scientificName, commonName: commonNameEn, nameBn, probability: confidence },
      ...alternatives.slice(0, 2).map((a) => ({
        name: a.scientificName,
        commonName: a.commonNameEn,
        nameBn: findPest(a.scientificName, [a.commonNameEn])?.nameBn || a.commonNameEn,
        probability: a.confidence,
      })),
    ],
  };
}

module.exports = function pestRoutes({ auth, ai, config }) {
  const router = express.Router();
  const { gemini } = ai;

  async function viaGemini(image, cropType, location) {
    const g = await gemini.generateJson([{ text: pestPrompt(cropType, location) }, inlineData(image)], PEST_SCHEMA);
    if (!g.insectFound) return { ...NO_INSECT, source: 'gemini' };
    return buildResult({
      scientificName: g.scientificName,
      commonNameEn: g.commonNameEn,
      confidence: Math.max(0, Math.min(100, Math.round(g.confidence || 0))),
      generated: g,
      source: 'gemini',
      alternatives: g.alternatives || [],
    });
  }

  async function viaKindwise(image) {
    const base64 = image.startsWith('data:') ? image.split(',')[1] : image;
    const { data } = await axios.post(
      KINDWISE_API_URL,
      { images: [base64], similar_images: true },
      { headers: { 'Api-Key': config.kindwise.insectKey }, params: { details: 'common_names' }, timeout: 30000 }
    );
    const suggestions = data.result?.classification?.suggestions || [];
    if (suggestions.length === 0) return { ...NO_INSECT, source: 'kindwise' };
    const top = suggestions[0];
    return buildResult({
      scientificName: top.name,
      commonNameEn: top.details?.common_names?.[0] || top.name,
      confidence: Math.round((top.probability || 0) * 100),
      source: 'kindwise',
      alternatives: suggestions.slice(1, 3).map((s) => ({
        scientificName: s.name,
        commonNameEn: s.details?.common_names?.[0] || s.name,
        confidence: Math.round((s.probability || 0) * 100),
      })),
    });
  }

  router.post('/identify', auth.authMiddleware, async (req, res) => {
    const { imageBase64, cropType, location } = req.body || {};
    if (!imageBase64 || typeof imageBase64 !== 'string') {
      return res.status(400).json({ error: 'Image is required', errorBn: 'ছবি প্রয়োজন' });
    }

    const errors = [];
    if (gemini.configured) {
      try {
        return res.json(await viaGemini(imageBase64, cropType, location));
      } catch (err) {
        console.error('Gemini pest identification failed:', err.message);
        errors.push(`gemini: ${err.message}`);
        if (err.status === 429 && !config.kindwise.insectKey) {
          return res.status(429).json({
            error: 'The AI service is busy. Please try again in a minute.',
            errorBn: 'এআই সেবা এখন ব্যস্ত। এক মিনিট পর আবার চেষ্টা করুন।',
          });
        }
      }
    }
    if (config.kindwise.insectKey) {
      try {
        return res.json(await viaKindwise(imageBase64));
      } catch (err) {
        console.error('Kindwise pest identification failed:', err.response?.data || err.message);
        errors.push(`kindwise: ${err.message}`);
      }
    }
    const configured = gemini.configured || Boolean(config.kindwise.insectKey);
    return res.status(503).json({
      error: configured ? 'Pest identification failed. Please try again.' : 'GEMINI_API_KEY is not set on the server',
      errorBn: 'পোকা শনাক্ত করা এখন সম্ভব হচ্ছে না।',
      details: config.isProduction ? undefined : errors,
    });
  });

  router.get('/test', (req, res) => {
    res.json({
      status: 'ok',
      providers: { gemini: gemini.configured ? gemini.model : null, kindwise: Boolean(config.kindwise.insectKey) },
    });
  });

  return router;
};

module.exports.buildResult = buildResult;
