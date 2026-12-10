/**
 * i18n.js — Multi-language support (English / Tamil / Hindi)
 * --------------------------------------------------------------
 * Elements tagged with data-i18n="key" get their text replaced.
 * Elements tagged with data-i18n-placeholder="key" get their placeholder replaced.
 * Language choice is remembered in localStorage across visits.
 */

const TRANSLATIONS = {
  en: {
    passengerView: "Passenger View",
    driverView: "Driver View",
    adminView: "Admin Dashboard",
    busesLive: "Buses Live",
    routes: "Routes",
    avgSpeed: "Avg km/h",
    searchStop: "Search for your stop...",
    allRoutes: "All Routes",
    liveBuses: "Live Buses",
    noBusesOnline: "No buses are online right now. Please check back in a few minutes.",
    backHome: "Back to home",
    login: "Log In",
    register: "Register",
    username: "Username",
    password: "Password",
    fullName: "Full Name",
    loginBtn: "Log In",
    registerBtn: "Create Account",
    logout: "Log Out",
    tripSetup: "Trip Setup",
    busId: "Bus ID",
    route: "Route",
    currentOccupancy: "Current Occupancy",
    startSharing: "Start Sharing Location",
    stopTrip: "Stop Trip",
    autoDetect: "Auto-detect trip start/stop",
    tripTime: "Trip Time",
    distance: "Distance",
    speed: "Speed",
    scheduleTitle: "Scheduled Departure Times",
    noLiveBusSchedule: "No live bus on this route right now — here's the timetable:",
    welcomeHero: "Know exactly when your bus arrives",
    welcomeSub: "Live GPS tracking for rural bus routes — built for passengers and drivers, no app install required.",
    passengerCardDesc: "Track buses live on the map, see ETAs to your stop",
    driverCardDesc: "Share your live location with waiting passengers",
    adminCardDesc: "System overview for the transport authority",
    landingTagline: "Live rural transit tracking"
  },
  ta: {
    passengerView: "பயணி பார்வை",
    driverView: "ஓட்டுநர் பார்வை",
    adminView: "நிர்வாக டாஷ்போர்டு",
    busesLive: "இயங்கும் பேருந்துகள்",
    routes: "வழித்தடங்கள்",
    avgSpeed: "சராசரி வேகம்",
    searchStop: "உங்கள் நிறுத்தத்தைத் தேடுங்கள்...",
    allRoutes: "அனைத்து வழித்தடங்கள்",
    liveBuses: "நேரடி பேருந்துகள்",
    noBusesOnline: "இப்போது எந்தப் பேருந்தும் இயங்கவில்லை. சிறிது நேரத்தில் மீண்டும் பாருங்கள்.",
    backHome: "முகப்புக்குத் திரும்பு",
    login: "உள்நுழைய",
    register: "பதிவு செய்யவும்",
    username: "பயனர்பெயர்",
    password: "கடவுச்சொல்",
    fullName: "முழுப் பெயர்",
    loginBtn: "உள்நுழைய",
    registerBtn: "கணக்கை உருவாக்கு",
    logout: "வெளியேறு",
    tripSetup: "பயண அமைப்பு",
    busId: "பேருந்து எண்",
    route: "வழித்தடம்",
    currentOccupancy: "தற்போதைய நெரிசல்",
    startSharing: "இருப்பிடத்தைப் பகிரத் தொடங்கு",
    stopTrip: "பயணத்தை நிறுத்து",
    autoDetect: "தானியங்கு தொடக்கம்/நிறுத்தம்",
    tripTime: "பயண நேரம்",
    distance: "தூரம்",
    speed: "வேகம்",
    scheduleTitle: "வேளாநேர அட்டவணை",
    noLiveBusSchedule: "இந்த வழித்தடத்தில் தற்போது நேரடி பேருந்து இல்லை — நேர அட்டவணை:",
    welcomeHero: "உங்கள் பேருந்து எப்போது வரும் என்று சரியாக அறியுங்கள்",
    welcomeSub: "கிராமப்புற பேருந்து வழித்தடங்களுக்கான நேரடி GPS கண்காணிப்பு.",
    passengerCardDesc: "வரைபடத்தில் நேரடியாக பேருந்துகளைக் கண்காணிக்கவும்",
    driverCardDesc: "காத்திருக்கும் பயணிகளுடன் உங்கள் இருப்பிடத்தைப் பகிரவும்",
    adminCardDesc: "போக்குவரத்து ஆணையத்திற்கான கண்ணோட்டம்",
    landingTagline: "நேரடி கிராமப்புற போக்குவரத்து கண்காணிப்பு"
  },
  hi: {
    passengerView: "यात्री दृश्य",
    driverView: "ड्राइवर दृश्य",
    adminView: "एडमिन डैशबोर्ड",
    busesLive: "लाइव बसें",
    routes: "मार्ग",
    avgSpeed: "औसत गति",
    searchStop: "अपना स्टॉप खोजें...",
    allRoutes: "सभी मार्ग",
    liveBuses: "लाइव बसें",
    noBusesOnline: "अभी कोई बस ऑनलाइन नहीं है। कृपया कुछ मिनट बाद फिर देखें।",
    backHome: "होम पर वापस जाएं",
    login: "लॉग इन करें",
    register: "पंजीकरण करें",
    username: "उपयोगकर्ता नाम",
    password: "पासवर्ड",
    fullName: "पूरा नाम",
    loginBtn: "लॉग इन करें",
    registerBtn: "खाता बनाएं",
    logout: "लॉग आउट",
    tripSetup: "यात्रा सेटअप",
    busId: "बस आईडी",
    route: "मार्ग",
    currentOccupancy: "वर्तमान भीड़",
    startSharing: "लोकेशन साझा करना शुरू करें",
    stopTrip: "यात्रा रोकें",
    autoDetect: "स्वचालित शुरुआत/रोक पहचान",
    tripTime: "यात्रा समय",
    distance: "दूरी",
    speed: "गति",
    scheduleTitle: "निर्धारित प्रस्थान समय",
    noLiveBusSchedule: "इस मार्ग पर अभी कोई लाइव बस नहीं है — यह रहा समय सारणी:",
    welcomeHero: "जानिए आपकी बस कब आएगी",
    welcomeSub: "ग्रामीण बस मार्गों के लिए लाइव जीपीएस ट्रैकिंग।",
    passengerCardDesc: "मानचित्र पर लाइव बसों को ट्रैक करें",
    driverCardDesc: "प्रतीक्षा कर रहे यात्रियों के साथ अपना स्थान साझा करें",
    adminCardDesc: "परिवहन प्राधिकरण के लिए सिस्टम अवलोकन",
    landingTagline: "लाइव ग्रामीण परिवहन ट्रैकिंग"
  }
};

function applyLanguage(lang) {
  const dict = TRANSLATIONS[lang] || TRANSLATIONS.en;
  document.documentElement.setAttribute("lang", TRANSLATIONS[lang] ? lang : "en");
  document.querySelectorAll("[data-i18n]").forEach((el) => {
    const key = el.getAttribute("data-i18n");
    if (dict[key]) el.textContent = dict[key];
  });
  document.querySelectorAll("[data-i18n-placeholder]").forEach((el) => {
    const key = el.getAttribute("data-i18n-placeholder");
    if (dict[key]) el.placeholder = dict[key];
  });
}

function t(key) {
  const lang = localStorage.getItem("bus-tracker-lang") || "en";
  const dict = TRANSLATIONS[lang] || TRANSLATIONS.en;
  return dict[key] || TRANSLATIONS.en[key] || key;
}

document.addEventListener("DOMContentLoaded", () => {
  const savedLang = localStorage.getItem("bus-tracker-lang") || "en";
  applyLanguage(savedLang);

  const select = document.getElementById("langSelect");
  if (select) {
    select.value = savedLang;
    select.addEventListener("change", (e) => {
      localStorage.setItem("bus-tracker-lang", e.target.value);
      applyLanguage(e.target.value);
    });
  }
});
