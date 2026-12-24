// Each wave draws from the same numbered ball pool, with a distinct enemy mix.
export const waves = [
    { basic: 5, fast: 0, heavy: 0, black: 0 },
    { basic: 5, fast: 2, heavy: 0, black: 0 },
    { basic: 5, fast: 2, heavy: 1, black: 1 },
    { basic: 5, fast: 4, heavy: 1, black: 1 },
    { basic: 6, fast: 2, heavy: 3, black: 2 },
    { basic: 6, fast: 6, heavy: 2, black: 1 },
    { basic: 6, fast: 4, heavy: 4, black: 2 },
    { basic: 7, fast: 5, heavy: 3, black: 3 },
    { basic: 6, fast: 7, heavy: 4, black: 3 },
    { basic: 6, fast: 6, heavy: 5, black: 4 },
];

export const monsters = [
    { hp: 10, speed: .7, mass: 1 },
    { hp: 8, speed: 1, mass: 1 },
    { hp: 21, speed: .48, mass: 1.5 },
    { hp: 36, speed: .62, mass: 1.15 },
];

export function stats(number: number) {
    if (number === 8) return monsters[3];
    if (number >= 6) return monsters[2];
    return monsters[number >= 4 ? 1 : 0];
}

export const skills = [
    { name: '分裂母球', color: '#80e3ff', values: [.5, .65, .8], description: (v: number) => '首撞分裂两球，伤害 ' + Math.round(v * 100) + '%' },
    { name: '爆炸黑八', color: '#ff9667', values: [8, 12, 16], description: (v: number) => '进袋爆炸，范围伤害 ' + v },
    { name: '无限库边', color: '#ffcd69', values: [.25, .35, .45], description: (v: number) => '碰库增伤 ' + Math.round(v * 100) + '%，上限 4 层' },
    { name: '磁力袋口', color: '#71ebbc', values: [1.5, 1.8, 2.1], description: (v: number) => '吸引 ' + v + ' 球径内的怪物' },
];

export const rage = {
    max: 100,
    hit: 5,
    kill: 8,
    pocket: 14,
    duration: 4,
    aimRate: .18,
    flightRate: .6,
};

export const goods = [
    { name: '急救包', price: 6, benefit: '生命 +1', color: '#ff9387' },
    { name: '强力杆头', price: 10, benefit: '撞击 +12%', color: '#ffce7c' },
    { name: '能量饮料', price: 5, benefit: '狂暴 +25', color: '#79edce' },
] as const;
