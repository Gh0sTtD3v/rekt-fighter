// The web renderer belongs here so another host can replace it without
// changing the game rules. The host supplies the surface and its size.
import { PCFShadowMap } from "three";
import { WebGPURenderer } from "three/webgpu";

export function createRenderer(graphics) {
    // Three tries WebGPU first and falls back to WebGL 2 if init fails.
    const renderer = new WebGPURenderer({
        canvas: graphics.canvas,
        // The pipeline smooths edges over time (src/pipeline.js).
        antialias: false,
        powerPreference: "high-performance",
    });
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = PCFShadowMap;
    return renderer;
}

/** The pixels of a picture, as they are in the file. */
export async function readPicture(bytes) {
    const picture = await createImageBitmap(new Blob([bytes]), {
        colorSpaceConversion: "none",
        premultiplyAlpha: "none",
    });
    const canvas = document.createElement("canvas");
    canvas.width = picture.width;
    canvas.height = picture.height;
    const pen = canvas.getContext("2d", { willReadFrequently: true });
    pen.drawImage(picture, 0, 0);
    picture.close();
    return pen.getImageData(0, 0, canvas.width, canvas.height);
}
