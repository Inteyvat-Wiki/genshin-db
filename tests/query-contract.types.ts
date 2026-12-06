/// <reference path="../types/index.d.ts" />
import * as db from '@inteyvat-wiki/genshin-db';

const categories: string[] | undefined = db.categories('names', db.Folder.materials);
const alias: typeof db.categories = db.category;
declare const cost: db.Items, material: db.Material, enemy: db.Enemy;
const id: number = cost.id;
const sources: string[] = material.sources;
const security: 'BOSS' | 'ELITE' | 'COMMON' = enemy.enemyType;
void [categories, alias, id, sources, security];
