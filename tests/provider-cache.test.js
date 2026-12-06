const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { Worker } = require('node:worker_threads');
const provider = require('../src/provider');
const db = require('../src/main');

const digest = value => crypto.createHash('sha256').update(value).digest('hex');
function fixture(t) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'genshin-db-index-cache-test-'));
    t.after(() => {
        assert.equal(path.dirname(root), path.resolve(os.tmpdir()));
        assert(path.basename(root).startsWith('genshin-db-index-cache-test-'));
        fs.rmSync(root, { recursive: true, force: true });
    });
    return root;
}

// Explicit capability fixture: the installed upstream package need not implement folderDigest yet.
// Hashes are captured from synthetic records at creation, never by reading records on a cache hit.
// Keep this factory self-contained (apart from digest) so isolated workers use the same contract.
function makeSnapshot(id, input, { content = true, reads = [], auxiliary = {} } = {}) {
    const records = structuredClone(input), metadata = structuredClone(auxiliary);
    const hashes = Object.fromEntries(Object.entries(records).map(([key, data]) => [key, digest(JSON.stringify(data))]));
    const prefix = (language, folder) => folder === 'interactions' ? 'interactions/' : `${language}/${folder}/`;
    const names = (language, folder) => Object.keys(hashes).filter(key => key.startsWith(prefix(language, folder)) && key.endsWith('.json'));
    const groups = new Map(), digests = new Map();
    for (const key of Object.keys(hashes)) {
        const parts = key.split('/');
        const [language, folder] = parts[0] === 'interactions' ? ['Shared', 'interactions'] : parts;
        const group = `${language}/${folder}`;
        if (!groups.has(group)) groups.set(group, { language, folder, count: 0 });
        groups.get(group).count++;
    }
    const snapshot = {
        snapshotId: digest(id),
        manifest() { throw new Error('Index cache must not inspect a custom manifest'); },
        keys(language, folder) { return names(language, folder).map(key => key.slice(prefix(language, folder).length, -5)); },
        catalog() { return structuredClone([...groups.values()]); },
        getRecord(language, folder, key) {
            reads.push(`${language}/${folder}/${key}`);
            return structuredClone(records[`${prefix(language, folder)}${key}.json`]);
        },
        *entries() { throw new Error('Index cache must not enumerate record bodies'); },
        getAuxiliary(kind, folder, key) {
            const data = metadata[kind]?.[folder];
            return structuredClone(key === undefined ? data : data?.[key]);
        },
        getRecordVersions(folder, key) { return snapshot.getAuxiliary('recordVersions', folder, key); },
    };
    if (content) snapshot.folderDigest = (language, folder) => {
        if (folder === 'interactions') language = 'Shared';
        const group = prefix(language, folder);
        if (!digests.has(group)) digests.set(group, digest(JSON.stringify([
            'test-folder-content-v1', 1, language, folder, names(language, folder).sort().map(key => [key, hashes[key]]),
        ])));
        return digests.get(group);
    };
    return Object.freeze(snapshot);
}
function getIndex(snapshot, root, language = 'English', folder = 'misc') {
    return provider.withContext(provider.createContext(snapshot, { cacheRoot: root }), () => provider.getIndex(language, folder));
}
function files(root) {
    return fs.readdirSync(root, { recursive: true }).filter(file => file.endsWith('.json')).map(file => path.join(root, file));
}
function readCache(file) { return JSON.parse(fs.readFileSync(file, 'utf8')); }
const simple = { 'English/misc/a.json': { id: 1, name: 'A', type: 'tutorial', description: 'never store this body' } };

