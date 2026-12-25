import { AudioClip, AudioSource, game, isValid, Node, resources, sys } from 'cc';
import type { Battle } from '../combat/Battle';
import type { PhysicsTable } from '../gameplay/PhysicsTable';

const clips = ['draw', 'strike', 'click', 'clack', 'rail', 'roll', 'pocket', 'blast', 'hurt', 'upgrade', 'rage'] as const;
type Sound = typeof clips[number];
const muteKey = 'ragebreak.muted';

export class TableSound {
    private readonly sources = new Map<Sound, AudioSource>();
    private readonly group = new Node('Table sounds');
    private lastCollision = -Infinity;
    private rollLevel = 0;
    private silent = false;

    constructor(root: Node) {
        try {
            this.silent = sys.localStorage.getItem(muteKey) === '1';
        } catch { /* Storage can be unavailable in a private session. */ }

        this.group.parent = root;
        // A persistent source per clip avoids opening a new WeChat audio context on impact.
        for (const name of clips) {
            resources.load('sounds/' + name, AudioClip, (error, clip) => {
                if (!isValid(this.group, true)) return;
                if (error) {
                    console.warn('Sound unavailable', name, error);
                    return;
                }
                const node = new Node(name);
                const source = node.addComponent(AudioSource);
                source.playOnAwake = false;
                source.loop = name === 'roll';
                source.clip = clip.addRef();
                node.once(Node.EventType.NODE_DESTROYED, () => clip.decRef());
                node.parent = this.group;
                this.sources.set(name, source);
            });
        }
    }

    get muted() { return this.silent; }

    toggle() {
        this.silent = !this.silent;
        if (this.silent) this.stop();
        else this.play('click', .48);
        try {
            sys.localStorage.setItem(muteKey, this.silent ? '1' : '0');
        } catch { /* The current session still honours the toggle. */ }
    }

    private play(name: Sound, volume: number) {
        if (this.silent) return;
        const source = this.sources.get(name);
        if (!source) return;
        source.volume = volume;
        source.play();
    }

    draw() { this.play('draw', .14); }
    strike(power: number) { this.play('strike', .2 + .76 * Math.sqrt(power)); }
    upgrade() { this.play('upgrade', .48); }
    rage() { this.play('rage', .48); }

    private roll(speed: number) {
        // Quantise volume changes to limit calls across the mini-game audio bridge.
        const level = Math.min(20, Math.floor(speed));
        if (level === this.rollLevel) return;
        const source = this.sources.get('roll');
        if (!source) return;
        if (level === 0) source.stop();
        else {
            source.volume = level * .006;
            if (!this.rollLevel) source.play();
        }
        this.rollLevel = level;
    }

    // Ignore slow enemy movement and let short clusters ring out between contacts.
    private impact(ball: number, rail: number) {
        if (Math.max(ball, rail) <= 1.2) return;
        const now = game.totalTime;
        if (now - this.lastCollision < 36) return;
        this.lastCollision = now;
        if (ball >= rail) {
            const strength = Math.min(1, ball / 19);
            this.play(ball > 9 ? 'clack' : 'click', .11 + .74 * Math.sqrt(strength));
        } else {
            this.play('rail', .08 + .38 * Math.min(1, rail / 15));
        }
    }

    update(table: PhysicsTable, battle: Battle, cueSpeed: number) {
        if (this.silent) return;
        this.roll(cueSpeed);
        this.impact(table.ballImpact, table.railImpact);
        let pocket = false, hurt = false, blast = 0;
        for (const event of battle.events) {
            if (event.kind === 'sink') pocket = true;
            if (event.kind === 'blast') blast = Math.max(blast, event.value);
            if (event.kind === 'hurt') {
                hurt = true;
                if (event.source === event.target) pocket = true;
            }
        }
        if (pocket) this.play('pocket', .63);
        if (hurt) this.play('hurt', .39);
        if (blast) this.play('blast', blast > 2.2 ? .43 : .28);
    }

    stop() {
        this.rollLevel = 0;
        for (const source of this.sources.values()) {
            if (source.isValid) source.stop();
        }
    }

    dispose() {
        if (isValid(this.group, true)) this.group.destroy();
        this.sources.clear();
    }
}
