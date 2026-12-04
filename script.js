/**
 * 🚀 สมองกลน้องนำทาง - Ultimate Hybrid Version (v1.5 Sandbox Smart Intelligence)
 * + [KIOSK-PC] คงโครงสร้างและฟีเจอร์ฝั่งตู้คีออสก์ Windows เดิมครบ 100% (Face-API, WAV/MP3, WakeWord, คัดกรองใบขับขี่, คิว, ฟอร์ม, แปลการ์ด TH/EN)
 * + [MOBILE/TABLET & LIFF] ใช้เสียง ResponsiveVoice โทนเดียวทั้งทักทายและตอบคำถาม (แก้ปัญหาแท็บเล็ตไม่อ่านเสียง),
 *                          แยกความเร็วทักทายกับตอบคำถาม, อ่านต่อเนื่องเป็นก้อนเดียว และตัดคำว่า "ข้อ" ออกแล้ว
 * + [SMART v4.9] จำบริบท 3 นาที + ถามต่อข้ามเรื่อง (เช่น เปลี่ยนประเภทรถ/เปลี่ยนเป็นโอน) + ดักเงื่อนไข/คำปฏิเสธ + ปุ่มลัดบริการต่อยอด + Crowd-Learning
 */

function isLiffMode() {
    if (typeof window.IS_LIFF_MODE === 'boolean') return window.IS_LIFF_MODE;
    const params = new URLSearchParams(window.location.search);
    return (params.get('mode') === 'liff') || /Line\//i.test(navigator.userAgent);
}

// 🟢 ตรวจจับมือถือ/แท็บเล็ต (รวมแท็บเล็ต Android/iPad ที่เปิดโหมดเดสก์ท็อป) โดยแยกตู้คีออสก์ Windows ออกชัดเจน
function isMobileOrTabletDevice() {
    const ua = navigator.userAgent || '';
    if (/Windows/i.test(ua)) return false;
    return /Android|iPhone|iPad|iPod|HarmonyOS/i.test(ua) || (navigator.maxTouchPoints > 1 && /Macintosh|Linux/i.test(ua));
}

// =========================================================================
// 🎛️ แผงตั้งค่าโทนเสียงและความเร็ว (ปรับจุดเดียวด้านบนนี้ได้เลย)
// - 'responsive_only' = ใช้เสียง ResponsiveVoice โทนเดียวกันทั้งทักทายและตอบคำถาม (แนะนำสำหรับมือถือ/แท็บเล็ต)
// - 'native_first'    = ลองเสียงในเครื่องก่อน แล้วสำรองด้วย ResponsiveVoice อัตโนมัติ
// =========================================================================
const LIFF_TTS_MODE              = 'responsive_only';
const MOBILE_BROWSER_USE_RV      = true; // 🟢 true = แท็บเล็ต/มือถือที่เปิดใน Chrome ก็ใช้เสียง ResponsiveVoice ด้วย

// ✏️ 1) ความเร็ว & โทนเสียง "ตอนทักทาย"
const LIFF_GREETING_RV_RATE      = 0.95; // 0.95 - 1.05 กำลังดี ไม่รัว
const LIFF_GREETING_RV_PITCH     = 1.00;
const LIFF_GREETING_NATIVE_RATE  = 0.96;
const LIFF_GREETING_NATIVE_PITCH = 0.95;

// ✏️ 2) ความเร็ว & โทนเสียง "ตอนอ่านคำตอบ"
const LIFF_ANSWER_RV_RATE        = 1.12; // กระชับ ฟังชัด ไม่รัว
const LIFF_ANSWER_RV_PITCH       = 1.00;
const LIFF_ANSWER_NATIVE_RATE    = 1.08;
const LIFF_ANSWER_NATIVE_PITCH   = 0.98;

function shouldUseMobileTTS() {
    return isLiffMode() || (MOBILE_BROWSER_USE_RV && isMobileOrTabletDevice());
}

window.speechGenerationId = 0;
window.micNeedsReinit = false;
window.hasSubmittedCurrentMic = false;
window.liffMicMaxTimer = null;
window.liffNativeStartTimer = null;
window.liffNativeSpeakDelayTimer = null;
window.liffNativeTtsStatus = 'unknown'; // 'unknown' | 'ok' | 'failed'
window._lastSpeechCancelTime = 0;
window._lockedLiffVoice = { th: null, en: null };
window._currentUtterance = null;
window.hasLiffGreeted = false;
window._smartFullAnswer = "";
window._smartSuggestions = [];
window._smartContext = null; // 🧠 ความจำระยะสั้นของหัวข้อที่กำลังคุยอยู่
window._lastMatchMeta = null; // 🧠 เก็บข้อมูลหัวข้อล่าสุดที่ตอบไป เพื่อส่งพร้อมโหวตให้ระบบเรียนรู้
const SMART_CONTEXT_TTL_MS = 3 * 60 * 1000; // จำหัวข้อต่อเนื่องไว้ 3 นาที

function clearLiffMicMaxTimer() {
    if (window.liffMicMaxTimer) {
        clearTimeout(window.liffMicMaxTimer);
        window.liffMicMaxTimer = null;
    }
}

function clearLiffNativeStartTimer() {
    if (window.liffNativeStartTimer) {
        clearTimeout(window.liffNativeStartTimer);
        window.liffNativeStartTimer = null;
    }
    if (window.liffNativeSpeakDelayTimer) {
        clearTimeout(window.liffNativeSpeakDelayTimer);
        window.liffNativeSpeakDelayTimer = null;
    }
}

function safeCancelSpeechInternal() {
    try {
        if (typeof window.speechSynthesis !== 'undefined' && window.speechSynthesis && typeof window.speechSynthesis.cancel === 'function') {
            if (window.speechSynthesis.speaking || window.speechSynthesis.pending) {
                window.speechSynthesis.cancel();
                window._lastSpeechCancelTime = Date.now();
            }
        }
    } catch (e) {}
}

// 🟢 ปลดล็อกสิทธิ์คลิกสำหรับมือถือ/แท็บเล็ต (ไม่เรียก responsiveVoice.speak("") เพื่อไม่ให้เด้งป๊อปอัป ALLOW)
function unlockMobileAudio() {
    if (!shouldUseMobileTTS()) return;
    try {
        if (typeof responsiveVoice !== 'undefined' && typeof responsiveVoice.clickEvent === 'function') {
            responsiveVoice.clickEvent();
        }
    } catch (e) {}
}

const DB_CACHE_KEY = 'nongnamtang_db_cache_v2';

