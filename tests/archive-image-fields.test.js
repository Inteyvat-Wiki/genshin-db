const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const { digest, publish, putJSON } = require('@inteyvat-wiki/genshin-data-scripts/cache/storage');
const { createClient } = require('../src/main');

test('scoped folder queries preserve exact primary hashes, stage associations and full attachment paths', t => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'archive-image-fields-'));
    t.after(() => fs.rmSync(root, {recursive:true, force:true}));
    const hash = '18446744073709551615';
    const cases = [
        ['miliastra', 'suit', {images:[{name:hash, kind:'icon'}, {name:'123', kind:'resource'}]}],
        ['misc', 'profile_frame', {images:[{name:hash, kind:'icon'}]}],
        ['misc', 'graeae_message', {message_thread:{nodes:[{kind:'IMAGE', image:{name:'ART/Full/UI_A'}}]}}],
        ['tcg', 'stage', {opponentPortrait:{id:9, talkIcon:{circle:'UI_Circle',icon:'UI_Icon'}, avatarIcon:'UI_Avatar'}}],
    ];
    const files = {};
    for (const [folder, type, fields] of cases) {
        const id = type + '-1';
        files['English/' + folder + '/' + id + '.json'] = {id, hash:putJSON(root, {id, type, name:type, ...fields})};
    }
    const snapshot = publish(root, files, {key:digest('image-fields'), folders:['miliastra','misc','tcg']});
    const client = createClient(snapshot, {cacheRoot:path.join(root,'indexes')});
    for (const [folder, type, fields] of cases) {
        const records = client[folder]('names', {resultLanguage:'English', queryLanguages:['English'],
            matchNames:false, matchCategories:true, verboseCategories:true});
        const row = records.find(row => row.type === type);
        for (const [key, value] of Object.entries(fields)) assert.deepEqual(row[key], value);
        assert.deepEqual(client.getRecord(folder, type + '-1', {language:'English'}), row);
    }
});
