/**
 * Crop Health Scanner - AI-powered disease detection
 */

import { useState, useRef, useEffect } from 'react';
import { getLanguage, saveLanguage, getBatches } from '../utils/localSync';
import Sidebar from '../components/Sidebar';
import { ai } from '../utils/api';
import PestIdentifier from '../components/PestIdentifier';

// Crops the scanner can be told about. The backend sends crops the
// Hugging Face model knows (potato, tomato, maize...) to that model and the rest to Gemini.
const SCAN_CROPS = [
  ['Paddy', 'ধান'], ['Wheat', 'গম'], ['Maize', 'ভুট্টা'], ['Potato', 'আলু'], ['Tomato', 'টমেটো'],
  ['Onion', 'পেঁয়াজ'], ['Jute', 'পাট'], ['Mango', 'আম'], ['Banana', 'কলা'], ['Chili', 'মরিচ'],
  ['Mustard', 'সরিষা'], ['Lentils', 'ডাল'], ['Vegetables', 'শাকসবজি'], ['Other', 'অন্যান্য'],
];

const readAsDataUrl = (file) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });

/**
 * Sends the photo to the backend, which runs the Hugging Face plant disease
 * model for crops it knows and Gemini Vision for the rest (rice, jute...).
 */
const analyzeImageWithAI = async (imageFile, cropType) => {
  const image = await readAsDataUrl(imageFile);
  try {
    const { scanResult } = await ai.scanCrop(image, cropType);
    return toDisplayResult(scanResult);
  } catch (err) {
    if (err.status === 429) {
      throw new Error('রেট লিমিট পৌঁছেছে। এক মিনিট পর আবার চেষ্টা করুন। (Too many requests, try again in a minute)');
    }
    throw err;
  }
};

// Map the backend's scan result to what this page displays
const toDisplayResult = (scan) => {
  if (!scan) throw new Error('Unexpected response from the server');
  const statusMap = { healthy: 'fresh', warning: 'warning', diseased: 'rotten' };
  return {
    status: statusMap[scan.status] || 'warning',
    confidence: scan.confidence || 0,
    label: scan.diseaseName || 'Unknown',
    diseaseNameBn: scan.diseaseNameBn || 'অজানা',
    severity: scan.severity || 'Low',
    severityBn: scan.severityBn || 'কম',
    description: scan.description || '',
    descriptionEn: scan.descriptionEn || scan.description || '',
    treatmentPlan: scan.treatmentPlan || null,
    allPredictions: scan.allPredictions || [],
    lowConfidence: Boolean(scan.lowConfidence),
    source: scan.source,
  };
};

