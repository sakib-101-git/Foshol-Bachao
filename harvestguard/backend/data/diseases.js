// Disease names, severity and treatment advice shared by the crop scanner providers.

// Bangla disease name mapping (keyword → Bangla)
const DISEASE_BN_MAP = {
  'late blight':          'লেট ব্লাইট',
  'early blight':         'আর্লি ব্লাইট',
  'bacterial spot':       'ব্যাকটেরিয়াল স্পট',
  'bacterial blight':     'ব্যাকটেরিয়াল ব্লাইট',
  'leaf mold':            'পাতায় ছাঁচ',
  'leaf spot':            'পাতার দাগ',
  'leaf blight':          'পাতার ব্লাইট',
  'septoria':             'সেপ্টোরিয়া পাতার দাগ',
  'spider mite':          'মাকড়সা মাইট',
  'target spot':          'টার্গেট স্পট',
  'yellow leaf curl':     'হলুদ পাতা কুঁকড়ানো ভাইরাস',
  'mosaic':               'মোজাইক ভাইরাস',
  'powdery mildew':       'গুঁড়া মিলডিউ',
  'downy mildew':         'ডাউনি মিলডিউ',
  'black rot':            'কালো পচন',
  'grey mold':            'ধূসর ছাঁচ',
  'gray mold':            'ধূসর ছাঁচ',
  'botrytis':             'বোট্রাইটিস',
  'anthracnose':          'এনথ্রাকনোজ',
  'rust':                 'মরিচা রোগ',
  'wilt':                 'ঢলে পড়া রোগ',
  'crown rot':            'গোড়া পচন',
  'root rot':             'শিকড় পচন',
  'stem rot':             'কাণ্ড পচন',
  'fruit rot':            'ফল পচন',
  'scab':                 'স্ক্যাব রোগ',
  'greening':             'গ্রিনিং রোগ',
  'fire blight':          'ফায়ার ব্লাইট',
  'canker':               'ক্যাংকার',
  'chlorosis':            'ক্লোরোসিস',
  'deficiency':           'পুষ্টির অভাব',
  'nutrient':             'পুষ্টির অভাব',
  'sunburn':              'রোদে পোড়া',
  'frost':                'শীতে ক্ষতি',
  'drought':              'খরা ক্ষতি',
  'overwatering':         'অতিরিক্ত সেচ ক্ষতি',
};

function getDiseaseBn(diseaseName) {
  if (!diseaseName) return 'অজানা রোগ';
  const lower = diseaseName.toLowerCase();
  for (const [key, val] of Object.entries(DISEASE_BN_MAP)) {
    if (lower.includes(key)) return val;
  }
  return diseaseName; // fallback to English name
}

function getSeverity(probability, diseaseName) {
  const name = (diseaseName || '').toLowerCase();
  const highRiskTerms = ['blight', 'mosaic', 'virus', 'wilt', 'rot', 'greening', 'fire', 'curl'];
  const isHighRisk = highRiskTerms.some(k => name.includes(k));

  if (probability >= 0.6 && isHighRisk) return { severity: 'High',   severityBn: 'উচ্চ' };
  if (probability >= 0.35 || isHighRisk) return { severity: 'Medium', severityBn: 'মাঝারি' };
  return                                         { severity: 'Low',    severityBn: 'কম' };
}

function getStatus(isHealthy, probability) {
  if (isHealthy) return 'healthy';
  if (probability >= 0.5) return 'diseased';
  return 'warning';
}

