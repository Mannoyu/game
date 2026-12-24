import { skills } from '../../config/Rules';

export class Skills {
    readonly levels = skills.map(() => 0);
    pending = 0;
    choices: number[] = [];
    banks = 0;
    splitUsed = false;

    get split() { return this.value(0); }
    get explosion() { return this.value(1); }
    get bankBonus() { return 1 + this.banks * this.value(2); }
    get magnet() { return this.value(3); }

    private value(id: number) {
        return skills[id].values[this.levels[id] - 1] || 0;
    }

    grant() {
        const remaining = skills.reduce((sum, skill, i) => sum + skill.values.length - this.levels[i], 0);
        this.pending = Math.min(remaining, this.pending + 1);
    }

    offer() {
        if (!this.pending) return false;
        if (this.choices.length) return true;
        const pool = skills.map((_, i) => i).filter(i => this.levels[i] < skills[i].values.length);
        if (!pool.length) {
            this.pending = 0;
            return false;
        }
        this.choices = [];
        while (pool.length && this.choices.length < 3) {
            const index = Math.floor(Math.random() * pool.length);
            this.choices.push(pool.splice(index, 1)[0]);
        }
        return true;
    }

    choose(id: number) {
        if (this.choices.indexOf(id) < 0) return false;
        this.choices.length = 0;
        this.levels[id]++;
        this.pending--;
        return true;
    }
}
