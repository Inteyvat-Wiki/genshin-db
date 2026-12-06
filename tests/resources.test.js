const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('the query package does not expose a resource extraction backend', () => {
    const db = require('@inteyvat-wiki/genshin-db');
    assert.equal('resources' in db, false);
    assert.throws(() => require('@inteyvat-wiki/genshin-db/resources'), {code: 'ERR_PACKAGE_PATH_NOT_EXPORTED'});
});

test('package manifests have exact scoped dependencies and keep publishing disabled', () => {
    const db = require('../package.json');
    const data = require('@inteyvat-wiki/genshin-data-scripts/package.json');
    assert.equal(db.name, '@inteyvat-wiki/genshin-db');
    assert.equal(data.name, '@inteyvat-wiki/genshin-data-scripts');
    for (const pkg of [db, data]) {
        assert.equal(pkg.version, '0.1.0');
        assert.equal(pkg.private, true);
        assert(pkg.scripts.prepublishOnly);
        assert(Object.values(pkg.dependencies).every(version => !version.startsWith('file:')));
    }
    assert.equal(db.dependencies[data.name], '0.1.0');
    assert(!Object.hasOwn(data.dependencies, '@inteyvat-wiki/resource-tools'));
    assert(!fs.existsSync(path.join(__dirname, '../src/resources/config.json')));
});
