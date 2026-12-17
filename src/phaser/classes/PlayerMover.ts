import Phaser from "phaser";
import { ScriptComponent, SceneManager } from "@phaserjs-toolkit/next/scenemanager";
import type { ScriptComponentProperties, ToolkitNode } from "@phaserjs-toolkit/next/scenemanager";

/** The player's speed when the properties give none, in pixels per second. */
const DEFAULT_PLAYER_SPEED = 320;

/** The movement keys: the arrow keys and WASD. */
interface MovementKeys {
    /** The arrow keys (and space / shift, unused). */
    cursors: Phaser.Types.Input.Keyboard.CursorKeys;
    /** W. */
    up: Phaser.Input.Keyboard.Key;
    /** A. */
    left: Phaser.Input.Keyboard.Key;
    /** S. */
    down: Phaser.Input.Keyboard.Key;
    /** D. */
    right: Phaser.Input.Keyboard.Key;
}

/**
 * A script component that moves its game object's Arcade physics body from the arrow keys or WASD, at the same speed
 * in every direction (diagonals are not faster). Attach it to a game object with a dynamic Arcade body:
 * `new PlayerMover(player, scene, { speed: 320 })`. Properties: `speed` in pixels per second (default 320).
 */
export class PlayerMover extends ScriptComponent {
    /** The movement keys; null before `awake` or when the page has no keyboard plugin. */
    private movementKeys: MovementKeys | null = null;
    /** Movement speed, in pixels per second. */
    private speed: number = DEFAULT_PLAYER_SPEED;

    /**
     * Creates the component and attaches it to its game object.
     * @param transform The game object it moves; it needs a dynamic Arcade physics body.
     * @param scene The scene the game object is in.
     * @param properties `{ speed?: number }`, in pixels per second.
     * @param alias The registered name.
     */
    constructor(transform: ToolkitNode, scene: Phaser.Scene, properties: ScriptComponentProperties = {}, alias: string = "PlayerMover") {
        super(transform, scene, properties, alias);
    }

    /** Reads the speed property and the movement keys, the first frame the component ticks. */
    protected awake(): void {
        this.speed = this.getProperty<number>("speed", DEFAULT_PLAYER_SPEED);
        this.movementKeys = this.createMovementKeys();
    }

    /** Sets the body's velocity from the held keys, every frame. */
    protected update(): void {
        const body: Phaser.Physics.Arcade.Body | null = this.getArcadeBody();
        if (body == null || this.movementKeys == null) return;
        const keys: MovementKeys = this.movementKeys;
        const horizontal: number = Number(keys.cursors.right.isDown || keys.right.isDown) - Number(keys.cursors.left.isDown || keys.left.isDown);
        const vertical: number = Number(keys.cursors.down.isDown || keys.down.isDown) - Number(keys.cursors.up.isDown || keys.up.isDown);
        body.velocity.set(horizontal, vertical).normalize().scale(this.speed);
    }

    /** Forgets the keys when the component, its game object or its scene goes. */
    protected destroy(): void {
        this.movementKeys = null;
    }

    /**
     * The game object's dynamic Arcade physics body.
     * @returns The body, or null when the game object has none (or a static one).
     */
    private getArcadeBody(): Phaser.Physics.Arcade.Body | null {
        const body: unknown = this.transform.body;
        return body instanceof Phaser.Physics.Arcade.Body ? body : null;
    }

    /**
     * Reads the arrow keys and WASD.
     * @returns The keys, or null when the page has no keyboard plugin.
     */
    private createMovementKeys(): MovementKeys | null {
        const keyboard: Phaser.Input.Keyboard.KeyboardPlugin | null = this.scene.input.keyboard;
        if (keyboard == null) return null;
        const KeyCodes = Phaser.Input.Keyboard.KeyCodes;
        return {
            cursors: keyboard.createCursorKeys(),
            up: keyboard.addKey(KeyCodes.W),
            left: keyboard.addKey(KeyCodes.A),
            down: keyboard.addKey(KeyCodes.S),
            right: keyboard.addKey(KeyCodes.D),
        };
    }
}

SceneManager.RegisterClass("PlayerMover", PlayerMover);
