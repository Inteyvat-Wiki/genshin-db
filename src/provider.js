const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const design = require('./design.json');
const { normalizeSearchText, interactionDialogIds } = require('./helper');
const { localeMap } = require('./language');
const { AsyncLocalStorage } = require('node:async_hooks');

let active;
const contexts = new AsyncLocalStorage();
const digest = value => crypto.createHash('sha256').update(value).digest('hex');
const RULES = digest(fs.readFileSync(__filename) + JSON.stringify(design) + fs.readFileSync(require.resolve('./helper')) + JSON.stringify(localeMap));
const INDEX_SCHEMA = 2;
const runtimeDigests = new Map();
function runtimeDigest(language) {
    if (!runtimeDigests.has(language)) {
        // ICU builds/default-locale fallbacks can differ even with identical version strings.
        // Use the same formatter as birthday categories, including its actual month output.
        const months = Array.from({ length: 12 }, (_, month) => new Date(Date.UTC(2000, month, 1))
            .toLocaleString(localeMap[language], { timeZone: 'UTC', month: 'long' }));
        runtimeDigests.set(language, digest(JSON.stringify({
            node: process.versions.node, icu: process.versions.icu ?? null,
            unicode: process.versions.unicode ?? null, cldr: process.versions.cldr ?? null, months,
        })));
    }
    return runtimeDigests.get(language);
}
function indexIdentity(snapshot, language, folder) {
    let sourceType = 'snapshot', sourceDigest = snapshot.snapshotId;
    const folderDigest = snapshot.folderDigest;
    if (folderDigest !== undefined) {
        if (typeof folderDigest !== 'function') throw new Error('Invalid snapshot folderDigest capability');
        sourceType = 'content';
        sourceDigest = folderDigest.call(snapshot, language, folder);
        if (typeof sourceDigest !== 'string' || sourceDigest.length !== 64 || !/^[a-f0-9]{64}$/.test(sourceDigest))
            throw new Error('Invalid snapshot folderDigest: expected 64 lowercase hex characters');
    }
    return { sourceType, sourceDigest, language, folder, rules: RULES, runtime: runtimeDigest(language) };
}
function validIndex(index) {
    const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
    const tables = ['namemap', 'ids', 'names', 'aliases', 'categories', 'properties', 'nameMatches', 'idMatches'];
    return object(index) && Object.keys(index).length === tables.length && tables.every(key => object(index[key]))
        && ['categories', 'properties', 'nameMatches', 'idMatches'].every(key => Object.values(index[key]).every(Array.isArray));
}
function readIndex(file, identity, fingerprint) {
    try {
        const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
        if (saved?.schema === INDEX_SCHEMA && saved.fingerprint === fingerprint
            && JSON.stringify(saved.identity) === JSON.stringify(identity) && validIndex(saved.index)
            && digest(JSON.stringify(saved.index)) === saved.digest) return saved.index;
    } catch (error) {
        // Missing or malformed derived data can be rebuilt; inaccessible storage cannot.
        if (error.code !== 'ENOENT' && !(error instanceof SyntaxError)) throw error;
    }
}
function defaultCache() {
    const base = process.platform === 'win32' ? (process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData/Local'))
        : process.platform === 'darwin' ? path.join(os.homedir(), 'Library/Caches') : (process.env.XDG_CACHE_HOME || path.join(os.homedir(), '.cache'));
    return path.join(base, 'Inteyvat-Wiki', 'genshin-db');
}
function createContext(snapshot, options = {}) {
    if (!/^[a-f0-9]{64}$/.test(snapshot.snapshotId || '') || typeof snapshot.getRecord !== 'function' || typeof snapshot.keys !== 'function' || typeof snapshot.entries !== 'function' || typeof snapshot.getAuxiliary !== 'function')
        throw new Error('Expected a prepared GenshinData-scripts snapshot');
    return { snapshot, root: path.resolve(options.cacheRoot || process.env.GENSHIN_DB_CACHE || defaultCache()), indexes: new Map() };
}
function useProvider(snapshot, options = {}) {
    active = snapshot === undefined ? undefined : createContext(snapshot, options);
}
function nested(data, prop) {
    return prop.split('.').reduce((value, key) => value?.[key], data);
}
function categoryValues(data, prop, language) {
    let values;
    if (prop.includes('[].')) {
        const [array, child] = prop.split('[].');
        values = nested(data, array)?.map(item => nested(item, child));
    } else values = nested(data, prop);
    if (values === undefined || values === '') return [];
    if (prop === 'costs') values = Object.values(values).flat();
    if (prop === 'altrecipes') values = values.flat();
    if (!Array.isArray(values)) values = [values];
    return values.filter(value => value !== undefined && value !== null).map(value => {
        if (['costs', 'ingredients', 'recipe', 'altrecipes'].includes(prop)) return value.name;
        if (prop === 'birthday' && data.birthdaymmdd) {
            const [month, day] = data.birthdaymmdd.split('/');
            return new Date(Date.UTC(2000, month - 1, day)).toLocaleString(localeMap[language], { timeZone: 'UTC', month: 'long' });
        }
        return value;
    }).filter(value => value !== undefined);
}
function buildIndex(snapshot, language, folder) {
    const index = { namemap: {}, ids: {}, names: {}, aliases: {}, categories: {}, properties: {}, nameMatches: {}, idMatches: {} };
    function addMatch(table, key, filename) {
        if (!Object.hasOwn(table, key)) Object.defineProperty(table, key, { value: [], enumerable: true, writable: true, configurable: true });
        if (!table[key].includes(filename)) table[key].push(filename);
    }
    function put(table, key, value) { Object.defineProperty(table, key, { value, enumerable: true, writable: true, configurable: true }); }
    // Match the legacy indexer's code-unit filename order, not manifest locale order.
    // Only keys are retained; full records are still consumed one at a time.
    for (const filename of snapshot.keys(language, folder).sort()) {
        const data = snapshot.getRecord(language, folder, filename);
        const name = folder === 'interactions' ? filename : (data.name || '');
        put(index.namemap, filename, name);
        const ids = folder === 'interactions' ? interactionDialogIds(data, filename) : data.id === undefined ? [] : [data.id];
        for (const id of ids) {
            addMatch(index.idMatches, String(id), filename);
            if (!Object.hasOwn(index.ids, id)) put(index.ids, id, filename);
        }
        if (name) {
            const key = normalizeSearchText(name);
            if (key) {
                addMatch(index.nameMatches, key, filename);
                if (!Object.hasOwn(index.names, key)) put(index.names, key, filename);
            }
        }
        for (const prop of new Set([...(design.aliases[folder] || []), 'alias', 'dupealias'])) {
            const raw = nested(data, prop), values = Array.isArray(raw) ? raw : [raw];
            for (const value of values) if (value !== undefined && value !== '') {
                const key = normalizeSearchText(String(value));
                if (key) put(index.aliases, key, filename);
            }
        }
        for (const prop of design.indexByCategories[folder] || []) {
            for (const value of categoryValues(data, prop, language)) {
                const key = normalizeSearchText(String(value));
                if (!key) continue;
                addMatch(index.categories, key, filename);
                addMatch(index.properties, prop, value);
            }
        }
    }
    return index;
}
function getIndex(language, folder) {
    const state = contexts.getStore() || active;
    if (!state) return undefined;
    if (!/^[A-Za-z]+$/.test(language) || !/^[a-z]+$/.test(folder)) throw new Error('Invalid index language or folder');
    if (folder === 'interactions') language = 'Shared';
    const key = `${language}/${folder}`;
    if (state.indexes.has(key)) return state.indexes.get(key);
    // Capability failures are source errors, not damaged disk indexes; never suppress them.
    const identity = indexIdentity(state.snapshot, language, folder);
    const fingerprint = digest(JSON.stringify({ schema: INDEX_SCHEMA, identity }));
    const file = path.join(state.root, 'indexes', 'v2', fingerprint, `${key}.json`);
    let index = readIndex(file, identity, fingerprint);
    if (!index) {
        index = buildIndex(state.snapshot, language, folder);
        fs.mkdirSync(path.dirname(file), { recursive: true });
        const temporary = `${file}.${crypto.randomUUID()}.tmp`;
        let collision = false;
        try {
            try {
                fs.writeFileSync(temporary, JSON.stringify({ schema: INDEX_SCHEMA, identity, fingerprint,
                    digest: digest(JSON.stringify(index)), index }), { flag: 'wx' });
            } catch (error) {
                collision = error.code === 'EEXIST'; // Never remove another writer's temporary file.
                throw error;
            }
            try { fs.renameSync(temporary, file); }
            catch (error) {
                // On Windows another writer/reader may deny replacement. Accept
                // only an already-published, fully verified identical winner;
                // never delete the destination or write directly over it.
                const winner = ['EPERM', 'EACCES', 'EBUSY', 'EEXIST'].includes(error.code)
                    ? readIndex(file, identity, fingerprint) : undefined;
                if (!winner || digest(JSON.stringify(winner)) !== digest(JSON.stringify(index))) throw error;
            }
        }
        finally { if (!collision && fs.existsSync(temporary)) fs.unlinkSync(temporary); }
    }
    state.indexes.set(key, index);
    return index;
}
function buildIndexes(snapshot, options = {}) {
    if (typeof snapshot.catalog !== 'function') throw new Error('Snapshot does not provide a catalogue');
    const state = createContext(snapshot, options);
    const catalog = snapshot.catalog().filter(item => (!options.folders || options.folders.includes(item.folder))
        && (item.language === 'Shared' || !options.languages || options.languages.includes(item.language)));
    if (!catalog.length) throw new Error('No indexes match the snapshot selection');
    contexts.run(state, () => { for (const { language, folder } of catalog) getIndex(language, folder); });
    return { snapshotId: snapshot.snapshotId, indexes: catalog };
}
module.exports = { useProvider, getIndex, getSnapshot: () => (contexts.getStore() || active)?.snapshot,
    createContext, withContext: (context, callback) => contexts.run(context, callback), buildIndex, buildIndexes };
