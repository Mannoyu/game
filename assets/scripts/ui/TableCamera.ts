import { Camera, Component, rendering, screen, Vec3 } from 'cc';
import { Ball } from '../gameplay/PhysicsTable';

const DEG = Math.PI / 180;
const OPENING_YAW = 35 * DEG;
const MAX_AIM_TURN = 420 * DEG;

// Creator registers this component with the Builtin pipeline in the internal bundle.
type ShadingSettings = Component & { shadingScaleEnable: boolean; shadingScale: number };

/** World units are ball diameters. Orbit the cue, never the screen centre. */
export class TableCamera {
    private yaw = OPENING_YAW;
    private desired = this.yaw;
    private lift = 0;
    private liftSpeed = 0;
    private approach = 0;
    private closeUp = 0;
    private panSpeed = 0;
    private wasMoving = false;
    private edgeLift = 0;
    private readonly anchor = new Vec3();
    private readonly tracking = new Vec3();
    private readonly lastCue = new Vec3();
    private readonly eye = new Vec3();
    private readonly focus = new Vec3();
    readonly forward = new Vec3();
    private aspect = 0;

    constructor(readonly camera: Camera, private readonly balls: readonly Ball[]) {
        camera.projection = Camera.ProjectionType.PERSPECTIVE;
        camera.fovAxis = Camera.FOVAxis.VERTICAL;
        camera.near = .42;
        camera.far = 100;
    }

    limitScenePixels(reductions: number) {
        // Only the 3D pass is scaled. The HUD and touch rays use the native window.
        const { width, height } = this.camera.camera.window;
        const pixels = width * height;
        if (!pixels) return;
        const budget = Math.max(480000, Math.min(pixels, 1440000) * .7 ** reductions);
        const scale = Math.min(1, Math.sqrt(budget / pixels));
        const node = this.camera.node;
        let settings = node.getComponent<ShadingSettings>('BuiltinPipelineSettings');
        if (!settings && scale === 1) return;
        if (!settings) settings = node.addComponent<ShadingSettings>('BuiltinPipelineSettings');
        if (settings.shadingScale === scale && settings.shadingScaleEnable === (scale < 1)) return;
        settings.shadingScale = scale;
        settings.shadingScaleEnable = scale < 1;
        rendering.forceResizeAllWindows();
    }

    reset(cue: Ball) {
        this.yaw = this.desired = OPENING_YAW;
        this.lift = this.liftSpeed = this.edgeLift = 0;
        this.approach = 1;
        this.panSpeed = this.closeUp = 0;
        this.wasMoving = false;
        this.anchor.set(cue.position);
        this.lastCue.set(cue.position);
        this.update(0, cue, false, false);
    }

    face(cue: Ball, x: number, z: number) {
        const dx = cue.position.x - x;
        const dz = cue.position.z - z;
        if (dx*dx + dz*dz > .16) this.desired = Math.atan2(dx, dz);
    }

    // Ease towards a group only when it is in the current line of play.
    // Side and rear balls must not pull the camera off a distant shot.
    private nearTarget(cue: Ball) {
        let distance = 4;
        for (const ball of this.balls) {
            if (ball.role !== 'enemy') continue;
            const dx = ball.position.x - cue.position.x;
            const dz = ball.position.z - cue.position.z;
            const depth = dx * this.forward.x + dz * this.forward.z;
            const side = Math.abs(dx * this.forward.z - dz * this.forward.x);
            distance = Math.min(distance, Math.hypot(dx, dz) + 2 * Math.max(0, side - .42 * depth));
        }
        const t = Math.min(1, (4 - distance) / 2.25);
        return t * t * (3 - 2 * t);
    }

