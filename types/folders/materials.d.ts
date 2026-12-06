declare module "@inteyvat-wiki/genshin-db" {
	export interface Material {
		id: number;
		name: string;
		dupealias?: string; // Key Sigil, Cake for Traveler
		rarity?: 1 | 2 | 3 | 4 | 5; // not every material has this
		sortRank: number;
		/** MaterialCodex display order; absent for materials outside the archive. */
		sortOrder?: number;

		description: string;
		fullDescription: string;
		category: 'ADSORBATE' | 'AVATAR_MATERIAL' | 'CONSUME' | 'CONSUM_BATCH_USE' | 'ELEM_CRYSTAL' | 'EXCHANGE' | 'EXP_FRUIT' | 'FISH_BAIT' | 'FISH_ROD' | 'NONE' | 'NOTICE_ADD_HP' | 'WEAPON_EXP_STONE' | 'WOOD' | 'WIDGET' | 'CHEST' | 'CHEST_BATCH_USE'; // enum
		/** Translated type label; some material records have no type description text. */
		typeText?: string;

		dropDomainId?: number;
		dropDomainName?: string;
		daysOfWeek?: string[]; // for domain

		sources: string[];

		images: {
			filename_icon: string;
		};
	}
}
