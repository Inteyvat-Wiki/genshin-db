declare module "@inteyvat-wiki/genshin-db" {
    /** Row projection; different tables can contain different text for the same dialog ID. */
    export interface TaskSubtitleDialogRow {
        source: string;
        listIndex?: number;
        contentHashes: number[];
        speakerTitleHash?: number;
        role?: {type: string; id?: string | number};
    }
    /** Pure table inputs, by shard ID (1 + floor(source ID or text hash / 1000) % 64).
     * IDs inside the dictionaries are source IDs; textMap contains unchanged localized strings.
     * No Lua-derived fields, presentation step numbers, or joined subtitles. */
    export interface TaskSubtitleRecord {
        id: number;
        name: string;
        kind: 'subtitle_tables';
        dialogs: Record<string, TaskSubtitleDialogRow[]>;
        groups: Record<string, {source: string; type?: string; dialogIds: number[]}[]>;
        reminders: Record<string, {contentHash?: number; speakerHash?: number; showTime?: number; nextReminderId?: number}>;
        npcNameHashes: Record<string, number>;
        textMap: Record<string, string>;
    }
}
