declare module '@inteyvat-wiki/genshin-db' {
    export interface RegionIntroBackground {
        file: string;
        sha256: string;
        width: number;
        height: number;
    }

    /** Client activity preview, not a map record or world-area boundary. */
    export interface RegionIntro {
        /** The originating activity's ID; the English title determines the filename. */
        id: number;
        name: string;
        description: string;
        /** Original activity release, not the snapshot-derived record version. */
        releaseVersion: string;
        backgroundImages: RegionIntroBackground[];
        source: { file: string; hashes: string[]; fields: string[] };
    }
}
