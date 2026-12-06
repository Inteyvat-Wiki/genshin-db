declare module "@inteyvat-wiki/genshin-db" {
    /** Public query compatibility, including immutable older enriched snapshots.
     * New table-only snapshots never create resource or map_place records.
     * map_icon is also a real table kind (the Wiki can attach art or add layer badges).
     */
    export type MapRecordKind = 'scene' | 'world_area' | 'map_area' | 'layer_group' | 'floor' | 'layer'
        | 'label' | 'point' | 'point_collection' | 'level_tag' | 'scene_tag' | 'limit_region' | 'open_state' | 'quest_event'
        | 'map_tag' | 'map_icon' | 'map_settings' | 'resource'
        | 'viewpoint' | 'npc_instance' | 'layer_region' | 'ability_map' | 'boundary_geometry' | 'map_trigger' | 'map_place' | 'cross_scene_entry';

    export type MapSourceRecordKind = Exclude<MapRecordKind, 'resource' | 'map_place'>;
    export interface MapSourceRecord extends MapRecord { kind: MapSourceRecordKind }
    /** Localized, read-only source references for native surface/layer map labels. */
    export interface MapLabelTextRecord extends MapSourceRecord {
        id: 'map-settings-label-text';
        kind: 'map_settings';
        data: { entries: Record<string, { hash: string; text: string }> };
    }
    export function getRecord(folder: 'maps', key: 'map-settings-label-text', options?: { language?: string }): MapLabelTextRecord | undefined;

    /** Queryable record, including legacy enriched snapshot data; not a Wiki display document or a visibility predicate. */
    export interface MapRecord {
        schema: 1;
        /** Kind-qualified source identity; unrelated ID namespaces never collapse. */
        id: string;
        kind: MapRecordKind;
        name: string;
        description: string;
        texts: Array<{ role: string; text: string; hash?: string }>;
        relations: Array<{ role: string; category: string; id: string }>;
        /** Kind-specific parsed data. Consumers must explicitly narrow and map accepted fields. */
        data: Record<string, unknown>;
        source: { file: string; id: string; hashes: string[]; fields: string[] };
        diagnostics: string[];
    }
}
