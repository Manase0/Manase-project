const test = require('node:test');
const assert = require('node:assert');
const { analyze, extractPhones, normalizePhone } = require('../src/detector.js');

const high = [
  'Habari, nimekosea kutuma pesa Tsh 50,000 kwenye namba yako. Naomba unirudishie haraka kwa namba 0754 123 456',
  'HONGERA! Umeshinda zawadi ya Tsh 2,000,000 kutoka promosheni. Lipia ada ya usajili Tsh 15,000 kupokea zawadi yako leo tu.',
  'Mimi ni afisa wa M-Pesa, akaunti yako itafungwa. Tuma namba ya siri (PIN) ili kuthibitisha sasa hivi.',
  'Samahani nimekutumia code ya whatsapp kimakosa, nitumie code iliyokuja tafadhali',
  'Nafasi za kazi! Mshahara Tsh 800,000. Tuma ada ya maombi Tsh 10,000 kwa namba hii 0688111222',
  'Wekeza Tsh 50,000 upate faida ya asilimia 200 ndani ya saa 24. Tuma pesa kwa namba 0712345678',
];
const low = [
  'Habari za asubuhi kaka, tutaonana kanisani jumapili.',
  'Mkutano wa wazazi utafanyika shuleni Ijumaa saa nne asubuhi.',
  'Good morning! Are we still meeting for lunch tomorrow?',
  '',
];

test('flags common Tanzanian scam messages as high risk', () => {
  for (const m of high) {
    const r = analyze(m);
    assert.strictEqual(r.level, 'high', `expected high: ${m} (score ${r.score})`);
  }
});

test('leaves ordinary messages low risk', () => {
  for (const m of low) assert.strictEqual(analyze(m).level, 'low', m);
});

test('reported numbers raise the score', () => {
  const m = 'Habari, nipigie kwa 0754 999 888';
  assert.strictEqual(analyze(m).level, 'low');
  assert.strictEqual(analyze(m, { '0754999888': 1 }).level, 'medium');
});

test('phone extraction normalizes formats', () => {
  assert.deepStrictEqual(extractPhones('piga +255 754 123 456 au 0754123456 au 0688-111-222'.replace(/-/g, ' ')), ['0754123456', '0688111222']);
  assert.strictEqual(normalizePhone('+255712345678'), '0712345678');
  assert.strictEqual(normalizePhone('12345'), null);
});