const workerSource = `
const { parentPort, workerData: w } = require('node:worker_threads');
const fs = require('node:fs'), crypto = require('node:crypto');
const digest = value => crypto.createHash('sha256').update(value).digest('hex');
const makeSnapshot = ${makeSnapshot.toString()};
if (w.runtimeField) Object.defineProperty(process.versions, w.runtimeField, { value: 'test-' + process.versions[w.runtimeField] });
if (w.monthSuffix) {
    const original = Date.prototype.toLocaleString;
    Date.prototype.toLocaleString = function(...args) { return original.apply(this, args) + w.monthSuffix; };
}
if (w.ruleFile) {
    const original = fs.readFileSync;
    fs.readFileSync = function(file, ...args) {
        const result = original.call(this, file, ...args);
        if (String(file) !== w.ruleFile) return result;
        return typeof result === 'string' ? result + '\\n// rule identity test' : Buffer.concat([result, Buffer.from('\\n// rule identity test')]);
    };
}
if (w.designAlias) require(w.designPath).aliases.misc = ['extraAlias'];
if (w.locale) require(w.languagePath).localeMap.English = w.locale;
const provider = require(w.providerPath), reads = [];
const original = makeSnapshot(w.id || 'worker', w.records, { reads });
let entered = false;
const snapshot = { ...original, getRecord(...args) {
    if (w.failReads) throw new Error('Unexpected body read on cache hit');
    if (w.gate && !entered) {
        entered = true;
        const gate = new Int32Array(w.gate), deadline = Date.now() + 10000;
        Atomics.add(gate, 0, 1); Atomics.notify(gate, 0);
        while (Atomics.load(gate, 0) < w.parties) {
            if (Date.now() > deadline) throw new Error('Concurrent writers did not reach the barrier');
            const count = Atomics.load(gate, 0);
            if (count < w.parties) Atomics.wait(gate, 0, count, 100);
        }
    }
    return original.getRecord(...args);
} };
if (w.failWrites) {
    for (const method of ['mkdirSync', 'writeFileSync', 'renameSync']) fs[method] = () => { throw new Error('Unexpected index write on cache hit'); };
}
const index = provider.withContext(provider.createContext(snapshot, { cacheRoot: w.root }),
    () => provider.getIndex(w.language || 'English', w.folder || 'misc'));
parentPort.postMessage({ index, reads });
`;
function runWorker(options) {
    const worker = new Worker(workerSource, { eval: true, workerData: {
        providerPath: require.resolve('../src/provider'), designPath: require.resolve('../src/design.json'),
        languagePath: require.resolve('../src/language'), ...options,
    } });
    return new Promise((resolve, reject) => {
        let result, failure;
        worker.on('message', value => { result = value; });
        worker.on('error', error => { failure = error; });
        worker.on('exit', code => failure ? reject(failure)
            : code === 0 && result ? resolve(result) : reject(new Error(`Index worker exited ${code}`)));
    });
}

test('same folder bodies reuse disk indexes across snapshot IDs with zero record reads or writes', async t => {
    const root = fixture(t), first = makeSnapshot('old plan/history', simple);
    const expected = getIndex(first, root);
    const savedFiles = files(root), originalBytes = fs.readFileSync(savedFiles[0], 'utf8');
    const result = await runWorker({ root, records: simple, id: 'new plan/history', failReads: true, failWrites: true });
    assert.deepEqual(result.index, expected);
    assert.deepEqual(result.reads, []);
    assert.deepEqual(files(root), savedFiles);
    assert.equal(fs.readFileSync(savedFiles[0], 'utf8'), originalBytes);
    const saved = readCache(savedFiles[0]);
    assert.equal(saved.schema, 2);
    assert.equal(saved.identity.sourceType, 'content');
    assert.equal(saved.identity.sourceDigest, first.folderDigest('English', 'misc'));
    assert(!originalBytes.includes(first.snapshotId));
    assert(!originalBytes.includes('never store this body'));
});

