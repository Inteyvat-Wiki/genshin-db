declare module "@inteyvat-wiki/genshin-db" {
	export enum Language {
		ChineseSimplified  = "ChineseSimplified",
		ChineseTraditional = "ChineseTraditional",
		English            = "English",
		French             = "French",
		German             = "German",
		Indonesian         = "Indonesian",
		Italian            = "Italian",
		Japanese           = "Japanese",
		Korean             = "Korean",
		Portuguese         = "Portuguese",
		Russian            = "Russian",
		Spanish            = "Spanish",
		Thai               = "Thai",
		Turkish            = "Turkish",
		Vietnamese         = "Vietnamese"
	}

	export enum Folder {
		characters     = "characters",
		talents        = "talents",
		constellations = "constellations",

		weapons        = "weapons",

		materials      = "materials",
		questitems     = "questitems",
		foods          = "foods",
		crafts         = "crafts",
		weaponmaterialtypes = "weaponmaterialtypes",
		talentmaterialtypes = "talentmaterialtypes",

		artifacts      = "artifacts",
		domains        = "domains",
		enemies        = "enemies",
		animals        = "animals",

		outfits        = "outfits",
		weaponskins    = "weaponskins",
		windgliders    = "windgliders",
		namecards      = "namecards",
		geographies    = "geographies",
		maps           = "maps",
		regionintros   = "regionintros",
		chapters       = "chapters",
		books          = "books",
		documents      = "documents",
		interactions   = "interactions",
		npcs           = "npcs",
		serenitea      = "serenitea",
		tcg            = "tcg",
		miliastra      = "miliastra",
		misc           = "misc",
		tasksubtitles  = "tasksubtitles",

		achievements   = "achievements",
		achievementgroups = "achievementgroups",

		adventureranks = "adventureranks",

		emojis         = "emojis",
		voiceovers     = "voiceovers",

		/** @deprecated */
		rarity         = "rarity",
		elements       = "elements",

		tcgactioncards    = "tcgactioncards",
		tcgcardbacks      = "tcgcardbacks",
		tcgcardboxes      = "tcgcardboxes",
		tcgcharactercards = "tcgcharactercards",
		tcgdetailedrules  = "tcgdetailedrules",
		tcgenemycards     = "tcgenemycards",
		tcgkeywords       = "tcgkeywords",
		tcglevelrewards   = "tcglevelrewards",
		tcgstatuseffects  = "tcgstatuseffects",
		tcgsummons        = "tcgsummons"
	}

	export enum MatchType {
		None = "none",
		Ids = "ids",
		Names = "names",
		AltNames = "altnames",
		Aliases = "aliases",
		Categories = "categories"
	}
}
