import type {CombatTalentDetail, PassiveTalentDetail} from '@inteyvat-wiki/genshin-db';

declare const passive: PassiveTalentDetail;
declare const combat: CombatTalentDetail;
const passiveValue: number = passive.parameters.param1;
const levels: number[] = combat.attributes.parameters.param1;
// @ts-expect-error passive talent parameters do not vary by skill level.
const passiveLevels: number[] = passive.parameters.param1;
// @ts-expect-error combat talent parameters include every skill level.
const combatValue: number = combat.attributes.parameters.param1;
void [passiveValue, levels, passiveLevels, combatValue];