test('only the changed language/folder rebuilds for edits, additions, removals and renames', async t => {
    const base = { ...simple,
        'English/misc/b.json': { id: 2, name: 'B', type: 'tutorial' },
        'ChineseSimplified/misc/a.json': { id: 1, name: '甲', type: 'tutorial' },
        'English/maps/point.json': { id: 'point-1', name: 'Point', kind: 'point' },
        'interactions/Quest/a.json': { dialogIds: [42] },
    };
    const variants = {
        edit: rows => { rows['English/misc/a.json'].description = 'only an unindexed field changed'; },
        add: rows => { rows['English/misc/c.json'] = { id: 3, name: 'C' }; },
        remove: rows => { delete rows['English/misc/a.json']; },
        rename: rows => { rows['English/misc/renamed.json'] = rows['English/misc/a.json']; delete rows['English/misc/a.json']; },
    };
    for (const [name, change] of Object.entries(variants)) await t.test(name, st => {
        const root = fixture(st), before = makeSnapshot('before', base);
        provider.buildIndexes(before, { cacheRoot: root });
        const rows = structuredClone(base); change(rows);
        const reads = [], next = makeSnapshot('after', rows, { reads });
        const guarded = { ...next, getRecord(language, folder, key) {
            assert.equal(`${language}/${folder}`, 'English/misc', 'Unchanged group must hit cache');
            return next.getRecord(language, folder, key);
        } };
        provider.buildIndexes(guarded, { cacheRoot: root });
        assert.equal(reads.length, next.keys('English', 'misc').length);
        assert.equal(files(root).length, 5, 'Four initial groups plus only one changed group');
        assert.deepEqual(getIndex(next, root), provider.buildIndex(next, 'English', 'misc'));
    });
});

test('shared interactions index only canonical dialogIds, including empty lists', t => {
    const root = fixture(t), records = {
        'interactions/Quest/nested/a.json': { dialogIds: [42, 43], children: [{ _type: 'DIALOG', dialog: 999 }] },
        'interactions/Quest/empty.json': { dialogIds: [], _type: 'DIALOG', dialog: 998 },
        'interactions/Quest/z.json': { dialogIds: [43] },
    };
    const first = makeSnapshot('one', records), expected = getIndex(first, root, 'English', 'interactions');
    const second = makeSnapshot('two', records), calls = [];
    const guarded = { ...second, folderDigest(language, folder) {
        calls.push([language, folder]); return second.folderDigest(language, folder);
    }, getRecord() { assert.fail('Shared interactions must reuse the index'); } };
    assert.deepEqual(getIndex(guarded, root, 'ChineseSimplified', 'interactions'), expected);
    assert.deepEqual(calls, [['Shared', 'interactions']]);
    assert.equal(expected.ids['42'], 'Quest/nested/a');
    assert.equal(expected.ids['43'], 'Quest/nested/a');
    assert.deepEqual(expected.idMatches, { 42: ['Quest/nested/a'], 43: ['Quest/nested/a', 'Quest/z'] });
    assert.equal(expected.ids['999'], undefined);
    assert.equal(expected.ids['998'], undefined);
    assert.equal(expected.namemap['Quest/nested/a'], 'Quest/nested/a');
    assert.equal(files(root).length, 1);
    assert.equal(readCache(files(root)[0]).identity.language, 'Shared');
});

test('raw or malformed interaction records cannot publish a partial snapshot index', t => {
    const root = fixture(t);
    for (const dialogIds of [undefined, null, 42, [42, '43'], [0], [1.5]]) {
        const snapshot = makeSnapshot('malformed', {
            'interactions/Quest/a.json': { dialogIds: [42] },
            'interactions/Quest/b.json': { dialogIds, _type: 'DIALOG', dialog: 43 },
        });
        assert.throws(() => getIndex(snapshot, root, 'Shared', 'interactions'), /Quest\/b: .*dialogIds; re-extract/);
        assert.deepEqual(files(root), []);
    }
});

test('file index uses the same interaction contract and leaves the last good index intact on legacy input', t => {
    const root = fixture(t), source = path.join(root, 'interactions'), nested = path.join(source, 'Quest');
    const output = path.join(root, 'index.json');
    fs.mkdirSync(nested, { recursive: true });
    fs.writeFileSync(path.join(nested, 'a.json'), JSON.stringify({ dialogIds: [41, 42], _type: 'DIALOG', dialog: 999 }));
    const makeInteractionIndex = require('../scripts/generate/makeInteractionIndex');
    makeInteractionIndex(source, output);
    const before = fs.readFileSync(output, 'utf8');
    assert.deepEqual(JSON.parse(before).ids, { 41: 'Quest/a', 42: 'Quest/a' });
    fs.writeFileSync(path.join(nested, 'b.json'), '{}');
    assert.throws(() => makeInteractionIndex(source, output), /Quest\/b: .*dialogIds; re-extract/);
    assert.equal(fs.readFileSync(output, 'utf8'), before);
});

