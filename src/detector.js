/* Tahadhari scam detector — rule-based, runs fully offline.
 * Works in the browser (window.Tahadhari) and Node (module.exports). */
(function (root) {
  'use strict';

  // Each rule: id, weight (0-40), patterns (RegExp, tested on normalized text), sw/en explanation.
  var RULES = [
    { id: 'send_money', w: 30,
      p: [/tuma (pesa|hela|kiasi|tsh|sh)/, /nitumie (pesa|hela|kiasi)/, /tuma kwa (namba|nambari) hii/, /send (money|cash) to/, /lipa (kwanza|ada)/],
      sw: 'Anakuomba utume pesa.', en: 'Asks you to send money.' },
    { id: 'wrong_send', w: 35,
      p: [/nimekosea kutuma/, /(pesa|hela) (yangu )?nimeituma kimakosa/, /nimetuma kimakosa/, /naomba (unirudishie|urudishe)/, /sent (it )?by mistake/, /wrong (number|transfer)/],
      sw: '"Nimekosea kutuma" — mbinu maarufu ya utapeli. Kagua salio lako kwenye menyu ya mtandao wako, si kwa SMS.',
      en: '"I sent it by mistake" — a classic scam. Check your balance via your network menu, not the SMS.' },
    { id: 'pin_otp', w: 45,
      p: [/\bpin\b/, /namba ya siri/, /neno la siri/, /\botp\b/, /verification code/, /msimbo wa (uthibitisho|siri)/, /password/],
      sw: 'Anauliza PIN/namba ya siri/OTP. Hakuna kampuni halali itakuomba hii.',
      en: 'Asks for a PIN/password/OTP. No legitimate company will ask for this.' },
    { id: 'prize', w: 25,
      p: [/umeshinda/, /hongera.{0,40}(zawadi|shinda|bahati)/, /you (have )?won/, /zawadi ya/, /bahati nasibu/, /promosheni/, /congratulations/],
      sw: 'Anadai umeshinda zawadi/bahati nasibu ambayo hukushiriki.',
      en: 'Claims you won a prize or lottery you did not enter.' },
    { id: 'fee_first', w: 25,
      p: [/ada ya (usajili|maombi|usindikaji|kutoa)/, /gharama za (usajili|kutoa|usafirishaji)/, /processing fee/, /registration fee/, /lipia (kwanza|usajili)/, /kodi ya zawadi/],
      sw: 'Anadai ulipe ada kwanza ili upate zawadi/kazi/mkopo.',
      en: 'Asks for an upfront fee to receive a prize, job or loan.' },
    { id: 'job', w: 15,
      p: [/nafasi (za|ya) kazi/, /ajira (za|ya) haraka/, /kazi ya (nyumbani|mtandaoni)/, /mshahara (wa|ni) (tsh|sh)?\s?\d/, /work from home/, /job offer/, /like na (kushare|share)/],
      sw: 'Tangazo la kazi lisilo rasmi — kazi za kweli hazitozi ada.',
      en: 'Informal job offer — real employers do not charge fees.' },
    { id: 'loan', w: 15,
      p: [/mkopo (wa|bila|haraka)/, /mikopo (ya|bila)/, /bila dhamana/, /loan (without|approved)/, /instant loan/],
      sw: 'Ofa ya mkopo wa haraka bila dhamana.', en: 'Instant loan with no collateral.' },
    { id: 'urgency', w: 10,
      p: [/haraka/, /sasa hivi/, /leo tu/, /ndani ya (saa|dakika)/, /mwisho (leo|wa leo)/, /urgent/, /immediately/, /within \d+ (hours|minutes)/, /kabla ya (saa|muda)/],
      sw: 'Anakuharakisha ili usipate muda wa kufikiri.', en: 'Pressures you to act fast.' },
    { id: 'threat', w: 15,
      p: [/(akaunti|laini|line) (yako )?(itafungwa|imefungwa|itasitishwa)/, /account (will be )?(blocked|suspended|closed)/, /utakamatwa/, /utashtakiwa/],
      sw: 'Anatishia kufunga akaunti/laini yako au kukushtaki.', en: 'Threatens to block your account/SIM or arrest you.' },
    { id: 'impersonate', w: 15,
      p: [/(mimi ni|ni mimi) (mama|baba|kaka|dada|mjomba|shangazi|bosi)/, /nimepoteza simu/, /namba yangu mpya/, /hii ni namba (yangu )?mpya/, /new number/, /(wakala|afisa) wa (m-?pesa|tigo|airtel|halo|benki|tra|tcra|nida)/, /customer care/, /huduma kwa wateja/],
      sw: 'Anajifanya ndugu, rafiki, au afisa wa kampuni/serikali.',
      en: 'Pretends to be a relative, friend or company/government officer.' },
    { id: 'link', w: 15,
      p: [/bit\.ly|tinyurl|t\.co\/|shorturl|cutt\.ly|rb\.gy|is\.gd/, /https?:\/\/[^\s]*\.(xyz|top|click|link|online|site|info|buzz)\b/, /bonyeza (link|kiungo)/, /click (the|this) link/],
      sw: 'Kuna link iliyofupishwa au ya tovuti isiyo rasmi.', en: 'Contains a shortened or suspicious link.' },
    { id: 'whatsapp_hijack', w: 50,
      p: [/nitumie (code|msimbo|namba) (iliyokuja|uliyotumiwa)/, /code ya (whatsapp|whats app)/, /6[- ]?digit/, /namba sita/],
      sw: 'Anaomba code ya WhatsApp — atachukua akaunti yako.', en: 'Asks for your WhatsApp code — this hijacks your account.' },
    { id: 'investment', w: 20,
      p: [/faida (ya )?(asilimia|%|mara)/, /double (your )?money/, /zidisha pesa/, /uwekezaji (wa|bila)/, /forex|crypto|bitcoin/, /pata (tsh|sh)?\s?\d[\d,.]*\s?(kwa siku|kila siku)/],
      sw: 'Ahadi ya faida kubwa ya uhakika — dalili ya upatu.', en: 'Promises guaranteed high returns — a Ponzi sign.' },
    { id: 'fake_confirm', w: 20,
      p: [/imethibitishwa.{0,60}umepokea/, /confirmed.{0,60}(you have )?received/, /umepokea (tsh|sh)/],
      sw: 'Inaonekana kama ujumbe wa muamala. Ujumbe halisi wa M-Pesa/Tigo Pesa/Airtel Money hutoka kwa jina la mtandao, si namba ya simu ya kawaida.',
      en: 'Looks like a transaction receipt. Real receipts come from the network sender ID, not a normal phone number.' }
  ];

  var PHONE_RE = /(?:\+?255|\b0)\s?([67]\d{2})\s?(\d{3})\s?(\d{3})\b/g;

  function normalize(text) {
    return String(text || '').toLowerCase()
      .replace(/[‘’]/g, "'").replace(/[“”]/g, '"')
      .replace(/\s+/g, ' ').trim();
  }

  function normalizePhone(raw) {
    var d = String(raw || '').replace(/\D/g, '');
    if (d.indexOf('255') === 0) d = d.slice(3);
    if (d.charAt(0) === '0') d = d.slice(1);
    return d.length === 9 && /^[67]/.test(d) ? '0' + d : null;
  }

  function extractPhones(text) {
    var out = [], m, seen = {};
    PHONE_RE.lastIndex = 0;
    while ((m = PHONE_RE.exec(String(text || ''))) !== null) {
      var n = normalizePhone(m[0]);
      if (n && !seen[n]) { seen[n] = 1; out.push(n); }
    }
    return out;
  }

  /* reported: optional map {phone: count} of locally reported numbers */
  function analyze(text, reported) {
    var t = normalize(text);
    var hits = [], score = 0;
    RULES.forEach(function (r) {
      for (var i = 0; i < r.p.length; i++) {
        if (r.p[i].test(t)) { hits.push({ id: r.id, sw: r.sw, en: r.en }); score += r.w; break; }
      }
    });
    var phones = extractPhones(text);
    var flagged = phones.filter(function (p) { return reported && reported[p]; });
    if (flagged.length) {
      score += 40;
      hits.push({ id: 'reported_number', sw: 'Namba ' + flagged.join(', ') + ' imeripotiwa kama tapeli.',
        en: 'Number ' + flagged.join(', ') + ' has been reported as a scammer.' });
    }
    // Combination bonus: money request + any pressure/lure signal is the core scam shape.
    var ids = hits.map(function (h) { return h.id; });
    var money = ids.indexOf('send_money') > -1 || ids.indexOf('fee_first') > -1 || ids.indexOf('wrong_send') > -1;
    if (money && hits.length >= 2) score += 10;
    score = Math.min(100, score);
    var level = score >= 50 ? 'high' : score >= 20 ? 'medium' : 'low';
    return { score: score, level: level, reasons: hits, phones: phones, empty: t.length === 0 };
  }

  var api = { analyze: analyze, extractPhones: extractPhones, normalizePhone: normalizePhone, RULES: RULES };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Tahadhari = api;
})(typeof self !== 'undefined' ? self : this);