function CropScanner() {
  const [lang, setLang] = useState(getLanguage());
  const [activeTab, setActiveTab] = useState('disease'); // 'disease' or 'pest'
  const [selectedImage, setSelectedImage] = useState(null);
  const [previewUrl, setPreviewUrl] = useState(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);
  const [modelLoading, setModelLoading] = useState(false);
  const [loadingTime, setLoadingTime] = useState(0);
  const [dragActive, setDragActive] = useState(false);
  const [batches, setBatches] = useState([]);
  const [diseaseLocalLang, setDiseaseLocalLang] = useState(getLanguage());
  const [scanCrop, setScanCrop] = useState('');
  const fileInputRef = useRef(null);

  // Helper for disease section text (uses its own toggle)
  const td = (bn, en) => diseaseLocalLang === 'bn' ? bn : en;
  
  useEffect(() => {
    setBatches(getBatches());
  }, []);
  
  const toggleLang = () => {
    const newLang = lang === 'bn' ? 'en' : 'bn';
    setLang(newLang);
    saveLanguage(newLang);
  };
  
  const handleFileSelect = (file) => {
    if (file && file.type.startsWith('image/')) {
      setSelectedImage(file);
      setPreviewUrl(URL.createObjectURL(file));
      setResult(null);
      setError(null);
      setModelLoading(false);
    }
  };
  
  const handleDrag = (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === 'dragenter' || e.type === 'dragover') {
      setDragActive(true);
    } else if (e.type === 'dragleave') {
      setDragActive(false);
    }
  };
  
  const handleDrop = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      handleFileSelect(e.dataTransfer.files[0]);
    }
  };
  
  const handleAnalyze = async () => {
    if (!selectedImage) return;
    
    setAnalyzing(true);
    setError(null);
    setModelLoading(false);
    
    try {
      const analysisResult = await analyzeImageWithAI(selectedImage, scanCrop || cropType);
      setResult(analysisResult);
      setAnalyzing(false);
    } catch (err) {
      console.error('Analysis error:', err);
      const errors = {
        'NO_TOKEN': lang === 'bn' ? 'API টোকেন সেট করা হয়নি।' : 'API token not set.',
        'RATE_LIMIT': lang === 'bn' ? 'অনেক অনুরোধ করা হয়েছে। অপেক্ষা করুন।' : 'Too many requests. Please wait.',
        'MODEL_NOT_FOUND': lang === 'bn' ? 'মডেল পাওয়া যায়নি।' : 'Model not found.'
      };
      
      if (err.message.startsWith('MODEL_LOADING:')) {
        const time = parseInt(err.message.split(':')[1]);
        setModelLoading(true);
        setLoadingTime(time);
        setTimeout(() => {
          setModelLoading(false);
          handleAnalyze();
        }, (time + 2) * 1000);
        return;
      }
      
      const errKey = Object.keys(errors).find(k => err.message.includes(k));
      setError(errors[errKey] || (lang === 'bn' ? `বিশ্লেষণ ব্যর্থ: ${err.message}` : `Analysis failed: ${err.message}`));
      setAnalyzing(false);
    }
  };
  
  const resetScanner = () => {
    setSelectedImage(null);
    setPreviewUrl(null);
    setResult(null);
    setError(null);
    setModelLoading(false);
  };
  
  const getStatusColor = (status) => {
    switch (status) {
      case 'fresh': return '#166534';
      case 'warning': return '#c9a227';
      case 'rotten': return '#dc2626';
      default: return '#6b7280';
    }
  };
  
  const getStatusLabel = (status) => {
    const labels = {
      fresh: { en: 'HEALTHY', bn: 'সুস্থ' },
      warning: { en: 'WARNING', bn: 'সতর্কতা' },
      rotten: { en: 'DISEASE DETECTED', bn: 'রোগ সনাক্ত' }
    };
    return labels[status]?.[diseaseLocalLang] || status;
  };

  // Get user's primary crop and location for pest identifier
  const primaryBatch = batches.length > 0 ? batches[0] : null;
  const cropType = primaryBatch?.cropType || 'Unknown';
  const location = primaryBatch?.division || primaryBatch?.district || 'Bangladesh';
  
  return (
    <div style={styles.wrapper}>
      <Sidebar lang={lang} onLangChange={toggleLang} />
      <div style={styles.page} data-page-content>
        <div style={styles.content}>
        <h1 style={styles.title}>
          {lang === 'bn' ? 'ফসল স্বাস্থ্য স্ক্যানার' : 'Crop Health Scanner'}
        </h1>
        
        {/* Tab Navigation */}
        <div style={styles.tabContainer}>
          <button
            style={{
              ...styles.tab,
              ...(activeTab === 'disease' ? styles.tabActive : {})
            }}
            onClick={() => {
              setActiveTab('disease');
              setSelectedImage(null);
              setPreviewUrl(null);
              setResult(null);
              setError(null);
            }}
          >
            {lang === 'bn' ? '🌿 রোগ সনাক্তকরণ' : '🌿 Disease Detection'}
          </button>
          <button
            style={{
              ...styles.tab,
              ...(activeTab === 'pest' ? styles.tabActive : {})
            }}
            onClick={() => {
              setActiveTab('pest');
              setSelectedImage(null);
              setPreviewUrl(null);
              setResult(null);
              setError(null);
            }}
          >
            {lang === 'bn' ? '🐛 পোকা শনাক্তকরণ' : '🐛 Pest Identification'}
          </button>
        </div>
        
        {activeTab === 'pest' ? (
          <PestIdentifier cropType={cropType} location={location} lang={lang} />
        ) : (
          <div style={styles.diseaseContainer}>
            {/* Header: title + language toggle */}
            <div style={styles.diseaseHeader}>
              <h3 style={styles.diseaseTitle}>🌿 {td('রোগ সনাক্তকরণ', 'Disease Detection')}</h3>
              <button
                onClick={() => setDiseaseLocalLang(l => l === 'bn' ? 'en' : 'bn')}
                style={styles.langBtn}
              >
                {diseaseLocalLang === 'bn' ? 'EN' : 'বাংলা'}
              </button>
            </div>

            {/* Upload Zone */}
            {!previewUrl ? (
              <div
                style={{ ...styles.uploadZone, ...(dragActive ? styles.uploadZoneActive : {}) }}
                onDragEnter={handleDrag} onDragLeave={handleDrag}
                onDragOver={handleDrag} onDrop={handleDrop}
                onClick={() => fileInputRef.current?.click()}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  style={{ display: 'none' }}
                  onChange={(e) => handleFileSelect(e.target.files?.[0])}
                />
                <div style={styles.uploadIcon}>📸</div>
                <p style={styles.uploadText}>{td('ফসলের ছবি আপলোড করুন', 'Upload a crop image')}</p>
                <p style={styles.uploadHint}>{td('ক্লিক করুন বা ছবি টেনে আনুন — JPG, PNG, WEBP', 'Click or drag & drop — JPG, PNG, WEBP')}</p>
              </div>
            ) : (
              <>
                {/* Preview */}
                <div style={styles.previewCard}>
                  <div style={styles.imageWrapper}>
                    <img src={previewUrl} alt="Selected crop" style={styles.previewImage} />
                    {(analyzing || modelLoading) && (
                      <div style={styles.overlay}>
                        <div style={styles.spinner}></div>
                        <p style={styles.overlayText}>
                          {modelLoading
                            ? td(`মডেল লোড হচ্ছে... ${loadingTime}s`, `Loading model... ${loadingTime}s`)
                            : td('বিশ্লেষণ করা হচ্ছে...', 'Analyzing...')}
                        </p>
                      </div>
                    )}
                  </div>

                  {!result && !analyzing && !modelLoading && (
                    <label style={{ display: 'block', margin: '12px 0 4px', fontSize: 14, color: '#374151' }}>
                      {td('কোন ফসলের ছবি?', 'Which crop is this?')}{' '}
                      <select
                        value={scanCrop || cropType}
                        onChange={(e) => setScanCrop(e.target.value)}
                        style={{ marginLeft: 8, padding: '6px 10px', borderRadius: 8, border: '1px solid #d1d5db' }}
                      >
                        {!SCAN_CROPS.some(([id]) => id === cropType) && <option value={cropType}>{cropType}</option>}
                        {SCAN_CROPS.map(([id, bn]) => (
                          <option key={id} value={id}>{td(bn, id)}</option>
                        ))}
                      </select>
                    </label>
                  )}

                  {!result && !analyzing && !modelLoading && (
                    <div style={styles.actions}>
                      <button style={styles.analyzeBtn} onClick={handleAnalyze}>
                        🔍 {td('বিশ্লেষণ করুন', 'Analyze')}
                      </button>
                      <button style={styles.resetBtn} onClick={resetScanner}>
                        {td('বাতিল', 'Cancel')}
                      </button>
                    </div>
                  )}

                  {error && (
                    <div style={styles.errorBox}>
                      <p style={styles.errorText}>⚠️ {error}</p>
                      <button style={styles.retryBtn} onClick={handleAnalyze}>
                        {td('আবার চেষ্টা করুন', 'Try Again')}
                      </button>
                    </div>
                  )}
                </div>

                {/* Results */}
                {result && (
                  <div style={styles.resultCard}>
                    {/* Status badge */}
                    <div style={{ ...styles.statusBadge, background: getStatusColor(result.status) }}>
                      {getStatusLabel(result.status)}
                    </div>

                    {/* Disease name */}
                    <div style={styles.diseaseNameBox}>
                      <div style={styles.diseaseNameBn}>
                        {td(result.diseaseNameBn || result.label, result.label)}
                      </div>
                      {result.diseaseNameBn && result.diseaseNameBn !== result.label && (
                        <div style={styles.diseaseNameEn}>
                          {td(result.label, result.diseaseNameBn)}
                        </div>
                      )}
                    </div>

                    {/* Severity + Confidence */}
                    <div style={styles.metaRow}>
                      {result.severityBn && result.severity !== 'None' && (
                        <span style={{
                          ...styles.severityBadge,
                          background: result.severity === 'High' ? '#fef2f2' : result.severity === 'Medium' ? '#fffbeb' : '#f0fdf4',
                          color: result.severity === 'High' ? '#dc2626' : result.severity === 'Medium' ? '#d97706' : '#166534',
                          border: `1px solid ${result.severity === 'High' ? '#fecaca' : result.severity === 'Medium' ? '#fde68a' : '#bbf7d0'}`
                        }}>
                          {td(`তীব্রতা: ${result.severityBn}`, `Severity: ${result.severity}`)}
                        </span>
                      )}
                      <div style={styles.confidenceSection}>
                        <span style={styles.confLabel}>{td('নির্ভুলতা', 'Confidence')}</span>
                        <div style={styles.confBar}>
                          <div style={{ ...styles.confFill, width: `${result.confidence}%`, background: getStatusColor(result.status) }} />
                        </div>
                        <span style={styles.confValue}>{result.confidence}%</span>
                      </div>
                      {result.lowConfidence && (
                        <p style={{ fontSize: 13, color: '#b45309', marginTop: 6 }}>
                          {td('মডেল নিশ্চিত নয়। আরও কাছ থেকে পরিষ্কার ছবি তুলে আবার চেষ্টা করুন।',
                            'The model is not sure. Try a closer, clearer photo of one leaf.')}
                        </p>
                      )}
                    </div>

                    {/* Description */}
                    {(result.description || result.descriptionEn) && (
                      <div style={styles.descriptionBox}>
                        <p style={styles.descriptionText}>
                          {td(result.description, result.descriptionEn || result.description)}
                        </p>
                      </div>
                    )}

                    {/* Treatment plan */}
                    {result.treatmentPlan && (
                      <>
                        {(result.treatmentPlan.immediateBn?.length > 0 || result.treatmentPlan.immediateEn?.length > 0) && (
                          <div style={{ ...styles.recommendBox, borderColor: '#fecaca', background: '#fff5f5' }}>
                            <h4 style={{ ...styles.recommendTitle, color: '#dc2626' }}>
                              ⚡ {td('তাৎক্ষণিক ব্যবস্থা', 'Immediate Actions')}
                            </h4>
                            <ul style={{ ...styles.recommendList, color: '#7f1d1d' }}>
                              {(diseaseLocalLang === 'bn'
                                ? result.treatmentPlan.immediateBn
                                : (result.treatmentPlan.immediateEn || result.treatmentPlan.immediateBn)
                              )?.map((action, idx) => <li key={idx}>{action}</li>)}
                            </ul>
                          </div>
                        )}
                        {(result.treatmentPlan.preventiveBn?.length > 0 || result.treatmentPlan.preventiveEn?.length > 0) && (
                          <div style={styles.recommendBox}>
                            <h4 style={styles.recommendTitle}>
                              🛡️ {td('প্রতিরোধমূলক ব্যবস্থা', 'Preventive Measures')}
                            </h4>
                            <ul style={styles.recommendList}>
                              {(diseaseLocalLang === 'bn'
                                ? result.treatmentPlan.preventiveBn
                                : (result.treatmentPlan.preventiveEn || result.treatmentPlan.preventiveBn)
                              )?.map((action, idx) => <li key={idx}>{action}</li>)}
                            </ul>
                          </div>
                        )}
                      </>
                    )}

                    {/* All predictions */}
                    {result.allPredictions?.length > 1 && (
                      <div style={styles.suggestionsBox}>
                        <h4 style={styles.suggestionsTitle}>
                          {td('অন্যান্য সম্ভাবনা', 'Other Possibilities')}
                        </h4>
                        {result.allPredictions.map((p, i) => (
                          <div key={i} style={styles.suggestionRow}>
                            <span style={styles.suggestionName}>{p.class}</span>
                            <span style={styles.suggestionProb}>{p.confidence}%</span>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Source */}
                    <div style={styles.sourceRow}>
                      <span style={styles.sourceText}>
                        {td('উৎস: Kindwise Plant.id', 'Source: Kindwise Plant.id')}
                      </span>
                    </div>

                    {/* Scan Again */}
                    <button style={styles.scanAgainBtn} onClick={resetScanner}>
                      {td('🔄 আরেকটি ছবি স্ক্যান করুন', '🔄 Scan Another Image')}
                    </button>
                  </div>
                )}
              </>
            )}

            {/* Tips */}
            <div style={styles.tipsCard}>
              <h3 style={styles.tipsTitle}>{td('ভালো ফলাফলের জন্য', 'For Best Results')}</h3>
              <div style={styles.tipsGrid}>
                {[['☀️', td('ভালো আলো','Good light')], ['🌿', td('পাতা দেখান','Show leaves')], ['📏', td('কাছ থেকে','Close-up')], ['🎯', td('পরিষ্কার','Clear')]].map(([icon, label]) => (
                  <div key={label} style={styles.tipItem}><span>{icon}</span><p>{label}</p></div>
                ))}
              </div>
            </div>

            {/* Status */}
            <div style={{ ...styles.tokenStatus, background: '#f0fdf4', borderColor: '#bbf7d0' }}>
              {td('✅ স্ক্যানার প্রস্তুত - ছবি আপলোড করুন', '✅ Scanner Ready — Upload an Image')}
            </div>
          </div>
        )}
        </div>
      </div>
    </div>
  );
}

const styles = {
  wrapper: {
    display: 'flex',
    minHeight: '100vh',
    background: 'linear-gradient(180deg, #f0fdf4 0%, #fefce8 100%)'
  },
  page: {
    flex: 1,
    marginLeft: '260px',
    transition: 'margin-left 0.3s ease, width 0.3s ease',
    width: 'calc(100% - 260px)',
    minHeight: '100vh'
  },
  content: {
    maxWidth: '700px',
    margin: '0 auto',
    padding: '20px 16px'
  },
  title: {
    fontSize: '1.5rem',
    fontWeight: '700',
    color: '#1a3d1a',
    marginBottom: '8px',
    textAlign: 'center'
  },
  subtitle: {
    color: '#6b7280',
    fontSize: '0.95rem',
    textAlign: 'center',
    marginBottom: '24px'
  },
  tabContainer: {
    display: 'flex',
    gap: '12px',
    marginBottom: '24px',
    background: '#ffffff',
    padding: '8px',
    borderRadius: '12px',
    boxShadow: '0 2px 8px rgba(0, 0, 0, 0.1)'
  },
  tab: {
    flex: 1,
    padding: '12px 20px',
    background: 'transparent',
    border: '2px solid #e5e7eb',
    borderRadius: '8px',
    fontSize: '0.95rem',
    fontWeight: '600',
    color: '#6b7280',
    cursor: 'pointer',
    transition: 'all 0.2s ease',
    fontFamily: 'inherit'
  },
  tabActive: {
    background: 'linear-gradient(135deg, #1a3d1a 0%, #2d5a27 100%)',
    color: '#ffffff',
    borderColor: '#1a3d1a',
    boxShadow: '0 2px 8px rgba(26, 61, 26, 0.3)'
  },
  uploadZone: {
    border: '3px dashed #c9a227',
    borderRadius: '12px',
    background: '#fefce8',
    padding: '40px 20px',
    textAlign: 'center',
    cursor: 'pointer',
    transition: 'all 0.2s ease',
    marginBottom: '16px'
  },
  uploadZoneActive: {
    borderColor: '#1a3d1a',
    background: '#f0fdf4'
  },
  uploadIcon: {
    fontSize: '3rem',
    marginBottom: '12px'
  },
  uploadTitle: {
    fontSize: '1.1rem',
    fontWeight: '600',
    color: '#1a3d1a',
    marginBottom: '8px'
  },
  uploadText: {
    color: '#6b7280',
    marginBottom: '12px'
  },
  formats: {
    display: 'inline-block',
    padding: '6px 14px',
    background: '#f0fdf4',
    borderRadius: '20px',
    fontSize: '0.8rem',
    color: '#166534'
  },
  previewCard: {
    background: '#ffffff',
    borderRadius: '16px',
    overflow: 'hidden',
    boxShadow: '0 4px 20px rgba(0, 0, 0, 0.1)',
    marginBottom: '20px'
  },
  imageWrapper: {
    position: 'relative'
  },
  previewImage: {
    width: '100%',
    display: 'block',
    maxHeight: '350px',
    objectFit: 'cover'
  },
  overlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    background: 'rgba(26, 61, 26, 0.85)',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center'
  },
  spinner: {
    width: '40px',
    height: '40px',
    border: '4px solid rgba(255,255,255,0.3)',
    borderTopColor: '#c9a227',
    borderRadius: '50%',
    animation: 'spin 1s linear infinite',
    marginBottom: '12px'
  },
  overlayText: {
    color: '#ffffff',
    fontSize: '1rem',
    fontWeight: '500'
  },
  actions: {
    display: 'flex',
    gap: '12px',
    padding: '16px'
  },
  analyzeBtn: {
    flex: 1,
    padding: '14px',
    fontSize: '1rem',
    fontWeight: '600',
    background: 'linear-gradient(135deg, #1a3d1a 0%, #2d5a27 100%)',
    color: '#ffffff',
    border: 'none',
    borderRadius: '10px',
    cursor: 'pointer',
    fontFamily: 'inherit'
  },
  resetBtn: {
    padding: '14px 20px',
    fontSize: '1rem',
    fontWeight: '600',
    background: '#ffffff',
    color: '#6b7280',
    border: '2px solid #e5e7eb',
    borderRadius: '10px',
    cursor: 'pointer',
    fontFamily: 'inherit'
  },
  errorBox: {
    padding: '16px',
    background: '#fef2f2',
    textAlign: 'center'
  },
  errorText: {
    color: '#dc2626',
    marginBottom: '10px'
  },
  retryBtn: {
    padding: '10px 20px',
    background: '#dc2626',
    color: '#ffffff',
    border: 'none',
    borderRadius: '8px',
    cursor: 'pointer',
    fontFamily: 'inherit',
    fontWeight: '600'
  },
  resultCard: {
    background: '#ffffff',
    borderRadius: '16px',
    padding: '20px',
    boxShadow: '0 4px 20px rgba(0, 0, 0, 0.1)',
    marginBottom: '20px'
  },
  statusBadge: {
    textAlign: 'center',
    padding: '14px',
    borderRadius: '12px',
    color: '#ffffff',
    fontSize: '1.1rem',
    fontWeight: '700',
    marginBottom: '16px'
  },
  diseaseNameBox: {
    textAlign: 'center',
    marginBottom: '16px',
    padding: '12px',
    background: '#f9fafb',
    borderRadius: '10px'
  },
  diseaseNameBn: {
    fontSize: '1.3rem',
    fontWeight: '700',
    color: '#1a3d1a',
    marginBottom: '4px'
  },
  diseaseNameEn: {
    fontSize: '0.9rem',
    color: '#6b7280'
  },
  metaRow: {
    display: 'flex',
    flexDirection: 'column',
    gap: '10px',
    marginBottom: '16px'
  },
  severityBadge: {
    display: 'inline-block',
    padding: '6px 14px',
    borderRadius: '20px',
    fontSize: '0.85rem',
    fontWeight: '600',
    textAlign: 'center'
  },
  descriptionBox: {
    background: '#f0fdf4',
    border: '1px solid #bbf7d0',
    borderRadius: '10px',
    padding: '12px',
    marginBottom: '16px'
  },
  descriptionText: {
    color: '#166534',
    fontSize: '0.9rem',
    lineHeight: '1.6',
    margin: 0
  },
  confidenceSection: {
    display: 'flex',
    alignItems: 'center',
    gap: '12px'
  },
  confLabel: {
    fontSize: '0.85rem',
    color: '#6b7280',
    minWidth: '70px'
  },
  confBar: {
    flex: 1,
    height: '10px',
    background: '#e5e7eb',
    borderRadius: '5px',
    overflow: 'hidden'
  },
  confFill: {
    height: '100%',
    borderRadius: '5px',
    transition: 'width 0.5s ease'
  },
  confValue: {
    fontSize: '1rem',
    fontWeight: '700',
    color: '#374151',
    minWidth: '45px',
    textAlign: 'right'
  },
  labelBox: {
    background: '#f9fafb',
    borderRadius: '10px',
    padding: '14px',
    marginBottom: '16px',
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: '8px'
  },
  labelTitle: {
    color: '#6b7280',
    fontSize: '0.9rem'
  },
  labelValue: {
    fontWeight: '600',
    color: '#1a3d1a',
    fontSize: '0.95rem'
  },
  allResultsBox: {
    background: '#f9fafb',
    borderRadius: '10px',
    padding: '14px',
    marginBottom: '16px'
  },
  allResultsTitle: {
    fontSize: '0.9rem',
    fontWeight: '600',
    color: '#374151',
    marginBottom: '10px'
  },
  resultRow: {
    display: 'flex',
    justifyContent: 'space-between',
    padding: '6px 0',
    borderBottom: '1px solid #e5e7eb',
    fontSize: '0.85rem'
  },
  resultLabel: {
    color: '#374151'
  },
  resultScore: {
    color: '#6b7280',
    fontWeight: '600'
  },
  recommendBox: {
    background: '#f0fdf4',
    borderRadius: '10px',
    padding: '14px',
    marginBottom: '16px',
    border: '2px solid #bbf7d0'
  },
  recommendTitle: {
    fontSize: '0.95rem',
    fontWeight: '600',
    color: '#166534',
    marginBottom: '10px'
  },
  recommendList: {
    margin: 0,
    paddingLeft: '18px',
    color: '#166534',
    fontSize: '0.9rem',
    lineHeight: '1.7'
  },
  scanAgainBtn: {
    width: '100%',
    padding: '14px',
    fontSize: '1rem',
    fontWeight: '600',
    background: 'linear-gradient(135deg, #1a3d1a 0%, #2d5a27 100%)',
    color: '#ffffff',
    border: 'none',
    borderRadius: '10px',
    cursor: 'pointer',
    fontFamily: 'inherit'
  },
  tipsCard: {
    background: '#ffffff',
    borderRadius: '12px',
    padding: '16px',
    marginTop: '16px',
    border: '2px solid #e5e7eb'
  },
  tipsTitle: {
    fontSize: '0.95rem',
    fontWeight: '600',
    color: '#374151',
    marginBottom: '12px',
    textAlign: 'center'
  },
  tipsGrid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(4, 1fr)',
    gap: '8px'
  },
  tipItem: {
    textAlign: 'center',
    padding: '10px 4px',
    background: '#f9fafb',
    borderRadius: '8px',
    fontSize: '0.75rem',
    color: '#6b7280'
  },
  tokenStatus: {
    marginTop: '16px',
    padding: '10px',
    borderRadius: '10px',
    textAlign: 'center',
    fontSize: '0.85rem',
    fontWeight: '600',
    border: '2px solid'
  },
  diseaseContainer: {
    background: '#ffffff',
    borderRadius: '16px',
    padding: '20px',
    boxShadow: '0 4px 20px rgba(0,0,0,0.1)',
    border: '2px solid #bbf7d0'
  },
  diseaseHeader: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: '20px'
  },
  diseaseTitle: {
    fontSize: '1.2rem',
    fontWeight: '700',
    color: '#1a3d1a',
    margin: 0
  },
  langBtn: {
    padding: '6px 14px',
    background: 'linear-gradient(135deg, #1a3d1a 0%, #2d5a27 100%)',
    color: '#fff',
    border: 'none',
    borderRadius: '20px',
    fontSize: '0.85rem',
    fontWeight: '700',
    cursor: 'pointer',
    fontFamily: 'inherit'
  },
  uploadHint: { fontSize: '0.8rem', color: '#6b7280', margin: 0 },
  suggestionsBox: {
    background: '#f9fafb', borderRadius: '10px', padding: '12px', marginBottom: '12px'
  },
  suggestionsTitle: { fontSize: '0.88rem', fontWeight: '600', color: '#374151', marginBottom: '8px', margin: '0 0 8px 0' },
  suggestionRow: {
    display: 'flex', justifyContent: 'space-between', alignItems: 'center',
    padding: '5px 0', borderBottom: '1px solid #e5e7eb', fontSize: '0.85rem'
  },
  suggestionName: { color: '#374151' },
  suggestionProb: { color: '#6b7280', fontWeight: '600' },
  sourceRow: { marginBottom: '14px', textAlign: 'center' },
  sourceText: { fontSize: '0.75rem', color: '#9ca3af' }
};

// Add spinner animation
const styleSheet = document.createElement('style');
styleSheet.textContent = `@keyframes spin { to { transform: rotate(360deg); } }`;
if (!document.getElementById('scanner-styles')) {
  styleSheet.id = 'scanner-styles';
  document.head.appendChild(styleSheet);
}

export default CropScanner;