test('legacy custom snapshots with missing or empty manifests retain snapshot-ID isolation', t => {
    const root = fixture(t), reads = [], a = makeSnapshot('one', simple, { content: false, reads });
    const first = getIndex(a, root);
    assert.equal(reads.length, 1);
    const noManifest = { ...a, manifest: undefined, folderDigest: undefined, getRecord() { assert.fail('Same snapshot must hit'); } };
    assert.deepEqual(getIndex(noManifest, root), first);
    const changed = { 'English/misc/a.json': { id: 1, name: 'Changed' } };
    const b = { ...makeSnapshot('two', changed, { content: false }), manifest: () => ({ files: {} }) };
    assert.equal(getIndex(b, root).namemap.a, 'Changed');
    assert.equal(files(root).length, 2);
    for (const file of files(root)) assert.equal(readCache(file).identity.sourceType, 'snapshot');
    // Even an identical 64-hex value cannot collide across identity modes.
    const content = { ...makeSnapshot('three', simple), folderDigest: () => b.snapshotId };
    assert.equal(getIndex(content, root).namemap.a, 'A');
    assert.equal(files(root).length, 3);
});

test('invalid or failing folderDigest never silently falls back, even with a warm snapshot cache', t => {
    const root = fixture(t), base = makeSnapshot('one', simple, { content: false });
    getIndex(base, root);
    for (const capability of [null, 42, 'not a method']) {
        assert.throws(() => getIndex({ ...base, folderDigest: capability }, root), /Invalid snapshot folderDigest/);
    }
    for (const value of [undefined, null, 42, '', 'a'.repeat(63), 'a'.repeat(65), 'A'.repeat(64), 'a'.repeat(64) + '\n', Promise.resolve('a'.repeat(64))]) {
        assert.throws(() => getIndex({ ...base, folderDigest: () => value }, root), /Invalid snapshot folderDigest/);
    }
    const failure = new Error('Upstream digest failure');
    assert.throws(() => getIndex({ ...base, folderDigest() { throw failure; } }, root), error => error === failure);
    const receiver = { ...base, folderDigest() { assert.equal(this, receiver); return digest('bound capability'); } };
    assert.equal(getIndex(receiver, root).namemap.a, 'A');
    assert.equal(files(root).length, 2);
});

test('every identity field, fingerprint, schema and index digest/shape is checked on disk', t => {
    const root = fixture(t), reads = [], snapshot = makeSnapshot('one', simple, { reads });
    const expected = getIndex(snapshot, root), file = files(root)[0], good = readCache(file);
    const variants = [
        saved => { saved.schema = 1; },
        saved => { saved.fingerprint = digest('wrong fingerprint'); },
        ...Object.keys(good.identity).map(key => saved => { saved.identity[key] = 'wrong'; }),
        saved => { saved.index.namemap.a = 'wrong'; },
        saved => { saved.digest = 'wrong'; },
        saved => { saved.index = {}; saved.digest = digest(JSON.stringify(saved.index)); },
        saved => { saved.index.nameMatches = []; saved.digest = digest(JSON.stringify(saved.index)); },
        saved => { saved.index.categories.tutorial = 'a'; saved.digest = digest(JSON.stringify(saved.index)); },
    ];
    for (const change of variants) {
        const bad = structuredClone(good); change(bad);
        fs.writeFileSync(file, JSON.stringify(bad)); reads.length = 0;
        assert.deepEqual(getIndex(snapshot, root), expected);
        assert.equal(reads.length, 1, 'Invalid cache must rebuild from the pinned source');
        assert.deepEqual(readCache(file), good);
    }
    for (const bytes of ['{', 'null', '{}']) {
        fs.writeFileSync(file, bytes); reads.length = 0;
        assert.deepEqual(getIndex(snapshot, root), expected);
        assert.equal(reads.length, 1);
    }
    fs.writeFileSync(file, '{');
    const broken = { ...snapshot, getRecord() { throw new Error('Corrupt snapshot record'); } };
    assert.throws(() => getIndex(broken, root), /Corrupt snapshot record/);
    assert.equal(fs.readFileSync(file, 'utf8'), '{', 'Never replace a failed rebuild with an empty index');
});