    update(dt: number, cue: Ball, moving: boolean, locked: boolean, aim?: Readonly<Vec3>, rageView = !!aim) {
        const { width, height } = screen.windowSize;
        const aspect = width / Math.max(1, height);
        if (!rageView && locked && aspect === this.aspect) {
            this.panSpeed = 0;
            return;
        }
        this.aspect = aspect;
        if (!rageView && !moving && this.wasMoving) this.face(cue, 0, 0);
        this.wasMoving = moving;

        if (rageView && locked) {
            if (aim) {
                const delta = Math.atan2(-aim.x, -aim.z) - this.yaw;
                const turn = Math.atan2(Math.sin(delta), Math.cos(delta)) * (1 - Math.exp(-12 * dt));
                const limit = MAX_AIM_TURN * Math.min(dt, .05);
                this.yaw += Math.max(-limit, Math.min(limit, turn));
            }
            // Discard unfinished rotation at release, including a quick flick or a cancelled drag.
            this.desired = this.yaw;
            this.panSpeed = 0;
        } else {
            const delta = this.desired - this.yaw;
            const arc = Math.atan2(Math.sin(delta), Math.cos(delta));
            // Ease into a turn as well as out of it, especially after a bank shot.
            const speed = Math.min(12, 6.4 / Math.max(.01, Math.abs(arc)) + 5);
            const fade = Math.exp(-speed * dt);
            const move = (this.panSpeed - speed * arc) * dt;
            this.yaw += arc - (arc - move) * fade;
            this.panSpeed = (this.panSpeed - speed * move) * fade;
        }

        // Retaking a rolling cue stops physics. Keep one elevated framing across the chain.
        const targetLift = moving || rageView ? 1 : 0;
        // Analytic critically damped crane. Keep the same velocity when a shot reverses the move.
        const frequency = targetLift ? 9.4 : 6.4;
        const decay = Math.exp(-frequency * dt);
        const offset = this.lift - targetLift;
        const travel = (this.liftSpeed + frequency * offset) * dt;
        this.lift = targetLift + (offset + travel) * decay;
        this.liftSpeed = (this.liftSpeed - frequency * travel) * decay;
        if (rageView) {
            // Track displacement even before the drag crosses the input dead zone.
            this.anchor.x += cue.position.x - this.lastCue.x;
            this.anchor.z += cue.position.z - this.lastCue.z;
        }
        this.lastCue.set(cue.position);
        // Lead the moving ball by the tracking delay. On a rebound this settles
        // independently of the camera heading and never rotates the input axes.
        const lookAhead = moving && !rageView ? Math.min(.079, 1.42 / Math.max(1, cue.velocity.length())) : 0;
        Vec3.scaleAndAdd(this.tracking, cue.position, cue.velocity, lookAhead);
        if (Vec3.distance(this.anchor, cue.position) > 4) this.anchor.set(cue.position);
        else Vec3.lerp(this.anchor, this.anchor, this.tracking, 1 - Math.exp(-14 * dt));
        this.forward.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
        const portrait = Math.min(1, .62 / aspect);
        // A raised butt would hide the contact point if viewed along the shaft.
        const gap = Math.min(6 - Math.abs(cue.position.x), 12 - Math.abs(cue.position.z));
        const nearRail = Math.min(1, Math.max(0, (1.34 - gap) / .84));
        this.edgeLift += (nearRail - this.edgeLift) * (1 - Math.exp(-12 * dt));
        // A longer lens compresses the near rail and the target group. Ease
        // back from the opening close-up, then crane out for moving balls.
        this.approach *= Math.exp(-(moving ? 7 : 1.78) * dt);
        const wide = Math.min(1, Math.max(0, (aspect - .85) / .75));
        const target = moving || rageView ? 0 : this.nearTarget(cue);
        this.closeUp += (target - this.closeUp) * (1 - Math.exp(-5.4 * dt));
        // A shallow rise in landscape keeps the far group above the cue in frame.
        const address = 28 - wide + (3.63 - 1.28 * wide) * this.closeUp;
        const pitch = Math.max(address + (49 - address) * this.lift,
            address + (62 - address) * this.edgeLift, address + (31.63 - address) * this.approach) * DEG;
        const distance = 18.76 + portrait * 6.12 + this.lift * 8.25 - this.approach * 1.25 - 1.27 * this.closeUp;
        const lead = (1.26 + portrait * 1.12 + .59 * wide - .38 * this.approach - 1.04 * this.closeUp) * (1 - .58 * this.lift);
        Vec3.scaleAndAdd(this.focus, this.anchor, this.forward, lead);
        Vec3.scaleAndAdd(this.eye, this.focus, this.forward, -distance * Math.cos(pitch));
        this.eye.y = distance * Math.sin(pitch);
        this.camera.fov = 14.79 + portrait * 7.8;
        this.camera.node.setPosition(this.eye);
        this.camera.node.lookAt(this.focus);
        // Input, target rings and minimap must observe the same pose this frame.
        this.camera.camera.update();
    }
}
