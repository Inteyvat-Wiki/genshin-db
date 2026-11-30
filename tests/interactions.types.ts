import type { Interaction } from '@inteyvat-wiki/genshin-db';

declare const record: Interaction;
const ids: number[] = record.dialogIds;
const rawAction: unknown = record.group;
// @ts-expect-error a raw legacy script is not a normalized interaction.
const legacy: Interaction = { group: [] };
void [ids, rawAction, legacy];
