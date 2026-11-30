const fs = require('node:fs');
const path = require('node:path');
const { interactionDialogIds } = require('../../src/helper');
const { writeJsonIfDifferent } = require('./helper');

function makeInteractionIndex(root = path.resolve(__dirname, '../../src/data/interactions'), output = '../../src/data/index/interactions.json') {
	if (!fs.existsSync(root)) return;

	const index = {
		namemap: {},
		ids: {},
		names: {},
		aliases: {},
		categories: {},
		properties: {}
	};

	function addFiles(directory, relativeDirectory = '') {
		for (const entry of fs.readdirSync(directory, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
			const relativePath = relativeDirectory
				? `${relativeDirectory}/${entry.name}`
				: entry.name;
			const absolutePath = path.join(directory, entry.name);

			if (entry.isDirectory()) {
				addFiles(absolutePath, relativePath);
			} else if (entry.isFile() && entry.name.endsWith('.json')) {
				const filename = relativePath.slice(0, -'.json'.length);
				index.namemap[filename] = filename;
				const data = JSON.parse(fs.readFileSync(absolutePath, 'utf8'));
				for (const id of interactionDialogIds(data, filename)) index.ids[id] = filename;
			}
		}
	}

	addFiles(root);
	writeJsonIfDifferent(output, index);
}

module.exports = makeInteractionIndex;