function loadDatabaseFromCache() {
    try {
        localStorage.removeItem('nongnamtang_db_cache_v1');
        const raw = localStorage.getItem(DB_CACHE_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        return (parsed && typeof parsed === 'object') ? parsed : null;
    } catch (e) {
        return null;
    }
}

function saveDatabaseToCache(db) {
    try {
        if (db) localStorage.setItem(DB_CACHE_KEY, JSON.stringify(db));
    } catch (e) {}
}

// 🎵 1. รวมไฟล์เสียงทักทายคนใหม่ (ใช้เฉพาะฝั่งตู้คีออสก์)
const GREETING_TIME_SOUNDS = {
    morning: "https://dlt-transport.github.io/sound/สวัสดีตอนเช้าครับ.wav",
    noon: "https://dlt-transport.github.io/sound/สวัสดีตอนเที่ยงครับ.wav",
    afternoon: "https://dlt-transport.github.io/sound/สวัสดีตอนบ่ายครับ.wav",
    evening: "https://dlt-transport.github.io/sound/สวัสดีตอนเย็นครับ.wav"
};

const GREETING_ENDING_SOUNDS = [
    { text: "น้องนำทางยินดีให้บริการครับ", url: "https://dlt-transport.github.io/sound/น้องนำทางยินดีให้บริการครับ.wav" },
    { text: "มีอะไรให้ช่วยไหมครับ?", url: "https://dlt-transport.github.io/sound/มีอะไรให้ช่วยไหมครับ.wav" },
    { text: "วันนี้มาติดต่อเรื่องอะไรครับ?", url: "https://dlt-transport.github.io/sound/วันนี้มาติดต่อเรื่องอะไรครับ.wav" }
];

// 🎵 2. รวมไฟล์เสียงทักทายคนเดิม (Welcome Back - ใช้เฉพาะฝั่งตู้คีออสก์)
const WELCOME_BACK_PREFIXES = {
    male: "https://dlt-transport.github.io/sound/คุณผู้ชาย.wav",
    female: "https://dlt-transport.github.io/sound/คุณผู้หญิง.wav",
    neutral: "https://dlt-transport.github.io/sound/คุณครับ.wav"
};

const WELCOME_BACK_PHRASES = [
    { text: "การติดต่อธุระราบรื่นดีไหมครับ มีอะไรให้ผมช่วยเพิ่มเติมสอบถามได้เลยนะครับ", url: "https://dlt-transport.github.io/sound/การติดต่อธุระราบรื่นดีไหมครับ_มีอะไรให้ผมช่วยเพิ่มเติมสอบถามได้เลยนะครับ.wav" },
    { text: "ยังติดต่อธุระไม่เสร็จใช่ไหมครับ มีอะไรให้น้องนำทางช่วยเพิ่มเติมไหมครับ", url: "https://dlt-transport.github.io/sound/ยังติดต่อธุระไม่เสร็จใช่ไหมครับ_มีอะไรให้น้องนำทางช่วยเพิ่มเติมไหมครับ.wav" },
    { text: "ขาดเหลือข้อมูลส่วนไหนหรือเปล่าครับ ให้ผมช่วยเหลือเพิ่มเติมได้นะครับ", url: "https://dlt-transport.github.io/sound/ขาดเหลือข้อมูลส่วนไหนหรือเปล่าครับ_ให้ผมช่วยเหลือเพิ่มเติมได้นะครับ.wav" },
    { text: "เจอกันอีกแล้วนะครับ ติดขัดขั้นตอนไหน สอบถามน้องนำทางได้เลยครับ", url: "https://dlt-transport.github.io/sound/เจอกันอีกแล้วนะครับ_ติดขัดขั้นตอนไหน_สอบถามน้องนำทางได้เลยครับ.wav" }
];

window.localDatabase = null;
window.currentLang = 'th';
window.isMuted = false;
window.isBusy = false;
window.hasGreeted = false;
window.allowWakeWord = false;
window.isListening = false;
window.recognition = null;
window.isManualAborted = false;
window.currentAudio = null;
window.audioEndTimer = null;
window.queueAudioDelayTimer = null;

// ตัวแปรส่วนใบหน้า (ใช้เฉพาะฝั่งตู้คีออสก์)
window.detectedGender = 'male';
window.detectedGenderProbability = 0;
window.detectedAge = null;

window.seenFaceDescriptors = [];
const FACE_MATCH_THRESHOLD = 0.45;

let isAtHome = true;
const GAS_URL = "https://script.google.com/macros/s/AKfycbziDUnbSokxdQbffRCeue75xebdb3DDQ0Q8TXCusErv_BK8-rtdguid8-2wFGq3PtN2/exec";

let idleTimer = null;
let speechSafetyTimeout = null;
const IDLE_TIME_LIMIT = 5000;
let video;
let isDetecting = true;
let personInFrameTime = null;
let lastSeenTime = Date.now();

let walkAwayTimer = null;
const WALK_AWAY_DELAY = 20000;

const DETECTION_INTERVAL = 500;

let wakeWordRecognition;
let isWakeWordActive = false;
let lastAskedQuestion = "";

const DB_MAX_RETRIES = 5;
let dbRetryCount = 0;

function euclideanDistance(desc1, desc2) {
    let sum = 0;
    for (let i = 0; i < desc1.length; i++) {
        sum += Math.pow(desc1[i] - desc2[i], 2);
    }
    return Math.sqrt(sum);
}

function isAlreadySeen(descriptor) {
    if (!descriptor || window.seenFaceDescriptors.length === 0) return false;
    return window.seenFaceDescriptors.some(seen => {
        const dist = euclideanDistance(descriptor, seen);
        return dist < FACE_MATCH_THRESHOLD;
    });
}

function rememberFace(descriptor) {
    if (!descriptor) return;
    if (!isAlreadySeen(descriptor)) {
        if (window.seenFaceDescriptors.length >= 50) {
            window.seenFaceDescriptors.shift();
        }
        window.seenFaceDescriptors.push(Array.from(descriptor));
        console.log(`🧠 [Face-Memory] จำใบหน้าใหม่ รวมทั้งหมด: ${window.seenFaceDescriptors.length}/50 คน`);
    }
}

// =========================================================================
// 🧠 SMART LOCAL QA ENGINE (ทำงานฝั่ง Client 100% ฟรีตลอดไป)
// =========================================================================

const SMART_SYNONYM_RULES = [
    [/ตัวประกอบการ|ตอบประกอบการ/gi, 'ต่อประกอบการ'],
    [/ทำใบประกอบการใหม่|ทำประกอบการ|ทำใบประกอบการ|ใบประกอบการใหม่|ขอใบประกอบการใหม่|ขอประกอบการใหม่/gi, 'ขอประกอบการใหม่'],
    [/ประการขนส่ง/gi, 'ประกอบการขนส่ง'],
    [/ใส่หลังคา|ติดหลังคา|ต่อหลังคา/gi, 'เสริมหลังคา'],
    [/ใส่คอก|ติดคอก/gi, 'เสริมคอก'],
    [/ใบขับขี่\s*ท\.?\s*([1-4])/gi, 'ใบขับขี่ ท$1'],
    [/ใบขับขี่\s*บ\.?\s*([1-4])/gi, 'ใบขับขี่ บ.$1'],
    [/(^|\s)ท\.?\s*([1-4])(?!\d)/gi, '$1ท$2'],
    [/(^|\s)บ\.?\s*([1-4])(?!\d)/gi, '$1บ.$2'],
    [/ม\.?\s*(79|89)/gi, 'ม.$1'],
    [/ใบขับขี่สาธารณะ|ใบขับขี่รถสาธารณะ|ขับรถสาธารณะ|รถสาธารณะ/gi, 'ใบอนุญาตขับรถทุกประเภท'],
    [/มอไซค์|มอไซ|มอเตอร์ไซค์|มอเตอร์ไซ|จยย\.?/gi, 'รถจักรยานยนต์'],
    [/พรบ\.?|พ\.ร\.บ\.?/gi, 'พ.ร.บ.'],
    [/เล่มรถ|เล่มทะเบียน|เล่มเขียว|เล่มฟ้า|สมุดทะเบียน/gi, 'สมุดคู่มือ'],
    [/แผ่นป้ายทะเบียน|ป้ายทะเบียน/gi, 'แผ่นป้ายทะเบียน'],
    [/แจ้งจอด|ไม่ใช้รถ/gi, 'แจ้งเลิกใช้รถ'],
    [/ทำหาย|หล่นหาย|หาย/gi, 'สูญหาย'],
    [/ขาด|พัง|หัก|ลอก|ลบเลือน/gi, 'ชำรุด'],
    [/2\s*ปี/gi, '2 ปี'],
    [/5\s*ปี/gi, '5 ปี'],
    [/รถสิบล้อ|รถหกล้อ|รถพ่วง|รถเทรลเลอร์/gi, 'รถบรรทุก']
];

const SMART_FILLERS = [
    'สวัสดีครับ', 'สวัสดีค่ะ', 'นะครับ', 'นะคะ', 'ครับ', 'ค่ะ', 'คะ',
    'หน่อย', 'ช่วยบอก', 'สอบถาม', 'ขอสอบถาม', 'ฉันมา', 'ผมมา', 'หนูมา', 'เรามา',
    'อยากทราบว่า', 'อยากรู้ว่า', 'อยากจะ', 'ต้องการ', 'เรื่อง', 'เกี่ยวกับ'
];

const SMART_DOMAIN_CONCEPTS = [
    'ใบขับขี่', 'ใบอนุญาตขับรถ', 'ชั่วคราว', '2 ปี', '5 ปี', 'ชำรุด', 'สูญหาย',
    'รถบรรทุก', 'ขนส่ง', 'ส่วนบุคคล', 'ทุกประเภท', 'ท1', 'ท2', 'ท3', 'ท4', 'บ.1', 'บ.2', 'บ.3',
    'ต่อภาษี', 'ภาษี', 'พ.ร.บ.', 'โอนรถ', 'โอนกรรมสิทธิ์', 'โอน',
    'เสริมหลังคา', 'เสริมกระบะข้าง', 'เสริมคอก', 'แก้ไขลักษณะ', 'หลังคา', 'กระบะ',
    'แผ่นป้ายทะเบียน', 'สมุดคู่มือ', 'เปลี่ยนสี', 'เสริมแหนบ', 'เปลี่ยนเพลา', 'โหลดเตี้ย', 'ยกสูง',
    'เปลี่ยนเครื่อง', 'เชื้อเพลิง', 'แก๊ส', 'ม.79', 'ม.89', 'เลิกใช้รถ', 'ไม่เสียภาษี', 'ย้ายรถ', 'บอกเลิกสัญญา', 'ยกเลิกการจดทะเบียน',
    'ประกอบการ', 'บรรจุรถ', 'เพิ่มรถ', 'ถอนรถ', 'tsm', 'อบรม', 'จองคิว',
    'ใหม่', 'ต่อ', 'ขอ', 'ทำ', 'แจ้ง', 'เปลี่ยน', 'รถยนต์', 'รถจักรยานยนต์',
    'license', 'renew', 'renewal', 'lost', 'damaged', 'new', 'paper', 'document', 'apply',
    'transfer', 'ownership', 'tax', 'vehicle', 'car', 'truck', 'motorcycle', 'commercial',
    'plate', 'registration', 'book', 'color', 'engine', 'fuel', 'gas', 'modification',
    'canopy', 'roof', 'permit', 'business', 'training', 'schedule', 'queue', 'cancel', 'relocate'
];

function escapeHtmlSafe(str) {
    return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function normalizeSmartQuery(raw) {
    let s = String(raw || '').toLowerCase().trim();
    s = s.replace(/[?？!！,，"'`]/g, ' ');
    for (const filler of SMART_FILLERS) {
        s = s.split(filler).join(' ');
    }
    if (window.localDatabase && Array.isArray(window.localDatabase["Synonyms"])) {
        window.localDatabase["Synonyms"].slice(1).forEach(row => {
            const fromWord = (row[0] || '').toString().trim().toLowerCase();
            const toWord = (row[1] || '').toString().trim().toLowerCase();
            if (fromWord && toWord && s.includes(fromWord)) {
                s = s.split(fromWord).join(toWord);
            }
        });
    }
    for (const [pattern, replacement] of SMART_SYNONYM_RULES) {
        s = s.replace(pattern, replacement);
    }
    return s.replace(/\s+/g, ' ').trim();
}

function stripSmartQuestionSuffix(normQ) {
    return normQ
        .replace(/เปิดวันไหนบ้าง|เปิดวันไหน|วันไหนบ้าง|วันไหน|กี่โมง|เวลาเปิด|ใช้เวลากี่วัน|กี่วันได้|กี่วันเสร็จ|ต้องจองคิวไหม|จองคิวไหม|ต้องอบรมไหม|อบรมกี่ชั่วโมง|อบรมกี่ชม\.?|ใช้หลักฐานอะไรบ้าง|ใช้หลักฐานอะไร|หลักฐานอะไรบ้าง|หลักฐานอะไร|ใช้เอกสารอะไรบ้าง|ใช้เอกสารอะไร|เอกสารอะไรบ้าง|เอกสารอะไร|ต้องเตรียมอะไรบ้าง|เตรียมอะไรบ้าง|ใช้อะไรบ้าง|ใช้อะไร|กี่บาท|เท่าไหร่|ค่าธรรมเนียมเท่าไหร่|ขั้นตอนยังไง|ขั้นตอนทำยังไง|ขั้นตอนมีอะไรบ้าง|ทำยังไงบ้าง|ทำยังไง|ทำไง|อย่างไร|คุณสมบัติมีอะไรบ้าง|อายุเท่าไหร่|กี่ปีขึ้นไป|ได้ไหม|บ้าง/g, ' ')
        .replace(/\b(what|when|how|much|many|do|does|need|documents?|papers?|requirements?|fees?|cost|price|steps?|procedure|schedule|open|days?|time|queue|book|booking|qualifications?|age|training|expired)\b/gi, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

// 🟢 ตรวจจับคำปฏิเสธ/ข้อยกเว้น/เงื่อนไขแทรก เช่น "ไม่ต้อง...", "ไม่ต่อ...", "มอบอำนาจ", "ไม่มีเล่ม"
function detectNegationAndCondition(rawQ) {
    const q = String(rawQ || '').toLowerCase();
    const negatedConcepts = new Set();

    // จับคำปฏิเสธนำหน้าคำกริยา/คำสำคัญ เช่น "ไม่ต้องตรวจสภาพ", "ไม่ต่อภาษี", "ไม่เอาใบขับขี่"
    const negMatches = q.match(/(?:ไม่ต้อง|ไม่ต่อ|ไม่ทำ|ไม่ขอ|ไม่ใช้|ไม่เอา|ยังไม่)\s*([ก-๙a-zA-Z0-9._-]{2,20})/g) || [];
    negMatches.forEach(m => {
        const cleanPart = normalizeSmartQuery(m.replace(/^(?:ไม่ต้อง|ไม่ต่อ|ไม่ทำ|ไม่ขอ|ไม่ใช้|ไม่เอา|ยังไม่)\s*/, ''));
        getSmartConcepts(cleanPart).forEach(c => negatedConcepts.add(c));
    });

    let conditionType = null;
    if (/มอบอำนาจ|ผู้รับมอบอำนาจ|แทนเจ้าของ/i.test(q)) conditionType = 'proxy';
    else if (/ไม่มีเล่ม|สมุดหาย|เล่มหาย|ยังไม่ได้เล่ม/i.test(q)) conditionType = 'no_book';
    else if (/ขาดเกิน\s*3\s*ปี|เกิน\s*3\s*ปี|หมดอายุเกิน\s*3\s*ปี/i.test(q)) conditionType = 'exp_over_3';
    else if (/ขาดเกิน\s*1\s*ปี|เกิน\s*1\s*ปี|หมดอายุเกิน\s*1\s*ปี/i.test(q)) conditionType = 'exp_over_1';

    return { negatedConcepts, conditionType };
}

function detectSmartSubIntent(rawQ) {
    const q = String(rawQ || '').toLowerCase();
    if (/รายละเอียดทั้งหมด|ดูทั้งหมด|อธิบายทั้งหมด|ทั้งหมดเลย|full detail|all detail/i.test(q)) return 'full';
    if (/ใช้อะไร|หลักฐาน|เอกสาร|เตรียมอะไร|เอาอะไรไป|มอบอำนาจ|ไม่มีเล่ม|paper|document|requirement/i.test(q)) return 'docs';
    if (/หมดอายุ|ขาดเกิน|ขาดอายุ|เกิน\s*[1-3]\s*ปี|expired/i.test(q)) return 'expired';
    if (/อบรมกี่|ต้องอบรม|อบรมออนไลน์|e-learning|อีเลิร์นนิ่ง|training/i.test(q)) return 'training';
    if (/วันไหน|กี่โมง|เวลาเปิด|เปิดรับ|เปิดวัน|กี่คน|กี่วัน|ระยะเวลา|ล่วงหน้า|when|schedule|open|how long/i.test(q)) return 'schedule';
    if (/จองคิว|walk.?in|วอล์คอิน|queue|book|appointment/i.test(q)) return 'queue';
    if (/กี่บาท|ค่าธรรมเนียม|ราคา|เท่าไหร่|ค่าปรับ|อากร|เสียเงิน|fee|cost|price|how much/i.test(q)) return 'fee';
    if (/อายุเท่าไหร่|กี่ปีขึ้นไป|คุณสมบัติ|age|qualification|eligible/i.test(q)) return 'qual';
    if (/ขั้นตอน|ทำยังไง|ทำไง|อย่างไร|procedure|step|how to/i.test(q)) return 'steps';
    return null;
}

function extractFocusedAnswer(fullAnswer, subIntent, conditionType = null) {
    if (!fullAnswer) return null;
    const lines = fullAnswer.split('\n').map(l => l.trim()).filter(l => l !== '');

    // หากมีเงื่อนไขเฉพาะ เช่น มอบอำนาจ หรือ ไม่มีเล่ม ให้ดึงบรรทัดที่เกี่ยวข้องขึ้นมาเน้นให้เห็นก่อน
    if (conditionType === 'proxy') {
        const proxyLines = lines.filter(l => /มอบอำนาจ|หนังสือมอบอำนาจ|ผู้รับมอบอำนาจ|สำเนาบัตร/i.test(l));
        if (proxyLines.length > 0) return proxyLines.slice(0, 8).join('\n');
    }
    if (conditionType === 'no_book') {
        const bookLines = lines.filter(l => /สมุดคู่มือ|เล่ม|สูญหาย|ชำรุด/i.test(l));
        if (bookLines.length > 0) return bookLines.slice(0, 8).join('\n');
    }

    if (!subIntent || subIntent === 'full') return null;
    const matched = [];

    if (subIntent === 'schedule') {
        for (const l of lines) {
            if (/เปิดรับ|เปิดอบรม|ทุกวัน|วันจันทร์|วันอังคาร|วันพุธ|วันพฤหัส|วันศุกร์|เวลา\s*\d|น\.|จำกัด|คนต่อวัน|ระยะเวลาดำเนินการ|เดือนละครั้ง|ล่วงหน้าได้|processing time|daily|monday|08:|09:|10:|business days|90 days|60 days/i.test(l)) {
                matched.push(l);
            }
        }
    } else if (subIntent === 'queue') {
        for (const l of lines) {
            if (/จองคิว|smart queue|walk-in|เปิดรับ|จำกัด|queue|book/i.test(l)) {
                matched.push(l);
            }
        }
    } else if (subIntent === 'training') {
        for (const l of lines) {
            if (/อบรม|e-learning|training|ชั่วโมง|ชม\.|ข้อเขียน/i.test(l)) {
                matched.push(l);
            }
        }
    } else if (subIntent === 'expired') {
        let capture = false;
        for (const l of lines) {
            if (/หมายเหตุ|หมดอายุ|ขาดเกิน|expired/i.test(l)) {
                capture = true;
                matched.push(l);
                continue;
            }
            if (capture) {
                if (/^(ขั้นตอน|หลักฐาน|เอกสาร|procedure|required)/i.test(l)) break;
                matched.push(l);
            }
        }
    } else if (subIntent === 'docs') {
        let capture = false;
        for (const l of lines) {
            if (/หลักฐาน|เอกสาร|ใช้หลักฐาน|required documents/i.test(l)) {
                capture = true;
                matched.push(l);
                continue;
            }
            if (capture) {
                if (/^(ขั้นตอน|คุณสมบัติ|\*\*เปิดรับ|ระยะเวลา|หมายเหตุ|procedure|applicant qualifications|total processing|important note)/i.test(l)) break;
                matched.push(l);
            }
        }
    } else if (subIntent === 'fee') {
        for (const l of lines) {
            if (/บาท|ค่าธรรมเนียม|ค่าคำขอ|อากร|ค่าปรับ|thb|fee|duty|fine/i.test(l)) matched.push(l);
        }
    } else if (subIntent === 'qual') {
        let capture = false;
        for (const l of lines) {
            if (/คุณสมบัติ|อายุไม่ต่ำกว่า|ผู้ขอต้องมีอายุ|applicant qualifications|age requirements/i.test(l)) {
                capture = true;
                matched.push(l);
                continue;
            }
            if (capture) {
                if (/^(ขั้นตอน|หลักฐาน|ระยะเวลา|procedure|total processing)/i.test(l)) break;
                matched.push(l);
            }
        }
    } else if (subIntent === 'steps') {
        let capture = false;
        for (const l of lines) {
            if (/ขั้นตอน|procedure/i.test(l)) {
                capture = true;
                matched.push(l);
                continue;
            }
            if (capture) {
                if (/^(หมายเหตุ|\*\*หมายเหตุ|important notes|total processing)/i.test(l)) break;
                matched.push(l);
            }
        }
    }

    if (matched.length > 0 && matched.length <= lines.length) {
        return matched.slice(0, 12).join('\n');
    }
    return null;
}

// 🟢 สร้างปุ่มลัดถามต่อ + ปุ่มบริการต่อยอดหน้างาน (Actionable Hand-off)
function buildQuickFollowUpChipsHtml(fullAnswer, currentSubIntent) {
    if (!fullAnswer) return '';
    const isTh = window.currentLang === 'th';
    const options = [
        { intent: 'docs',     label: isTh ? '📋 เอกสาร' : '📋 Documents',     q: isTh ? 'ใช้หลักฐานอะไรบ้าง' : 'What documents are required?' },
        { intent: 'steps',    label: isTh ? '🧭 ขั้นตอน' : '🧭 Steps',          q: isTh ? 'ขั้นตอนทำยังไง' : 'What is the procedure?' },
        { intent: 'schedule', label: isTh ? '📅 วัน/เวลา' : '📅 Schedule',      q: isTh ? 'เปิดวันไหนบ้าง' : 'What is the schedule?' },
        { intent: 'fee',      label: isTh ? '💰 ค่าธรรมเนียม' : '💰 Fees',      q: isTh ? 'ค่าธรรมเนียมกี่บาท' : 'How much are the fees?' },
        { intent: 'expired',  label: isTh ? '⏳ กรณีขาดอายุ' : '⏳ Expired',    q: isTh ? 'กรณีหมดอายุ' : 'What if expired?' }
    ];

    const chips = [];
    for (const opt of options) {
        if (opt.intent === currentSubIntent) continue;
        if (extractFocusedAnswer(fullAnswer, opt.intent)) {
            chips.push(`<button type="button" onclick="askQuickFollowUp('${opt.q}')" style="padding:5px 11px; border-radius:16px; border:1px solid #a29bfe; background:#f8f7ff; color:#4834d4; font-family:'Sarabun',sans-serif; font-size:12px; font-weight:700; cursor:pointer;">${opt.label}</button>`);
        }
        if (chips.length >= 2) break;
    }

    // 🟢 ปุ่มลัดแนะนำบริการหน้างาน (แสดงเฉพาะในโหมดตู้คีออสก์เมื่อเรื่องนั้นตรงกับคิวหรือฟอร์ม)
    if (!isLiffMode()) {
        if (/ตรวจสภาพ|คิว/i.test(fullAnswer) && typeof openQueueModal === 'function') {
            chips.push(`<button type="button" onclick="openQueueModal()" style="padding:5px 11px; border-radius:16px; border:1px solid #00b894; background:#e6fcf5; color:#087f5b; font-family:'Sarabun',sans-serif; font-size:12px; font-weight:700; cursor:pointer;">🎟️ รับบัตรคิวตรวจสภาพ</button>`);
        } else if (/โอน|เปลี่ยนสี|เสริม|ดัดแปลง|คำขอ/i.test(fullAnswer) && typeof openFormServiceModal === 'function') {
            chips.push(`<button type="button" onclick="openFormServiceModal()" style="padding:5px 11px; border-radius:16px; border:1px solid #6c5ce7; background:#f3f0ff; color:#5f3dc4; font-family:'Sarabun',sans-serif; font-size:12px; font-weight:700; cursor:pointer;">✍️ กรอกแบบฟอร์มคำขอ</button>`);
        }
    }

    return chips.join('');
}

function askQuickFollowUp(q) {
    unlockMobileAudio();
    stopAllSpeech();
    window.isBusy = false;
    getResponse(q);
}

function getSmartConcepts(text) {
    const t = String(text || '').toLowerCase();
    const found = new Set();
    for (const c of SMART_DOMAIN_CONCEPTS) {
        if (t.includes(c)) found.add(c);
    }
    return found;
}

function getBigrams(str) {
    const clean = String(str || '').replace(/\s+/g, '');
    const set = new Set();
    if (clean.length < 2) {
        if (clean) set.add(clean);
        return set;
    }
    for (let i = 0; i < clean.length - 1; i++) {
        set.add(clean.slice(i, i + 2));
    }
    return set;
}

function diceSimilarity(a, b) {
    const ba = getBigrams(a);
    const bb = getBigrams(b);
    if (ba.size === 0 || bb.size === 0) return 0;
    let overlap = 0;
    ba.forEach(g => { if (bb.has(g)) overlap++; });
    return (2 * overlap) / (ba.size + bb.size);
}

function showFullSmartAnswer() {
    if (!window._smartFullAnswer) return;
    stopAllSpeech();
    displayResponse(window._smartFullAnswer);
    const scrollZone = document.querySelector('.scroll-zone');
    if (scrollZone && isLiffMode()) scrollZone.scrollTo({ top: 0, behavior: 'smooth' });
}

function pickSmartSuggestion(index) {
    const query = window._smartSuggestions && window._smartSuggestions[index];
    if (!query) return;
    unlockMobileAudio();
    stopAllSpeech();
    window.isBusy = false;
    getResponse(query);
}

function renderInlineSuggestionCard(message, suggestions) {
    window._smartSuggestions = suggestions || [];
    const btnsHtml = window._smartSuggestions.map((label, idx) =>
        `<button type="button" onclick="pickSmartSuggestion(${idx})" style="padding:8px 14px; border-radius:20px; border:1.5px solid #6c5ce7; background:#f4f2ff; color:#4834d4; font-family:'Sarabun',sans-serif; font-size:14px; font-weight:700; cursor:pointer;">${escapeHtmlSafe(label)}</button>`
    ).join('');

    const html = `
        <div>${escapeHtmlSafe(message).replace(/\n/g, '<br>')}</div>
        ${btnsHtml ? `<div style="display:flex; flex-wrap:wrap; gap:8px; margin-top:10px;">${btnsHtml}</div>` : ''}
    `;
    const responseEl = document.getElementById('response-text');
    if (responseEl) responseEl.innerHTML = html;
}

function renderFocusedResponseCard(focusedText, fullAnswer, subIntent, topicLabel = '') {
    window._smartFullAnswer = fullAnswer;
    const isTh = window.currentLang === 'th';
    const badgeMap = isTh ? {
        schedule: '📅 สรุปวัน / เวลาทำการ',
        queue: '🗓️ สรุปการจองคิว',
        docs: '📋 สรุปเอกสารที่ต้องใช้',
        fee: '💰 สรุปค่าธรรมเนียม',
        qual: '👤 สรุปคุณสมบัติผู้ขอ',
        steps: '🧭 สรุปขั้นตอนดำเนินการ',
        training: '🎓 สรุปการอบรม',
        expired: '⏳ กรณีใบอนุญาตหมดอายุ'
    } : {
        schedule: '📅 Service Schedule',
        queue: '🗓️ Queue Booking',
        docs: '📋 Required Documents',
        fee: '💰 Fees',
        qual: '👤 Qualifications',
        steps: '🧭 Procedure',
        training: '🎓 Training',
        expired: '⏳ Expired License Notes'
    };
    const baseBadge = badgeMap[subIntent] || (isTh ? '💡 คำตอบตรงประเด็น' : '💡 Quick Answer');
    const badgeTitle = topicLabel ? `${baseBadge} • ${topicLabel}` : baseBadge;
    const fullBtnText = isTh ? '📄 ดูรายละเอียดทั้งหมด' : '📄 View Full Details';
    const quickChips = buildQuickFollowUpChipsHtml(fullAnswer, subIntent);

    const html = `
        <div style="display:inline-block; background:#f0edff; color:#4834d4; font-size:13px; font-weight:800; padding:3px 10px; border-radius:12px; margin-bottom:6px;">${escapeHtmlSafe(badgeTitle)}</div>
        <div>${escapeHtmlSafe(focusedText).replace(/\n/g, '<br>')}</div>
        <div style="display:flex; flex-wrap:wrap; gap:6px; margin-top:10px; align-items:center;">
            <button type="button" onclick="showFullSmartAnswer()" style="padding:6px 12px; border-radius:16px; border:1.5px solid #6c5ce7; background:#ffffff; color:#6c5ce7; font-family:'Sarabun',sans-serif; font-size:12px; font-weight:700; cursor:pointer;">${fullBtnText}</button>
            ${quickChips}
        </div>
    `;
    const responseEl = document.getElementById('response-text');
    if (responseEl) responseEl.innerHTML = html;
}

// 🟢 ค้นหากฎผลโหวตสะสมจากแท็บ Feedback (กันหยิบคำตอบที่ผิดซ้ำ + ดันคำตอบที่ประชาชนยืนยันว่าถูก)
function getVoteAdjustmentForPair(rawQ, normQ, sheetName, label) {
    const rules = (window.localDatabase && Array.isArray(window.localDatabase["_VoteRules"]))
        ? window.localDatabase["_VoteRules"]
        : [];
    if (rules.length === 0) return { blocked: false, bonus: 0 };

    const qRawNorm = String(rawQ || '').toLowerCase().replace(/[?？!！,，"'`]/g, ' ').replace(/\s+/g, ' ').trim();
    for (const r of rules) {
        if (r.sheet === sheetName && r.label === label && (r.q === qRawNorm || r.q === normQ)) {
            if (r.net <= -3) return { blocked: true, bonus: -999 };
            if (r.net >= 3) return { blocked: false, bonus: 35 };
        }
    }
    return { blocked: false, bonus: 0 };
}

// 🟢 ตัวช่วยค้นหาหัวข้อหลักจากทุกแท็บ (รองรับการหักคะแนนคำปฏิเสธและกฎผลโหวตสะสม)
function scoreSmartCandidates(normQ, coreQ, isTh, excludeSheets = [], rawQ = '', negatedConcepts = new Set()) {
    const qConcepts = getSmartConcepts(coreQ || normQ);
    const genericVerbs = new Set(['ขอ', 'ทำ', 'ต่อ', 'แจ้ง', 'เปลี่ยน', 'ใหม่']);
    const specificQConcepts = new Set([...qConcepts].filter(c => !genericVerbs.has(c)));

    const candidates = [];
    for (const sheetName of Object.keys(window.localDatabase || {})) {
        if (["Lottie_State", "Config", "FAQ", "Feedback", "Festival", "Synonyms", "_VoteRules"].includes(sheetName)) continue;
        if (excludeSheets.includes(sheetName)) continue;

        for (const item of window.localDatabase[sheetName]) {
            const rawKeys = item[0] ? item[0].toString() : "";
            if (!rawKeys.trim()) continue;

            const rawKeyParts = rawKeys.split(/[,|\n]/).map(k => k.trim()).filter(k => k !== "");
            const firstEnKey = rawKeyParts.find(k => /[a-zA-Z]/.test(k) && !/[\u0E00-\u0E7F]/.test(k));
            const primaryLabel = (!isTh && firstEnKey) ? firstEnKey : (rawKeyParts[0] || "");

            // 🛑 เช็กกฎโหวตสะสม: ถ้าคู่ (คำถามนี้ + หัวข้อนี้) โดนรายงานว่าไม่ถูกต้อง >= 3 ครั้ง ให้ข้ามไม่หยิบมาตอบซ้ำ
            const voteAdj = getVoteAdjustmentForPair(rawQ || normQ, normQ, sheetName, primaryLabel);
            if (voteAdj.blocked) continue;

            const normKeyList = rawKeyParts.map(k => normalizeSmartQuery(k)).filter(k => k !== "");
            const ans = isTh ? (item[1] || "") : (item[2] || item[1] || "");
            if (!ans) continue;

            let bestKeyScore = 0;
            for (const k of normKeyList) {
                if (normQ === k || (coreQ && coreQ === k)) {
                    bestKeyScore = 100;
                    break;
                }
                if (k.length > 2 && normQ.includes(k)) {
                    const sc = 60 + (k.length / Math.max(normQ.length, 1)) * 30;
                    if (sc > bestKeyScore) bestKeyScore = sc;
                }
                if (coreQ && coreQ.length >= 4 && k.includes(coreQ)) {
                    const sc = 50 + (coreQ.length / Math.max(k.length, 1)) * 30;
                    if (sc > bestKeyScore) bestKeyScore = sc;
                }
                const diceSc = diceSimilarity(coreQ || normQ, k) * 65;
                if (diceSc > bestKeyScore) bestKeyScore = diceSc;
            }

            const keyConcepts = getSmartConcepts(normKeyList.join(' '));
            const ansConcepts = getSmartConcepts(ans.slice(0, 450));

            let sharedKeyCount = 0;
            qConcepts.forEach(c => { if (keyConcepts.has(c)) sharedKeyCount++; });

            let sharedSpecKeyCount = 0;
            let sharedAnsCount = 0;
            specificQConcepts.forEach(c => {
                if (keyConcepts.has(c)) sharedSpecKeyCount++;
                if (ansConcepts.has(c)) sharedAnsCount++;
            });

            const conceptScore = (sharedKeyCount * 12) + (sharedSpecKeyCount * 14) + (sharedAnsCount * 6);

            let bonus = voteAdj.bonus;
            const joinedKeys = normKeyList.join(' ');

            // 🚫 หักคะแนนหากหัวข้อตรงกับคำที่ผู้ถามปฏิเสธชัดเจน (เช่น "ไม่ต้องต่อภาษี" ไม่ควรดัน "ต่อภาษี" ขึ้นมาเป็นอันดับ 1)
            if (negatedConcepts && negatedConcepts.size > 0) {
                negatedConcepts.forEach(neg => {
                    if (keyConcepts.has(neg)) bonus -= 35;
                });
            }

            if (qConcepts.has('ใบขับขี่')) {
                if (['ท1', 'ท2', 'ท3', 'ท4', 'ทุกประเภท'].some(x => qConcepts.has(x))) {
                    bonus += ['ท1', 'ท2', 'ท3', 'ทุกประเภท'].some(x => keyConcepts.has(x)) ? 40 : -25;
                } else if (['บ.1', 'บ.2', 'บ.3', 'รถบรรทุก'].some(x => qConcepts.has(x))) {
                    bonus += ['บ.1', 'บ.2', 'บ.3', 'รถบรรทุก'].some(x => keyConcepts.has(x)) ? 40 : -25;
                } else if (qConcepts.has('ทำ') && !qConcepts.has('ต่อ') && !qConcepts.has('ชำรุด') && !qConcepts.has('สูญหาย')) {
                    if (joinedKeys.includes('ทำใบขับขี่ใหม่')) bonus += 25;
                } else if (qConcepts.has('ต่อ') && qConcepts.has('2 ปี')) {
                    if (keyConcepts.has('2 ปี') || keyConcepts.has('ชั่วคราว')) bonus += 35;
                } else if (qConcepts.has('ต่อ') && qConcepts.has('5 ปี') && !qConcepts.has('2 ปี')) {
                    if (keyConcepts.has('5 ปี') && !keyConcepts.has('ชั่วคราว')) bonus += 35;
                }
            }

            if (qConcepts.has('ประกอบการ')) {
                if (sheetName === 'งานใบอนุญาตประกอบการ') bonus += 20;
                if (qConcepts.has('ต่อ') && keyConcepts.has('ต่อ')) bonus += 25;
                if ((qConcepts.has('ใหม่') || qConcepts.has('ขอ') || qConcepts.has('ทำ')) && !qConcepts.has('ต่อ') && !qConcepts.has('บรรจุรถ') && !qConcepts.has('ถอนรถ')) {
                    if (joinedKeys.includes('ขอประกอบการใหม่')) bonus += 30;
                    else if (keyConcepts.has('ต่อ')) bonus -= 25;
                }
            }

            if (qConcepts.has('ภาษี') || qConcepts.has('ต่อภาษี')) {
                const isTruck = qConcepts.has('รถบรรทุก') || qConcepts.has('ขนส่ง');
                const keyIsTruck = keyConcepts.has('รถบรรทุก') || keyConcepts.has('ขนส่ง');
                if (isTruck && keyIsTruck) bonus += 30;
                else if (!isTruck && !keyIsTruck && keyConcepts.has('ต่อภาษี')) bonus += 30;
                else if (!isTruck && keyIsTruck) bonus -= 20;
            }

            if (qConcepts.has('โอน') || qConcepts.has('โอนรถ')) {
                const isTruck = qConcepts.has('รถบรรทุก') || qConcepts.has('ขนส่ง');
                const keyIsTruck = keyConcepts.has('รถบรรทุก') || keyConcepts.has('ขนส่ง');
                if (isTruck && keyIsTruck) bonus += 30;
                else if (!isTruck && !keyIsTruck && keyConcepts.has('โอนรถ')) bonus += 30;
                else if (!isTruck && keyIsTruck) bonus -= 20;
            }

            const totalScore = bestKeyScore + conceptScore + bonus;
            candidates.push({
                sheetName: sheetName,
                label: primaryLabel,
                answer: ans,
                rawKeys: rawKeys,
                score: totalScore
            });
        }
    }

    candidates.sort((a, b) => b.score - a.score);
    return candidates;
}

// 🟢 ตรวจว่าคำถามนี้เป็น "คำถามต่อเนื่อง" (รวมถึงการเปลี่ยนเงื่อนไขหรือต่อยอดข้ามเรื่อง เช่น "แล้วถ้าเป็นรถบรรทุกล่ะ" / "แล้วถ้าโอนด้วยล่ะ")
function tryResolveFollowUp(rawQ, normQ, coreQ, subIntent, conditionType, isTh) {
    const ctx = window._smartContext;
    if (!ctx || ctx.lang !== (isTh ? 'th' : 'en') || (Date.now() - ctx.timestamp) > SMART_CONTEXT_TTL_MS) return null;

    const nonEntityConcepts = new Set([
        'ขอ', 'ทำ', 'ต่อ', 'แจ้ง', 'เปลี่ยน', 'ใหม่', 'จองคิว', 'อบรม',
        'paper', 'document', 'apply', 'new', 'renew', 'renewal', 'schedule', 'queue', 'training'
    ]);
    const qConcepts = getSmartConcepts(coreQ || normQ);
    const hasNewTopicEntity = [...qConcepts].some(c => !nonEntityConcepts.has(c));

    // 🔀 กรณีถามต่อแบบ "ต่อยอด/เปลี่ยนบริบทข้ามเรื่อง" เช่น คุยเรื่องต่อภาษี แล้วถามต่อว่า "แล้วถ้าเป็นรถบรรทุกล่ะ" หรือ "แล้วถ้าโอนด้วยล่ะ"
    const isCrossTopicPivot = /^(แล้วถ้า|ถ้าเป็น|แล้วถ้าเป็น|แล้วโอน|ถ้าโอน|what if|how about)/i.test(rawQ.trim()) && hasNewTopicEntity;
    if (isCrossTopicPivot) {
        const baseCore = ctx.topicCore || normalizeSmartQuery(ctx.label);
        const combinedNorm = `${baseCore} ${normQ}`.trim();
        const combinedCore = stripSmartQuestionSuffix(combinedNorm);
        const pivotCands = scoreSmartCandidates(combinedNorm, combinedCore, isTh, [], rawQ);
        const bestPivot = pivotCands[0];
        if (bestPivot && bestPivot.score >= 45) {
            window._smartContext = {
                ...ctx,
                sheetName: bestPivot.sheetName,
                label: bestPivot.label,
                answer: bestPivot.answer,
                topicCore: combinedCore || normalizeSmartQuery(bestPivot.label),
                timestamp: Date.now()
            };
            const focused = extractFocusedAnswer(bestPivot.answer, subIntent, conditionType);
            return {
                type: 'MATCH',
                sheetName: bestPivot.sheetName,
                answer: bestPivot.answer,
                focused: focused,
                subIntent: subIntent,
                label: bestPivot.label,
                isFollowUp: true,
                hasTopicEntity: true,
                score: bestPivot.score
            };
        }
    }

    // ถ้าผู้ใช้เอ่ยชื่อเรื่องใหม่ชัดเจนโดยไม่ได้ต่อยอดจากบริบทเดิม ให้ค้นหาเรื่องใหม่ตามปกติ
    if (hasNewTopicEntity) return null;

    const hasFollowUpCue = /^(แล้ว|อันนี้|เรื่องนี้|ส่วน|กรณี|ถ้า|ต้อง|ใช้|กี่|what about|and |how |can i)/i.test(rawQ.trim());
    if (!subIntent && !conditionType && !hasFollowUpCue) return null;

    // กรณีขอดูรายละเอียดทั้งหมดของหัวข้อที่กำลังคุยอยู่
    if (subIntent === 'full') {
        let targetCtx = ctx;
        if (ctx.sheetName === 'อื่นๆ' && ctx.topicCore) {
            const parentCands = scoreSmartCandidates(ctx.topicCore, ctx.topicCore, isTh, ['อื่นๆ'], rawQ);
            if (parentCands[0] && parentCands[0].score >= 40) {
                targetCtx = { ...ctx, sheetName: parentCands[0].sheetName, label: parentCands[0].label, answer: parentCands[0].answer };
                window._smartContext = { ...targetCtx, timestamp: Date.now() };
            }
        } else {
            ctx.timestamp = Date.now();
        }
        return {
            type: 'MATCH',
            sheetName: targetCtx.sheetName,
            answer: targetCtx.answer,
            focused: null,
            subIntent: null,
            label: targetCtx.label,
            isFollowUp: true,
            hasTopicEntity: false,
            score: 100
        };
    }

    // 1) ลองดึงคำตอบเฉพาะส่วนจากหัวข้อล่าสุดในความจำก่อน
    let targetSheet = ctx.sheetName;
    let targetLabel = ctx.label;
    let targetAnswer = ctx.answer;
    let focused = extractFocusedAnswer(targetAnswer, subIntent, conditionType);

    // 2) ถ้าไม่เจอในข้อความเดิม (เช่น เคสแท็บ "อื่นๆ" อย่าง "ทำใบขับขี่ใหม่เปิดวันไหนบ้าง") -> วิ่งไปหาหัวข้อเต็มในแท็บหลักให้อัตโนมัติ
    if (!focused && ctx.topicCore) {
        const excludeList = targetSheet === 'อื่นๆ' ? ['อื่นๆ'] : [];
        const parentCands = scoreSmartCandidates(ctx.topicCore, ctx.topicCore, isTh, excludeList, rawQ);
        for (const cand of parentCands.slice(0, 3)) {
            if (cand.score < 35) break;
            const altFocused = extractFocusedAnswer(cand.answer, subIntent, conditionType);
            if (altFocused) {
                targetSheet = cand.sheetName;
                targetLabel = cand.label;
                targetAnswer = cand.answer;
                focused = altFocused;
                break;
            }
        }
    }

    // อัปเดตความจำให้เป็นหัวข้อเต็มล่าสุดเพื่อรับคำถามต่อเนื่องรอบถัดไป
    window._smartContext = {
        ...ctx,
        sheetName: targetSheet,
        label: targetLabel,
        answer: targetAnswer,
        timestamp: Date.now()
    };

    if (focused) {
        return {
            type: 'MATCH',
            sheetName: targetSheet,
            answer: targetAnswer,
            focused: focused,
            subIntent: subIntent,
            label: targetLabel,
            isFollowUp: true,
            hasTopicEntity: false,
            score: 99
        };
    }

    // 3) ถ้าเป็นคำถามต่อเนื่องจริง แต่ข้อมูลในชีตของเรื่องนั้นไม่ได้ระบุส่วนนี้ไว้
    if (subIntent || conditionType) {
        const fallbackMsg = isTh
            ? `ในข้อมูลเรื่อง "${targetLabel}" ไม่ได้ระบุรายละเอียดส่วนนี้ไว้โดยตรงครับ ท่านสามารถกดดูรายละเอียดทั้งหมดด้านล่าง หรือสอบถามเจ้าหน้าที่เพิ่มเติมได้ครับ`
            : `Specific details for that part are not listed under "${targetLabel}". Tap below to view full details or ask our staff.`;
        return {
            type: 'MATCH',
            sheetName: targetSheet,
            answer: targetAnswer,
            focused: fallbackMsg,
            subIntent: subIntent,
            label: targetLabel,
            isFollowUp: true,
            hasTopicEntity: false,
            score: 95
        };
    }

    return null;
}

function runSmartLocalSearch(userQuery) {
    const isTh = window.currentLang === 'th';
    const rawQ = String(userQuery || '').trim();
    const compactRaw = rawQ.toLowerCase().replace(/[\s?？!！]/g, '');

    if (/^(สวัสดี|หวัดดี|ดีครับ|ดีค่ะ|น้องนำทาง|สวัสดีน้องนำทาง|hello|hi)$/.test(compactRaw)) {
        return {
            type: 'DIRECT',
            speakText: isTh
                ? "น้องนำทางสวัสดีครับ มีข้อสงสัยตรงไหน สอบถามน้องนำทางได้เลยนะครับ"
                : "Hello! I am Nong Namtang. How can I help you today?"
        };
    }
    if (/^(ขอบคุณ|ขอบคุณครับ|ขอบคุณค่ะ|ขอบใจ|thankyou|thanks)$/.test(compactRaw)) {
        return {
            type: 'DIRECT',
            speakText: isTh
                ? "ยินดีให้บริการครับ หากมีข้อสงสัยเพิ่มเติมสอบถามน้องนำทางได้ตลอดเลยนะครับ"
                : "You're welcome! Feel free to ask anytime."
        };
    }

    const normQ = normalizeSmartQuery(rawQ);
    const coreQ = stripSmartQuestionSuffix(normQ);
    const subIntent = detectSmartSubIntent(rawQ);
    const { negatedConcepts, conditionType } = detectNegationAndCondition(rawQ);

    // 🧠 ขั้นตอนที่ 1: เช็กก่อนว่าเป็นการถามต่อ / เปลี่ยนเงื่อนไข / ต่อยอดข้ามเรื่องจากเรื่องเดิมที่เพิ่งคุยหรือไม่
    const followUpResult = tryResolveFollowUp(rawQ, normQ, coreQ, subIntent, conditionType, isTh);
    if (followUpResult) return followUpResult;

    if (isTh && ['ต่อใบขับขี่', 'มาต่อใบขับขี่', 'ต่อใบขับขี่ใหม่', 'ใบขับขี่', 'ใบขับขี่ส่วนบุคคล', '5 ปี', '2 ปี'].includes(coreQ)) {
        return {
            type: 'CLARIFY',
            message: "ท่านต้องการสอบถามเรื่องใบขับขี่หัวข้อไหนครับ? แตะเลือกด้านล่างได้เลย:",
            suggestions: ["ทำใบขับขี่ใหม่", "ต่อใบขับขี่ 2 ปี เป็น 5 ปี", "ต่อใบขับขี่ 5 ปี เป็น 5 ปี", "ใบขับขี่ ชำรุด สูญหาย"]
        };
    }
    if (isTh && ['จองคิวใบขับขี่', 'จองคิว'].includes(coreQ)) {
        return {
            type: 'CLARIFY',
            message: "การจองคิวใบขับขี่สามารถจองผ่านแอป DLT Smart Queue หรือเว็บไซต์กรมการขนส่งทางบกครับ ท่านต้องการดูรายละเอียดหัวข้อไหนครับ?",
            suggestions: ["ทำใบขับขี่ใหม่", "ต่อใบขับขี่ 2 ปี เป็น 5 ปี", "ต่อใบขับขี่ 5 ปี เป็น 5 ปี", "ใบขับขี่ ชำรุด สูญหาย"]
        };
    }
    if (isTh && (/^ต่อ?\s*พ\.ร\.บ\./.test(coreQ) || coreQ === 'พ.ร.บ.')) {
        return {
            type: 'CLARIFY',
            message: "พ.ร.บ. (ประกันภัยภาคบังคับ) สามารถซื้อได้ที่บริษัทประกันภัย ตัวแทน หรือ ตรอ. ก่อนนำมาใช้ประกอบการต่อภาษีครับ ท่านต้องการดูข้อมูลเรื่องต่อภาษีรถหรือไม่?",
            suggestions: ["ต่อภาษี", "ต่อภาษีรถบรรทุก"]
        };
    }
    if (isTh && ['ประกอบการ', 'ใบประกอบการ', 'ประกอบการขนส่ง'].includes(coreQ)) {
        return {
            type: 'CLARIFY',
            message: "ท่านต้องการสอบถามงานใบอนุญาตประกอบการเรื่องไหนครับ?",
            suggestions: ["ขอประกอบการใหม่", "ต่อประกอบการ", "ขอบรรจุรถในประกอบการขนส่ง", "ถอนรถออกจากประกอบการ", "อบรม TSM"]
        };
    }

    // 🧠 ขั้นตอนที่ 2: ค้นหาหัวข้อใหม่จากฐานข้อมูล
    const candidates = scoreSmartCandidates(normQ, coreQ, isTh, [], rawQ, negatedConcepts);
    const top = candidates[0];

    if (top && top.score >= 45) {
        const nonEntityConcepts = new Set(['ขอ', 'ทำ', 'ต่อ', 'แจ้ง', 'เปลี่ยน', 'ใหม่', 'จองคิว', 'อบรม']);
        const hasTopicEntity = [...getSmartConcepts(coreQ || normQ)].some(c => !nonEntityConcepts.has(c));

        // บันทึกหัวข้อล่าสุดลงความจำระยะสั้นไว้รับคำถามต่อเนื่อง
        window._smartContext = {
            lang: isTh ? 'th' : 'en',
            sheetName: top.sheetName,
            label: top.label,
            answer: top.answer,
            topicCore: coreQ || normalizeSmartQuery(top.label),
            timestamp: Date.now()
        };

        const focused = extractFocusedAnswer(top.answer, subIntent, conditionType);
        return {
            type: 'MATCH',
            sheetName: top.sheetName,
            answer: top.answer,
            focused: focused,
            subIntent: subIntent,
            label: top.label,
            isFollowUp: false,
            hasTopicEntity: hasTopicEntity,
            score: top.score
        };
    }

    const nearTopics = candidates.filter(c => c.score >= 25).slice(0, 3).map(c => c.label);
    if (nearTopics.length > 0) {
        return {
            type: 'SUGGEST',
            message: isTh
                ? "น้องไม่แน่ใจว่าท่านหมายถึงหัวข้อไหน ลองแตะเลือกเรื่องที่ใกล้เคียงด้านล่างได้เลยครับ:"
                : "Did you mean one of these topics?",
            suggestions: nearTopics
        };
    }

    return { type: 'NO_MATCH' };
}

// --- ระบบไมโครโฟน STT (ขยายเวลารอในโหมด LIFF + คงระบบตู้คีออสก์เดิม) ---

function initSpeechRecognition(forceNew = false) {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
        if (isLiffMode()) {
            const micBtn = document.getElementById('micBtn');
            const statusText = document.getElementById('statusText');
            if (micBtn) micBtn.style.display = 'none';
            if (statusText) {
                statusText.style.display = 'block';
                statusText.innerText = window.currentLang === 'th'
                    ? "พิมพ์คำถามหรือแตะคำถามที่พบบ่อยด้านบนได้เลยครับ"
                    : "Type your question or choose from FAQs above.";
            }
        }
        return;
    }

    if (window.recognition && !forceNew) return;

    window.recognition = new SpeechRecognition();
    window.recognition.lang = window.currentLang === 'th' ? 'th-TH' : 'en-US';
    window.recognition.continuous = true;
    window.recognition.interimResults = true;
    window.micNeedsReinit = false;

    window.recognition.onstart = () => {
        window.isListening = true;
        window.hasSubmittedCurrentMic = false;
        updateMicUI(true);

        if (isLiffMode()) {
            clearLiffMicMaxTimer();
            window.liffMicMaxTimer = setTimeout(() => {
                if (window.isListening && !window.hasSubmittedCurrentMic) {
                    const statusText = document.getElementById('statusText');
                    if (statusText) {
                        statusText.style.display = 'block';
                        statusText.dataset.hasError = '1';
                        statusText.innerText = window.currentLang === 'th'
                            ? "หมดเวลารอเสียงพูด แตะไมค์เพื่อเริ่มใหม่ได้เลยครับ"
                            : "Listening timed out. Tap mic to try again.";
                    }
                    try { window.recognition.stop(); } catch (err) {}
                }
            }, 15000);
        }
    };

    window.recognition.onresult = (e) => {
        if (window.hasSubmittedCurrentMic) return;
        if (window.micTimer) clearTimeout(window.micTimer);
        clearLiffMicMaxTimer();

        let interimTranscript = "";
        let finalTranscript = "";

        for (let i = e.resultIndex; i < e.results.length; ++i) {
            const text = e.results[i][0].transcript;
            if (e.results[i].isFinal) {
                finalTranscript += text;
            } else {
                interimTranscript += text;
            }
        }

        const inputField = document.getElementById('userInput');
        if (inputField) inputField.value = finalTranscript || interimTranscript;

        if (finalTranscript.trim() !== "") {
            window.hasSubmittedCurrentMic = true;
            if (inputField) inputField.value = '';
            updateMicUI(false);
            try { window.recognition.stop(); } catch (err) {}
            processQuery(finalTranscript.trim());
            return;
        }

        if (interimTranscript.trim() !== "") {
            const pauseWaitMs = isLiffMode() ? 1800 : 1200;
            window.micTimer = setTimeout(() => {
                if (window.hasSubmittedCurrentMic) return;
                const query = interimTranscript.trim();
                if (!query) return;
                window.hasSubmittedCurrentMic = true;
                if (inputField) inputField.value = '';
                updateMicUI(false);
                try { window.recognition.stop(); } catch (err) {}
                processQuery(query);
            }, pauseWaitMs);
        }
    };

    window.recognition.onend = () => {
        window.isListening = false;
        clearLiffMicMaxTimer();
        if (window.micTimer) clearTimeout(window.micTimer);
        updateMicUI(false);

        if (isLiffMode()) {
            if (!window.isBusy && !window.isAudioPlaying) updateLottie('idle');
            return;
        }
        if (window.isManualAborted || window.isBusy || window.isAudioPlaying || window.isQueueOpen) {
            return;
        }
        if (typeof startWakeWord === "function" && !isAtHome) {
            startWakeWord();
        }
    };

    window.recognition.onerror = (e) => {
        window.isListening = false;
        clearLiffMicMaxTimer();
        if (window.micTimer) clearTimeout(window.micTimer);

        if (!isLiffMode()) {
            updateMicUI(false);
            updateLottie('idle');
            if (e.error === 'no-speech' || e.error === 'aborted') return;
            console.error("Mic Error:", e.error);
            return;
        }

        window.micNeedsReinit = true;
        const statusText = document.getElementById('statusText');
        if (statusText && e.error !== 'aborted') {
            statusText.style.display = 'block';
            statusText.dataset.hasError = '1';
            if (e.error === 'no-speech') {
                statusText.innerText = window.currentLang === 'th'
                    ? "ยังไม่ได้ยินเสียงพูด แตะไมค์แล้วพูดคำถามได้เลยครับ"
                    : "No speech detected. Tap mic and speak your question.";
            } else if (e.error === 'not-allowed' || e.error === 'service-not-allowed' || e.error === 'audio-capture') {
                statusText.innerText = window.currentLang === 'th'
                    ? "ไม่สามารถเข้าถึงไมค์ได้ กรุณาพิมพ์หรือใช้ปุ่มไมค์บนแป้นพิมพ์แทนครับ"
                    : "Microphone unavailable. Please type or use keyboard mic.";
            } else {
                statusText.innerText = `ไมค์ขัดข้อง (${e.error}) กรุณาพิมพ์คำถามแทนครับ`;
            }
        }
        updateMicUI(false);
        updateLottie('idle');
    };
}

function toggleListening() {
    if (isLiffMode()) {
        if (window.micTimer) clearTimeout(window.micTimer);
        clearLiffMicMaxTimer();

        if (window.isListening) {
            window.isManualAborted = true;
            try { if (window.recognition) window.recognition.stop(); } catch (e) {}
            window.isListening = false;
            const statusText = document.getElementById('statusText');
            if (statusText) statusText.dataset.hasError = '0';
            updateMicUI(false);
            updateLottie('idle');
            return;
        }

        const nativeSpeaking = (typeof window.speechSynthesis !== 'undefined' && window.speechSynthesis && window.speechSynthesis.speaking);
        const rvSpeaking = (typeof responsiveVoice !== 'undefined' && typeof responsiveVoice.isPlaying === 'function' && responsiveVoice.isPlaying());
        if (window.isBusy || window.isAudioPlaying || window.currentAudio || nativeSpeaking || rvSpeaking) {
            stopAllSpeech();
        }

        if (!window.recognition || window.micNeedsReinit) {
            initSpeechRecognition(true);
        }
        if (!window.recognition) return;

        const statusText = document.getElementById('statusText');
        if (statusText) statusText.dataset.hasError = '0';

        window.isBusy = false;
        window.isAudioPlaying = false;
        window.isManualAborted = false;
        window.hasSubmittedCurrentMic = false;
        window.recognition.lang = window.currentLang === 'th' ? 'th-TH' : 'en-US';
        window.recognition.continuous = true;
        updateLottie('thinking');

        try {
            window.recognition.start();
        } catch (e) {
            initSpeechRecognition(true);
            try {
                window.recognition.start();
            } catch (err) {
                window.isListening = false;
                updateMicUI(false);
                updateLottie('idle');
            }
        }
        return;
    }

    // โหมดตู้คีออสก์: ทำงานเหมือนเดิม 100%
    if (!window.recognition) initSpeechRecognition();
    if (!window.recognition) return;

    const wasListening = window.isListening;
    stopAllSpeech();
    if (typeof forceStopAllMic === "function") forceStopAllMic();

    if (window.micTimer) clearTimeout(window.micTimer);
    window.isBusy = false;
    window.isAudioPlaying = false;

    if (wasListening) {
        updateLottie('idle');
        window.isManualAborted = true;
    } else {
        updateLottie('thinking');
        window.recognition.lang = window.currentLang === 'th' ? 'th-TH' : 'en-US';
        setTimeout(() => {
            try {
                window.isManualAborted = false;
                window.hasSubmittedCurrentMic = false;
                window.recognition.start();
            } catch (e) {
                window.isListening = false;
                updateLottie('idle');
            }
        }, 400);
    }
}

function updateMicUI(isActive) {
    const micBtn = document.getElementById('micBtn');
    const statusText = document.getElementById('statusText');
    if (micBtn) micBtn.classList.toggle('recording', isActive);
    if (statusText) {
        if (isActive) {
            statusText.dataset.hasError = '0';
            statusText.style.display = 'block';
            statusText.innerText = window.currentLang === 'th'
                ? (isLiffMode() ? "กำลังฟัง... พูดคำถามได้เลยครับ" : "กำลังฟัง...")
                : "Listening...";
        } else {
            if (isLiffMode()) {
                statusText.style.display = 'block';
                if (statusText.dataset.hasError !== '1') {
                    statusText.innerText = window.currentLang === 'th' ? "แตะไมค์เพื่อเริ่มพูด" : "Tap mic to speak";
                }
            } else {
                statusText.style.display = 'none';
            }
        }
    }
}

function stopListening() {
    window.isListening = false;
    clearLiffMicMaxTimer();
    const micBtn = document.getElementById('micBtn');
    const statusText = document.getElementById('statusText');
    if (micBtn) micBtn.classList.remove('recording');
    if (statusText) {
        statusText.dataset.hasError = '0';
        statusText.innerText = (window.currentLang === 'th') ? "แตะไมค์เพื่อเริ่มพูด" : "Tap mic to speak";
    }
}

// --- การทักทายในโหมด LIFF (รอแตะหน้าจอครั้งแรก กันป๊อปอัป ALLOW) & Splash Screen ---

function renderLiffWelcomeCard(mainMsg, hintMsg) {
    const responseEl = document.getElementById('response-text');
    if (!responseEl) return;
    responseEl.innerHTML = `
        <div style="font-weight:700; color:#2d3436;">${escapeHtmlSafe(mainMsg)}</div>
        <div style="margin-top:6px; font-size:0.82em; color:#636e72; font-weight:400;">💡 ${escapeHtmlSafe(hintMsg)}</div>
    `;
}

function setupLiffTapToGreet(speechMsg) {
    if (!isLiffMode() || window.hasLiffGreeted) return;

    const onFirstTap = (e) => {
        document.removeEventListener('click', onFirstTap, true);
        if (window.hasLiffGreeted || !isAtHome || window.isMuted || window.isBusy || window.isListening) return;

        // หากการแตะครั้งแรกคือการกดปุ่มคำถาม ปุ่มไมค์ ปุ่มส่ง ช่องพิมพ์ หรือปุ่มเมนู ให้ข้ามคำทักทายไปทำงานนั้นทันที
        if (e.target && e.target.closest('button, input, textarea, a')) {
            window.hasLiffGreeted = true;
            return;
        }

        unlockMobileAudio();
        window.hasLiffGreeted = true;
        speak(speechMsg, () => {
            window.isBusy = false;
        }, true);
    };

    document.addEventListener('click', onFirstTap, true);
}

function completeLoading() {
    const splash = document.getElementById('splash-screen');
    const progBar = document.getElementById('splash-progress-bar');
    const statusTxt = document.getElementById('splash-status-text');

    if (isLiffMode()) {
        if (progBar) progBar.style.width = '100%';
        if (statusTxt) statusTxt.innerText = 'พร้อมให้บริการแล้วครับ';
        window.isBusy = false;
        window.hasGreeted = false;
        window.allowWakeWord = false;

        const isTh = window.currentLang === 'th';
        const liffGreetingDisplay = isTh
            ? "น้องนำทาง สวัสดีครับ มีข้อสงสัยตรงไหนสามารถสอบถามน้องนำทางได้เลย"
            : "Hello! I am Nong Namtang. Feel free to ask me anything about transport services.";
        const liffGreetingSpeech = isTh
            ? "น้องนำทาง สวัสดีครับ มีข้อสงสัยตรงไหนสามารถสอบถามน้องนำทางได้เลย"
            : liffGreetingDisplay;
        const liffHintText = isTh
            ? "แตะคำถามที่พบบ่อยด้านล่าง พิมพ์คำถาม หรือกดปุ่มไมค์เพื่อสอบถามได้เลยครับ"
            : "Tap a FAQ below, type your question, or press the mic button to speak.";

        if (isAtHome) {
            renderLiffWelcomeCard(liffGreetingDisplay, liffHintText);
        }
        renderFAQButtons();
        if (typeof applyFestivalThemeFromSheet === 'function') applyFestivalThemeFromSheet();
        initSpeechRecognition();

        try {
            if (typeof window.speechSynthesis !== 'undefined' && window.speechSynthesis) {
                window.speechSynthesis.getVoices();
            }
        } catch (e) {}

        setupLiffTapToGreet(liffGreetingSpeech);

        if (splash && splash.style.display !== 'none') {
            setTimeout(() => {
                splash.style.opacity = '0';
                splash.style.transform = 'scale(1.04)';
                splash.style.pointerEvents = 'none';
                setTimeout(() => { splash.style.display = 'none'; }, 550);
            }, 450);
        }
        return;
    }

    // ฝั่งตู้คีออสก์ทำงานเหมือนเดิม 100%
    if (progBar) progBar.style.width = '100%';
    if (statusTxt) statusTxt.innerText = 'ระบบพร้อมใช้งานแล้ว';
    setTimeout(() => {
        if (splash) {
            splash.style.transition = 'opacity 0.8s cubic-bezier(0.4, 0, 0.2, 1), transform 0.8s cubic-bezier(0.4, 0, 0.2, 1)';
            splash.style.opacity = '0';
            splash.style.transform = 'scale(1.1)';
            splash.style.pointerEvents = 'none';
            setTimeout(() => {
                splash.style.display = 'none';
                isAtHome = true;
                window.isBusy = false;
                window.hasGreeted = false;
                window.allowWakeWord = false;
                const homeMsg = (window.currentLang === 'th' ? "กดปุ่มไมค์เพื่อสอบถามข้อมูลได้เลยครับ" : "Please tap the microphone.");
                displayResponse(homeMsg);
                renderFAQButtons();
                if (typeof applyFestivalThemeFromSheet === 'function') applyFestivalThemeFromSheet();
                initCamera();
                initSpeechRecognition();
            }, 800);
        }
    }, 600);
}

// --- ฟังก์ชันควบคุมเสียงกลาง ---

function forceStopAllMic() {
    window.isManualAborted = true;
    isWakeWordActive = false;
    window.isListening = false;
    clearLiffMicMaxTimer();
    if (window.micTimer) clearTimeout(window.micTimer);
    if (wakeWordRecognition) {
        try { wakeWordRecognition.abort(); } catch(e) {}
    }
    if (window.recognition) {
        try { window.recognition.abort(); } catch(e) {}
    }
    updateMicUI(false);
}

function playAudioLink(url, callback = null) {
    if (isLiffMode() || !url || window.isMuted) {
        if (callback) callback();
        return;
    }
    stopAllSpeech();
    forceStopAllMic();
    if (window.micTimer) clearTimeout(window.micTimer);

    const myGenId = window.speechGenerationId;
    window.isBusy = true;
    window.isAudioPlaying = true;
    window.isManualAborted = true;
    updateLottie('talking');

    const audio = new Audio(url);
    window.currentAudio = audio;

    audio.onplay = () => {
        if (window.currentAudio !== audio || myGenId !== window.speechGenerationId) return;
        window.isBusy = true;
        window.isAudioPlaying = true;
        window.isManualAborted = true;
        if (wakeWordRecognition) try { wakeWordRecognition.abort(); } catch(e) {}
    };
    audio.onended = () => {
        if (window.currentAudio !== audio || myGenId !== window.speechGenerationId) return;
        window.isAudioPlaying = false;
        window.currentAudio = null;
        if (window.audioEndTimer) clearTimeout(window.audioEndTimer);
        window.audioEndTimer = setTimeout(() => {
            if (myGenId !== window.speechGenerationId) return;
            window.isBusy = false;
            window.isManualAborted = false;
            updateLottie('idle');
            updateInteractionTime();
            if (callback) {
                callback();
            } else if (!isLiffMode() && window.allowWakeWord && window.hasGreeted && !window.isQueueOpen) {
                startWakeWord();
            }
        }, 800);
    };
    audio.onerror = () => {
        if (window.currentAudio !== audio || myGenId !== window.speechGenerationId) return;
        window.isAudioPlaying = false;
        window.isBusy = false;
        window.isManualAborted = false;
        window.currentAudio = null;
        updateLottie('idle');
        if (callback) callback();
    };
    audio.play().catch(e => {
        if (window.currentAudio !== audio || myGenId !== window.speechGenerationId) return;
        window.isBusy = false;
        window.isAudioPlaying = false;
        window.isManualAborted = false;
        window.currentAudio = null;
        updateLottie('idle');
        if (callback) callback();
    });
}

function playAudioSequence(urls, callback = null) {
    if (isLiffMode() || !urls || urls.length === 0 || window.isMuted) {
        if (callback) callback();
        return;
    }

    stopAllSpeech();
    forceStopAllMic();
    if (window.micTimer) clearTimeout(window.micTimer);

    const myGenId = window.speechGenerationId;
    window.isBusy = true;
    window.isAudioPlaying = true;
    window.isManualAborted = true;
    updateLottie('talking');

    let currentIndex = 0;

    function playNext() {
        if (myGenId !== window.speechGenerationId) return;
        if (window.isQueueOpen) {
            window.isAudioPlaying = false;
            window.currentAudio = null;
            return;
        }

        if (currentIndex >= urls.length) {
            window.isAudioPlaying = false;
            window.currentAudio = null;
            if (window.audioEndTimer) clearTimeout(window.audioEndTimer);
            window.audioEndTimer = setTimeout(() => {
                if (myGenId !== window.speechGenerationId) return;
                window.isBusy = false;
                window.isManualAborted = false;
                updateLottie('idle');
                updateInteractionTime();
                if (callback) {
                    callback();
                } else if (!isLiffMode() && window.allowWakeWord && window.hasGreeted && !window.isQueueOpen) {
                    startWakeWord();
                }
            }, 800);
            return;
        }

        const audio = new Audio(urls[currentIndex]);
        window.currentAudio = audio;

        audio.onplay = () => {
            if (window.currentAudio !== audio || myGenId !== window.speechGenerationId) return;
            window.isBusy = true;
            window.isAudioPlaying = true;
            window.isManualAborted = true;
            if (wakeWordRecognition) try { wakeWordRecognition.abort(); } catch(e) {}
        };
        audio.onended = () => {
            if (window.currentAudio !== audio || myGenId !== window.speechGenerationId) return;
            currentIndex++;
            playNext();
        };
        audio.onerror = () => {
            if (window.currentAudio !== audio || myGenId !== window.speechGenerationId) return;
            currentIndex++;
            playNext();
        };
        audio.play().catch(e => {
            if (window.currentAudio !== audio || myGenId !== window.speechGenerationId) return;
            currentIndex++;
            playNext();
        });
    }

    playNext();
}

// --- Wake Word (เฉพาะโหมดตู้คีออสก์) ---

function setupWakeWord() {
    if (isLiffMode()) return;
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) return;
    if (wakeWordRecognition) {
        try { wakeWordRecognition.abort(); } catch(e) {}
    }
    wakeWordRecognition = new SpeechRecognition();
    wakeWordRecognition.continuous = true;
    wakeWordRecognition.interimResults = true;
    wakeWordRecognition.lang = 'th-TH';

    wakeWordRecognition.onresult = (event) => {
        if (!window.allowWakeWord || window.isBusy || window.isListening || !window.hasGreeted || window.isQueueOpen) return;
        let transcript = "";
        for (let i = event.resultIndex; i < event.results.length; ++i) {
            transcript += event.results[i][0].transcript;
        }
        if (transcript.includes("น้องนำทาง") || transcript.includes("นำทาง")) {
            isWakeWordActive = false;
            forceStopAllMic();
            window.isBusy = true;
            let msg = "";
            if (window.currentLang === 'th') {
                const affirmations = ["ครับผม", "สวัสดีครับ", "น้องนำทางมาแล้วครับ"];
                const questions = ["มีอะไรให้ช่วยไหมครับ?", "สอบถามข้อมูลได้เลยนะครับ"];
                msg = `${affirmations[Math.floor(Math.random() * affirmations.length)]} ${questions[Math.floor(Math.random() * questions.length)]}`;
            } else {
                msg = "Yes! How can I help you?";
            }
            displayResponse(msg);
            setTimeout(() => {
                speak(msg, () => {
                    window.isBusy = false;
                    toggleListening();
                });
            }, 300);
        }
    };

    wakeWordRecognition.onend = () => {
        if (window.isManualAborted || window.isBusy || window.isAudioPlaying || window.isQueueOpen) {
            isWakeWordActive = false;
            return;
        }
        if (window.hasGreeted && personInFrameTime !== null && !window.isBusy && !window.isListening && isWakeWordActive && !window.isQueueOpen) {
            setTimeout(() => {
                try {
                    if (!window.isBusy && !window.isListening && isWakeWordActive && !window.isManualAborted && !window.isQueueOpen) {
                        wakeWordRecognition.start();
                    }
                } catch(e) {}
            }, 1500);
        } else {
            isWakeWordActive = false;
        }
    };

    wakeWordRecognition.onerror = (event) => {
        if (event.error === 'not-allowed') {
            window.allowWakeWord = false;
            isWakeWordActive = false;
        }
    };
}

function startWakeWord() {
    if (isLiffMode()) return;
    if (!window.allowWakeWord || window.isListening || window.isMuted || window.isBusy || !window.hasGreeted || window.isQueueOpen) {
        isWakeWordActive = false;
        return;
    }
    if (wakeWordRecognition) try { wakeWordRecognition.abort(); } catch(e) {}
    if (window.recognition) try { window.recognition.abort(); } catch(e) {}
    window.isListening = false;
    updateMicUI(false);
    window.isManualAborted = false;

    setTimeout(() => {
        if (!window.isBusy && !window.isListening && window.allowWakeWord && !window.isManualAborted && !window.isQueueOpen) {
            isWakeWordActive = true;
            try { wakeWordRecognition.start(); } catch(e) {}
        }
    }, 200);
}

function stopWakeWord() {
    isWakeWordActive = false;
    if (wakeWordRecognition) {
        try { wakeWordRecognition.abort(); } catch (e) {}
    }
}

function forceUnmute() {
    window.isMuted = false;
    const muteBtn = document.getElementById('muteBtn');
    if (muteBtn) muteBtn.classList.remove('muted');
}

function resetToHome() {
    if (isLiffMode()) return;
    const now = Date.now();
    if (window.isBusy || window.isAudioPlaying || window.isQueueOpen || personInFrameTime !== null || (now - lastSeenTime < IDLE_TIME_LIMIT)) {
        if (!isAtHome) restartIdleTimer();
        return;
    }
    if (isAtHome) return;

    const queueModal = document.getElementById('queueModal');
    if (queueModal) queueModal.style.display = 'none';
    window.isQueueOpen = false;

    stopAllSpeech();
    forceStopAllMic();
    forceUnmute();
    window.hasGreeted = false;
    window.allowWakeWord = false;
    window.isBusy = false;
    window._smartContext = null;
    window._lastMatchMeta = null;
    personInFrameTime = null;
    isAtHome = true;

    const fbContainer = document.getElementById('feedback-container');
    if (fbContainer) fbContainer.innerHTML = '';
    displayResponse(window.currentLang === 'th' ? "กดปุ่มไมค์เพื่อสอบถามข้อมูลได้เลยครับ" : "Please tap the microphone.");
    renderFAQButtons();
    if (idleTimer) { clearTimeout(idleTimer); idleTimer = null; }
}

function backToHomeKeepPerson() {
    forceStopAllMic();
    window.isBusy = false;
    window._smartContext = null;
    window._lastMatchMeta = null;
    isAtHome = true;
    const idCardPrintDiv = document.getElementById('id-card-copy-print');
    if (idCardPrintDiv) idCardPrintDiv.style.display = 'none';
    document.body.classList.remove('print-mode-idcard');
    const fbContainer = document.getElementById('feedback-container');
    if (fbContainer) fbContainer.innerHTML = '';
    displayResponse(window.currentLang === 'th' ? "กดปุ่มไมค์เพื่อสอบถามข้อมูลได้เลยครับ" : "Please tap the microphone.");
    renderFAQButtons();
    updateLottie('idle');
    if (!isLiffMode()) {
        window.allowWakeWord = true;
        startWakeWord();
    }
}

function restartIdleTimer() {
    if (isLiffMode()) return;
    if (idleTimer) clearTimeout(idleTimer);
    if (!isAtHome) idleTimer = setTimeout(resetToHome, IDLE_TIME_LIMIT);
}

// --- ระบบดวงตา AI (Face-API เฉพาะโหมดตู้คีออสก์) ---

async function loadFaceModels() {
    if (isLiffMode()) return;
    const MODEL_URL = 'https://dlt-transport.github.io/model/';
    try {
        await faceapi.nets.ssdMobilenetv1.loadFromUri(MODEL_URL);
        await faceapi.nets.faceLandmark68Net.loadFromUri(MODEL_URL);
        await faceapi.nets.ageGenderNet.loadFromUri(MODEL_URL);
        await faceapi.nets.faceRecognitionNet.loadFromUri(MODEL_URL);
        setupWakeWord();
        setInterval(detectPerson, DETECTION_INTERVAL);
    } catch (err) {
        console.error("❌ AI Model Load Failed", err);
    }
}

async function detectPerson() {
    if (isLiffMode()) return;
    if (!isDetecting || typeof faceapi === 'undefined' || !video) return;
    const now = Date.now();
    try {
        const options = new faceapi.SsdMobilenetv1Options({ minConfidence: 0.55 });
        const predictions = await faceapi.detectAllFaces(video, options)
                                         .withFaceLandmarks()
                                         .withFaceDescriptors()
                                         .withAgeAndGender();

        const validFaces = predictions.filter(f => {
            const box = f.detection.box;
            return f.detection.score > 0.65 && box.width > 60;
        });

        if (validFaces.length > 0) {
            if (walkAwayTimer) { clearTimeout(walkAwayTimer); walkAwayTimer = null; }
            const face = validFaces.reduce((prev, current) =>
                (prev.detection.box.width > current.detection.box.width) ? prev : current
            );

            if (personInFrameTime === null) personInFrameTime = now;
            window.detectedGender = face.gender;
            window.detectedGenderProbability = face.genderProbability;
            window.detectedAge = Math.round(face.age);

            const descriptor = face.descriptor;
            const alreadySeen = isAlreadySeen(descriptor);

            if (window.isQueueOpen) {
                rememberFace(descriptor);
                window.hasGreeted = true;
                isAtHome = false;
                lastSeenTime = now;
                return;
            }

            if ((now - personInFrameTime) >= 1000 && isAtHome && !window.isBusy && !window.isAudioPlaying && !window.hasGreeted && !window.isQueueOpen) {
                if (alreadySeen) greetWelcomeBack();
                else { rememberFace(descriptor); greetUser(); }
            }
            lastSeenTime = now;
        } else {
            if (window.isBusy || window.isAudioPlaying) {
                if (personInFrameTime !== null && walkAwayTimer === null && !isAtHome) {
                    walkAwayTimer = setTimeout(() => {
                        if (window.isBusy || window.isAudioPlaying) {
                            const queueModal = document.getElementById('queueModal');
                            if (queueModal) queueModal.style.display = 'none';
                            window.isQueueOpen = false;
                            stopAllSpeech();
                            forceStopAllMic();
                            personInFrameTime = null;
                            window.hasGreeted = false;
                            window.allowWakeWord = false;
                            walkAwayTimer = null;
                            window._smartContext = null;
                            window._lastMatchMeta = null;
                            isAtHome = true;
                            const fbContainer = document.getElementById('feedback-container');
                            if (fbContainer) fbContainer.innerHTML = '';
                            displayResponse(window.currentLang === 'th' ? "กดปุ่มไมค์เพื่อสอบถามข้อมูลได้เลยครับ" : "Please tap the microphone.");
                            renderFAQButtons();
                            updateLottie('idle');
                            if (idleTimer) { clearTimeout(idleTimer); idleTimer = null; }
                        }
                    }, WALK_AWAY_DELAY);
                }
            } else {
                const awayThreshold = window.isQueueOpen ? 30000 : 8000;
                if (personInFrameTime !== null && (now - lastSeenTime > awayThreshold)) {
                    const queueModal = document.getElementById('queueModal');
                    if (queueModal) queueModal.style.display = 'none';
                    window.isQueueOpen = false;
                    personInFrameTime = null;
                    window.hasGreeted = false;
                    window.allowWakeWord = false;
                    forceStopAllMic();
                    if (walkAwayTimer) { clearTimeout(walkAwayTimer); walkAwayTimer = null; }
                    if (!isAtHome) restartIdleTimer();
                }
            }
        }
    } catch (e) {}
}

function greetUser() {
    if (isLiffMode() || window.hasGreeted || window.isBusy || window.isQueueOpen) return;
    forceUnmute();
    isAtHome = false;
    window.hasGreeted = true;
    window.isBusy = true;

    if (window.currentLang !== 'th') {
        const enMsg = "Hello, how can I help you today?";
        displayResponse(enMsg);
        speak(enMsg, () => {
            window.isBusy = false;
            window.allowWakeWord = true;
            if (typeof startWakeWord === 'function') startWakeWord();
        }, true);
        return;
    }

    const hour = new Date().getHours();
    let timeText = "สวัสดีตอนเช้าครับ";
    let timeSoundUrl = GREETING_TIME_SOUNDS.morning;
    if (hour === 12) { timeText = "สวัสดีตอนเที่ยงครับ"; timeSoundUrl = GREETING_TIME_SOUNDS.noon; }
    else if (hour >= 13 && hour < 17) { timeText = "สวัสดีตอนบ่ายครับ"; timeSoundUrl = GREETING_TIME_SOUNDS.afternoon; }
    else if (hour >= 17) { timeText = "สวัสดีตอนเย็นครับ"; timeSoundUrl = GREETING_TIME_SOUNDS.evening; }

    const randomEnding = GREETING_ENDING_SOUNDS[Math.floor(Math.random() * GREETING_ENDING_SOUNDS.length)];
    displayResponse(`${timeText} ${randomEnding.text}`);
    playAudioSequence([timeSoundUrl, randomEnding.url], () => {
        window.isBusy = false;
        window.allowWakeWord = true;
        if (typeof startWakeWord === 'function') startWakeWord();
    });
}

function greetWelcomeBack() {
    if (isLiffMode() || window.hasGreeted || window.isBusy || window.isQueueOpen) return;
    forceUnmute();
    isAtHome = false;
    window.hasGreeted = true;
    window.isBusy = true;

    const gender = window.detectedGender || 'male';
    const isConfident = (window.detectedGenderProbability || 0) >= 0.95;

    if (window.currentLang !== 'th') {
        const enMsg = `Welcome back! Do you need any further assistance?`;
        displayResponse(enMsg);
        speak(enMsg, () => {
            window.isBusy = false;
            window.allowWakeWord = true;
            if (typeof startWakeWord === 'function') startWakeWord();
        }, true);
        return;
    }

    let prefixText = "คุณครับ...";
    let prefixUrl = WELCOME_BACK_PREFIXES.neutral;
    if (isConfident) {
        if (gender === 'male') { prefixText = "คุณผู้ชาย..."; prefixUrl = WELCOME_BACK_PREFIXES.male; }
        else { prefixText = "คุณผู้หญิง..."; prefixUrl = WELCOME_BACK_PREFIXES.female; }
    }

    const randomPhrase = WELCOME_BACK_PHRASES[Math.floor(Math.random() * WELCOME_BACK_PHRASES.length)];
    displayResponse(`${prefixText} ${randomPhrase.text}`);
    playAudioSequence([prefixUrl, randomPhrase.url], () => {
        window.isBusy = false;
        window.allowWakeWord = true;
        if (typeof startWakeWord === 'function') startWakeWord();
    });
}

// --- ระบบคัดกรองใบขับขี่ (ทำงานเฉพาะโหมดตู้คีออสก์) ---

function formatLicenseTypeByLang(type, isThai) {
    if (isThai) return type;
    return String(type || '')
        .replace(/รถจักรยานยนต์|มอเตอร์ไซค์/g, 'Motorcycle')
        .replace(/รถยนต์/g, 'Car')
        .replace(/รถบรรทุก/g, 'Truck')
        .replace(/สาธารณะ/g, 'Public Vehicle')
        .replace(/แบบชั่วคราว\s*\(2 ปี\)/g, 'Temporary (2-Year)')
        .replace(/แบบ 5 ปี/g, '5-Year')
        .replace(/\(ชั่วคราว\)/g, '(Temporary)')
        .replace(/\(5 ปี\)/g, '(5-Year)');
}

function startLicenseCheck(type) {
    forceStopAllMic();
    isAtHome = false;
    window.hasGreeted = true;
    const isThai = window.currentLang === 'th';
    if (type.includes("รถบรรทุก") || type.includes("สาธารณะ")) {
        selectLicenseExpiry(type, '3to3');
        return;
    }
    const displayType = formatLicenseTypeByLang(type, isThai);
    const msg = isThai
        ? `ใบขับขี่ ${displayType} เดิมของท่าน เป็นแบบไหนครับ?`
        : `What type is your current ${displayType} license?`;
    displayResponse(msg);

    if (isThai) {
        playAudioLink("https://dlt-transport.github.io/sound/ใบขับขี่เดิมของท่าน_เป็นแบบไหนครับ.wav", () => { window.isBusy = false; });
    } else {
        speak(msg, () => { window.isBusy = false; });
    }

    renderOptionButtons([
        { th: "แบบชั่วคราว (2 ปี)", en: "Temporary (2 years)", action: () => { forceStopAllMic(); selectLicenseExpiry(type + " (ชั่วคราว)", '2to5'); }, borderColor: "#a29bfe" },
        { th: "แบบบุคคล (5 ปี)", en: "Personal (5 years)", action: () => { forceStopAllMic(); selectLicenseExpiry(type + " (5 ปี)", '5to5'); }, borderColor: "#6c5ce7" }
    ]);
}

function selectLicenseExpiry(type, period) {
    const isThai = window.currentLang === 'th';
    const displayType = formatLicenseTypeByLang(type, isThai);
    const msg = isThai
        ? `ใบขับขี่ ${displayType} ของท่าน หมดอายุหรือยังครับ?`
        : `Has your ${displayType} license expired?`;
    displayResponse(msg);

    if (isThai) {
        playAudioLink("https://dlt-transport.github.io/sound/ใบขับขี่ของท่าน_หมดอายุหรือยังครับ.wav", () => { window.isBusy = false; });
    } else {
        speak(msg, () => { window.isBusy = false; });
    }

    renderOptionButtons([
        { th: "✅ ยังไม่หมดอายุ / ไม่เกิน 1 ปี", en: "✅ Not expired / Under 1 year", action: () => { forceStopAllMic(); showLicenseChecklist(type, period, 'normal'); }, borderColor: "#28a745" },
        { th: "⚠️ หมดอายุเกิน 1 ปี (ไม่เกิน 3 ปี)", en: "⚠️ Expired 1-3 years", action: () => { forceStopAllMic(); showLicenseChecklist(type, period, 'over1'); }, borderColor: "#ffc107" },
        { th: "❌ หมดอายุเกิน 3 ปี", en: "❌ Expired over 3 years", action: () => { forceStopAllMic(); showLicenseChecklist(type, period, 'over3'); }, borderColor: "#dc3545" }
    ]);
}

function showLicenseChecklist(type, period, expiry) {
    const isThai = window.currentLang === 'th';
    const displayType = formatLicenseTypeByLang(type, isThai);

    let docs = isThai
        ? ["บัตรประชาชน (ตัวจริง)", "ใบขับขี่เดิม", "ใบรับรองแพทย์ (ไม่เกิน 1 เดือน)"]
        : ["Original ID Card", "Current Driver License", "Medical Certificate (issued within 1 month)"];
    let note = "";

    if (period === '3to3') {
        if (expiry === 'normal' || expiry === 'over1') {
            note = isThai
                ? "อบรมออนไลน์ 2 ชม. และทดสอบสมรรถภาพร่างกาย + เช็คประวัติอาชญากรรม"
                : "2-hour online training + physical fitness test + criminal background check";
            docs.push(isThai ? "ผลผ่านการอบรมออนไลน์" : "Online training completion proof");
        } else if (expiry === 'over3') {
            note = isThai
                ? "อบรมออนไลน์ 2 ชม. + ทดสอบสมรรถภาพ + สอบขับรถใหม่ + เช็คประวัติอาชญากรรม"
                : "2-hour online training + physical test + practical driving test + criminal background check";
            docs.push(isThai ? "ผลผ่านการอบรมออนไลน์" : "Online training completion proof");
        }
    } else if (period === '2to5') {
        if (expiry === 'normal') {
            note = isThai ? "เปลี่ยนเป็น 5 ปี: ไม่ต้องอบรม ต่อได้ทันที" : "Upgrade to 5-year: No training required, can renew immediately";
        } else if (expiry === 'over1') {
            note = isThai ? "ขาดเกิน 1 ปี: อบรมสำนักงาน 5 ชม. และสอบข้อเขียนใหม่" : "Expired 1-3 years: 5-hour in-office training + retake written exam";
        } else if (expiry === 'over3') {
            note = isThai ? "ขาดเกิน 3 ปี: อบรมสำนักงาน 5 ชม. สอบข้อเขียนและสอบขับรถใหม่" : "Expired over 3 years: 5-hour in-office training + written and practical driving exams";
        }
    } else if (period === '5to5') {
        if (expiry === 'normal') {
            docs.push(isThai ? "ผลผ่านการอบรมออนไลน์ (1 ชม.)" : "Online training completion proof (1 hr)");
            note = isThai ? "ต่ออายุ 5 ปี: อบรมออนไลน์ DLT e-Learning 1 ชม." : "5-year renewal: Complete 1-hour DLT e-Learning online training";
        } else if (expiry === 'over1') {
            docs.push(isThai ? "ผลผ่านการอบรมออนไลน์ (2 ชม.)" : "Online training completion proof (2 hrs)");
            note = isThai ? "ขาดเกิน 1 ปี: อบรมออนไลน์ 2 ชม. และต้องสอบข้อเขียนใหม่" : "Expired 1-3 years: 2-hour online training + retake written exam";
        } else if (expiry === 'over3') {
            note = isThai ? "ขาดเกิน 3 ปี: ต้องอบรม 5 ชม. ที่ขนส่งเท่านั้น + สอบข้อเขียน + สอบขับรถ" : "Expired over 3 years: 5-hour in-office training + written and practical driving exams";
        }
    }

    const printBtnLabel = isThai ? "🖨️ ปริ้นใบนำทาง" : "🖨️ Print Guide";
    let checklistHTML = "";
    docs.forEach((d, idx) => {
        checklistHTML += `<div class="check-item" onclick="document.getElementById('chk-${idx}').click()"><input type="checkbox" class="doc-check" id="chk-${idx}" onchange="checkChecklist()" onclick="event.stopPropagation()"><label>${d}</label></div>`;
    });
    const resultHTML = `
        <div class="checklist-card">
            <strong style="font-size:22px;">${displayType}</strong><br>
            <div style="background:#e8f0fe; color:#1a73e8; padding:12px; border-radius:8px; margin-top:10px; font-weight:bold;">💡 ${note}</div>
            <hr style="margin:15px 0; border:0; border-top:1px solid #eee;">
            ${checklistHTML}
            <button id="btnPrintGuide" style="display:none;" onclick="printLicenseNote('${displayType}', '${note}', '${docs.join('\\n')}'); setTimeout(() => { backToHomeKeepPerson(); }, 6000);">${printBtnLabel}</button>
        </div>`;
    displayResponse(resultHTML);

    if (isThai) {
        playAudioLink("https://dlt-transport.github.io/sound/กรุณาตรวจสอบเอกสารให้ครบถ้วน_เพื่อพิมพ์ใบนำทางครับ.wav");
    } else {
        speak("Please check all items to print your guide.");
    }
}

function checkChecklist() {
    updateInteractionTime();
    const checks = document.querySelectorAll('.doc-check');
    const printBtn = document.getElementById('btnPrintGuide');
    if (!printBtn) return;
    const allChecked = checks.length > 0 && Array.from(checks).every(c => c.checked);
    if (allChecked) { printBtn.classList.add('show-btn'); printBtn.style.setProperty('display', 'block', 'important'); }
    else { printBtn.classList.remove('show-btn'); printBtn.style.setProperty('display', 'none', 'important'); }
}

function updateInteractionTime() {
    lastSeenTime = Date.now();
    if (typeof walkAwayTimer !== 'undefined' && walkAwayTimer !== null) {
        clearTimeout(walkAwayTimer);
        walkAwayTimer = null;
    }
    if (!isLiffMode() && !isAtHome) restartIdleTimer();
}

document.addEventListener('mousedown', updateInteractionTime);
document.addEventListener('touchstart', updateInteractionTime, { passive: true });
document.addEventListener('scroll', updateInteractionTime, true);

async function logQuestionToSheet(userQuery) {
    if (!userQuery || !GAS_URL) return;
    try {
        const finalUrl = `${GAS_URL}?action=logOnly&query=${encodeURIComponent(userQuery)}`;
        await fetch(finalUrl, { mode: 'no-cors' });
    } catch (e) {}
}

// --- ระบบประมวลผลคำตอบ (Smart Local Engine) ---

function getResponse(userQuery) {
    if (!userQuery) return;
    if (!window.localDatabase) {
        displayResponse(window.currentLang === 'th'
            ? "กำลังโหลดฐานข้อมูลสักครู่ กรุณาลองอีกครั้งครับ..."
            : "Loading database, please try again in a moment...");
        return;
    }

    lastAskedQuestion = userQuery;
    window._lastMatchMeta = null;
    const fbContainer = document.getElementById('feedback-container');
    if (fbContainer) fbContainer.innerHTML = "";

    logQuestionToSheet(userQuery);
    stopAllSpeech();

    isAtHome = false;
    window.hasGreeted = true;
    window.hasLiffGreeted = true;
    updateInteractionTime();
    window.isBusy = true;
    updateLottie('thinking');

    const query = userQuery.toLowerCase().trim().replace(/[?？!！]/g, "");
    const isLicense = query.includes("ใบขับขี่") || query.includes("license");
    const isRenew = query.includes("ต่อ") || query.includes("renew");

    // ฝั่งตู้คีออสก์: คงระบบคัดกรองใบขับขี่เดิมไว้ 100%
    if (!isLiffMode() && isLicense && isRenew && !query.includes("ชั่วคราว") && !query.includes("5 ปี")) {
        forceStopAllMic();
        const askMsg = (window.currentLang === 'th') ? "ใบขับขี่ของท่านเป็นแบบชั่วคราว หรือแบบ 5 ปีครับ?" : "Is it Temporary or 5-year?";
        displayResponse(askMsg);

        if (window.currentLang === 'th') {
            playAudioLink("https://dlt-transport.github.io/sound/ใบขับขี่ของท่านเป็นแบบชั่วคราวหรือแบบ5ปีครับ.wav", () => {
                window.isBusy = false;
            });
        } else {
            speak(askMsg, () => { window.isBusy = false; });
        }

        renderOptionButtons([
            { th: "แบบชั่วคราว (2 ปี)", en: "Temporary (2 years)", s_th: "ต่อใบขับขี่ชั่วคราว", s_en: "renew temporary license", action: () => { forceStopAllMic(); startLicenseCheck("แบบชั่วคราว (2 ปี)"); } },
            { th: "แบบ 5 ปี", en: "5-year type", s_th: "ต่อใบขับขี่ 5 ปี เป็น 5 ปี", s_en: "renew 5 year license", action: () => { forceStopAllMic(); startLicenseCheck("แบบ 5 ปี"); } }
        ]);
        return;
    }

    try {
        const result = runSmartLocalSearch(userQuery);
        const scrollZone = document.querySelector('.scroll-zone');

        if (result.type === 'DIRECT') {
            displayResponse(result.speakText);
            if (scrollZone && isLiffMode()) scrollZone.scrollTo({ top: 0, behavior: 'smooth' });
            speak(result.speakText, () => { window.isBusy = false; });
            return;
        }

        if (result.type === 'CLARIFY' || result.type === 'SUGGEST') {
            renderInlineSuggestionCard(result.message, result.suggestions);
            if (scrollZone && isLiffMode()) scrollZone.scrollTo({ top: 0, behavior: 'smooth' });
            speak(result.message, () => { window.isBusy = false; });
            return;
        }

        if (result.type === 'MATCH') {
            window._lastMatchMeta = {
                sheetName: result.sheetName || '',
                label: result.label || '',
                isFollowUp: !!result.isFollowUp,
                hasTopicEntity: !!result.hasTopicEntity
            };

            if (result.focused) {
                renderFocusedResponseCard(result.focused, result.answer, result.subIntent, result.label);
            } else {
                displayResponse(result.answer);
            }

            if (scrollZone && isLiffMode()) scrollZone.scrollTo({ top: 0, behavior: 'smooth' });
            if (isLiffMode()) renderFeedbackButtons();

            const speechContent = result.focused || result.answer;
            speak(speechContent, () => {
                window.isBusy = false;
                if (!isLiffMode()) renderFeedbackButtons();
            });
            return;
        }

        const noDataMsg = window.currentLang === 'th'
            ? "ขออภัยครับ น้องหาข้อมูลไม่พบ ลองพิมพ์สั้นลงหรือเลือกจากคำถามที่พบบ่อยด้านล่างนะครับ"
            : "Sorry, I couldn't find that information. Please try a shorter keyword or contact our staff.";
        displayResponse(noDataMsg);

        if (!isLiffMode() && window.currentLang === 'th') {
            playAudioLink("https://dlt-transport.github.io/sound/ขออภัยครับ_น้องหาข้อมูลไม่พบ_กรุณาติดต่อเจ้าหน้าที่นะครับ.wav", () => {
                window.isBusy = false;
                setTimeout(renderFAQButtons, 1000);
            });
        } else {
            speak(noDataMsg, () => {
                window.isBusy = false;
                if (!isLiffMode()) setTimeout(renderFAQButtons, 1000);
            });
        }
    } catch (err) {
        console.error("Error in getResponse:", err);
        window.isBusy = false;
        updateLottie('idle');
    }
}

function processQuery(query) {
    unlockMobileAudio();
    stopAllSpeech();

    const inputField = document.getElementById('userInput');
    if (inputField) inputField.value = '';

    const respBox = document.getElementById('response-text');
    if (respBox) respBox.innerText = (window.currentLang === 'th') ? "กำลังค้นหา..." : "Searching...";

    getResponse(query);
}

// --- ระบบทำความสะอาดและหั่นประโยคสำหรับอ่านออกเสียง (สมูท ไม่มีคำว่า "ข้อ" ไม่เว้นวรรคนาน) ---

function cleanLineForSpeech(line) {
    return String(line || '')
        .replace(/<[^>]*>/gm, '')
        .replace(/[*#_]/g, '')
        .replace(/\-\-+/g, '')
        .replace(/(\d{1,2})\.(\d{2})\s*น\.?\s*[-–]\s*(\d{1,2})\.(\d{2})\s*น\.?/g, (match, h1, m1, h2, m2) => {
            const start = parseInt(m1) === 0 ? `เวลา ${parseInt(h1)} นาฬิกา` : `เวลา ${parseInt(h1)} นาฬิกา ${parseInt(m1)} นาที`;
            const end   = parseInt(m2) === 0 ? `${parseInt(h2)} นาฬิกา` : `${parseInt(h2)} นาฬิกา ${parseInt(m2)} นาที`;
            return `${start} ถึง ${end}`;
        })
        .replace(/(\d{1,2})\.00\s*น\.?/g, (match, h) => `เวลา ${parseInt(h)} นาฬิกา`)
        .replace(/(\d{1,2})\.(\d{2})\s*น\.?/g, (match, h, m) => `เวลา ${parseInt(h)} นาฬิกา ${parseInt(m)} นาที`)
        .replace(/เวลา\s*เวลา/g, 'เวลา')
        .replace(/(\d+)\s*-\s*(\d+)\s*(ปี|เดือน|วัน|ชั่วโมง|นาที)/g, '$1 ถึง $2 $3')
        .replace(/พ\.ร\.บ\./g, 'พระราชบัญญัติ')
        .replace(/ตรอ\./g, 'ตรอ')
        .replace(/ขส\.บ\.\d+/g, 'เอกสารขนส่ง')
        .replace(/DLT/gi, 'ดีแอลที')
        .replace(/Smart Queue/gi, 'สมาร์ทคิว')
        .replace(/e-Learning/gi, 'อีเลิร์นนิ่ง')
        .replace(/LPG|CNG|NGV/g, match => match.split('').join(' '))
        .replace(/(\d+)\s*ชม\./g, '$1 ชั่วโมง')
        .replace(/(\d+)\s*ชม\b/g, '$1 ชั่วโมง')
        .replace(/(\d+)\s*วันทำการ/g, '$1 วันทำการ')
        .replace(/(\d+)\s*ปี\b/g, '$1 ปี')
        .replace(/(\d+)\s*เดือน\b/g, '$1 เดือน')
        .replace(/รย\.(\d+)/g, 'รย $1')
        .replace(/บ\.(\d+)/g, 'บ $1')
        .replace(/ท\.(\d+)/g, 'ท $1')
        .replace(/วัน\s*เดือน\s*ปีเกิด/g, 'วันเดือนปีเกิด')
        .replace(/ชื่อ\s*ชื่อสกุล/g, 'ชื่อและนามสกุล')
        // 🟢 นับตัวเลขเลยไม่ต้องมีคำว่า "ข้อ" และลบจุด/วงเล็บปิดหลังเลขออกไม่ให้สะดุด
        .replace(/^\s*(\d+(?:\.\d+)?)\s*[.)](?!\d)\s*/g, '$1 ')
        .replace(/^\s*[-•]\s*/g, '')
        .replace(/\s*[:/]\s*/g, ' ')
        .replace(/[()[\]]/g, ' ')
        .replace(/\s{2,}/g, ' ')
        .trim();
}

function cleanTextForSpeech(text) {
    return String(text || '')
        .split(/\n+/)
        .map(cleanLineForSpeech)
        .filter(Boolean)
        .join(' ');
}

function splitTextForSmoothSpeech(text) {
    const full = cleanTextForSpeech(text);
    return full ? [full] : [];
}

// 🟢 เสียง ResponsiveVoice (หั่นประโยคสมูท + แยกความเร็วทักทายกับตอบคำถาม + สำรองด้วยเสียงเครื่องหาก RV โหลดไม่ขึ้น)
function speakWithLiffResponsiveVoice(rawText, finishSpeak, myGenId, isGreeting = false, allowNativeFallback = true) {
    if (myGenId !== window.speechGenerationId || window.isMuted) {
        finishSpeak();
        return;
    }
    if (typeof responsiveVoice === 'undefined' || typeof responsiveVoice.speak !== 'function') {
        if (allowNativeFallback) {
            speakWithLiffNativeTTS(rawText, finishSpeak, myGenId, isGreeting, true);
        } else {
            finishSpeak();
        }
        return;
    }

    const chunks = splitTextForSmoothSpeech(rawText, 85);
    const rvVoice = window.currentLang === 'th' ? 'Thai Female' : 'UK English Male';
    const rate  = isGreeting ? LIFF_GREETING_RV_RATE  : LIFF_ANSWER_RV_RATE;
    const pitch = isGreeting ? LIFF_GREETING_RV_PITCH : LIFF_ANSWER_RV_PITCH;

    let idx = 0;
    const speakNextChunk = () => {
        if (myGenId !== window.speechGenerationId || window.isMuted) return;
        if (idx >= chunks.length) {
            finishSpeak();
            return;
        }
        try {
            if (!isGreeting && idx === 0) updateLottie('talking');
            responsiveVoice.speak(chunks[idx], rvVoice, {
                rate: rate,
                pitch: pitch,
                volume: 1.0,
                onstart: () => {
                    if (myGenId === window.speechGenerationId) {
                        window.isBusy = true;
                        updateLottie('talking');
                    }
                },
                onend: () => {
                    if (myGenId !== window.speechGenerationId || window.isMuted) return;
                    idx++;
                    speakNextChunk();
                },
                onerror: finishSpeak
            });
        } catch (e) {
            finishSpeak();
        }
    };
    speakNextChunk();
}

// 🟢 เสียง TTS จากเครื่องมือถือ/แท็บเล็ต (ทำงานเมื่อตั้ง LIFF_TTS_MODE = 'native_first' หรือเมื่อ RV โหลดไม่ขึ้น)
function speakWithLiffNativeTTS(rawText, finishSpeak, myGenId, isGreeting = false, forceNativeOnly = false) {
    if (!forceNativeOnly && LIFF_TTS_MODE === 'responsive_only') {
        speakWithLiffResponsiveVoice(rawText, finishSpeak, myGenId, isGreeting, true);
        return;
    }

    const hasNativeTTS = (
        typeof window.speechSynthesis !== 'undefined' &&
        window.speechSynthesis &&
        typeof SpeechSynthesisUtterance !== 'undefined'
    );

    if (!hasNativeTTS || (!forceNativeOnly && window.liffNativeTtsStatus === 'failed')) {
        if (!forceNativeOnly) speakWithLiffResponsiveVoice(rawText, finishSpeak, myGenId, isGreeting, false);
        else finishSpeak();
        return;
    }

    let voices = [];
    try { voices = window.speechSynthesis.getVoices() || []; } catch (e) { voices = []; }

    const isTh = (window.currentLang === 'th');
    const langKey = isTh ? 'th' : 'en';
    const targetLang = isTh ? 'th-TH' : 'en-US';
    const langPrefix = isTh ? 'th' : 'en';

    const matchLang = (v) => v && v.lang && v.lang.toLowerCase().replace('_', '-').startsWith(langPrefix);

    let selectedVoice = window._lockedLiffVoice[langKey];
    if (!selectedVoice || !voices.includes(selectedVoice)) {
        selectedVoice =
            voices.find(v => matchLang(v) && /Niwat|Premwadee/i.test(v.name))         ||
            voices.find(v => matchLang(v) && /Google/i.test(v.name))                  ||
            voices.find(v => matchLang(v) && /Neural|Natural|Enhanced/i.test(v.name)) ||
            voices.find(v => matchLang(v)) || null;
        if (selectedVoice) window._lockedLiffVoice[langKey] = selectedVoice;
    }

    const chunks = splitTextForSmoothSpeech(rawText, 85);
    const rate  = isGreeting ? LIFF_GREETING_NATIVE_RATE  : LIFF_ANSWER_NATIVE_RATE;
    const pitch = isGreeting ? LIFF_GREETING_NATIVE_PITCH : LIFF_ANSWER_NATIVE_PITCH;

    let idx = 0;
    let hasStartedAny = false;
    let hasFallenBack = false;

    const triggerFallback = () => {
        if (hasFallenBack || hasStartedAny || myGenId !== window.speechGenerationId || window.isMuted) return;
        hasFallenBack = true;
        clearLiffNativeStartTimer();
        if (window.liffNativeTtsStatus !== 'ok') window.liffNativeTtsStatus = 'failed';
        safeCancelSpeechInternal();
        window._currentUtterance = null;
        if (!forceNativeOnly) {
            speakWithLiffResponsiveVoice(rawText, finishSpeak, myGenId, isGreeting, false);
        } else {
            finishSpeak();
        }
    };

    const speakChunk = () => {
        if (myGenId !== window.speechGenerationId || window.isMuted) return;
        if (idx >= chunks.length) {
            window._currentUtterance = null;
            finishSpeak();
            return;
        }

        const msg = new SpeechSynthesisUtterance(chunks[idx]);
        msg.lang = targetLang;
        if (selectedVoice) msg.voice = selectedVoice;
        msg.rate   = rate;
        msg.pitch  = pitch;
        msg.volume = 1.0;
        window._currentUtterance = msg;

        msg.onstart = () => {
            if (myGenId !== window.speechGenerationId) return;
            hasStartedAny = true;
            window.liffNativeTtsStatus = 'ok';
            clearLiffNativeStartTimer();
            window.isBusy = true;
            updateLottie('talking');
        };

        msg.onend = () => {
            clearLiffNativeStartTimer();
            if (hasFallenBack || myGenId !== window.speechGenerationId || window.isMuted) return;
            idx++;
            speakChunk();
        };

        msg.onerror = (e) => {
            clearLiffNativeStartTimer();
            if (myGenId !== window.speechGenerationId) return;
            if (e && (e.error === 'canceled' || e.error === 'interrupted')) return;
            if (!hasStartedAny) triggerFallback();
            else finishSpeak();
        };

        try {
            window.speechSynthesis.speak(msg);
            if (idx === 0) {
                const waitMs = (window.liffNativeTtsStatus === 'ok') ? 2200 : 1600;
                clearLiffNativeStartTimer();
                window.liffNativeStartTimer = setTimeout(() => {
                    if (!hasStartedAny && myGenId === window.speechGenerationId) {
                        const isSpeakingNow = (typeof window.speechSynthesis !== 'undefined' && window.speechSynthesis && window.speechSynthesis.speaking);
                        if (!isSpeakingNow) {
                            triggerFallback();
                        } else {
                            hasStartedAny = true;
                            window.liffNativeTtsStatus = 'ok';
                            updateLottie('talking');
                        }
                    }
                }, waitMs);
            }
        } catch (err) {
            triggerFallback();
        }
    };

    const sinceCancel = Date.now() - (window._lastSpeechCancelTime || 0);
    if (sinceCancel < 80) {
        clearLiffNativeStartTimer();
        window.liffNativeSpeakDelayTimer = setTimeout(speakChunk, 80 - sinceCancel);
    } else {
        speakChunk();
    }
}

function speak(text, callback = null, isGreeting = false, retryCount = 0) {
    if (!text || window.isMuted) {
        window.isBusy = false;
        updateLottie('idle');
        if (callback) callback();
        return;
    }

    const isQueueMessage = text.includes("กรุณากดคิว") || text.includes("Please select");
    if (window.isQueueOpen && !isQueueMessage) return;

    stopAllSpeech();
    forceStopAllMic();
    window.isBusy = true;

    const myGenId = window.speechGenerationId;
    const cleanText = cleanTextForSpeech(text);

    const finishSpeak = () => {
        if (myGenId !== window.speechGenerationId) return;
        window.isBusy = false;
        updateLottie('idle');
        if (callback) callback();
    };

    // 🟢 โหมด LINE LIFF และมือถือ/แท็บเล็ต (รวม Chrome บนแท็บเล็ต): ใช้ระบบเสียง ResponsiveVoice ที่เสถียรและโทนเดียวกัน
    if (shouldUseMobileTTS()) {
        speakWithLiffNativeTTS(text, finishSpeak, myGenId, isGreeting);
        return;
    }

    // 🟢 โหมดตู้คีออสก์ (Windows PC): ใช้ speechSynthesis เดิมทั้งหมด ไม่แตะ ResponsiveVoice
    const hasNativeTTS = (typeof window.speechSynthesis !== 'undefined' && window.speechSynthesis && typeof SpeechSynthesisUtterance !== 'undefined');
    if (!hasNativeTTS) {
        finishSpeak();
        return;
    }

    let voices = [];
    try {
        voices = window.speechSynthesis.getVoices() || [];
    } catch (e) {
        voices = [];
    }

    if (voices.length === 0 && retryCount < 5) {
        setTimeout(() => {
            if (myGenId === window.speechGenerationId) {
                speak(text, callback, isGreeting, retryCount + 1);
            }
        }, 100);
        return;
    }

    const msg = new SpeechSynthesisUtterance(cleanText);
    const isTh = (window.currentLang === 'th');
    const targetLang = isTh ? 'th-TH' : 'en-US';
    const langPrefix = isTh ? 'th' : 'en';
    const matchLang = (v) => v && v.lang && v.lang.toLowerCase().replace('_', '-').startsWith(langPrefix);
    msg.lang = targetLang;

    let selectedVoice =
        voices.find(v => matchLang(v) && v.name.includes('Pattara'))                                         ||
        voices.find(v => matchLang(v) && v.name.includes('Premwadee'))                                       ||
        voices.find(v => matchLang(v) && v.name.includes('Niwat'))                                           ||
        voices.find(v => matchLang(v) && (v.name.includes('Neural') || v.name.includes('Natural')))          ||
        voices.find(v => matchLang(v));

    if (selectedVoice) msg.voice = selectedVoice;

    msg.rate   = 1.1;
    msg.pitch  = 1.0;
    msg.volume = 1.0;

    window._currentUtterance = msg;

    msg.onstart = () => {
        if (myGenId === window.speechGenerationId) updateLottie('talking');
    };

    msg.onend = () => {
        window._currentUtterance = null;
        finishSpeak();
        if (myGenId !== window.speechGenerationId) return;

        if (window.audioEndTimer) clearTimeout(window.audioEndTimer);
        window.audioEndTimer = setTimeout(() => {
            if (myGenId !== window.speechGenerationId) return;
            if (window.isBusy || window.isAudioPlaying || window.isQueueOpen) return;

            if (isGreeting) {
                window.allowWakeWord = true;
                startWakeWord();
            } else {
                if (!window.isListening && window.hasGreeted && !isAtHome) {
                    toggleListening();
                    if (window.micTimer) clearTimeout(window.micTimer);
                    window.micTimer = setTimeout(() => {
                        if (window.isListening && !window.isBusy && !window.isAudioPlaying && !window.isQueueOpen) {
                            forceStopAllMic();
                            window.allowWakeWord = true;
                            startWakeWord();
                        }
                    }, 6000);
                }
            }
        }, 1000);
    };

    msg.onerror = () => {
        window._currentUtterance = null;
        finishSpeak();
    };

    try {
        window.speechSynthesis.speak(msg);
    } catch (e) {
        window._currentUtterance = null;
        finishSpeak();
    }
}

function stopAllSpeech() {
    window.speechGenerationId = (window.speechGenerationId || 0) + 1;
    clearLiffNativeStartTimer();
    window._currentUtterance = null;

    if (window.audioEndTimer) {
        clearTimeout(window.audioEndTimer);
        window.audioEndTimer = null;
    }
    if (speechSafetyTimeout) {
        clearTimeout(speechSafetyTimeout);
        speechSafetyTimeout = null;
    }

    safeCancelSpeechInternal();

    if (typeof responsiveVoice !== 'undefined') {
        try {
            if (typeof responsiveVoice.isPlaying !== 'function' || responsiveVoice.isPlaying()) {
                responsiveVoice.cancel();
            }
        } catch (e) {}
    }

    if (window.currentAudio) {
        try {
            window.currentAudio.onplay = null;
            window.currentAudio.onended = null;
            window.currentAudio.onerror = null;
            window.currentAudio.pause();
            window.currentAudio.currentTime = 0;
            window.currentAudio.src = "";
        } catch (e) {}
        window.currentAudio = null;
    }

    document.querySelectorAll('audio').forEach(a => {
        try { a.pause(); a.currentTime = 0; } catch (e) {}
    });

    window.isBusy = false;
    window.isAudioPlaying = false;
    window.isManualAborted = false;
    updateLottie('idle');
}

// --- Render UI ---

function renderFAQButtons() {
    const container = document.getElementById('faq-container');
    if (!container || !window.localDatabase || !window.localDatabase["FAQ"]) return;
    container.innerHTML = "";
    window.localDatabase["FAQ"].slice(1).forEach((row) => {
        const qText = (window.currentLang === 'th') ? row[0] : row[1];
        if (qText) {
            const btn = document.createElement('button');
            btn.className = 'faq-btn';
            btn.innerText = qText;
            btn.onclick = () => {
                unlockMobileAudio();
                stopAllSpeech();
                window.isBusy = false;
                getResponse(qText);
            };
            container.appendChild(btn);
        }
    });
}

function renderOptionButtons(options) {
    const container = document.getElementById('faq-container');
    if (!container) return;
    container.innerHTML = "";
    options.forEach(opt => {
        const btn = document.createElement('button');
        btn.className = 'faq-btn';
        if (opt.borderColor) {
            btn.style.borderLeft = `10px solid ${opt.borderColor}`;
            btn.style.borderTop = "1px solid #ddd";
            btn.style.borderRight = "1px solid #ddd";
            btn.style.borderBottom = "1px solid #ddd";
            btn.style.textAlign = "left";
            btn.style.paddingLeft = "15px";
        } else {
            btn.style.border = "2px solid #6c5ce7";
        }
        btn.innerText = (window.currentLang === 'th' ? opt.th : opt.en);
        btn.onclick = () => {
            unlockMobileAudio();
            stopAllSpeech();
            window.isBusy = false;
            if (opt.action) opt.action();
            else if (opt.s_th) getResponse(window.currentLang === 'th' ? opt.s_th : opt.s_en);
        };
        container.appendChild(btn);
    });
}

function calculateSimilarity(s1, s2) {
    let longer = s1.length < s2.length ? s2 : s1;
    let shorter = s1.length < s2.length ? s1 : s2;
    if (longer.length === 0) return 1.0;
    return (longer.length - editDistance(longer, shorter)) / longer.length;
}

function editDistance(s1, s2) {
    let costs = [];
    for (let i = 0; i <= s1.length; i++) {
        let lastValue = i;
        for (let j = 0; j <= s2.length; j++) {
            if (i === 0) costs[j] = j;
            else if (j > 0) {
                let newVal = costs[j - 1];
                if (s1.charAt(i - 1) !== s2.charAt(j - 1)) newVal = Math.min(Math.min(newVal, lastValue), costs[j]) + 1;
                costs[j - 1] = lastValue;
                lastValue = newVal;
            }
        }
        if (i > 0) costs[s2.length] = lastValue;
    }
    return costs[s2.length];
}

function updateLottie(state) {
    const player = document.getElementById('lottie-canvas');
    if (!player || typeof player.load !== 'function') return;
    const assets = {
        'idle': 'https://lottie.host/568e8594-a319-4491-bf10-a0f5c012fc76/6S3urqybG5.json',
        'thinking': 'https://lottie.host/e742c203-f211-4521-a5aa-96cd5248d4b8/CKCd2cqmGj.json',
        'talking': 'https://lottie.host/79a24a65-7d74-4ff7-8ac5-bb3eeaa49073/4BES9eWBuE.json'
    };
    try { player.load(assets[state]); } catch (e) {}
}

function displayResponse(text) {
    const responseEl = document.getElementById('response-text');
    if (responseEl) responseEl.innerHTML = text.replace(/\n/g, '<br>');
}

// --- โหลด Database ---

async function initDatabase() {
    const progBar = document.getElementById('splash-progress-bar');
    const statusTxt = document.getElementById('splash-status-text');

    if (isLiffMode()) {
        initSpeechRecognition();
        const cachedDb = loadDatabaseFromCache();

        if (cachedDb) {
            window.localDatabase = cachedDb;
            completeLoading();
        } else {
            if (progBar) progBar.style.width = '55%';
            if (statusTxt) statusTxt.innerText = 'กำลังโหลดข้อมูลบริการ...';
        }

        try {
            const res = await fetch(`${GAS_URL}?t=${Date.now()}`, { cache: 'no-store' });
            const json = await res.json();
            if (json.database) {
                window.localDatabase = json.database;
                saveDatabaseToCache(json.database);
                dbRetryCount = 0;
                if (!cachedDb) {
                    completeLoading();
                } else {
                    renderFAQButtons();
                    if (typeof applyFestivalThemeFromSheet === 'function') applyFestivalThemeFromSheet();
                }
            } else {
                throw new Error("No database in response");
            }
        } catch (e) {
            if (!cachedDb) {
                dbRetryCount++;
                if (dbRetryCount < DB_MAX_RETRIES) {
                    setTimeout(initDatabase, 2000);
                } else {
                    completeLoading();
                    displayResponse(window.currentLang === 'th'
                        ? "⚠️ โหลดข้อมูลไม่สำเร็จ กรุณาปิดแล้วเปิดใหม่อีกครั้งครับ"
                        : "⚠️ Failed to load data. Please reopen.");
                }
            }
        }
        return;
    }

    let currentWidth = 0;

    if (dbRetryCount >= DB_MAX_RETRIES) {
        if (statusTxt) statusTxt.innerText = '⚠️ โหลดข้อมูลไม่สำเร็จ กรุณารีเฟรชหน้าเว็บ';
        if (progBar) { progBar.style.width = '100%'; progBar.style.background = '#e74c3c'; }
        return;
    }

    dbRetryCount++;

    const progressInterval = setInterval(() => {
        if (currentWidth < 90) {
            currentWidth += Math.random() * 3;
            if (progBar) progBar.style.width = currentWidth + '%';
        }
    }, 200);

    try {
        const res = await fetch(`${GAS_URL}?t=${Date.now()}`, { cache: 'no-store' });
        const json = await res.json();
        if (json.database) {
            window.localDatabase = json.database;
            saveDatabaseToCache(json.database);
            dbRetryCount = 0;
            clearInterval(progressInterval);
            if (progBar) progBar.style.width = '100%';
            setTimeout(completeLoading, 600);
        } else {
            throw new Error("No database in response");
        }
    } catch (e) {
        clearInterval(progressInterval);
        if (statusTxt) statusTxt.innerText = `⚠️ กำลังลองใหม่... (${dbRetryCount}/${DB_MAX_RETRIES})`;
        setTimeout(initDatabase, 3000);
    }
}

async function initCamera() {
    if (isLiffMode()) return;
    try {
        video = document.getElementById('video');
        const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user", width: 640, height: 480 } });
        if (video) {
            video.srcObject = stream;
            video.onloadedmetadata = () => { video.play(); loadFaceModels(); };
        }
    } catch (err) { console.error("❌ Camera Error"); }
}

document.addEventListener('visibilitychange', () => {
    if (document.hidden) { stopAllSpeech(); forceStopAllMic(); }
});

window.addEventListener('beforeunload', () => { stopAllSpeech(); forceStopAllMic(); });

document.addEventListener('DOMContentLoaded', initDatabase);

if (typeof speechSynthesis !== 'undefined' && typeof speechSynthesis.addEventListener === 'function') {
    speechSynthesis.addEventListener('voiceschanged', () => {
        const voices = speechSynthesis.getVoices();
        console.log(`%c[System] 🎤 TTS Voices Loaded: ${voices.length} voices available.`, "color: #fdcb6e; font-weight: bold;");
    });
}

// --- Feedback (ส่งพร้อมข้อมูลหัวข้อที่ตอบไปให้ระบบเรียนรู้จากคะแนนโหวต 3 ครั้ง) ---

function renderFeedbackButtons() {
    const container = document.getElementById('feedback-container');
    if (!container) return;
    const isTh = window.currentLang === 'th';
    container.innerHTML = `
        <button class="feedback-btn btn-correct" onclick="submitFeedback('CORRECT')">${isTh ? '✅ ถูกต้อง' : '✅ Helpful'}</button>
        <button class="feedback-btn btn-incorrect" onclick="submitFeedback('INCORRECT')">${isTh ? '❌ ไม่ถูกต้อง' : '❌ Not Helpful'}</button>
    `;
}

async function submitFeedback(result) {
    const isTh = window.currentLang === 'th';
    const meta = window._lastMatchMeta || {};
    const params = new URLSearchParams({
        action: 'feedback',
        query: lastAskedQuestion || '',
        result: result,
        sheet: meta.sheetName || '',
        label: meta.label || '',
        specific: meta.hasTopicEntity ? '1' : '0',
        followup: meta.isFollowUp ? '1' : '0'
    });
    const urlToCheck = `${GAS_URL}?${params.toString()}`;
    const container = document.getElementById('feedback-container');
    container.innerHTML = isTh ? "กำลังบันทึกผล..." : "Sending...";

    if (result === 'INCORRECT') {
        window._smartContext = null;
    }

    try {
        await fetch(urlToCheck, { mode: 'no-cors' });
        if (result === 'INCORRECT') {
            container.innerHTML = isTh
                ? `<span style="font-size:13px; color:#636e72;">ขอบคุณครับ ระบบบันทึกเพื่อปรับปรุงคำตอบแล้ว • <a href="https://line.me/R/ti/p/@189yafju" target="_blank" style="color:#06C755; font-weight:800; text-decoration:none;">💬 สอบถามเจ้าหน้าที่</a></span>`
                : `<span style="font-size:13px; color:#636e72;">Thank you! Recorded for improvement.</span>`;
        } else {
            container.innerHTML = isTh ? "ขอบคุณที่ให้คำแนะนำครับ!" : "Thank you for your feedback!";
        }
    } catch (e) {
        console.error("ส่งพลาด:", e);
    }
}

// ==========================================
// 🎟️ ฟังก์ชันควบคุม Popup ระบบคิวงานตรวจสภาพรถ (เฉพาะฝั่งตู้คีออสก์)
// ==========================================
function openQueueModal() {
    const modal = document.getElementById('queueModal');
    if (modal) {
        isAtHome = false;
        window.hasGreeted = true;
        if (personInFrameTime === null) personInFrameTime = Date.now();
        window.isQueueOpen = true;

        if (window.queueAudioDelayTimer) clearTimeout(window.queueAudioDelayTimer);
        stopAllSpeech();
        if (typeof forceStopAllMic === 'function') forceStopAllMic();

        const vipAudio = document.getElementById('vipGreetingSound');
        if (vipAudio) { vipAudio.pause(); vipAudio.currentTime = 0; }

        window.isBusy = true;
        modal.style.display = 'flex';
        updateInteractionTime();

        const msg = window.currentLang === 'th' ? "กรุณากดคิวเลือกประเภทงานบริการ หรือสแกนคิวอาร์โค้ดเพื่อรับแจ้งคิวออนไลน์ได้เลยครับ" : "Please select a service to get your queue ticket.";

        window.queueAudioDelayTimer = setTimeout(() => {
            if (!window.isQueueOpen) return;
            if (window.currentLang === 'th') {
                playAudioLink("https://dlt-transport.github.io/sound/กรุณากดคิวเลือกประเภทงานบริการ_หรือสแกนคิวอาร์โค้ดเพื่อรับแจ้งคิวออนไลน์ได้เลยครับ.wav", () => {
                    window.isBusy = false;
                });
            } else if (typeof speak === 'function') {
                speak(msg, () => { window.isBusy = false; });
            }
        }, 120);
    }
}

function closeQueueModal() {
    const modal = document.getElementById('queueModal');
    if (modal) {
        modal.style.display = 'none';
        if (window.queueAudioDelayTimer) clearTimeout(window.queueAudioDelayTimer);
        stopAllSpeech();

        window.isQueueOpen = false;
        isAtHome = false;
        window.hasGreeted = true;
        if (personInFrameTime === null) personInFrameTime = Date.now();
        window.isBusy = true;
        updateInteractionTime();

        const msg = window.currentLang === 'th' ? "มีอะไรให้น้องนำทางช่วยเหลือเพิ่มเติมไหมครับ" : "Is there anything else I can help you with?";
        displayResponse(msg);

        window.queueAudioDelayTimer = setTimeout(() => {
            if (window.isQueueOpen) return;
            if (window.currentLang === 'th') {
                playAudioLink("https://dlt-transport.github.io/sound/มีอะไรให้ช่วยไหมครับ.wav", () => {
                    window.isBusy = false;
                    window.allowWakeWord = true;
                    if (typeof startWakeWord === 'function') startWakeWord();
                });
            } else if (typeof speak === 'function') {
                speak(msg, () => {
                    window.isBusy = false;
                    window.allowWakeWord = true;
                    if (typeof startWakeWord === 'function') startWakeWord();
                });
            }
        }, 120);
    }
}

// ==========================================
// 🌐 แปลข้อความการ์ดบริการและการ์ดคัดกรองฝั่งตู้คีออสก์อัตโนมัติตามโหมด TH / EN
// ==========================================
const KIOSK_UI_TH_TO_EN = {
    'ระบบบริการสะดวก': 'Quick Service',
    'พิมพ์สำเนาบัตรประชาชน': 'Print ID Card Copy',
    'รับบัตรคิวงานตรวจสภาพรถ': 'Vehicle Inspection Queue',
    'กรอกแบบฟอร์มคำขออัตโนมัติ': 'Auto-Fill Application Form',
    'ระบบคัดกรองเอกสารต่อใบขับขี่:': 'License Renewal Document Checker:',
    'ระบบคัดกรองเอกสารต่อใบขับขี่': 'License Renewal Document Checker',
    'ใบขับขี่': "Driver's License",
    'รถยนต์': 'Car',
    'มอเตอร์ไซค์': 'Motorcycle',
    'รถจักรยานยนต์': 'Motorcycle',
    'รถบรรทุก': 'Truck',
    'วันคริสมาสต์': 'Christmas',
    'วันลอยกระทง': 'Loy Krathong'
};

const _kioskOrigTextMap = new WeakMap();
let _lastSyncedUiLang = 'th';

function syncKioskCardsLanguage(force = false) {
    const lang = window.currentLang || 'th';
    if (!force && lang === _lastSyncedUiLang) return;
    _lastSyncedUiLang = lang;

    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, null);
    let node;
    while ((node = walker.nextNode())) {
        const parent = node.parentElement;
        if (!parent) continue;
        if (parent.closest('#response-text, #faq-container, #feedback-container, script, style, input, textarea')) continue;

        if (lang === 'en') {
            const raw = node.nodeValue || '';
            const trimmed = raw.trim();
            if (KIOSK_UI_TH_TO_EN[trimmed]) {
                if (!_kioskOrigTextMap.has(node)) _kioskOrigTextMap.set(node, raw);
                node.nodeValue = raw.replace(trimmed, KIOSK_UI_TH_TO_EN[trimmed]);
            }
        } else {
            if (_kioskOrigTextMap.has(node)) {
                node.nodeValue = _kioskOrigTextMap.get(node);
            }
        }
    }
}

document.addEventListener('click', () => {
    setTimeout(() => syncKioskCardsLanguage(false), 30);
}, true);

// ==========================================
// 🔆 บังคับไม่ให้หน้าจอดับ (Screen Wake Lock API)
// ==========================================
let screenWakeLock = null;

async function enableScreenWakeLock() {
    if (!('wakeLock' in navigator) || document.hidden || screenWakeLock !== null) return;

    try {
        screenWakeLock = await navigator.wakeLock.request('screen');
        console.log('🔆 [WakeLock] เปิดระบบกันหน้าจอดับแล้ว');

        screenWakeLock.addEventListener('release', () => {
            screenWakeLock = null;
            console.log('🌙 [WakeLock] คืนสิทธิ์หน้าจอแล้ว');
        });
    } catch (err) {
        console.warn('⚠️ [WakeLock] รอการแตะหน้าจอเพื่อเปิดใช้งาน:', err.name);
    }
}

document.addEventListener('DOMContentLoaded', enableScreenWakeLock);

['click', 'touchstart'].forEach(evt => {
    document.addEventListener(evt, () => {
        if (screenWakeLock === null) enableScreenWakeLock();
    }, { passive: true });
});

document.addEventListener('visibilitychange', () => {
    if (!document.hidden) {
        enableScreenWakeLock();
    }
});
