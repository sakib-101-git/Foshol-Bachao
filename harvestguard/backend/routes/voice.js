/**
 * B4: Bangla voice assistant backed by Gemini.
 *
 * POST /chat/stream  text in, Server-Sent Events out (used by the voice chat)
 * POST /chat         text in, JSON out
 * POST /process      recorded audio in (browsers without speech recognition),
 *                    Gemini transcribes it and answers
 */
const express = require('express');
const multer = require('multer');
const { GeminiError } = require('../services/gemini');

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });

function batchContext(batches, lang) {
  const active = batches.filter((b) => b.status === 'active');
  if (active.length === 0) {
    return lang === 'en' ? 'The farmer has no active crop batches.' : 'কৃষকের কোন সক্রিয় ব্যাচ নেই';
  }
  const list = active
    .slice(0, 10)
    .map((b) => `${b.cropType || '?'} ${b.estimatedWeightKg || 0}kg, ${b.storageType || ''}, ${b.district || b.division || ''}, harvested ${b.harvestDate || '?'}`)
    .join('; ');
  return lang === 'en' ? `The farmer's active batches: ${list}` : `কৃষকের সক্রিয় ব্যাচ: ${list}`;
}

function buildPrompt(text, context, lang) {
  if (lang === 'en') {
    return `You are an expert agricultural assistant for farmers in Bangladesh. Answer in simple English.

Farmer's question: ${text}
Context: ${context}

Rules: practical and short (under 150 words), suited to Bangladesh's climate and markets, no markdown.`;
  }
  return `আপনি বাংলাদেশের কৃষকদের জন্য একজন বিশেষজ্ঞ কৃষি সহকারী। নিচের প্রশ্নের উত্তর সম্পূর্ণ বাংলায় দিন।

কৃষকের প্রশ্ন: ${text}
প্রেক্ষাপট: ${context}
অবস্থান: বাংলাদেশ

নির্দেশনা:
- সম্পূর্ণ বাংলায় উত্তর দিন
- ব্যবহারিক ও সংক্ষিপ্ত (১৫০ শব্দের মধ্যে)
- বাংলাদেশের কৃষি পরিবেশ অনুযায়ী পরামর্শ দিন
- মার্কডাউন বা তারকা চিহ্ন ব্যবহার করবেন না`;
}

function friendlyError(err, lang) {
  const busy = err instanceof GeminiError && err.status === 429;
  if (busy) return lang === 'en' ? 'The assistant is busy. Please try again in a minute.' : 'সহকারী এখন ব্যস্ত। এক মিনিট পর আবার চেষ্টা করুন।';
  if (err instanceof GeminiError && err.status === 503 && /not set/.test(err.message)) {
    return lang === 'en' ? 'The voice assistant is not set up on the server.' : 'সার্ভারে ভয়েস সহকারী চালু করা হয়নি।';
  }
  return lang === 'en' ? 'Chat failed. Please try again.' : 'চ্যাট ব্যর্থ হয়েছে। আবার চেষ্টা করুন।';
}

module.exports = function voiceRoutes({ auth, ai, store }) {
  const router = express.Router();
  const { gemini } = ai;

  async function contextFor(req) {
    try {
      return batchContext(await store.listBatches(req.user.id), req.body?.lang);
    } catch {
      return batchContext([], req.body?.lang);
    }
  }

  router.post('/chat/stream', auth.authMiddleware, async (req, res) => {
    const { text, lang = 'bn' } = req.body || {};
    if (!text || !String(text).trim()) {
      return res.status(400).json({ error: 'Text is required', errorBn: 'টেক্সট প্রয়োজন' });
    }
    if (!gemini.configured) {
      return res.status(503).json({ error: friendlyError(new GeminiError('GEMINI_API_KEY not set', 503), lang) });
    }

    const prompt = buildPrompt(String(text).trim().slice(0, 2000), await contextFor(req), lang);
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders();

    const send = (obj) => res.write(`data: ${JSON.stringify(obj)}\n\n`);
    try {
      await gemini.streamText([{ text: prompt }], (chunk) => send({ chunk }));
      send({ done: true });
    } catch (err) {
      console.error('Voice stream failed:', err.message);
      send({ error: friendlyError(err, lang) });
    }
    res.end();
  });

  router.post('/chat', auth.authMiddleware, async (req, res) => {
    const { text, lang = 'bn' } = req.body || {};
    if (!text || !String(text).trim()) {
      return res.status(400).json({ error: 'Text is required', errorBn: 'টেক্সট প্রয়োজন' });
    }
    try {
      const prompt = buildPrompt(String(text).trim().slice(0, 2000), await contextFor(req), lang);
      const reply = (await gemini.generateText([{ text: prompt }])) ||
        (lang === 'en' ? "Sorry, I didn't understand. Please ask again." : 'আমি বুঝতে পারিনি। অনুগ্রহ করে আবার জিজ্ঞাসা করুন।');
      res.json({ reply });
    } catch (err) {
      console.error('Voice chat failed:', err.message);
      res.status(err.status === 429 ? 429 : 502).json({ error: friendlyError(err, lang) });
    }
  });

  router.post('/process', auth.authMiddleware, upload.single('audio'), async (req, res) => {
    const lang = req.body?.lang === 'en' ? 'en' : 'bn';
    if (!req.file || req.file.size === 0) {
      return res.status(400).json({ error: 'Audio is required', errorBn: 'অডিও প্রয়োজন' });
    }
    try {
      const mimeType = (req.file.mimetype || 'audio/webm').split(';')[0];
      const schema = {
        type: 'OBJECT',
        properties: { transcription: { type: 'STRING' }, reply: { type: 'STRING' } },
        required: ['transcription', 'reply'],
      };
      const instruction = `${buildPrompt('(the question is in the attached audio recording)', await contextFor(req), lang)}

First write down exactly what the farmer said in "transcription" (in the language they spoke), then answer in "reply".
If the audio is silent or unclear, set transcription to "" and politely ask them to repeat in "reply".`;
      const result = await gemini.generateJson(
        [{ text: instruction }, { inlineData: { mimeType, data: req.file.buffer.toString('base64') } }],
        schema,
        { temperature: 0.5 }
      );
      res.json({ transcription: result.transcription, reply: result.reply });
    } catch (err) {
      console.error('Voice audio processing failed:', err.message);
      res.status(err.status === 429 ? 429 : 502).json({ error: friendlyError(err, lang) });
    }
  });

  return router;
};

module.exports.buildPrompt = buildPrompt;