test('an unreadable disk index does not trigger a rebuild or overwrite', t => {
    const root = fixture(t), reads = [], snapshot = makeSnapshot('one', simple, { reads });
    getIndex(snapshot, root);
    const [file] = files(root), read = fs.readFileSync;
    const error = Object.assign(new Error('index read denied'), { code: 'EACCES' });
    reads.length = 0;
    t.mock.method(fs, 'readFileSync', (target, ...args) => {
        if (target === file) throw error;
        return read(target, ...args);
    });
    assert.throws(() => getIndex(snapshot, root), cause => cause === error);
    assert.deepEqual(reads, []);
});

test('empty indexes reuse safely and language/folder identity prevents otherwise identical digest collisions', t => {
    const root = fixture(t), snapshot = makeSnapshot('one', {});
    const empty = getIndex(snapshot, root);
    const next = { ...makeSnapshot('two', {}), keys() { assert.fail('Empty cache hit must not enumerate keys'); } };
    assert.deepEqual(getIndex(next, root), empty);
    const constantDigest = digest('identical content digest across groups');
    const records = { ...simple,
        'ChineseSimplified/misc/a.json': { id: 1, name: '甲' },
        'English/maps/a.json': { id: 1, name: 'Point', kind: 'point' },
    };
    const grouped = { ...makeSnapshot('three', records), folderDigest: () => constantDigest };
    assert.equal(getIndex(grouped, root).namemap.a, 'A');
    assert.equal(getIndex(grouped, root, 'ChineseSimplified', 'misc').namemap.a, '甲');
    assert.equal(getIndex(grouped, root, 'English', 'maps').namemap.a, 'Point');
    assert.equal(files(root).length, 4);
});

test('failed writes or atomic replacements remove temporary files and do not publish partial indexes', async t => {
    for (const method of ['writeFileSync', 'renameSync']) await t.test(method, st => {
        const root = fixture(st), snapshot = makeSnapshot('one', simple);
        const original = fs[method];
        const mocked = st.mock.method(fs, method, (file, ...args) => {
            assert(path.resolve(String(file)).startsWith(root + path.sep));
            if (method === 'writeFileSync') original.call(fs, file, '{', args[1]);
            throw new Error('Simulated cache write failure');
        });
        assert.throws(() => getIndex(snapshot, root), /Simulated cache write failure/);
        assert.equal(files(root).length, 0);
        assert(!fs.readdirSync(root, { recursive: true }).some(file => file.endsWith('.tmp')));
        mocked.mock.restore();
        assert.equal(getIndex(snapshot, root).namemap.a, 'A');
    });
});

test('replacement conflicts accept only a complete identical winner, never an arbitrary existing file', async t => {
    const valid = value => value;
    const cases = [
        ...['EPERM', 'EACCES', 'EBUSY', 'EEXIST'].map(code => ({code, change: valid, pass: true})),
        {code: 'EPERM', change: value => ({...value, identity: {...value.identity, language: 'wrong'}})},
        {code: 'EPERM', change: value => ({...value, fingerprint: 'wrong'})},
        {code: 'EPERM', change: value => ({...value, digest: 'wrong'})},
        {code: 'EPERM', change: value => {
            value.index.namemap.a = 'Different result';
            value.digest = digest(JSON.stringify(value.index));
            return value;
        }},
        {code: 'EPERM', change: () => null},
        {code: 'EPERM'}, // No completed winner.
        {code: 'EIO', change: valid}, // Unrelated I/O errors remain errors.
    ];
    for (const [index, item] of cases.entries()) await t.test(`${item.code}-${index}`, st => {
        const root = fixture(st), snapshot = makeSnapshot('one', simple);
        st.mock.method(fs, 'renameSync', (source, destination) => {
            if (item.change) fs.writeFileSync(destination, JSON.stringify(item.change(readCache(source))));
            throw Object.assign(new Error('Simulated replacement conflict'), {code: item.code});
        });
        if (item.pass) assert.equal(getIndex(snapshot, root).namemap.a, 'A');
        else assert.throws(() => getIndex(snapshot, root), /Simulated replacement conflict/);
        assert(!fs.readdirSync(root, {recursive: true}).some(file => file.endsWith('.tmp')));
    });
});

