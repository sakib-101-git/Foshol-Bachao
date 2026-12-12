const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { buildTestApp, registerUser, fakeClassifier, TINY_PNG, closeAll } = require('./helpers');

after(closeAll);

const auth = (token) => ({ Authorization: `Bearer ${token}` });

const geminiDisease = {
  isPlant: true,
  status: 'diseased',
  diseaseName: 'Rice Blast',
  diseaseNameBn: 'ধানের ব্লাস্ট রোগ',
  confidence: 82,
  severity: 'High',
  descriptionEn: 'Diamond-shaped lesions on leaves.',
  descriptionBn: 'পাতায় হীরার আকৃতির দাগ।',
  immediateEn: ['Spray tricyclazole'],
  preventiveEn: ['Use resistant seed'],
  immediateBn: ['ট্রাইসাইক্লাজল স্প্রে করুন'],
  preventiveBn: ['রোগ প্রতিরোধী বীজ ব্যবহার করুন'],
};

test('scanner uses the Hugging Face model for crops it knows', async () => {
  const classifier = fakeClassifier([
    { label: 'Tomato with Late Blight', score: 0.93 },
    { label: 'Healthy Tomato Plant', score: 0.04 },
  ]);
  const { api } = await buildTestApp({ classifier });
  const { token } = await registerUser(api);
  const res = await api.post('/api/scanner/analyze').set(auth(token)).send({ image: TINY_PNG, cropType: 'Tomato' });
  assert.equal(res.status, 200);
  assert.equal(res.body.scanResult.source, 'huggingface');
  assert.equal(res.body.scanResult.status, 'diseased');
  assert.equal(res.body.scanResult.confidence, 93);
  assert.ok(res.body.scanResult.diseaseNameBn.includes('টমেটো'));
  assert.ok(res.body.scanResult.treatmentPlan.immediateBn.length > 0);
  assert.equal(classifier.calls.length, 1);
});

test('scanner asks Gemini for crops the model was not trained on, like rice', async () => {
  const classifier = fakeClassifier([{ label: 'Corn Common Rust', score: 0.6 }]);
  const { api, geminiFetch } = await buildTestApp({ classifier, geminiReply: () => geminiDisease });
  const { token } = await registerUser(api);
  const res = await api.post('/api/scanner/analyze').set(auth(token)).send({ image: TINY_PNG, cropType: 'Rice' });
  assert.equal(res.status, 200);
  assert.equal(res.body.scanResult.source, 'gemini');
  assert.equal(res.body.scanResult.diseaseNameBn, 'ধানের ব্লাস্ট রোগ');
  assert.equal(classifier.calls.length, 0);

  const call = geminiFetch.calls[0];
  assert.match(call.url, /models\/gemini-2\.5-flash:generateContent$/);
  assert.ok(!call.url.includes('test-key'), 'API key must not be in the URL');
  assert.equal(call.headers['x-goog-api-key'], 'test-key');
  assert.equal(call.body.generationConfig.responseMimeType, 'application/json');
  assert.equal(call.body.contents[0].parts[1].inlineData.mimeType, 'image/png');
});

test('scanner falls back to Gemini when the model is unsure, and back to the model if Gemini fails', async () => {
  const unsure = [{ label: 'Potato Early Blight', score: 0.3 }];
  const one = await buildTestApp({ classifier: fakeClassifier(unsure), geminiReply: () => geminiDisease });
  const t1 = await registerUser(one.api);
  const r1 = await one.api.post('/api/scanner/analyze').set(auth(t1.token)).send({ image: TINY_PNG, cropType: 'Potato' });
  assert.equal(r1.body.scanResult.source, 'gemini');

  const two = await buildTestApp({ classifier: fakeClassifier(unsure), geminiReply: () => ({ status: 500 }) });
  const t2 = await registerUser(two.api);
  const r2 = await two.api.post('/api/scanner/analyze').set(auth(t2.token)).send({ image: TINY_PNG, cropType: 'Potato' });
  assert.equal(r2.status, 200);
  assert.equal(r2.body.scanResult.source, 'huggingface');
  assert.equal(r2.body.scanResult.lowConfidence, true);
});

test('scanner explains what is missing when nothing can scan the crop', async () => {
  const { api } = await buildTestApp({ classifier: fakeClassifier([], { enabled: true }) });
  const { token } = await registerUser(api);
  const res = await api.post('/api/scanner/analyze').set(auth(token)).send({ image: TINY_PNG, cropType: 'Jute' });
  assert.equal(res.status, 503);
  assert.match(res.body.error, /GEMINI_API_KEY/);
  assert.equal((await api.post('/api/scanner/analyze').set(auth(token)).send({})).status, 400);
  assert.equal((await api.post('/api/scanner/analyze').send({ image: TINY_PNG })).status, 401);
});