function getBanglaTreatment(diseaseName) {
  const name = (diseaseName || '').toLowerCase();

  if (name.includes('virus') || name.includes('mosaic') || name.includes('curl') || name.includes('yellow leaf')) {
    return {
      immediateBn: ['আক্রান্ত গাছ উপড়ে ধ্বংস করুন', 'বাহক পোকা (এফিড/সাদামাছি) নিয়ন্ত্রণ করুন', 'হাত ও যন্ত্রপাতি জীবাণুমুক্ত করুন'],
      preventiveBn: ['ভাইরাস-প্রতিরোধী জাত ব্যবহার করুন', 'রোগমুক্ত বীজ ব্যবহার করুন', 'জাল দিয়ে চারা ঢেকে রাখুন']
    };
  }
  if (name.includes('bacterial') || name.includes('canker') || name.includes('fire blight')) {
    return {
      immediateBn: ['কপার-ভিত্তিক ব্যাকটেরিসাইড স্প্রে করুন', 'আক্রান্ত অংশ কেটে নষ্ট করুন', 'যন্ত্রপাতি ব্লিচ দিয়ে জীবাণুমুক্ত করুন'],
      preventiveBn: ['রোগমুক্ত বীজ ব্যবহার করুন', 'ফসল আবর্তন করুন', 'সঠিক দূরত্বে রোপণ করুন']
    };
  }
  if (name.includes('blight') || name.includes('rot') || name.includes('wilt')) {
    return {
      immediateBn: ['ম্যানকোজেব বা মেটালাক্সিল স্প্রে করুন', 'আক্রান্ত অংশ কেটে নষ্ট করুন', 'পানি নিষ্কাশন নিশ্চিত করুন'],
      preventiveBn: ['রোগ-প্রতিরোধী জাত ব্যবহার করুন', 'বীজ শোধন করুন', 'ফসল আবর্তন করুন']
    };
  }
  if (name.includes('mildew') || name.includes('mold') || name.includes('rust') || name.includes('spot') || name.includes('scab') || name.includes('anthracnose')) {
    return {
      immediateBn: ['ছত্রাকনাশক স্প্রে করুন', 'আক্রান্ত পাতা ও অংশ সরান', 'বায়ু চলাচল উন্নত করুন'],
      preventiveBn: ['উপর থেকে সেচ এড়িয়ে চলুন', 'অতিরিক্ত নাইট্রোজেন সার এড়িয়ে চলুন', 'ফসল আবর্তন করুন']
    };
  }
  if (name.includes('deficiency') || name.includes('nutrient') || name.includes('chlorosis')) {
    return {
      immediateBn: ['মাটি পরীক্ষা করুন', 'নির্দিষ্ট পুষ্টি সার প্রয়োগ করুন', 'পিএইচ মান সমন্বয় করুন'],
      preventiveBn: ['সুষম সার ব্যবহার করুন', 'নিয়মিত মাটি পরীক্ষা করুন', 'জৈব সার ব্যবহার করুন']
    };
  }
  // default
  return {
    immediateBn: ['স্থানীয় কৃষি কর্মকর্তার পরামর্শ নিন', 'আক্রান্ত অংশ সরিয়ে ফেলুন', 'উপযুক্ত কীটনাশক প্রয়োগ করুন'],
    preventiveBn: ['নিয়মিত ক্ষেত পর্যবেক্ষণ করুন', 'রোগ-প্রতিরোধী জাত ব্যবহার করুন', 'সুষম সার ও সেচ ব্যবস্থাপনা নিশ্চিত করুন']
  };
}


function getEnglishTreatment(diseaseName) {
  const name = (diseaseName || '').toLowerCase();
  if (name.includes('virus') || name.includes('mosaic') || name.includes('curl')) {
    return {
      immediateEn: ['Uproot and destroy infected plants', 'Control insect carriers (aphids, whiteflies)', 'Disinfect hands and tools'],
      preventiveEn: ['Grow virus-resistant varieties', 'Use disease-free seed', 'Cover seedlings with insect netting'],
    };
  }
  if (name.includes('bacterial') || name.includes('canker') || name.includes('greening')) {
    return {
      immediateEn: ['Spray a copper-based bactericide', 'Cut out and destroy infected parts', 'Disinfect tools with bleach'],
      preventiveEn: ['Use disease-free seed', 'Rotate crops', 'Keep proper plant spacing'],
    };
  }
  if (name.includes('blight') || name.includes('rot') || name.includes('wilt')) {
    return {
      immediateEn: ['Spray mancozeb or metalaxyl', 'Remove and destroy infected parts', 'Make sure the field drains well'],
      preventiveEn: ['Grow resistant varieties', 'Treat seed before sowing', 'Rotate crops'],
    };
  }
  if (name.includes('mite')) {
    return {
      immediateEn: ['Wash leaves with a strong water spray', 'Apply abamectin miticide', 'Spray neem oil'],
      preventiveEn: ['Check the underside of leaves regularly', 'Avoid excess nitrogen fertilizer'],
    };
  }
  if (/mildew|mold|rust|spot|scab|scorch|measles|anthracnose/.test(name)) {
    return {
      immediateEn: ['Spray a suitable fungicide', 'Remove affected leaves', 'Improve air circulation'],
      preventiveEn: ['Avoid overhead watering', 'Avoid excess nitrogen fertilizer', 'Rotate crops'],
    };
  }
  return {
    immediateEn: ['Consult your local agriculture officer', 'Remove affected plant parts', 'Apply a suitable treatment'],
    preventiveEn: ['Inspect the field regularly', 'Grow resistant varieties', 'Keep fertilizer and irrigation balanced'],
  };
}

