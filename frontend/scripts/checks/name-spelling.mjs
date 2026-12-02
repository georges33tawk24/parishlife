/* Purpose: checks the name suggestions (src/lib/name-spelling.js): the common-name list both ways, the El/Al article and the
   Abou particle, the parish's own spelling winning over the list, the letter rules giving Arabic or Latin letters only, and
   nothing suggested for an empty field or a name typed in the wrong script.
   Run with `npm run check` from frontend/. */
import assert from 'node:assert/strict';
import { knownPairs, suggestName } from '../../src/lib/name-spelling.js';

assert.equal(suggestName('Georges', 'ar'), 'جورج');
assert.equal(suggestName('george', 'ar'), 'جورج');
assert.equal(suggestName('Charbel Tawk', 'ar'), 'شربل طوق');
assert.equal(suggestName('Joëlle', 'ar'), 'جويل');
assert.equal(suggestName('El Khoury', 'ar'), 'الخوري');
assert.equal(suggestName('Al-Khoury', 'ar'), 'الخوري');
assert.equal(suggestName('El Gemayel', 'ar'), 'الجميل');
assert.equal(suggestName('Abou Jaoude', 'ar'), 'أبو جودة');

assert.equal(suggestName('جورج', 'en'), 'Georges');
assert.equal(suggestName('جورج حدّاد', 'en'), 'Georges Haddad');
assert.equal(suggestName('الخوري', 'en'), 'El Khoury');
assert.equal(suggestName('الجميل', 'en'), 'Gemayel');
assert.equal(suggestName('ابو جودة', 'en'), 'Abou Jaoude');

// the parish's own spelling wins over the list, both ways, and the most used one wins
const known = knownPairs([
  { given: 'Georges', givenAr: 'جورجيوس', family: 'Haddad', familyAr: 'حدّاد' },
  { given: 'Georges', givenAr: 'جورجيوس' },
  { given: 'Georges', givenAr: 'جورج' },
  { given: 'Jorj', givenAr: 'جورج' },
  { given: 'Jorj', givenAr: 'جورج' }
]);
assert.equal(suggestName('Georges', 'ar', known), 'جورجيوس');
assert.equal(suggestName('جورج', 'en', known), 'Jorj');
assert.equal(suggestName('Georges Haddad', 'ar', known), 'جورجيوس حدّاد');

// the letter rules, for names in no list: Arabic letters only one way, a readable Latin draft the other
assert.match(suggestName('Zakharia Nassib', 'ar'), /^[ء-ي ]+$/u);
assert.equal(suggestName('نسيب', 'en'), 'Nasib');
assert.equal(suggestName('سمعان', 'en'), 'Semaan');
assert.match(suggestName('Wardeh', 'ar'), /ة$/u);

// nothing to suggest
assert.equal(suggestName('', 'ar'), '');
assert.equal(suggestName('   ', 'en'), '');
assert.equal(suggestName('جورج', 'ar'), '');
assert.equal(suggestName('Georges', 'en'), '');
assert.equal(suggestName('Georges جورج', 'ar'), '');

console.log('name-spelling: all assertions passed');