test('pest identification uses Gemini and prefers the curated Bangla advice', async () => {
  const reply = () => ({
    insectFound: true,
    scientificName: 'Nilaparvata lugens',
    commonNameEn: 'Brown planthopper',
    commonNameBn: 'বাদামী গাছফড়িং',
    confidence: 88,
    riskLevel: 'Medium',
    descriptionEn: 'generated',
    descriptionBn: 'generated',
    immediateEn: ['generated step'],
    preventiveEn: [],
    immediateBn: [],
    preventiveBn: [],
    alternatives: [{ scientificName: 'Sogatella furcifera', commonNameEn: 'White-backed planthopper', confidence: 7 }],
  });
  const { api } = await buildTestApp({ geminiReply: reply });
  const { token } = await registerUser(api);
  const res = await api.post('/api/pest/identify').set(auth(token)).send({ imageBase64: TINY_PNG, cropType: 'Rice' });
  assert.equal(res.status, 200);
  assert.equal(res.body.source, 'gemini');
  assert.equal(res.body.scientificName, 'Nilaparvata lugens');
  assert.equal(res.body.pestNameBn, 'বাদামী ঘাস ফড়িং');
  assert.equal(res.body.riskLevel, 'High');
  assert.equal(res.body.confidence, 88);
  assert.equal(res.body.allSuggestions.length, 2);
});

test('pest identification reports no insect, busy service and missing key clearly', async () => {
  const none = await buildTestApp({ geminiReply: () => ({ insectFound: false }) });
  const t1 = await registerUser(none.api);
  const r1 = await none.api.post('/api/pest/identify').set(auth(t1.token)).send({ imageBase64: TINY_PNG });
  assert.equal(r1.status, 200);
  assert.equal(r1.body.confidence, 0);

  const busy = await buildTestApp({ geminiReply: () => ({ status: 429, message: 'quota' }) });
  const t2 = await registerUser(busy.api);
  const r2 = await busy.api.post('/api/pest/identify').set(auth(t2.token)).send({ imageBase64: TINY_PNG });
  assert.equal(r2.status, 429);

  const off = await buildTestApp();
  const t3 = await registerUser(off.api);
  const r3 = await off.api.post('/api/pest/identify').set(auth(t3.token)).send({ imageBase64: TINY_PNG });
  assert.equal(r3.status, 503);
  assert.match(r3.body.error, /GEMINI_API_KEY/);
});

test('voice assistant streams a reply that knows the farmer\'s own batches', async () => {
  const { api, geminiFetch } = await buildTestApp({ geminiReply: () => ['আপনার ', 'ধান ', 'নিরাপদ।'] });
  const { token } = await registerUser(api);
  await api.post('/api/batches').set(auth(token)).send({
    cropType: 'Rice', estimatedWeightKg: 300, harvestDate: '2026-12-01', division: 'Sylhet', district: 'Sylhet', storageType: 'Silo',
  });
  const res = await api.post('/api/voice/chat/stream').set(auth(token)).send({ text: 'আমার ধান কেমন আছে?', lang: 'bn' });
  assert.equal(res.status, 200);
  assert.match(res.headers['content-type'], /text\/event-stream/);
  const events = res.text.split('\n\n').filter(Boolean).map((l) => JSON.parse(l.replace(/^data: /, '')));
  assert.equal(events.filter((e) => e.chunk).map((e) => e.chunk).join(''), 'আপনার ধান নিরাপদ।');
  assert.deepEqual(events.at(-1), { done: true });

  const call = geminiFetch.calls[0];
  assert.match(call.url, /:streamGenerateContent\?alt=sse$/);
  const prompt = call.body.contents[0].parts[0].text;
  assert.match(prompt, /Sylhet/);
  assert.match(prompt, /আমার ধান কেমন আছে/);
});

test('voice stream sends a readable error event when Gemini fails', async () => {
  const { api } = await buildTestApp({ geminiReply: () => ({ status: 429 }) });
  const { token } = await registerUser(api);
  const res = await api.post('/api/voice/chat/stream').set(auth(token)).send({ text: 'hello', lang: 'en' });
  const events = res.text.split('\n\n').filter(Boolean).map((l) => JSON.parse(l.replace(/^data: /, '')));
  assert.ok(events.at(-1).error);
});

test('voice audio endpoint transcribes and replies', async () => {
  const { api, geminiFetch } = await buildTestApp({
    geminiReply: () => ({ transcription: 'আজ বৃষ্টি হবে?', reply: 'হ্যাঁ, ঢেকে রাখুন।' }),
  });
  const { token } = await registerUser(api);
  const res = await api.post('/api/voice/process').set(auth(token))
    .field('lang', 'bn')
    .attach('audio', Buffer.from('fake-audio-bytes'), { filename: 'clip.webm', contentType: 'audio/webm' });
  assert.equal(res.status, 200);
  assert.equal(res.body.transcription, 'আজ বৃষ্টি হবে?');
  assert.equal(res.body.reply, 'হ্যাঁ, ঢেকে রাখুন।');
  assert.equal(geminiFetch.calls[0].body.contents[0].parts[1].inlineData.mimeType, 'audio/webm');

  const off = await buildTestApp();
  const t = await registerUser(off.api);
  assert.equal((await off.api.post('/api/voice/chat/stream').set(auth(t.token)).send({ text: 'hi' })).status, 503);
});