const CROP_BN = {
  apple: 'আপেল', blueberry: 'ব্লুবেরি', cherry: 'চেরি', corn: 'ভুট্টা', grape: 'আঙুর',
  orange: 'কমলা', peach: 'পীচ', pepper: 'ক্যাপসিকাম', potato: 'আলু', raspberry: 'রাস্পবেরি',
  soybean: 'সয়াবিন', squash: 'স্কোয়াশ', strawberry: 'স্ট্রবেরি', tomato: 'টমেটো',
};

function cropOfLabel(label) {
  const l = (label || '').toLowerCase();
  return Object.keys(CROP_BN).find((c) => l.includes(c)) || null;
}

/**
 * Build the scanner response from a PlantVillage-style label such as
 * "Tomato with Late Blight" or "Healthy Potato Plant".
 */
function resultFromLabel(predictions) {
  const top = predictions[0];
  const label = top.label;
  const crop = cropOfLabel(label);
  const cropBn = crop ? CROP_BN[crop] : '';
  const confidence = Math.round(top.score * 100);
  const allPredictions = predictions.slice(0, 5).map((p) => ({ class: p.label, confidence: Math.round(p.score * 100) }));

  if (/healthy/i.test(label)) {
    return {
      status: 'healthy',
      diseaseName: label,
      diseaseNameBn: cropBn ? `সুস্থ ${cropBn} গাছ` : 'কোনো রোগ সনাক্ত হয়নি',
      severity: 'None',
      severityBn: 'নেই',
      confidence,
      descriptionEn: 'The plant looks healthy. No disease symptoms were detected.',
      description: 'গাছটি সুস্থ দেখাচ্ছে। কোনো রোগের লক্ষণ পাওয়া যায়নি।',
      treatmentPlan: {
        immediateEn: ['Continue regular care', 'Keep a proper irrigation schedule'],
        preventiveEn: ['Check plants regularly for early signs of disease', 'Use balanced fertilizer'],
        immediateBn: ['নিয়মিত পরিচর্যা চালিয়ে যান', 'সঠিক সেচ দিন'],
        preventiveBn: ['নিয়মিত পর্যবেক্ষণ করুন', 'সুষম সার ব্যবহার করুন'],
      },
      allPredictions,
    };
  }

  const diseaseBn = getDiseaseBn(label);
  const { severity, severityBn } = getSeverity(top.score, label);
  const bn = getBanglaTreatment(label);
  const en = getEnglishTreatment(label);
  const nameBn = cropBn && diseaseBn !== label ? `${cropBn}: ${diseaseBn}` : diseaseBn;
  return {
    status: getStatus(false, top.score),
    diseaseName: label,
    diseaseNameBn: nameBn,
    severity,
    severityBn,
    confidence,
    descriptionEn: `${label} detected. ${severity === 'High' ? 'Act quickly.' : 'Watch closely and treat.'}`,
    description: `ছবিতে ${nameBn} সনাক্ত হয়েছে। ${severity === 'High' ? 'দ্রুত ব্যবস্থা নেওয়া প্রয়োজন।' : 'সতর্কতার সাথে পর্যবেক্ষণ করুন।'}`,
    treatmentPlan: { ...en, ...bn },
    allPredictions,
  };
}

module.exports = {
  getDiseaseBn,
  getSeverity,
  getStatus,
  getBanglaTreatment,
  getEnglishTreatment,
  cropOfLabel,
  resultFromLabel,
};
