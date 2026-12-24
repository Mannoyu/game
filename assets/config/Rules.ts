export const waves = [
    { ordinary: 5, black: 0 },
    { ordinary: 8, black: 0 },
    { ordinary: 10, black: 1 },
    { ordinary: 14, black: 2 },
    { ordinary: 18, black: 3 },
];

export const monsters = [
    { hp: 10, speed: .7, mass: 1 },
    { hp: 8, speed: 1, mass: 1 },
    { hp: 20, speed: .45, mass: 1.5 },
    { hp: 40, speed: .6, mass: 1 },
];

export function stats(number: number) {
    if (number === 8) return monsters[3];
    if (number >= 6) return monsters[2];
    return monsters[number >= 4 ? 1 : 0];
}

export const skills = [
    { name: '分裂母球', color: '#80e3ff', values: [.5, .65, .8], description: (v: number) => '首撞分出两球，造成 ' + Math.round(v * 100) + '% 伤害' },
    { name: '爆炸黑八', color: '#ff9667', values: [8, 12, 16], description: (v: number) => '怪物进袋，对周围造成 ' + v + ' 点伤害' },
    { name: '无限库边', color: '#ffcd69', values: [.5, .65, .8], description: (v: number) => '每次碰库伤害 +' + Math.round(v * 100) + '%，最多四层' },
    { name: '磁力袋口', color: '#71ebbc', values: [1.5, 1.8, 2.1], description: (v: number) => '吸引距袋口 ' + v + ' 个球径内的怪物' },
];

export const rage = {
    max: 100,
    hit: 8,
    kill: 12,
    pocket: 18,
    duration: 4.5,
    aimRate: .18,
    flightRate: .6,
};

export const goods = [
    { name: '急救包', price: 4, benefit: '生命 +1' },
    { name: '强力杆头', price: 9, benefit: '撞击 +15%' },
    { name: '能量饮料', price: 5, benefit: '狂暴 +25' },
] as const;
