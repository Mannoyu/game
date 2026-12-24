import { sys } from 'cc';

export type Finish = 'cloth' | 'frame' | 'balls';
export type Outfit = Record<Finish, number>;
type Progress = { gold: number, pockets: number, combo: number, wins: number };
export interface Skin {
    name: string;
    color: string;
    metal?: string;
    goal?: keyof Progress;
    target?: number;
}

// Indices are persistent finish IDs, also used by ClubSurface.effect.
export const finishes: Record<Finish, Skin[]> = {
    cloth: [
        { name: '翡翠绿', color: '#20896e' },
        { name: '赛事蓝', color: '#207abb' },
        { name: '勃艮第红', color: '#9f3047', goal: 'gold', target: 24 },
        { name: '暮光紫', color: '#634b9d', goal: 'combo', target: 6 },
    ],
    frame: [
        { name: '胡桃鎏金', color: '#964a23', metal: '#e3a252' },
        { name: '枫木银边', color: '#dfab74', metal: '#bdcdda', goal: 'gold', target: 12 },
        { name: '墨檀玫瑰金', color: '#513337', metal: '#ea9272', goal: 'pockets', target: 6 },
        { name: '黑曜王冠', color: '#29313d', metal: '#ffc75c', goal: 'wins', target: 1 },
    ],
    balls: [
        { name: '象牙经典', color: '#fff8df' },
        { name: '红点职业', color: '#c02c25' },
        { name: '复古环带', color: '#275ea2', goal: 'gold', target: 40 },
        { name: '极光珠母', color: '#62dccd', goal: 'gold', target: 100 },
    ],
};

const key = 'ragebreak.club.v1';
const goals = { gold: '累计金币', pockets: '累计进袋', combo: '单杆连击', wins: '十波通关' };
export const categories: Finish[] = ['cloth', 'frame', 'balls'];

export class ClubStyle {
    readonly progress: Progress = { gold: 0, pockets: 0, combo: 0, wins: 0 };
    readonly equipped: Outfit = { cloth: 0, frame: 0, balls: 0 };
    readonly fresh = new Set<Skin>();
    persistent = true;

    constructor() {
        try {
            const data = JSON.parse(sys.localStorage.getItem(key) || '{}');
            for (const stat of Object.keys(this.progress) as (keyof Progress)[]) {
                const value = data?.progress?.[stat];
                if (Number.isSafeInteger(value) && value > 0) this.progress[stat] = value;
            }
            for (const group of categories) {
                const id = data?.equipped?.[group];
                if (Number.isInteger(id) && this.unlocked(finishes[group][id])) this.equipped[group] = id;
            }
        } catch {
            this.persistent = false;
        }
    }

    private save() {
        try {
            sys.localStorage.setItem(key, JSON.stringify({ progress: this.progress, equipped: this.equipped }));
            this.persistent = true;
        } catch {
            this.persistent = false;
        }
    }

    unlocked(skin: Skin | undefined) {
        return !!skin && (!skin.goal || this.progress[skin.goal] >= skin.target!);
    }

    requirement(skin: Skin) {
        if (!skin.goal) return '初始拥有';
        return goals[skin.goal] + '  ' + Math.min(this.progress[skin.goal], skin.target!) + '/' + skin.target;
    }

    record(gold: number, pockets: number, combo: number, won: boolean) {
        const current = this.progress;
        if (!gold && !pockets && combo <= current.combo && !won) return;
        const before = { ...current };
        current.gold += gold;
        current.pockets += pockets;
        current.combo = Math.max(current.combo, combo);
        if (won) current.wins++;
        for (const group of categories) {
            for (const skin of finishes[group]) {
                if (skin.goal && before[skin.goal] < skin.target! && this.unlocked(skin)) this.fresh.add(skin);
            }
        }
        this.save();
    }

    equip(group: Finish, id: number) {
        if (!this.unlocked(finishes[group][id])) return;
        this.equipped[group] = id;
        this.save();
    }
}
