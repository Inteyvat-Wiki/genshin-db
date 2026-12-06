const { test } = require('node:test');
const assert = require('node:assert/strict');
const db = require('../src/main.js');
const storage = require('../src/getdata.js');

test('legacy override=false keeps existing auxiliary records and accepts missing kinds at the same key', () => {
    const key = 'override-fixture';
    function aux(n) {
        return { image: { weapons: { [key]: { icon: 'icon' + n } } }, url: { weapons: { [key]: { source: 'url' + n } } },
            stats: { weapons: { [key]: { base: { attack: n, specialized: 0 }, curve: { attack: 'a', specialized: 's' },
                promotion: [{ maxlevel: 20, attack: 0 }] } } }, curve: { weapons: { 1: { a: n, s: 1 } } } };
    }
    function expect(n) {
        // A fresh document must resolve its auxiliaries again (no memoized display fields).
        db.addData({ data: { English: { weapons: { [key]: { name: key } } } } });
        const doc = storage.getData('English', 'weapons', key);
        assert.equal(doc.images.icon, 'icon' + n);
        assert.equal(doc.url.source, 'url' + n);
        assert.equal(storage.getStats('weapons', key).base.attack, n);
        assert.equal(doc.stats(1, 0).attack, n * n);
    }
    const {image, ...others} = aux(2);
    db.addData({image});
    db.addData(others, false);
    db.addData(aux(3), false);
    expect(2);
    db.addData(aux(3), true);
    expect(3);
});
