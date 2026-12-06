const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { digest, publish, putJSON } = require('@inteyvat-wiki/genshin-data-scripts/cache/storage');
const db = require('../src/main');

test('region introductions query their own folder by source ID, filename and release', t => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'genshin-regionintros-'));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const cache = path.join(root, 'snapshots'), files = {};
    const title = 'land_of_vibrant_stone_and_flaming_springs';
    for (const language of ['English', 'ChineseSimplified']) {
        for (const [id, releaseVersion, filename] of [[5226, '5.0', title], [5241, '5.1', title + '_5_1']]) {
            const value = { id, releaseVersion, description: 'Original introduction',
                name: language === 'English' ? 'Land of Vibrant Stone and Flaming Springs' : '彩石与焰泉之国',
                source: { file: 'preview.json', fields: [], hashes: [] } };
            files[`${language}/regionintros/${filename}.json`] = { id, hash: putJSON(cache, value) };
        }
    }
    const snapshot = publish(cache, files, { key: digest('regionintros-test'), folders: ['regionintros'] });
    const client = db.createClient(snapshot, { cacheRoot: path.join(root, 'indexes') });
    assert.equal(db.Folder.regionintros, 'regionintros');
    assert.equal(client.getRecord('regionintros', title, { language: 'ChineseSimplified' }).name, '彩石与焰泉之国');
    assert.equal(client.getRecord('regionintros', title + '_5_1', { language: 'English' }).id, 5241);
    assert.equal(client.getRecord('maps', title, { language: 'English' }), undefined);
    assert.equal(client.regionintros('5241', { matchIds: true }).releaseVersion, '5.1');
    assert(!('backgroundImages' in client.getRecord('regionintros', title, { language: 'English' })));
    assert.deepEqual(client.regionintros('5.1', { matchCategories: true, verboseCategories: true }).map(item => item.id), [5241]);
});
