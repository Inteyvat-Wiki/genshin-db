declare module "@inteyvat-wiki/genshin-db" {
	export interface Document {
		id: number;
		alias: string;
		name: string;
		documentKind: 'standalone' | 'weapon' | 'artifact' | 'book';
		dupealias?: string;
		content: string[];
	}
}
