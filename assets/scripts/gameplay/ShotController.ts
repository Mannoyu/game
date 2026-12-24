import { Camera, EventTouch, input, Input, Mat4, screen, Vec2, Vec3 } from 'cc';

const STROKE = .055;

export class ShotController {
    finger: number | null = null;
    readonly direction = new Vec3();
    power = 0;
    private stroke = 0;
    contact = false;

    get striking() { return this.stroke > 0; }
    get drawPower() { return this.striking ? this.power * (1 - (1 - this.stroke / STROKE) ** 2) : this.power; }
    private readonly origin = new Vec2();
    private readonly anchor = new Vec3();
    private readonly inverseView = new Mat4();
    private readonly eye = new Vec3();
    private readonly centre = new Vec3();
    private captured = false;
    orbit = false;

    constructor(private camera: Camera, private cue: () => Readonly<Vec3>, private canAim: () => boolean,
        private claim: () => boolean, private fire: (impulse: Vec3) => void, private ui: (point: Vec2) => boolean) {}

    enable() {
        input.on(Input.EventType.TOUCH_START, this.begin, this);
        input.on(Input.EventType.TOUCH_MOVE, this.drag, this);
        input.on(Input.EventType.TOUCH_END, this.release, this);
        input.on(Input.EventType.TOUCH_CANCEL, this.cancelTouch, this);
    }

    disable() {
        input.off(Input.EventType.TOUCH_START, this.begin, this);
        input.off(Input.EventType.TOUCH_MOVE, this.drag, this);
        input.off(Input.EventType.TOUCH_END, this.release, this);
        input.off(Input.EventType.TOUCH_CANCEL, this.cancelTouch, this);
        this.reset();
    }

    // Commit the impulse on the frame where the tip reaches the ball.
    updateStroke(dt: number) {
        this.contact = false;
        if (!this.striking) return;
        this.stroke = Math.max(0, this.stroke - dt);
        if (this.striking) return;
        if (this.canAim()) {
            this.contact = true;
            this.fire(this.direction.clone().multiplyScalar(this.power * 24));
        }
        this.power = 0;
        this.orbit = false;
    }

    private captureView() {
        this.orbit = this.claim();
        this.captured = true;
        this.centre.set(this.cue());
        this.eye.set(this.camera.node.worldPosition);
        this.camera.worldToScreen(this.centre, this.anchor);
        Mat4.copy(this.inverseView, this.camera.camera.matViewProjInv);
    }

    private begin(e: EventTouch) {
        if (this.striking || this.finger !== null || this.ui(e.getLocation()) || !this.canAim()) return;
        this.captured = false;
        this.finger = e.getID();
        this.origin.set(e.getLocation());
    }

    private drag(e: EventTouch) {
        if (e.getID() !== this.finger) return;
        const point = e.getLocation();
        const { width, height } = screen.windowSize;
        const fraction = Vec2.distance(point, this.origin) / Math.min(width, height);
        if (fraction < .02) {
            // Pulling again from neutral should use the view reached on the last drag.
            if (this.orbit) this.captured = false;
            this.power = 0;
            return;
        }
        if (!this.captured) {
            if (!this.canAim()) return;
            this.captureView();
        }
        // Keep the ray below the horizon on long upward drags. Scaling the entire
        // screen-space line preserves its direction through the cue centre.
        const dx = point.x - this.origin.x;
        const dy = point.y - this.origin.y;
        const scale = Math.min(1, height * .38 / Math.max(1, Math.hypot(dx,dy)));
        // Keep the drag in the original view. Orbiting the live camera must never
        // rotate the shot a second time when a stationary finger is released.
        const x = (this.anchor.x + dx * scale) * 2 / width - 1;
        const y = (this.anchor.y + dy * scale) * 2 / height - 1;
        this.direction.set(x, y, .9);
        Vec3.transformMat4(this.direction, this.direction, this.inverseView);
        this.direction.subtract(this.eye);
        if (this.direction.y >= -1e-6) {
            this.power = 0;
            return;
        }
        const distance = -this.eye.y / this.direction.y;
        Vec3.scaleAndAdd(this.direction, this.eye, this.direction, distance);
        Vec3.subtract(this.direction, this.centre, this.direction);
        this.direction.y = 0;
        this.direction.normalize();
        this.power = Math.min(1, fraction * 4);
    }

    private release(e: EventTouch) {
        if (e.getID() !== this.finger) return;
        this.drag(e);
        this.finger = null;
        if (this.power && this.canAim()) this.stroke = STROKE;
        else this.reset();
    }

    private cancelTouch(e: EventTouch) {
        if (e.getID() === this.finger) this.reset();
    }

    reset() {
        this.finger = null;
        this.captured = false;
        this.power = this.stroke = 0;
        this.orbit = false;
        this.contact = false;
    }
}
