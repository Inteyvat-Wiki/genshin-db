declare module "@inteyvat-wiki/genshin-db" {
	export interface Interaction {
		/** Distinct positive dialog IDs from DIALOG and DIALOG_SELECT actions, in encounter order. */
		dialogIds: number[];
		[key: string]: unknown;
	}
}
