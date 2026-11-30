const test = require('node:test');
const assert = require('node:assert/strict');
const {createStore} = require('../src/altnames');

test('built-in Raiden aliases target the current stable key without eager queries', () => {
    const store = createStore(() => { throw new Error('Alias initialization must not read records'); });
    for (const folder of ['characters', 'talents', 'constellations']) {
        assert.equal(store.getFilename('English', folder, 'Baal'), 'raiden_shogun');
        assert.equal(store.getFilename('English', folder, 'Childe'), 'tartaglia');
    }
    assert.equal(store.getFilename('English', 'talents', 'Anemo Traveler'), 'traveleranemo');
    assert.equal(store.getFilename('English', 'enemies', 'Dvalin'), 'stormterror');
});