test('an exclusive temporary filename collision never deletes another writer\'s file', t => {
    const root = fixture(t), snapshot = makeSnapshot('one', simple);
    getIndex(snapshot, root);
    const file = files(root)[0], temporary = `${file}.collision.tmp`;
    fs.writeFileSync(file, '{');
    fs.writeFileSync(temporary, 'other writer sentinel');
    t.mock.method(crypto, 'randomUUID', () => 'collision');
    assert.throws(() => getIndex(snapshot, root), error => error.code === 'EEXIST');
    assert.equal(fs.readFileSync(temporary, 'utf8'), 'other writer sentinel');
    assert.equal(fs.readFileSync(file, 'utf8'), '{');
});

test('disk reuse keeps per-context memory, aliases and current-snapshot auxiliary data isolated', t => {
    const root = fixture(t), records = { 'English/characters/hero.json': { id: 1, name: 'Hero' } };
    const first = makeSnapshot('one', records, { auxiliary: {
        image: { characters: { hero: { icon: 'old' } } }, recordVersions: { characters: { hero: { introducedVersion: '1.0', updatedVersion: null } } },
    } });
    const second = makeSnapshot('two', records, { auxiliary: {
        image: { characters: { hero: { icon: 'new' } } }, recordVersions: { characters: { hero: { introducedVersion: '1.0', updatedVersion: '2.0' } } },
    } });
    const aIndex = getIndex(first, root, 'English', 'characters');
    const bIndex = getIndex(second, root, 'English', 'characters');
    assert.deepEqual(aIndex, bIndex); assert.notEqual(aIndex, bIndex);
    aIndex.nameMatches.Hero.push('private');
    assert.deepEqual(bIndex.nameMatches.Hero, ['hero']);
    const a = db.createClient(first, { cacheRoot: root }), b = db.createClient(second, { cacheRoot: root });
    assert.equal(a.addAltName('English', 'characters', 'private-a', 'Hero'), true);
    assert.equal(b.characters('private-a', { matchNames: false, matchAltNames: true }), undefined);
    assert.equal(a.characters('Hero').images.icon, 'old');
    assert.equal(b.characters('Hero').images.icon, 'new');
    assert.equal(a.characters('Hero').updatedVersion, null);
    assert.equal(b.characters('Hero').updatedVersion, '2.0');
    assert.equal(a.snapshotId, first.snapshotId); assert.equal(b.snapshotId, second.snapshotId);
    const broken = { ...second, getRecord() { throw new Error('Corrupt snapshot record'); } };
    assert.deepEqual(getIndex(broken, root, 'English', 'characters'), bIndex, 'Index hit is not source verification');
    assert.throws(() => db.createClient(broken, { cacheRoot: root }).characters('Hero'), /Corrupt snapshot record/);
    assert.equal(files(root).length, 1);
});

test('cold and reused indexes preserve code-unit collision order, normalized names and categories', t => {
    const root = fixture(t), records = {
        'English/misc/afterword-01.json': { id: 1, name: 'Épilogue', alias: 'same', type: 'tutorial' },
        'English/misc/afterword.json': { id: 1, name: 'Épilogue', alias: 'same', type: 'tutorial' },
        'English/characters/hero.json': { id: 2, name: 'Hero', birthday: '1/2', birthdaymmdd: '1/2', costs: { first: [{ name: 'Mora' }], second: [{ name: 'Mora' }] } },
    };
    const first = makeSnapshot('one', records), second = makeSnapshot('two', records);
    const index = getIndex(first, root);
    assert.equal(index.names.Epilogue, 'afterword');
    assert.equal(index.ids['1'], 'afterword');
    assert.equal(index.aliases.same, 'afterword-01');
    assert.deepEqual(index.nameMatches.Epilogue, ['afterword', 'afterword-01']);
    assert.deepEqual(index.idMatches['1'], ['afterword', 'afterword-01']);
    assert.deepEqual(index.categories.tutorial, ['afterword', 'afterword-01']);
    const characters = getIndex(first, root, 'English', 'characters');
    assert.deepEqual(characters.properties.costs, ['Mora']);
    assert.deepEqual(characters.properties.birthday, ['January']);
    const guarded = { ...second, getRecord() { assert.fail('Reused index read a record'); } };
    assert.deepEqual(getIndex(guarded, root), index);
    assert.deepEqual(getIndex(guarded, root, 'English', 'characters'), characters);
});

