(function () {
  'use strict';
  var T = window.Tahadhari, $ = function (id) { return document.getElementById(id); };
  var KEY = 'tahadhari.reports', LKEY = 'tahadhari.lang';
  var lang = localStorage.getItem(LKEY) || 'sw';

  var S = {
    sw: { tab_check:'Kagua ujumbe', tab_numbers:'Namba', tab_learn:'Jifunze',
      paste_label:'Bandika ujumbe uliotumiwa (WhatsApp, SMS, Facebook, Instagram):',
      paste_ph:'Mfano: Nimekosea kutuma pesa, naomba unirudishie...', analyze:'Kagua', paste_btn:'Bandika', clear:'Futa',
      num_label:'Kagua au ripoti namba ya simu:', num_check:'Kagua namba', num_report:'Ripoti kama tapeli',
      official_title:'Ripoti rasmi', official_body:'Tuma namba ya tapeli kwa SMS kwenda <b>15040</b> (TCRA) ili ifungiwe. Ripoti hapa inabaki kwenye simu yako tu.',
      sms_btn:'Tuma kwa 15040', my_reports:'Namba nilizoripoti', footer:'Inafanya kazi bila intaneti. Hakuna ujumbe unaotumwa popote.',
      high:'HATARI KUBWA — Huu ni utapeli', medium:'TAHADHARI — Dalili za utapeli', low:'Hakuna dalili kubwa zilizoonekana',
      low_note:'Hii haimaanishi ni salama 100%. Usitume pesa wala PIN kwa mtu usiyemjua.',
      why:'Sababu:', do:'Fanya hivi:', empty:'Bandika ujumbe kwanza.',
      do_high:['Usitume pesa wala PIN/code yoyote.','Usipige namba iliyo kwenye ujumbe.','Ripoti namba kwa 15040.','Waonye ndugu na marafiki.'],
      share:'Waonye kwenye WhatsApp', report_these:'Ripoti namba: ',
      bad_num:'Namba si sahihi. Tumia mfano 0754123456.', num_reported:'⚠️ Umeripoti namba hii mara ', num_clean:'Hujairipoti namba hii. Ikiwa una shaka, usitume pesa.',
      reported_ok:'Imeripotiwa. Sasa itume pia kwa 15040.', remove:'Ondoa', none:'Bado hujaripoti namba yoyote.',
      share_text:'⚠️ TAHADHARI YA UTAPELI ⚠️\nNimepokea ujumbe huu. Usitume pesa wala PIN:\n\n' },
    en: { tab_check:'Check message', tab_numbers:'Numbers', tab_learn:'Learn',
      paste_label:'Paste the message you received (WhatsApp, SMS, Facebook, Instagram):',
      paste_ph:'e.g. I sent money to you by mistake, please send it back...', analyze:'Check', paste_btn:'Paste', clear:'Clear',
      num_label:'Check or report a phone number:', num_check:'Check number', num_report:'Report as scammer',
      official_title:'Official reporting', official_body:'SMS the scammer\'s number to <b>15040</b> (TCRA) to get it blocked. Reports here stay on your phone only.',
      sms_btn:'Send to 15040', my_reports:'Numbers I reported', footer:'Works offline. No message is sent anywhere.',
      high:'HIGH RISK — This is a scam', medium:'CAUTION — Signs of a scam', low:'No strong scam signs found',
      low_note:'This does not mean 100% safe. Never send money or PINs to strangers.',
      why:'Reasons:', do:'Do this:', empty:'Paste a message first.',
      do_high:['Do not send money or any PIN/code.','Do not call the number in the message.','Report the number to 15040.','Warn family and friends.'],
      share:'Warn others on WhatsApp', report_these:'Report number: ',
      bad_num:'Invalid number. Use e.g. 0754123456.', num_reported:'⚠️ You reported this number ', num_clean:'You have not reported this number. If in doubt, do not send money.',
      reported_ok:'Reported. Now also send it to 15040.', remove:'Remove', none:'You have not reported any numbers yet.',
      share_text:'⚠️ SCAM ALERT ⚠️\nI received this message. Do not send money or PINs:\n\n' }
  };

  var TIPS = {
    sw: [
      ['"Nimekosea kutuma pesa"','Tapeli anatuma SMS bandia ya muamala kisha anaomba urudishe. Kagua salio kupitia menyu rasmi ya mtandao wako (mf. *150*00# kwa M-Pesa). Ujumbe halisi hutoka kwa jina la kampuni (mf. M-PESA), si namba ya kawaida.'],
      ['Code ya WhatsApp','Ukipokea code ya tarakimu 6 usiyoiomba, USIMTUMIE mtu yeyote — hata rafiki. Washa "Two-step verification" kwenye Settings > Account.'],
      ['Kazi na mikopo ya mtandaoni','Kazi halali haikutozi ada ya maombi. Mikopo "bila dhamana, ndani ya dakika 5" mara nyingi ni utapeli au inaiba taarifa zako.'],
      ['Zawadi na promosheni','Huwezi kushinda shindano usilolishiriki. Kampuni halisi haikutozi "kodi ya zawadi" kabla ya kukupa.'],
      ['Ndugu mwenye "namba mpya"','Mpigie ndugu huyo kwenye namba yake ya zamani au muulize swali ambalo ni yeye tu anajua jibu.'],
      ['Upatu / uwekezaji','"Faida ya 100% ndani ya wiki" ni upatu. Wa kwanza hulipwa kwa pesa za wanaofuata hadi unapoanguka.']
    ],
    en: [
      ['"I sent money by mistake"','The scammer sends a fake transaction SMS then asks for a refund. Check your balance through your network\'s official menu. Real receipts come from a company sender ID (e.g. M-PESA), not a normal number.'],
      ['WhatsApp code','If you receive a 6-digit code you didn\'t request, NEVER send it to anyone — not even a friend. Turn on Two-step verification in Settings > Account.'],
      ['Online jobs and loans','Real employers don\'t charge application fees. "No collateral, approved in 5 minutes" loans are often scams or harvest your data.'],
      ['Prizes and promotions','You cannot win a contest you did not enter. Real companies do not charge a "prize tax" before paying out.'],
      ['Relative with a "new number"','Call them on their old number, or ask something only they would know.'],
      ['Ponzi / investments','"100% profit in a week" is a Ponzi scheme. Early members are paid with newcomers\' money until it collapses.']
    ]
  };

  function t(k) { return S[lang][k]; }
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return '&#' + c.charCodeAt(0) + ';'; }); }
  function reports() { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { return {}; } }
  function saveReports(r) { localStorage.setItem(KEY, JSON.stringify(r)); }

  function applyLang() {
    document.documentElement.lang = lang;
    $('lang').textContent = lang === 'sw' ? 'EN' : 'SW';
    document.querySelectorAll('[data-i18n]').forEach(function (el) { el.innerHTML = t(el.dataset.i18n); });
    document.querySelectorAll('[data-i18n-ph]').forEach(function (el) { el.placeholder = t(el.dataset.i18nPh); });
    $('tips').innerHTML = TIPS[lang].map(function (x) { return '<details><summary>' + esc(x[0]) + '</summary><p>' + esc(x[1]) + '</p></details>'; }).join('');
    renderReports();
    if (!$('result').hidden) runAnalyze();
  }

  function runAnalyze() {
    var text = $('msg').value, box = $('result');
    box.hidden = false;
    var r = T.analyze(text, reports());
    if (r.empty) { box.innerHTML = '<div class="card">' + t('empty') + '</div>'; return; }
    var color = { high: 'var(--r)', medium: 'var(--y)', low: 'var(--g)' }[r.level];
    var h = '<div class="card ' + r.level + '"><p class="verdict">' + t(r.level) + '</p>' +
      '<div class="meter"><i style="width:' + Math.max(r.score, 4) + '%;background:' + color + '"></i></div>';
    if (r.reasons.length) h += '<strong>' + t('why') + '</strong><ul>' + r.reasons.map(function (x) { return '<li>' + esc(x[lang]) + '</li>'; }).join('') + '</ul>';
    if (r.level === 'low') h += '<p>' + t('low_note') + '</p>';
    else h += '<strong>' + t('do') + '</strong><ul>' + t('do_high').map(function (x) { return '<li>' + x + '</li>'; }).join('') + '</ul>';
    h += '</div>';
    if (r.level !== 'low') {
      h += '<div class="row"><a class="btn primary" target="_blank" rel="noopener" href="https://wa.me/?text=' +
        encodeURIComponent(t('share_text') + text.slice(0, 500)) + '">' + t('share') + '</a></div>';
      r.phones.forEach(function (p) {
        h += '<div class="row"><button class="danger" data-report="' + p + '">' + t('report_these') + p + '</button></div>';
      });
    }
    box.innerHTML = h;
  }

  function report(num) {
    var r = reports(); r[num] = (r[num] || 0) + 1; saveReports(r); renderReports();
  }

  function renderReports() {
    var r = reports(), keys = Object.keys(r);
    $('reportList').innerHTML = keys.length ? keys.map(function (k) {
      return '<li><span>' + k + ' (' + r[k] + ')</span><button class="ghost" data-remove="' + k + '">' + t('remove') + '</button></li>';
    }).join('') : '<li>' + t('none') + '</li>';
  }

  function sms15040(num) {
    var sep = /iPhone|iPad/.test(navigator.userAgent) ? '&' : '?';
    return 'sms:15040' + sep + 'body=' + encodeURIComponent(num || '');
  }

  // Events
  document.querySelectorAll('[role=tab]').forEach(function (b) {
    b.addEventListener('click', function () {
      document.querySelectorAll('[role=tab]').forEach(function (x) { x.setAttribute('aria-selected', x === b); });
      document.querySelectorAll('.panel').forEach(function (p) { p.hidden = p.id !== b.dataset.tab; });
    });
  });
  $('lang').onclick = function () { lang = lang === 'sw' ? 'en' : 'sw'; localStorage.setItem(LKEY, lang); applyLang(); };
  $('analyze').onclick = runAnalyze;
  $('clear').onclick = function () { $('msg').value = ''; $('result').hidden = true; };
  $('paste').onclick = function () {
    if (navigator.clipboard && navigator.clipboard.readText) navigator.clipboard.readText().then(function (x) { $('msg').value = x; runAnalyze(); }).catch(function () { $('msg').focus(); });
    else $('msg').focus();
  };
  $('result').addEventListener('click', function (e) {
    var n = e.target.dataset && e.target.dataset.report;
    if (n) { report(n); e.target.disabled = true; e.target.textContent = t('reported_ok'); }
  });
  $('numCheck').onclick = function () {
    var n = T.normalizePhone($('num').value), r = reports();
    $('numResult').innerHTML = '<div class="card ' + (n && r[n] ? 'high' : n ? 'low' : 'medium') + '">' +
      (!n ? t('bad_num') : r[n] ? t('num_reported') + r[n] : t('num_clean')) + '</div>';
    $('sms15040').href = sms15040(n);
  };
  $('numReport').onclick = function () {
    var n = T.normalizePhone($('num').value);
    if (!n) { $('numResult').innerHTML = '<div class="card medium">' + t('bad_num') + '</div>'; return; }
    report(n);
    $('numResult').innerHTML = '<div class="card high">' + t('reported_ok') + '</div>';
    $('sms15040').href = sms15040(n);
  };
  $('sms15040').href = sms15040('');
  $('reportList').addEventListener('click', function (e) {
    var k = e.target.dataset && e.target.dataset.remove;
    if (k) { var r = reports(); delete r[k]; saveReports(r); renderReports(); }
  });

  // Web Share Target: text shared into the app from WhatsApp etc.
  var q = new URLSearchParams(location.search), shared = [q.get('title'), q.get('text'), q.get('url')].filter(Boolean).join(' ');
  if (shared) { $('msg').value = shared; }
  applyLang();
  if (shared) runAnalyze();

  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(function () {});
})();
