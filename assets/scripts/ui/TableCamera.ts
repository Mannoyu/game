import { Camera, screen, Vec3 } from 'cc';
import { Ball } from '../gameplay/PhysicsTable';

const DEG = Math.PI / 180;
const OPENING_YAW = 35 * DEG;
const MAX_AIM_TURN = 420 * DEG;

/** World units are ball diameters. Orbit the cue, never the screen centre. */
export class TableCamera {
    private yaw = OPENING_YAW;
    private desired = this.yaw;
    private lift = 0;
    private liftSpeed = 0;
    private wasMoving = false;
    private edgeLift = 0;
    private readonly anchor = new Vec3();
    private readonly lastCue = new Vec3();
    private readonly eye = new Vec3();
    private readonly focus = new Vec3();
    readonly forward = new Vec3();
    private aspect = 0;

    constructor(readonly camera: Camera) {
        camera.projection = Camera.ProjectionType.PERSPECTIVE;
        camera.fovAxis = Camera.FOVAxis.VERTICAL;
        camera.near = .42;
        camera.far = 100;
    }

    reset(cue: Ball) {
        this.yaw = this.desired = OPENING_YAW;
        this.lift = this.liftSpeed = this.edgeLift = 0;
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

    update(dt: number, cue: Ball, moving: boolean, locked: boolean, aim?: Readonly<Vec3>, rageView = !!aim) {
        const { width, height } = screen.windowSize;
        const aspect = width / Math.max(1, height);
        if (!rageView && locked && aspect === this.aspect) return;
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
        } else {
            const delta = this.desired - this.yaw;
            this.yaw += Math.atan2(Math.sin(delta), Math.cos(delta)) * (1 - Math.exp(-7 * dt));
        }

        // Retaking a rolling cue stops physics. Keep one elevated framing across the chain.
        const targetLift = moving || rageView ? 1 : 0;
        // Analytic critically damped crane. Keep the same velocity when a shot reverses the move.
        const frequency = targetLift ? 11 : 8;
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
        if (Vec3.distance(this.anchor, cue.position) > 4) this.anchor.set(cue.position);
        else Vec3.lerp(this.anchor, this.anchor, cue.position, 1 - Math.exp(-15 * dt));
        this.forward.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
        const portrait = Math.min(1, .62 / aspect);
        // A raised butt would hide the contact point if viewed along the shaft.
        const gap = Math.min(6 - Math.abs(cue.position.x), 12 - Math.abs(cue.position.z));
        const nearRail = Math.min(1, Math.max(0, (1.34 - gap) / .84));
        this.edgeLift += (nearRail - this.edgeLift) * (1 - Math.exp(-12 * dt));
        // A lower address angle shows the apron and the depth of the near pockets.
        // The lens stays fixed during the shot. Dolly out with the crane to reveal the banks.
        const pitch = (31 + Math.max(20 * this.lift, 31 * this.edgeLift)) * DEG;
        const distance = 13.65 + portrait * 3.25 + this.lift * 6.05;
        const lead = (1.5 + portrait * .54) * (1 - .69 * this.lift);
        Vec3.scaleAndAdd(this.focus, this.anchor, this.forward, lead);
        Vec3.scaleAndAdd(this.eye, this.focus, this.forward, -distance * Math.cos(pitch));
        this.eye.y = distance * Math.sin(pitch);
        this.camera.fov = 24 + portrait * 12.5;
        this.camera.node.setPosition(this.eye);
        this.camera.node.lookAt(this.focus);
        // Input, target rings and minimap must observe the same pose this frame.
        this.camera.camera.update();
    }
}