test('Node, ICU, Unicode, CLDR and actual month output each isolate cached indexes', async t => {
    const records = { 'English/characters/a.json': { id: 1, name: 'A', birthday: '1/2', birthdaymmdd: '1/2' } };
    for (const change of ['node', 'icu', 'unicode', 'cldr', 'months']) await t.test(change, async st => {
        const root = fixture(st);
        const first = await runWorker({ root, records, folder: 'characters' });
        const options = change === 'months' ? { monthSuffix: '-changed' } : { runtimeField: change };
        const next = await runWorker({ root, records, folder: 'characters', ...options });
        assert.equal(next.reads.length, 1, 'Changed runtime must not reuse old index');
        const identities = files(root).map(file => readCache(file).identity);
        assert.equal(identities.length, 2);
        assert.equal(identities[0].rules, identities[1].rules);
        assert.notEqual(identities[0].runtime, identities[1].runtime);
        if (change === 'months') assert.deepEqual(next.index.properties.birthday, ['January-changed']);
        else assert.deepEqual(next.index, first.index);
    });
});

test('provider/helper source, design and locale rules isolate identical body digests', async t => {
    const records = { 'English/misc/a.json': { id: 1, name: 'A', extraAlias: 'extra' } };
    const variants = {
        provider: { ruleFile: require.resolve('../src/provider') },
        helper: { ruleFile: require.resolve('../src/helper') },
        design: { designAlias: true }, locale: { locale: 'fr' },
    };
    for (const [name, options] of Object.entries(variants)) await t.test(name, async st => {
        const root = fixture(st);
        await runWorker({ root, records });
        const next = await runWorker({ root, records, ...options });
        assert.equal(next.reads.length, 1);
        const identities = files(root).map(file => readCache(file).identity);
        assert.equal(identities.length, 2);
        assert.notEqual(identities[0].rules, identities[1].rules);
        if (name === 'design') assert.equal(next.index.aliases.extra, 'a');
    });
});

test('concurrent cold writers publish one complete reusable index and leave no temporary files', async t => {
    const root = fixture(t), parties = 4, gate = new SharedArrayBuffer(Int32Array.BYTES_PER_ELEMENT);
    const settled = await Promise.allSettled(Array.from({ length: parties }, (_, i) => runWorker({
        root, records: simple, id: `concurrent-${i}`, gate, parties,
    })));
    // Finish every writer before assertions/temporary-root cleanup, including on failure.
    for (const result of settled) if (result.status === 'rejected') throw result.reason;
    const results = settled.map(result => result.value);
    assert.equal(Atomics.load(new Int32Array(gate), 0), parties, 'All workers reached the cold-miss barrier');
    for (const result of results) {
        assert.equal(result.reads.length, 1);
        assert.deepEqual(result.index, results[0].index);
    }
    assert.equal(files(root).length, 1);
    assert(!fs.readdirSync(root, { recursive: true }).some(file => file.endsWith('.tmp')));
    const hit = await runWorker({ root, records: simple, failReads: true, failWrites: true });
    assert.deepEqual(hit.index, results[0].index);
});

test('old namespace indexes are neither read, migrated nor removed', t => {
    const root = fixture(t), snapshot = makeSnapshot('one', simple);
    const old = path.join(root, 'indexes', snapshot.snapshotId, 'old-rules', 'English', 'misc.json');
    fs.mkdirSync(path.dirname(old), { recursive: true });
    fs.writeFileSync(old, 'old index sentinel');
    assert.equal(getIndex(snapshot, root).namemap.a, 'A');
    assert.equal(fs.readFileSync(old, 'utf8'), 'old index sentinel');
    assert.equal(files(root).length, 2);
    assert(files(root).some(file => file.includes(`${path.sep}v2${path.sep}`)));
});
