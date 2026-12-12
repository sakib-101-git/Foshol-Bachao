// Badge rules, checked after a user's batches change.

const BADGE_DEFINITIONS = {
  'first-harvest': {
    name: 'First Harvest Logged', nameBn: 'প্রথম ফসল নিবন্ধিত',
    description: 'Logged your first crop batch', descriptionBn: 'আপনার প্রথম ফসল ব্যাচ নিবন্ধন করেছেন', icon: '🥇',
  },
  '1000kg-club': {
    name: '1000KG Club', nameBn: '১০০০ কেজি ক্লাব',
    description: 'Logged over 1000kg of harvest', descriptionBn: '১০০০ কেজির বেশি ফসল নিবন্ধন করেছেন', icon: '🏆',
  },
  'batch-veteran': {
    name: 'Batch Veteran', nameBn: 'ব্যাচ ভেটেরান',
    description: 'Logged 5 or more crop batches', descriptionBn: '৫টি বা তার বেশি ফসল ব্যাচ নিবন্ধন করেছেন', icon: '🌾',
  },
  'risk-mitigated': {
    name: 'Risk Mitigation Expert', nameBn: 'ঝুঁকি প্রশমন বিশেষজ্ঞ',
    description: 'Moved a crop out of open-area storage', descriptionBn: 'খোলা জায়গা থেকে ফসল নিরাপদ সংরক্ষণে নিয়েছেন', icon: '🛡️',
  },
  'sync-master': {
    name: 'Sync Master', nameBn: 'সিঙ্ক মাস্টার',
    description: 'First successful sync from offline mode', descriptionBn: 'অফলাইন থেকে প্রথম সফল সিঙ্ক', icon: '🔄',
  },
};

async function checkBatchBadges(store, userId) {
  const batches = await store.listBatches(userId);
  const totalWeight = batches.reduce((sum, b) => sum + (Number(b.estimatedWeightKg) || 0), 0);
  const awarded = [];
  if (batches.length >= 1 && (await store.awardBadge(userId, 'first-harvest'))) awarded.push('first-harvest');
  if (totalWeight >= 1000 && (await store.awardBadge(userId, '1000kg-club'))) awarded.push('1000kg-club');
  if (batches.length >= 5 && (await store.awardBadge(userId, 'batch-veteran'))) awarded.push('batch-veteran');
  return awarded;
}

module.exports = { BADGE_DEFINITIONS, checkBatchBadges };
