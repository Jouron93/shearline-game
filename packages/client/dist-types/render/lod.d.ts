import * as THREE from "three/webgpu";
/**
 * Level of detail for cloned models (players, pods). Levels are separate GLBs built by
 * assets/blender/lod.py (`<name>.glb`, `<name>_lod1.glb`, `<name>_lod2.glb`); a missing level is
 * skipped, so a model with no LODs still works. Each clone is a THREE.LOD whose levels share the
 * loaded geometry; materials are cloned per clone only where the caller asks (tints).
 */
export interface LodSpec {
    /** Base model path without the `.glb`, e.g. "/models/tenant". */
    base: string;
    /** Switch distances in metres for lod1, lod2, …; level 0 is always nearest. */
    distances: number[];
    /**
     * Far levels use level 0's materials (matched by name, see `baseName`) instead of their own.
     * For models whose far GLBs were stripped of the duplicate level-0 textures
     * (tools/assets/share-lod-textures.mjs): one copy of each texture downloaded and on the GPU,
     * and one material (one pipeline) per kind instead of one per level.
     */
    shareMaterials?: boolean;
}
/**
 * Hysteresis for every LOD switch, as a fraction of the switch distance: a model that went to a
 * farther level comes back only when it is 10 % nearer than the switch distance, so one hovering
 * at a threshold does not flicker. three r186 reads it per level (`addLevel(obj, d, h)`); the
 * old `lod.hysteresis = 0.1` set a property nothing reads.
 */
export declare const LOD_HYSTERESIS = 0.1;
/** A material's name without Blender's duplicate suffix (`Suit.001` is `Suit`): far levels export with it. */
export declare function baseName(name: string): string;
/**
 * Point every mesh of the far levels at the level-0 material of the same name (or, failing a
 * name, the one in the same slot when level 0 has only one). Returns how many were swapped.
 *
 * GLTFLoader adapts a material to the geometry it lands on: no TANGENT attribute means
 * derivative tangents and a flipped `normalScale.y`, COLOR_0 turns on vertexColors, no NORMAL
 * means flat shading. Decimation can drop tangents (skylight: level 0 has them, its LODs do not),
 * so a far mesh whose traits differ gets a clone adapted the same way. The clone shares the
 * level-0 Texture objects, so the textures are still uploaded once.
 */
export declare function shareLevelMaterials(levels: THREE.Object3D[]): number;
export interface LodSource {
    levels: {
        scene: THREE.Group;
        distance: number;
    }[];
    /** Animation clips from the base model (rigged models only). */
    clips: THREE.AnimationClip[];
}
export declare function loadLod(spec: LodSpec): Promise<LodSource>;
/**
 * One LOD object from a source. `prepare` runs on every mesh of every level (shadows, material
 * clones); it receives the level index so tints can be applied once per clone, consistently.
 */
export declare function makeLod(src: LodSource, prepare?: (mesh: THREE.Mesh, level: number) => void): THREE.LOD;
/** Triangle count of a level, for the budget check in the LOD skill. */
export declare function triangles(obj: THREE.Object3D): number;
//# sourceMappingURL=lod.d.ts.map